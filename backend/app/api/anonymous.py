from __future__ import annotations

from pathlib import PurePosixPath
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.api.schemas import (
    AnonymousOptimizationRequest,
    AnonymousOptimizationResponse,
    ConstrainedTripRequest,
    ConstrainedTripResponse,
    DateEvaluationRequest,
)
from app.db.session import get_db
from app.domain.institutions import CalendarVerificationStatus, get_institution
from app.domain.models import (
    AcademicEvent,
    DEFAULT_SESSION_WEIGHTS,
    EventType,
    OptimizationRequest,
    Recommendation,
    Semester,
    StudentImpact,
    Weekday,
)
from app.domain.optimizer import (
    evaluate_interval,
    filter_candidate_events,
    generate_occurrences,
    optimize,
    optimize_constrained_trip,
)
from app.services.calendar_service import get_active_central_calendar
from app.services.extraction.adapters import detect_institution_format, get_adapter
from app.services.extraction.files import MAX_UPLOAD_BYTES, SUPPORTED_EXTENSIONS, DocumentError, parse_document
from app.services.extraction.schemas import ExtractionWarning, SessionDraft

router = APIRouter(prefix="/api", tags=["anonymous workflow"])


@router.post("/timetable/extract", status_code=status.HTTP_200_OK)
async def extract_timetable_anonymous(
    file: UploadFile = File(...),
    institution: Optional[str] = Query(None),
    institution_form: Optional[str] = Form(None),
) -> dict:
    """Parse a timetable document statelessly in-memory using institution-specific adapters."""
    extension = PurePosixPath(file.filename or "").suffix.lower()
    if extension not in SUPPORTED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Choose a PDF, XLSX or CSV file.",
        )

    try:
        content = await file.read()
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Could not read uploaded file.") from exc
    finally:
        await file.close()

    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The uploaded document is empty.")

    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Files must be 10 MB or smaller.")

    try:
        parsed_doc = parse_document(file.filename or "timetable.csv", content)
        target_inst = institution_form or institution or detect_institution_format(parsed_doc)
        adapter = get_adapter(target_inst)
        sessions, warnings = adapter.extract(parsed_doc)
    except DocumentError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return {
        "institution_id": adapter.institution_id,
        "sessions": [session.model_dump() for session in sessions],
        "warnings": [warning.model_dump() for warning in warnings],
    }


def _map_central_calendar_events(calendar) -> list[AcademicEvent]:
    calendar_events: list[AcademicEvent] = []
    for ev in calendar.events:
        try:
            event_type = EventType(ev.event_type.lower())
        except ValueError:
            event_type = EventType.OTHER

        student_impact = None
        if ev.student_impact:
            try:
                student_impact = StudentImpact(ev.student_impact.lower())
            except ValueError:
                student_impact = None

        timetable_override = None
        if ev.timetable_override:
            try:
                timetable_override = Weekday(ev.timetable_override.lower())
            except ValueError:
                timetable_override = None

        calendar_events.append(
            AcademicEvent(
                id=ev.id,
                title=ev.title,
                event_type=event_type,
                start_date=ev.start_date,
                end_date=ev.end_date,
                start_time=ev.start_time,
                end_time=ev.end_time,
                description=ev.description,
                student_impact=student_impact,
                session_cutoff_time=ev.session_cutoff_time,
                timetable_override=timetable_override,
                notes=ev.notes,
                source=ev.source,
            )
        )
    return calendar_events


@router.post("/optimize/anonymous", response_model=AnonymousOptimizationResponse, status_code=status.HTTP_200_OK)
def optimize_anonymous_route(
    payload: AnonymousOptimizationRequest,
    db: Session = Depends(get_db),
) -> AnonymousOptimizationResponse:
    """Run travel window optimization against the official institution academic calendar."""
    target_institution = (payload.institution or "mit_manipal").lower().strip()
    inst_meta = get_institution(target_institution)

    if inst_meta and inst_meta.calendar_status != CalendarVerificationStatus.VERIFIED:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Academic calendar verification pending for {inst_meta.short_name}. Travel window optimization will be enabled once authoritative academic dates are verified.",
        )

    calendar = get_active_central_calendar(db, target_institution)
    if not calendar:
        display_name = inst_meta.short_name if inst_meta else target_institution
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Planning is unavailable because no verified academic calendar is currently published for {display_name}.",
        )

    # Validate trip preferences bounds against the active academic calendar
    prefs = payload.preferences
    if prefs.earliest_departure < calendar.start_date or prefs.latest_return > calendar.end_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Travel dates must fall within the academic calendar dates ({calendar.start_date} to {calendar.end_date}).",
        )

    calendar_events = _map_central_calendar_events(calendar)

    semester_domain = Semester(
        id=calendar.id,
        name=calendar.name,
        start_date=calendar.start_date,
        end_date=calendar.end_date,
        sessions=payload.sessions,
        events=calendar_events,
    )

    opt_request = OptimizationRequest(
        semester=semester_domain,
        preferences=payload.preferences,
        overrides=payload.overrides,
    )

    opt_response = optimize(opt_request)

    return AnonymousOptimizationResponse(
        calendar_id=calendar.id,
        calendar_name=calendar.name,
        calendar_version=calendar.version_number,
        start_date=calendar.start_date,
        end_date=calendar.end_date,
        windows_evaluated=opt_response.windows_evaluated,
        windows_rejected=opt_response.windows_rejected,
        recommendations=opt_response.recommendations,
    )


@router.post("/optimize/evaluate-dates", response_model=Recommendation, status_code=status.HTTP_200_OK)
def evaluate_dates_route(
    payload: DateEvaluationRequest,
    db: Session = Depends(get_db),
) -> Recommendation:
    """Evaluate academic impact for an arbitrary date interval against the institution academic calendar."""
    target_institution = (payload.institution or "mit_manipal").lower().strip()
    inst_meta = get_institution(target_institution)

    if inst_meta and inst_meta.calendar_status != CalendarVerificationStatus.VERIFIED:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Academic calendar verification pending for {inst_meta.short_name}. Travel window academic impact can only be calculated once authoritative academic dates are verified.",
        )

    calendar = get_active_central_calendar(db, target_institution)
    if not calendar:
        display_name = inst_meta.short_name if inst_meta else target_institution
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Planning is unavailable because no verified academic calendar is currently published for {display_name}.",
        )

    # Validate dates fall within calendar bounds
    if payload.departure_date < calendar.start_date or payload.return_date > calendar.end_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Travel dates must fall within the academic calendar dates ({calendar.start_date} to {calendar.end_date}).",
        )

    calendar_events = _map_central_calendar_events(calendar)

    semester_domain = Semester(
        id=calendar.id,
        name=calendar.name,
        start_date=calendar.start_date,
        end_date=calendar.end_date,
        sessions=payload.sessions,
        events=calendar_events,
    )

    occurrences = generate_occurrences(
        semester_domain,
        payload.overrides,
        student_subgroup=payload.student_subgroup,
        student_section=payload.student_section,
        student_lab_batch=payload.student_lab_batch,
    )

    candidate_events = filter_candidate_events(calendar_events)

    recommendation = evaluate_interval(
        departure=payload.departure_date,
        return_date=payload.return_date,
        occurrences=occurrences,
        candidate_events=candidate_events,
        weights=dict(DEFAULT_SESSION_WEIGHTS),
        block_on_exams=payload.block_on_exams,
    )

    return recommendation


@router.post("/plan-constrained-trip", response_model=ConstrainedTripResponse, status_code=status.HTTP_200_OK)
def plan_constrained_trip_route(
    payload: ConstrainedTripRequest,
    db: Session = Depends(get_db),
) -> ConstrainedTripResponse:
    """Find top travel windows of a fixed duration that fully contain required home dates."""
    target_institution = (payload.institution or "mit_manipal").lower().strip()
    inst_meta = get_institution(target_institution)

    if inst_meta and inst_meta.calendar_status != CalendarVerificationStatus.VERIFIED:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Academic calendar verification pending for {inst_meta.short_name}. Travel window optimization will be enabled once authoritative academic dates are verified.",
        )

    if not payload.sessions:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Timetable data is required. Please upload or add your weekly timetable before planning.",
        )

    calendar = get_active_central_calendar(db, target_institution)
    if not calendar:
        display_name = inst_meta.short_name if inst_meta else target_institution
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Planning is unavailable because no verified academic calendar is currently published for {display_name}.",
        )

    if payload.required_home_start < calendar.start_date or payload.required_home_end > calendar.end_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Required home dates must fall within the academic calendar dates ({calendar.start_date} to {calendar.end_date}).",
        )

    calendar_events = _map_central_calendar_events(calendar)

    semester_domain = Semester(
        id=calendar.id,
        name=calendar.name,
        start_date=calendar.start_date,
        end_date=calendar.end_date,
        sessions=payload.sessions,
        events=calendar_events,
    )

    opt_response, conflict_warnings, guidance = optimize_constrained_trip(
        semester=semester_domain,
        required_home_start=payload.required_home_start,
        required_home_end=payload.required_home_end,
        trip_duration_days=payload.trip_duration_days,
        overrides=payload.overrides,
        excluded_dates=payload.excluded_dates,
        block_on_exams=payload.block_on_exams,
        max_results=payload.max_results,
        student_subgroup=payload.student_subgroup,
        student_section=payload.student_section,
        student_lab_batch=payload.student_lab_batch,
    )

    return ConstrainedTripResponse(
        calendar_id=calendar.id,
        calendar_name=calendar.name,
        calendar_version=calendar.version_number,
        start_date=calendar.start_date,
        end_date=calendar.end_date,
        windows_evaluated=opt_response.windows_evaluated,
        windows_rejected=opt_response.windows_rejected,
        recommendations=opt_response.recommendations,
        required_home_start=payload.required_home_start,
        required_home_end=payload.required_home_end,
        trip_duration_days=payload.trip_duration_days,
        conflict_warnings=conflict_warnings,
        guidance=guidance,
    )
