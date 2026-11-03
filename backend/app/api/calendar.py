from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.api.schemas import (
    CentralCalendarCreateRequest,
    CentralCalendarEventResponse,
    CentralCalendarResponse,
)
from app.db.models import CentralCalendarEvent
from app.db.session import get_db
from app.services.calendar_service import (
    get_active_central_calendar,
    list_central_calendar_versions,
    publish_central_calendar,
    verify_admin_authorization,
)

router = APIRouter(prefix="/api/academic-calendar", tags=["central academic calendar"])


def _map_event_response(event: CentralCalendarEvent) -> CentralCalendarEventResponse:
    return CentralCalendarEventResponse(
        id=event.id,
        title=event.title,
        event_type=event.event_type,
        start_date=event.start_date,
        end_date=event.end_date,
        start_time=event.start_time,
        end_time=event.end_time,
        description=event.description,
        student_impact=event.student_impact,
        session_cutoff_time=event.session_cutoff_time,
        timetable_override=event.timetable_override,
        notes=event.notes,
        source=event.source,
        is_tentative=event.is_tentative,
    )


@router.get("/current", response_model=CentralCalendarResponse)
def get_current_calendar_route(
    institution: str = "mit_manipal",
    db: Session = Depends(get_db),
) -> CentralCalendarResponse:
    """Retrieve the current active MIT Manipal academic calendar."""
    calendar = get_active_central_calendar(db, institution)
    if not calendar:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No verified academic calendar is currently published for {institution}. Planning is unavailable until one is published.",
        )
    return CentralCalendarResponse(
        id=calendar.id,
        institution=calendar.institution,
        name=calendar.name,
        start_date=calendar.start_date,
        end_date=calendar.end_date,
        version_number=calendar.version_number,
        is_active=calendar.is_active,
        published_at=calendar.published_at,
        events=[_map_event_response(event) for event in calendar.events],
    )


@router.get("/versions", response_model=list[CentralCalendarResponse])
def list_calendar_versions_route(
    institution: str = "mit_manipal",
    authorization: str | None = Header(None),
    x_admin_token: str | None = Header(None),
    db: Session = Depends(get_db),
) -> list[CentralCalendarResponse]:
    """List calendar revisions (requires administrator credentials)."""
    if not verify_admin_authorization(authorization, x_admin_token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrative credentials required.")
    calendars = list_central_calendar_versions(db, institution)
    return [
        CentralCalendarResponse(
            id=cal.id,
            institution=cal.institution,
            name=cal.name,
            start_date=cal.start_date,
            end_date=cal.end_date,
            version_number=cal.version_number,
            is_active=cal.is_active,
            published_at=cal.published_at,
            events=[_map_event_response(event) for event in cal.events],
        )
        for cal in calendars
    ]


@router.post("", response_model=CentralCalendarResponse, status_code=status.HTTP_201_CREATED)
def publish_calendar_route(
    payload: CentralCalendarCreateRequest,
    authorization: str | None = Header(None),
    x_admin_token: str | None = Header(None),
    db: Session = Depends(get_db),
) -> CentralCalendarResponse:
    """Publish or update an official institutional academic calendar (admin only)."""
    if not verify_admin_authorization(authorization, x_admin_token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrative credentials required.")

    events_data = [
        {
            "title": e.title,
            "event_type": e.event_type.value if hasattr(e.event_type, "value") else str(e.event_type),
            "start_date": e.start_date,
            "end_date": e.end_date,
            "start_time": e.start_time,
            "end_time": e.end_time,
            "description": e.description,
            "student_impact": e.student_impact.value if hasattr(e.student_impact, "value") else (str(e.student_impact) if e.student_impact else None),
            "session_cutoff_time": e.session_cutoff_time,
            "timetable_override": e.timetable_override.value if hasattr(e.timetable_override, "value") else (str(e.timetable_override) if e.timetable_override else None),
            "notes": e.notes,
            "source": e.source,
            "is_tentative": e.is_tentative,
        }
        for e in payload.events
    ]

    calendar = publish_central_calendar(
        db=db,
        name=payload.name,
        start_date=payload.start_date,
        end_date=payload.end_date,
        events=events_data,
        institution=payload.institution,
        is_active=payload.is_active,
    )

    return CentralCalendarResponse(
        id=calendar.id,
        institution=calendar.institution,
        name=calendar.name,
        start_date=calendar.start_date,
        end_date=calendar.end_date,
        version_number=calendar.version_number,
        is_active=calendar.is_active,
        published_at=calendar.published_at,
        events=[_map_event_response(event) for event in calendar.events],
    )
