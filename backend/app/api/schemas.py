from __future__ import annotations

from datetime import date, datetime, time
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.domain.models import (
    AcademicEvent,
    AcademicSession,
    EventType,
    MissedSession,
    Recommendation,
    ScheduleOverride,
    StudentImpact,
    TripPreferences,
    Weekday,
)


class SemesterCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    start_date: date
    end_date: date

    @model_validator(mode="after")
    def validate_dates(self) -> SemesterCreate:
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class SemesterUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    start_date: Optional[date] = None
    end_date: Optional[date] = None


class UploadedDocumentSummary(BaseModel):
    id: str
    file_name: str
    document_kind: str
    content_type: str
    size_bytes: int
    created_at: datetime
    extraction_status: Optional[str] = None


class SemesterSummary(BaseModel):
    id: str
    name: str
    start_date: date
    end_date: date
    timetable_version: Optional[int] = None
    calendar_verified_at: Optional[datetime] = None
    academic_data_revision: int = 1
    created_at: datetime
    updated_at: datetime


class SemesterDetail(SemesterSummary):
    sessions: list[AcademicSession] = Field(default_factory=list)
    events: list[AcademicEvent] = Field(default_factory=list)
    documents: list[UploadedDocumentSummary] = Field(default_factory=list)


class ScheduleOverridesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    overrides: list[ScheduleOverride]


class AcademicEventCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=240)
    event_type: EventType
    start_date: date
    end_date: date
    start_time: time | None = None
    end_time: time | None = None
    description: str | None = Field(default=None, max_length=2000)
    session_id: str | None = None
    student_impact: StudentImpact | None = None
    session_cutoff_time: time | None = None
    timetable_override: Weekday | None = None
    notes: str | None = None
    source: str | None = None
    is_tentative: bool = False

    @model_validator(mode="after")
    def validate_event(self) -> AcademicEventCreate:
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        if (self.start_time is None) != (self.end_time is None):
            raise ValueError("start_time and end_time must be provided together")
        if self.start_time is not None and self.start_time >= self.end_time:
            raise ValueError("end_time must be later than start_time")
        return self


class OptimizeSavedSemesterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preferences: TripPreferences


class SavedRecommendation(Recommendation):
    id: str
    rank: int
    is_saved: bool
    missed_sessions: list[MissedSession] = Field(default_factory=list)


class OptimizationRunSummary(BaseModel):
    id: str
    semester_id: str
    timetable_version_id: str
    timetable_version_number: int
    created_at: datetime
    preferences: TripPreferences
    recommendation_count: int
    saved_recommendation_count: int
    windows_evaluated: int
    windows_rejected: int
    academic_data_revision: int
    is_outdated: bool


class OptimizationRunDetail(OptimizationRunSummary):
    calendar_extraction_id: str | None = None
    optimizer_version: str
    input_snapshot: dict
    recommendations: list[SavedRecommendation] = Field(default_factory=list)


class SaveRecommendationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    is_saved: bool


class CentralCalendarEventResponse(BaseModel):
    id: str
    title: str
    event_type: str
    start_date: date
    end_date: date
    start_time: time | None = None
    end_time: time | None = None
    description: str | None = None
    student_impact: str | None = None
    session_cutoff_time: time | None = None
    timetable_override: str | None = None
    notes: str | None = None
    source: str | None = None
    is_tentative: bool = False


class CentralCalendarResponse(BaseModel):
    id: str
    institution: str
    name: str
    start_date: date
    end_date: date
    version_number: int
    is_active: bool
    published_at: datetime
    events: list[CentralCalendarEventResponse] = Field(default_factory=list)


class CentralCalendarCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    institution: str = "mit_manipal"
    name: str = Field(min_length=1, max_length=160)
    start_date: date
    end_date: date
    is_active: bool = True
    events: list[AcademicEventCreate] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_dates(self) -> CentralCalendarCreateRequest:
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class AnonymousOptimizationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    institution: Optional[str] = "mit_manipal"
    sessions: list[AcademicSession] = Field(min_length=1)
    preferences: TripPreferences
    overrides: list[ScheduleOverride] = Field(default_factory=list)


class DateEvaluationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    institution: Optional[str] = "mit_manipal"
    sessions: list[AcademicSession] = Field(min_length=1)
    departure_date: date
    return_date: date
    student_subgroup: Optional[str] = None
    student_section: Optional[str] = None
    student_lab_batch: Optional[Literal["1", "2"]] = None
    block_on_exams: bool = True
    overrides: list[ScheduleOverride] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_dates(self) -> DateEvaluationRequest:
        if self.return_date < self.departure_date:
            raise ValueError("return_date must be on or after departure_date")
        return self


class InstitutionCalendarStatusResponse(BaseModel):
    institution_id: str
    name: str
    campus: str
    calendar_status: str
    message: str
    is_verified: bool
    event_count: int = 0


class AnonymousOptimizationResponse(BaseModel):
    calendar_id: str
    calendar_name: str
    calendar_version: int
    start_date: date
    end_date: date
    windows_evaluated: int
    windows_rejected: int
    recommendations: list[Recommendation]


class ConstrainedTripRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    institution: Optional[str] = "mit_manipal"
    sessions: list[AcademicSession] = Field(default_factory=list)
    required_home_start: date
    required_home_end: date
    trip_duration_days: int = Field(ge=1, le=21)
    excluded_dates: list[date] = Field(default_factory=list)
    block_on_exams: bool = True
    max_results: int = Field(default=5, ge=1, le=5)
    student_subgroup: Optional[str] = None
    student_section: Optional[str] = None
    student_lab_batch: Optional[Literal["1", "2"]] = None
    overrides: list[ScheduleOverride] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def normalize_student_preferences(cls, data: object) -> object:
        if not isinstance(data, dict):
            return data

        student_subgroup = data.get("student_subgroup")
        student_lab_batch = data.get("student_lab_batch")

        if isinstance(student_lab_batch, str):
            lb_str = student_lab_batch.strip().lower()
            if lb_str in ("1", "batch 1", "b1"):
                data["student_lab_batch"] = "1"
            elif lb_str in ("2", "batch 2", "b2"):
                data["student_lab_batch"] = "2"
            else:
                data["student_lab_batch"] = None

        if student_subgroup and isinstance(student_subgroup, str) and not data.get("student_lab_batch"):
            import re
            m = re.search(r"\b[A-Z]?([12])\b|\bbatch\s*[:#-]?\s*([12])\b", student_subgroup.strip(), re.IGNORECASE)
            if m:
                data["student_lab_batch"] = m.group(1) or m.group(2)

        return data

    @model_validator(mode="after")
    def validate_constrained_dates(self) -> ConstrainedTripRequest:
        if self.required_home_end < self.required_home_start:
            raise ValueError("required_home_end must be on or after required_home_start")
        required_days = (self.required_home_end - self.required_home_start).days + 1
        if self.trip_duration_days < required_days:
            raise ValueError(
                f"trip_duration_days ({self.trip_duration_days}) must be at least the required home stay length ({required_days} days)"
            )
        return self


class ConstrainedTripResponse(AnonymousOptimizationResponse):
    required_home_start: date
    required_home_end: date
    trip_duration_days: int
    conflict_warnings: list[str] = Field(default_factory=list)
    guidance: Optional[str] = None
