from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field

from app.domain.models import AcademicEvent, AcademicSession, EventType, SessionType, Weekday


class ExtractionKind(str, Enum):
    TIMETABLE = "timetable"
    CALENDAR = "calendar"


class ExtractionStatus(str, Enum):
    NEEDS_REVIEW = "needs_review"
    VERIFIED = "verified"
    SUPERSEDED = "superseded"


class SourceReference(BaseModel):
    page: Optional[int] = None
    sheet: Optional[str] = None
    row: Optional[int] = None
    raw_text: Optional[str] = None


class ExtractionWarning(BaseModel):
    code: str
    message: str
    source: Optional[SourceReference] = None


class SessionDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(default_factory=lambda: str(uuid4()))
    subject: Optional[str] = None
    subject_code: Optional[str] = None
    session_type: Optional[SessionType] = None
    day: Optional[Weekday] = None
    date: Optional[str] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    room: Optional[str] = None
    faculty: Optional[str] = None
    batch: Optional[str] = None
    parent_section: Optional[str] = None
    subgroup: Optional[str] = None
    lab_batch: Optional[str] = None
    original_subgroup: Optional[str] = None
    confidence: Optional[str] = "high"
    notes: Optional[str] = None
    source: Optional[SourceReference] = None
    institution_id: Optional[str] = "mit_manipal"
    raw_slot: Optional[str] = None
    course_type: Optional[str] = None
    warnings: list[str] = Field(default_factory=list)


class EventDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(default_factory=lambda: str(uuid4()))
    title: Optional[str] = None
    event_type: Optional[EventType] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    description: Optional[str] = None
    session_id: Optional[str] = None
    source: Optional[SourceReference] = None
    warnings: list[str] = Field(default_factory=list)


class ExtractionRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(default_factory=lambda: str(uuid4()))
    kind: ExtractionKind
    status: ExtractionStatus = ExtractionStatus.NEEDS_REVIEW
    file_name: str
    semester_id: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    sessions: list[SessionDraft] = Field(default_factory=list)
    events: list[EventDraft] = Field(default_factory=list)
    warnings: list[ExtractionWarning] = Field(default_factory=list)
    verified_sessions: Optional[list[AcademicSession]] = None
    verified_events: Optional[list[AcademicEvent]] = None


class ExtractionCorrection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sessions: Optional[list[SessionDraft]] = None
    events: Optional[list[EventDraft]] = None


class ExtractionVerification(BaseModel):
    extraction_id: str
    status: ExtractionStatus
    sessions: Optional[list[AcademicSession]] = None
    events: Optional[list[AcademicEvent]] = None
