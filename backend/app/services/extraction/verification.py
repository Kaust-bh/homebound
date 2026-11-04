from __future__ import annotations

from datetime import date, time

from pydantic import ValidationError

from app.domain.models import AcademicEvent, AcademicSession
from app.services.extraction.schemas import EventDraft, SessionDraft


class DraftValidationError(ValueError):
    pass


def verify_session_draft(draft: SessionDraft) -> AcademicSession:
    try:
        values = draft.model_dump(exclude={"source", "warnings", "confidence", "notes"}, exclude_none=True)
        if draft.date:
            values["date"] = date.fromisoformat(draft.date)
        if draft.start_time:
            values["start_time"] = time.fromisoformat(draft.start_time)
        if draft.end_time:
            values["end_time"] = time.fromisoformat(draft.end_time)
        return AcademicSession.model_validate(values)
    except (ValidationError, ValueError) as exc:
        raise DraftValidationError(f"Session {draft.id} needs correction before verification: {exc}") from exc


def verify_event_draft(draft: EventDraft) -> AcademicEvent:
    try:
        values = draft.model_dump(exclude={"source", "warnings"}, exclude_none=True)
        if draft.start_date:
            values["start_date"] = date.fromisoformat(draft.start_date)
        if draft.end_date:
            values["end_date"] = date.fromisoformat(draft.end_date)
        if draft.start_time:
            values["start_time"] = time.fromisoformat(draft.start_time)
        if draft.end_time:
            values["end_time"] = time.fromisoformat(draft.end_time)
        return AcademicEvent.model_validate(values)
    except (ValidationError, ValueError) as exc:
        raise DraftValidationError(f"Event {draft.id} needs correction before verification: {exc}") from exc
