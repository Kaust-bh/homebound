from __future__ import annotations

import os
import secrets
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import CentralAcademicCalendar, CentralCalendarEvent, new_id
from app.domain.models import AcademicEvent, EventType


def get_active_central_calendar(db: Session, institution: str = "mit_manipal") -> Optional[CentralAcademicCalendar]:
    """Retrieve the currently active verified academic calendar for an institution."""
    stmt = (
        select(CentralAcademicCalendar)
        .where(
            CentralAcademicCalendar.institution == institution,
            CentralAcademicCalendar.is_active == True,  # noqa: E712
        )
        .order_by(CentralAcademicCalendar.version_number.desc())
        .limit(1)
    )
    return db.scalars(stmt).first()


def list_central_calendar_versions(db: Session, institution: str = "mit_manipal") -> list[CentralAcademicCalendar]:
    """List all revisions of the academic calendar for an institution."""
    stmt = (
        select(CentralAcademicCalendar)
        .where(CentralAcademicCalendar.institution == institution)
        .order_by(CentralAcademicCalendar.version_number.desc())
    )
    return list(db.scalars(stmt).all())


def publish_central_calendar(
    db: Session,
    name: str,
    start_date,
    end_date,
    events: list[dict],
    institution: str = "mit_manipal",
    is_active: bool = True,
) -> CentralAcademicCalendar:
    """Publish a new revision of the central academic calendar."""
    # Find current highest version
    latest = get_active_central_calendar(db, institution)
    next_version = (latest.version_number + 1) if latest else 1

    if is_active and latest:
        # Deactivate previous active calendars if new one is active
        deactivate_stmt = select(CentralAcademicCalendar).where(
            CentralAcademicCalendar.institution == institution,
            CentralAcademicCalendar.is_active == True,  # noqa: E712
        )
        for old in db.scalars(deactivate_stmt).all():
            old.is_active = False

    now = datetime.now(timezone.utc)
    calendar_id = new_id()
    calendar = CentralAcademicCalendar(
        id=calendar_id,
        institution=institution,
        name=name,
        start_date=start_date,
        end_date=end_date,
        version_number=next_version,
        is_active=is_active,
        published_at=now,
        created_at=now,
        updated_at=now,
    )
    db.add(calendar)

    for event_data in events:
        event = CentralCalendarEvent(
            id=event_data.get("id") or new_id(),
            calendar_id=calendar_id,
            title=event_data["title"],
            event_type=event_data["event_type"],
            start_date=event_data["start_date"],
            end_date=event_data["end_date"],
            start_time=event_data.get("start_time"),
            end_time=event_data.get("end_time"),
            description=event_data.get("description"),
            student_impact=event_data.get("student_impact"),
            session_cutoff_time=event_data.get("session_cutoff_time"),
            timetable_override=event_data.get("timetable_override"),
            notes=event_data.get("notes"),
            source=event_data.get("source"),
            is_tentative=event_data.get("is_tentative", False),
            created_at=now,
        )
        db.add(event)

    db.commit()
    db.refresh(calendar)
    return calendar


def verify_admin_authorization(auth_header: Optional[str] = None, token_header: Optional[str] = None) -> bool:
    """Check administrative authorization via token or secret using constant-time comparison."""
    admin_token = os.getenv("HOMEBOUND_ADMIN_TOKEN", "")
    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    valid_tokens = [t for t in (admin_token, service_role_key) if t]

    if not valid_tokens:
        # In development/test mode without explicit admin token, permit a standard fallback token
        if os.getenv("HOMEBOUND_ENV", "development").lower() in ("development", "test"):
            valid_tokens.append("dev-admin-secret")
        else:
            return False

    def _matches_any(candidate: str) -> bool:
        return any(secrets.compare_digest(candidate, valid) for valid in valid_tokens)

    if token_header and _matches_any(token_header.strip()):
        return True

    if auth_header and auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if _matches_any(token):
            return True

    return False


def verify_single_active_calendar(db: Session, institution: str = "mit_manipal") -> CentralAcademicCalendar:
    """Verify and return the single active calendar for an institution, raising an error if zero or multiple active."""
    stmt = (
        select(CentralAcademicCalendar)
        .where(
            CentralAcademicCalendar.institution == institution,
            CentralAcademicCalendar.is_active == True,  # noqa: E712
        )
    )
    active_calendars = list(db.scalars(stmt).all())
    if len(active_calendars) == 0:
        raise ValueError(f"No active academic calendar found for {institution}.")
    if len(active_calendars) > 1:
        raise ValueError(f"Multiple ({len(active_calendars)}) active academic calendars found for {institution}.")
    return active_calendars[0]


def seed_mit_manipal_calendar(db: Session) -> CentralAcademicCalendar:
    """Seed or update the official verified MIT Manipal 2026-27 academic calendar idempotently."""
    from datetime import date
    from app.services.mit_manipal_calendar_data import MIT_MANIPAL_2026_2027_EVENTS

    calendar_id = "mit-manipal-2026-2027"
    now = datetime.now(timezone.utc)

    # Deactivate any other calendars for mit_manipal to prevent duplicate active calendars
    deactivate_stmt = select(CentralAcademicCalendar).where(
        CentralAcademicCalendar.institution == "mit_manipal",
        CentralAcademicCalendar.id != calendar_id,
        CentralAcademicCalendar.is_active == True,  # noqa: E712
    )
    for old in db.scalars(deactivate_stmt).all():
        old.is_active = False

    calendar = db.get(CentralAcademicCalendar, calendar_id)
    if calendar:
        calendar.is_active = True
        calendar.name = "MIT Manipal Academic Calendar 2026–2027"
        calendar.start_date = date(2026, 7, 18)
        calendar.end_date = date(2027, 6, 26)
        calendar.updated_at = now

        existing_events_by_id = {ev.id: ev for ev in calendar.events}
        for item in MIT_MANIPAL_2026_2027_EVENTS:
            ev = existing_events_by_id.get(item["id"])
            if ev:
                ev.title = item["title"]
                ev.event_type = item["event_type"]
                ev.start_date = item["start_date"]
                ev.end_date = item["end_date"]
                ev.start_time = item.get("start_time")
                ev.end_time = item.get("end_time")
                ev.description = item.get("description")
                ev.student_impact = item.get("student_impact")
                ev.session_cutoff_time = item.get("session_cutoff_time")
                ev.timetable_override = item.get("timetable_override")
                ev.notes = item.get("notes")
                ev.source = item.get("source")
                ev.is_tentative = item.get("is_tentative", False)
            else:
                new_ev = CentralCalendarEvent(
                    id=item["id"],
                    calendar_id=calendar_id,
                    title=item["title"],
                    event_type=item["event_type"],
                    start_date=item["start_date"],
                    end_date=item["end_date"],
                    start_time=item.get("start_time"),
                    end_time=item.get("end_time"),
                    description=item.get("description"),
                    student_impact=item.get("student_impact"),
                    session_cutoff_time=item.get("session_cutoff_time"),
                    timetable_override=item.get("timetable_override"),
                    notes=item.get("notes"),
                    source=item.get("source"),
                    is_tentative=item.get("is_tentative", False),
                    created_at=now,
                )
                db.add(new_ev)
        db.commit()
        db.refresh(calendar)
        return calendar

    calendar = CentralAcademicCalendar(
        id=calendar_id,
        institution="mit_manipal",
        name="MIT Manipal Academic Calendar 2026–2027",
        start_date=date(2026, 7, 18),
        end_date=date(2027, 6, 26),
        version_number=1,
        is_active=True,
        published_at=now,
        created_at=now,
        updated_at=now,
    )
    db.add(calendar)

    for item in MIT_MANIPAL_2026_2027_EVENTS:
        db.add(
            CentralCalendarEvent(
                id=item["id"],
                calendar_id=calendar_id,
                title=item["title"],
                event_type=item["event_type"],
                start_date=item["start_date"],
                end_date=item["end_date"],
                start_time=item.get("start_time"),
                end_time=item.get("end_time"),
                description=item.get("description"),
                student_impact=item.get("student_impact"),
                session_cutoff_time=item.get("session_cutoff_time"),
                timetable_override=item.get("timetable_override"),
                notes=item.get("notes"),
                source=item.get("source"),
                is_tentative=item.get("is_tentative", False),
                created_at=now,
            )
        )
    db.commit()
    db.refresh(calendar)
    return calendar
