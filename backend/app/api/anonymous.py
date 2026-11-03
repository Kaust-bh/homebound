from __future__ import annotations

from pathlib import PurePosixPath

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.api.schemas import (
    AnonymousOptimizationRequest,
    AnonymousOptimizationResponse,
)
from app.db.session import get_db
from app.domain.models import (
    AcademicEvent,
    EventType,
    OptimizationRequest,
    Semester,
    StudentImpact,
    Weekday,
)
from app.domain.optimizer import optimize
from app.services.calendar_service import get_active_central_calendar
from app.services.extraction.files import MAX_UPLOAD_BYTES, SUPPORTED_EXTENSIONS, DocumentError, parse_document
from app.services.extraction.schemas import ExtractionWarning, SessionDraft
from app.services.extraction.timetable import extract_timetable

router = APIRouter(prefix="/api", tags=["anonymous workflow"])


@router.post("/timetable/extract", status_code=status.HTTP_200_OK)
async def extract_timetable_anonymous(
    file: UploadFile = File(...),
) -> dict:
    """Parse a timetable document statelessly in-memory without saving or requiring an account."""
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
        sessions, warnings = extract_timetable(parsed_doc)
    except DocumentError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return {
        "sessions": [session.model_dump() for session in sessions],
        "warnings": [warning.model_dump() for warning in warnings],
    }


@router.post("/optimize/anonymous", response_model=AnonymousOptimizationResponse, status_code=status.HTTP_200_OK)
def optimize_anonymous_route(
    payload: AnonymousOptimizationRequest,
    db: Session = Depends(get_db),
) -> AnonymousOptimizationResponse:
    """Run travel window optimization against the official MIT Manipal academic calendar."""
    calendar = get_active_central_calendar(db, "mit_manipal")
    if not calendar:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Planning is unavailable because no verified academic calendar is currently published for MIT Manipal.",
        )

    # Validate trip preferences bounds against the active academic calendar
    prefs = payload.preferences
    if prefs.earliest_departure < calendar.start_date or prefs.latest_return > calendar.end_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Travel dates must fall within the academic calendar dates ({calendar.start_date} to {calendar.end_date}).",
        )

    # Convert central calendar events to domain AcademicEvent models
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
