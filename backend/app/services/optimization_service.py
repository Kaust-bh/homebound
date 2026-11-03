from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.schemas import (
    OptimizationRunDetail,
    OptimizationRunSummary,
    OptimizeSavedSemesterRequest,
    SavedRecommendation,
)
from app.auth import AuthenticatedUser
from app.db.models import (
    AcademicEvent as AcademicEventRow,
    AcademicSession as AcademicSessionRow,
    ExtractionRecord,
    MissedSessionDetail,
    OptimizationRun,
    RecommendationRecord,
    ScheduleOverride as ScheduleOverrideRow,
    Semester as SemesterRow,
    Timetable,
    TimetableVersion,
    TripPreferencesRecord,
    UploadedDocument,
)
from app.domain.models import (
    AcademicEvent,
    AcademicSession,
    EventType,
    MissedSession,
    OptimizationRequest,
    OverrideAction,
    ScheduleOverride,
    Semester,
    SessionType,
    TripPreferences,
    Weekday,
)
from app.domain.optimizer import optimize
from app.services.semester_service import ServiceError, current_timetable_version, get_owned_semester


def optimize_saved_semester(
    db: Session,
    user: AuthenticatedUser,
    semester_id: str,
    payload: OptimizeSavedSemesterRequest,
) -> OptimizationRunDetail:
    semester_row = get_owned_semester(db, user.id, semester_id)
    problems: list[str] = []
    if semester_row.end_date < semester_row.start_date:
        problems.append("Correct the semester date range.")
    version = current_timetable_version(db, semester_row.id)
    override_rows = list(db.scalars(
        select(ScheduleOverrideRow)
        .where(ScheduleOverrideRow.timetable_version_id == version.id if version else False)
        .order_by(ScheduleOverrideRow.override_date, ScheduleOverrideRow.id)
    )) if version else []
    replacement_session_ids = {row.replacement_session_id for row in override_rows if row.replacement_session_id}
    base_session_rows = [row for row in version.sessions if row.id not in replacement_session_ids] if version else []
    sessions = [_to_domain_session(row) for row in base_session_rows]
    if not sessions:
        problems.append("Upload and verify a timetable with at least one session.")

    events_rows = list(db.scalars(
        select(AcademicEventRow)
        .where(AcademicEventRow.semester_id == semester_row.id)
        .order_by(AcademicEventRow.start_date, AcademicEventRow.id)
    ))
    if semester_row.calendar_verified_at is None or not events_rows:
        problems.append("Upload and verify an academic calendar with at least one event.")

    preferences = payload.preferences
    if preferences.earliest_departure < semester_row.start_date:
        problems.append(f"Earliest departure must be on or after {semester_row.start_date.isoformat()}.")
    if preferences.latest_return > semester_row.end_date:
        problems.append(f"Latest return must be on or before {semester_row.end_date.isoformat()}.")
    if preferences.latest_return < preferences.earliest_departure:
        problems.append("Latest return must be on or after earliest departure.")
    if preferences.duration_days > (preferences.latest_return - preferences.earliest_departure).days + 1:
        problems.append("The allowed date range is shorter than the selected trip duration.")
    if any(not semester_row.start_date <= day <= semester_row.end_date for day in preferences.excluded_dates):
        problems.append("Every excluded date must fall within the semester dates.")
    if problems:
        raise ServiceError(409, "Semester is not ready for planning: " + " ".join(dict.fromkeys(problems)))

    assert version is not None
    sessions_by_id = {row.id: row for row in version.sessions}
    referenced_ids = {
        value for row in override_rows for value in (row.session_id, row.replacement_session_id) if value
    }
    if referenced_ids:
        for session_row in db.scalars(
            select(AcademicSessionRow)
            .where(AcademicSessionRow.id.in_(referenced_ids))
            .options(selectinload(AcademicSessionRow.weeks))
        ):
            sessions_by_id[session_row.id] = session_row
    overrides = []
    for row in override_rows:
        if row.session_id and row.session_id not in sessions_by_id:
            raise ServiceError(409, "A saved schedule override refers to a missing timetable session. Recheck semester schedule overrides.")
        replacement_row = sessions_by_id.get(row.replacement_session_id) if row.replacement_session_id else None
        if row.replacement_session_id and replacement_row is None:
            raise ServiceError(409, "A saved schedule override is missing its replacement class. Recheck semester schedule overrides.")
        overrides.append(ScheduleOverride(
            date=row.override_date,
            action=OverrideAction(row.action),
            session_id=row.session_id,
            replacement=_to_domain_session(replacement_row) if replacement_row else None,
        ))

    academic_semester = Semester(
        id=semester_row.id,
        name=semester_row.name,
        start_date=semester_row.start_date,
        end_date=semester_row.end_date,
        sessions=sessions,
        events=[_to_domain_event(row) for row in events_rows],
    )
    optimizer_request = OptimizationRequest(
        semester=academic_semester,
        preferences=preferences,
        overrides=overrides,
    )
    result = optimize(optimizer_request)

    calendar_extraction_id = db.scalar(
        select(ExtractionRecord.id)
        .join(UploadedDocument, ExtractionRecord.document_id == UploadedDocument.id)
        .where(
            UploadedDocument.semester_id == semester_row.id,
            UploadedDocument.document_kind == "calendar",
            ExtractionRecord.status == "verified",
        )
        .order_by(ExtractionRecord.verified_at.desc())
        .limit(1)
    )
    run = OptimizationRun(
        user_id=user.id,
        semester_id=semester_row.id,
        timetable_version_id=version.id,
        calendar_extraction_id=calendar_extraction_id,
        optimizer_version="1",
        academic_data_revision=semester_row.academic_data_revision,
        input_snapshot=optimizer_request.model_dump(mode="json"),
        windows_evaluated=result.windows_evaluated,
        windows_rejected=result.windows_rejected,
        preferences=TripPreferencesRecord(
            duration_days=preferences.duration_days,
            earliest_departure=preferences.earliest_departure,
            latest_return=preferences.latest_return,
            excluded_dates=[item.isoformat() for item in preferences.excluded_dates],
            block_on_exams=preferences.block_on_exams,
            max_results=preferences.max_results,
            weights={key.value: value for key, value in optimizer_request.weights.items()},
        ),
    )
    db.add(run)
    try:
        db.flush()
        for rank, recommendation in enumerate(result.recommendations, start=1):
            saved_recommendation = RecommendationRecord(
                optimization_run_id=run.id,
                rank=rank,
                departure_date=recommendation.departure_date,
                return_date=recommendation.return_date,
                duration_days=recommendation.duration_days,
                missed_lectures=recommendation.missed_lectures,
                missed_tutorials=recommendation.missed_tutorials,
                missed_practicals=recommendation.missed_practicals,
                missed_assessments=recommendation.missed_assessments,
                weighted_penalty=recommendation.weighted_penalty,
                hard_constraint_conflicts=recommendation.hard_constraint_conflicts,
                eligible=recommendation.eligible,
                explanation=recommendation.explanation,
            )
            for missed in recommendation.missed_sessions:
                saved_recommendation.missed_sessions.append(MissedSessionDetail(
                    session_key=missed.session_id,
                    subject=missed.subject,
                    subject_code=missed.subject_code,
                    session_type=missed.session_type.value,
                    session_date=missed.date,
                    start_time=missed.start_time,
                    end_time=missed.end_time,
                    weight=missed.weight,
                ))
            run.recommendations.append(saved_recommendation)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return optimization_run_detail(db, user.id, run.id)


def list_optimization_runs(db: Session, user_id: str, semester_id: str) -> list[OptimizationRunSummary]:
    _owned_semester_or_404(db, user_id, semester_id)
    runs = list(db.scalars(
        select(OptimizationRun)
        .where(OptimizationRun.user_id == user_id, OptimizationRun.semester_id == semester_id)
        .options(selectinload(OptimizationRun.preferences), selectinload(OptimizationRun.recommendations))
        .order_by(OptimizationRun.created_at.desc(), OptimizationRun.id.desc())
    ))
    return [_run_summary(db, run) for run in runs]


def optimization_run_detail(db: Session, user_id: str, run_id: str) -> OptimizationRunDetail:
    run = db.scalar(
        select(OptimizationRun)
        .where(OptimizationRun.id == run_id, OptimizationRun.user_id == user_id)
        .options(
            selectinload(OptimizationRun.preferences),
            selectinload(OptimizationRun.recommendations).selectinload(RecommendationRecord.missed_sessions),
        )
    )
    if run is None:
        raise ServiceError(404, "Optimization run not found.")
    summary = _run_summary(db, run)
    return OptimizationRunDetail(
        **summary.model_dump(),
        calendar_extraction_id=run.calendar_extraction_id,
        optimizer_version=run.optimizer_version,
        input_snapshot=run.input_snapshot,
        recommendations=[_recommendation_response(row) for row in run.recommendations],
    )


def set_recommendation_saved(db: Session, user_id: str, recommendation_id: str, is_saved: bool) -> SavedRecommendation:
    row = db.scalar(
        select(RecommendationRecord)
        .join(OptimizationRun, RecommendationRecord.optimization_run_id == OptimizationRun.id)
        .where(RecommendationRecord.id == recommendation_id, OptimizationRun.user_id == user_id)
        .options(selectinload(RecommendationRecord.missed_sessions))
    )
    if row is None:
        raise ServiceError(404, "Recommendation not found.")
    row.is_saved = is_saved
    db.commit()
    db.refresh(row)
    return _recommendation_response(row)


def _run_summary(db: Session, run: OptimizationRun) -> OptimizationRunSummary:
    version = db.get(TimetableVersion, run.timetable_version_id)
    semester = db.get(SemesterRow, run.semester_id)
    preferences = run.preferences or db.scalar(select(TripPreferencesRecord).where(TripPreferencesRecord.optimization_run_id == run.id))
    recommendations = run.recommendations or list(db.scalars(select(RecommendationRecord).where(RecommendationRecord.optimization_run_id == run.id)))
    assert preferences is not None and version is not None and semester is not None
    return OptimizationRunSummary(
        id=run.id,
        semester_id=run.semester_id,
        timetable_version_id=run.timetable_version_id,
        timetable_version_number=version.version_number,
        created_at=run.created_at,
        preferences=_preferences_domain(preferences),
        recommendation_count=len(recommendations),
        saved_recommendation_count=sum(item.is_saved for item in recommendations),
        windows_evaluated=run.windows_evaluated,
        windows_rejected=run.windows_rejected,
        academic_data_revision=run.academic_data_revision,
        is_outdated=run.academic_data_revision != semester.academic_data_revision,
    )


def _recommendation_response(row: RecommendationRecord) -> SavedRecommendation:
    return SavedRecommendation(
        id=row.id,
        rank=row.rank,
        is_saved=row.is_saved,
        departure_date=row.departure_date,
        return_date=row.return_date,
        duration_days=row.duration_days,
        missed_sessions=[MissedSession(
            date=item.session_date,
            session_id=item.session_key,
            subject=item.subject,
            subject_code=item.subject_code,
            session_type=SessionType(item.session_type),
            start_time=item.start_time,
            end_time=item.end_time,
            weight=item.weight,
        ) for item in row.missed_sessions],
        missed_lectures=row.missed_lectures,
        missed_tutorials=row.missed_tutorials,
        missed_practicals=row.missed_practicals,
        missed_assessments=row.missed_assessments,
        weighted_penalty=row.weighted_penalty,
        hard_constraint_conflicts=row.hard_constraint_conflicts,
        eligible=row.eligible,
        explanation=row.explanation,
    )


def _preferences_domain(row: TripPreferencesRecord) -> TripPreferences:
    return TripPreferences(
        duration_days=row.duration_days,
        earliest_departure=row.earliest_departure,
        latest_return=row.latest_return,
        excluded_dates=row.excluded_dates,
        block_on_exams=row.block_on_exams,
        max_results=row.max_results,
    )


def _owned_semester_or_404(db: Session, user_id: str, semester_id: str) -> SemesterRow:
    row = db.scalar(select(SemesterRow).where(SemesterRow.id == semester_id, SemesterRow.user_id == user_id))
    if row is None:
        raise ServiceError(404, "Semester not found.")
    return row


def _to_domain_session(row: AcademicSessionRow) -> AcademicSession:
    return AcademicSession(
        id=row.id,
        subject=row.subject,
        subject_code=row.subject_code,
        session_type=SessionType(row.session_type),
        day=Weekday(row.day) if row.day else None,
        date=row.session_date,
        start_time=row.start_time,
        end_time=row.end_time,
        room=row.room,
        faculty=row.faculty,
        batch=row.batch,
        weeks=[week.week_index for week in row.weeks] or None,
        week_offset=row.week_offset,
    )


def _to_domain_event(row: AcademicEventRow) -> AcademicEvent:
    return AcademicEvent(
        id=row.id,
        title=row.title,
        event_type=EventType(row.event_type),
        session_id=row.session_id,
        start_date=row.start_date,
        end_date=row.end_date,
        start_time=row.start_time,
        end_time=row.end_time,
        description=row.description,
    )
