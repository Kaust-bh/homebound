from __future__ import annotations

from uuid import uuid4

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from app.api.schemas import AcademicEventCreate
from app.db.models import (
    AcademicEvent,
    AcademicSession,
    ScheduleOverride as ScheduleOverrideRow,
    Semester,
    TimetableVersion,
)
from app.domain.models import AcademicEvent as AcademicEventModel, AcademicSession as AcademicSessionModel
from app.domain.models import EventType, OverrideAction, ScheduleOverride
from app.services.semester_service import ServiceError, current_timetable_version, get_owned_semester


def list_schedule_overrides(db: Session, user_id: str, semester_id: str) -> list[ScheduleOverride]:
    semester = get_owned_semester(db, user_id, semester_id)
    version = current_timetable_version(db, semester.id)
    if version is None:
        return []
    return _overrides_for_version(db, version.id)


def replace_schedule_overrides(
    db: Session,
    user_id: str,
    semester_id: str,
    overrides: list[ScheduleOverride],
) -> list[ScheduleOverride]:
    semester = get_owned_semester(db, user_id, semester_id)
    version = current_timetable_version(db, semester.id)
    if version is None:
        raise ServiceError(409, "Verify a timetable before adding schedule overrides.")

    base_sessions = {row.id: row for row in version.sessions}
    existing = list(db.scalars(select(ScheduleOverrideRow).where(ScheduleOverrideRow.timetable_version_id == version.id)))
    replacement_ids = {row.replacement_session_id for row in existing if row.replacement_session_id}
    for replacement_id in replacement_ids:
        base_sessions.pop(replacement_id, None)
    unique_changes: set[tuple[str, str]] = set()
    for override in overrides:
        if not semester.start_date <= override.date <= semester.end_date:
            raise ServiceError(422, "Every override date must fall within the semester dates.")
        key = (override.date.isoformat(), override.session_id or f"add:{override.replacement.id if override.replacement else ''}")
        if key in unique_changes:
            raise ServiceError(422, "A session can only have one override on a date.")
        unique_changes.add(key)
        if override.session_id and override.session_id not in base_sessions:
            raise ServiceError(422, "Choose a session from the current verified timetable.")
        if override.session_id:
            selected = base_sessions[override.session_id]
            week_index = (override.date - semester.start_date).days // 7
            scheduled = (
                selected.session_date == override.date
                if selected.session_date is not None
                else selected.day == override.date.strftime("%A").lower()
                and (selected.week_offset is None or week_index % 2 == selected.week_offset)
                and (not selected.weeks or week_index in {item.week_index for item in selected.weeks})
            )
            if not scheduled:
                raise ServiceError(422, "The selected session is not scheduled on that date.")

    try:
        if existing:
            db.execute(delete(ScheduleOverrideRow).where(ScheduleOverrideRow.timetable_version_id == version.id))
            db.flush()
            if replacement_ids:
                db.execute(delete(AcademicSession).where(AcademicSession.id.in_(replacement_ids)))
        for override in overrides:
            replacement_id = None
            if override.replacement:
                replacement = override.replacement
                row = AcademicSession(
                    timetable_version_id=version.id,
                    source_session_id=replacement.id,
                    subject=replacement.subject,
                    subject_code=replacement.subject_code,
                    session_type=replacement.session_type.value,
                    day=None,
                    session_date=replacement.date,
                    start_time=replacement.start_time,
                    end_time=replacement.end_time,
                    room=replacement.room,
                    faculty=replacement.faculty,
                    batch=replacement.batch,
                    week_offset=None,
                )
                db.add(row)
                db.flush()
                replacement_id = row.id
            db.add(ScheduleOverrideRow(
                semester_id=semester.id,
                timetable_version_id=version.id,
                override_date=override.date,
                action=override.action.value,
                session_id=override.session_id,
                replacement_session_id=replacement_id,
            ))
        semester.academic_data_revision += 1
        db.commit()
    except Exception:
        db.rollback()
        raise
    return _overrides_for_version(db, version.id)


def add_academic_event(db: Session, user_id: str, semester_id: str, data: AcademicEventCreate) -> AcademicEventModel:
    semester = get_owned_semester(db, user_id, semester_id)
    if data.start_date < semester.start_date or data.end_date > semester.end_date:
        raise ServiceError(422, "Academic event dates must fall within the semester dates.")
    if data.session_id:
        version = current_timetable_version(db, semester.id)
        if version is None or data.session_id not in {session.id for session in version.sessions}:
            raise ServiceError(422, "Choose a linked session from the current verified timetable.")
    row = AcademicEvent(
        semester_id=semester.id,
        source_event_id=f"manual-{uuid4()}",
        session_id=data.session_id,
        title=data.title.strip(),
        event_type=data.event_type.value,
        start_date=data.start_date,
        end_date=data.end_date,
        start_time=data.start_time,
        end_time=data.end_time,
        description=data.description,
    )
    semester.academic_data_revision += 1
    db.add(row)
    db.commit()
    db.refresh(row)
    return AcademicEventModel(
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


def _overrides_for_version(db: Session, version_id: str) -> list[ScheduleOverride]:
    rows = list(db.scalars(
        select(ScheduleOverrideRow)
        .where(ScheduleOverrideRow.timetable_version_id == version_id)
        .order_by(ScheduleOverrideRow.override_date, ScheduleOverrideRow.id)
    ))
    replacement_ids = [row.replacement_session_id for row in rows if row.replacement_session_id]
    replacement_map = {}
    if replacement_ids:
        replacement_map = {
            row.id: row for row in db.scalars(
                select(AcademicSession)
                .where(AcademicSession.id.in_(replacement_ids))
                .options(selectinload(AcademicSession.weeks))
            )
        }
    return [ScheduleOverride(
        date=row.override_date,
        action=OverrideAction(row.action),
        session_id=row.session_id,
        replacement=_domain_session(replacement_map[row.replacement_session_id]) if row.replacement_session_id in replacement_map else None,
    ) for row in rows]


def _domain_session(row: AcademicSession) -> AcademicSessionModel:
    from app.domain.models import SessionType, Weekday

    return AcademicSessionModel(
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
