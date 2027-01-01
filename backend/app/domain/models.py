from __future__ import annotations

from datetime import date as Date, time
from enum import Enum
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class SessionType(str, Enum):
    LECTURE = "lecture"
    TUTORIAL = "tutorial"
    PRACTICAL = "practical"
    QUIZ = "quiz"
    ASSIGNMENT = "assignment"
    EXAMINATION = "examination"


class EventType(str, Enum):
    HOLIDAY = "holiday"
    QUIZ = "quiz"
    ASSIGNMENT = "assignment"
    EXAMINATION = "examination"
    TIMETABLE_OVERRIDE = "timetable_override"
    EXAM_PERIOD = "exam_period"
    FESTIVAL = "festival"
    INSTRUCTIONAL_MILESTONE = "instructional_milestone"
    ACADEMIC_DEADLINE = "academic_deadline"
    ACADEMIC_MILESTONE = "academic_milestone"
    OTHER = "other"


class StudentImpact(str, Enum):
    NO_CLASSES_ALL_DAY = "no_classes_all_day"
    SPECIAL_TIMETABLE = "special_timetable"
    CANCEL_AFTER_CUTOFF = "cancel_after_cutoff"
    NORMAL_TIMETABLE = "normal_timetable"
    EXAM_CONSTRAINT = "exam_constraint"
    TENTATIVE_EXAM_CONSTRAINT = "tentative_exam_constraint"
    INFORMATIONAL = "informational"


class Weekday(str, Enum):
    MONDAY = "monday"
    TUESDAY = "tuesday"
    WEDNESDAY = "wednesday"
    THURSDAY = "thursday"
    FRIDAY = "friday"
    SATURDAY = "saturday"
    SUNDAY = "sunday"

    @property
    def index(self) -> int:
        return list(Weekday).index(self)


class AcademicSession(BaseModel):
    """A weekly recurring or date-specific class/assessment occurrence template."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    subject: str = Field(min_length=1)
    subject_code: Optional[str] = None
    session_type: SessionType
    start_time: time
    end_time: time
    day: Optional[Weekday] = None
    date: Optional[Date] = None
    room: Optional[str] = None
    faculty: Optional[str] = None
    batch: Optional[str] = None
    parent_section: Optional[str] = None
    subgroup: Optional[str] = None
    lab_batch: Optional[Literal["1", "2", "both", "unknown"]] = None
    original_subgroup: Optional[str] = None
    weeks: Optional[list[int]] = None
    week_offset: Optional[Literal[0, 1]] = None
    institution_id: Optional[str] = "mit_manipal"
    raw_slot: Optional[str] = None
    course_type: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_batch_and_subgroup(cls, data: object) -> object:
        if not isinstance(data, dict):
            return data

        # Normalize and populate lab_batch, original_subgroup, parent_section if needed
        subgroup = data.get("subgroup")
        batch = data.get("batch")
        lab_batch = data.get("lab_batch")
        original_subgroup = data.get("original_subgroup")
        parent_section = data.get("parent_section")
        session_type = data.get("session_type")
        institution_id = data.get("institution_id") or "mit_manipal"

        # Normalize explicit lab_batch if string
        if isinstance(lab_batch, str):
            norm_lb = lab_batch.strip().lower()
            if norm_lb in ("1", "batch 1", "batch-1", "b1", "g1", "group 1", "group-1", "batch i", "batch-i", "1st batch", "i"):
                data["lab_batch"] = "1"
            elif norm_lb in ("2", "batch 2", "batch-2", "b2", "g2", "group 2", "group-2", "batch ii", "batch-ii", "2nd batch", "ii"):
                data["lab_batch"] = "2"
            elif norm_lb in ("both", "all", "all batches", "shared", "whole class", "whole section"):
                data["lab_batch"] = "both"
            elif norm_lb in ("unknown", "unspecified", "tbd"):
                data["lab_batch"] = "unknown"
            else:
                import re
                lb_m = re.search(
                    r"\b(?:[a-z]?1\s*(?:&|\+|and|/)\s*[a-z]?2)\b|\b(?:batch|group|sub-?group)\s*[:#-]?\s*(1|2|ii|i)\b|\b([a-z])([12])\b",
                    norm_lb,
                    re.IGNORECASE,
                )
                if lb_m:
                    if lb_m.group(1):
                        tok = lb_m.group(1).lower()
                        data["lab_batch"] = "2" if tok in ("2", "ii") else "1"
                    elif lb_m.group(3):
                        data["lab_batch"] = lb_m.group(3)
                    else:
                        data["lab_batch"] = "both"

        # Derive from subgroup or batch if lab_batch not explicitly set
        effective_sg = original_subgroup or subgroup or batch
        if effective_sg and isinstance(effective_sg, str) and not data.get("lab_batch"):
            sg_clean = effective_sg.strip()
            # For VIT institutions, theory slots (A1, B1, etc.) should not be interpreted as lab batches or sections
            if institution_id in ("vit_vellore", "vit_chennai"):
                if not data.get("lab_batch"):
                    # If it's a lecture, it applies to all students in that registered slot
                    if session_type == SessionType.LECTURE or session_type == "lecture":
                        data["lab_batch"] = "both"
            else:
                # MIT Manipal patterns: H1, H2, A1, A2, B1, B2, G1, G2, Batch 1, Group 2, Batch I/II
                import re
                if re.search(r"\b(?:both|all(?:\s+batches)?|whole\s+(?:class|section)|[a-z]?1\s*(?:&|\+|and|/)\s*[a-z]?2)\b", sg_clean, re.IGNORECASE):
                    data["lab_batch"] = "both"
                else:
                    m = re.search(
                        r"\b(?:lab\s*)?(?:batch|group|sub-?group)\s*[:#-]?\s*(1|2|ii|i)\b|\b([A-Z])?([12])\b",
                        sg_clean,
                        re.IGNORECASE,
                    )
                    if m:
                        if m.group(1):
                            tok = m.group(1).lower()
                            data["lab_batch"] = "2" if tok in ("2", "ii") else "1"
                        else:
                            data["lab_batch"] = m.group(3)
                        if not data.get("original_subgroup"):
                            data["original_subgroup"] = sg_clean
                        letter = m.group(2)
                        if letter and letter.upper() not in ("B", "G") and not parent_section:
                            data["parent_section"] = f"Section {letter.upper()}"

        # Auto-set original_subgroup if subgroup is provided
        if subgroup and not data.get("original_subgroup"):
            data["original_subgroup"] = subgroup
        # Auto-set subgroup if not provided but original_subgroup exists
        if not subgroup and data.get("original_subgroup"):
            data["subgroup"] = data.get("original_subgroup")

        # For non-practicals, default to "both" if lab_batch is unset
        st_val = str(session_type).lower() if session_type else ""
        if "practical" not in st_val and not data.get("lab_batch"):
            data["lab_batch"] = "both"

        return data

    @model_validator(mode="after")
    def validate_schedule(self) -> AcademicSession:
        if self.start_time >= self.end_time:
            raise ValueError("end_time must be later than start_time")
        if (self.day is None) == (self.date is None):
            raise ValueError("provide exactly one of day (recurring) or date (date-specific)")
        if self.weeks is not None and any(week < 0 for week in self.weeks):
            raise ValueError("weeks must contain non-negative semester week indexes")
        if self.weeks is not None and self.day is None:
            raise ValueError("weeks only applies to recurring sessions")
        if self.week_offset is not None and self.day is None:
            raise ValueError("week_offset only applies to recurring sessions")
        return self


class AcademicEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    event_type: EventType
    session_id: Optional[str] = None
    start_date: Date
    end_date: Date
    start_time: Optional[time] = None
    end_time: Optional[time] = None
    description: Optional[str] = None
    student_impact: Optional[StudentImpact] = None
    session_cutoff_time: Optional[time] = None
    timetable_override: Optional[Weekday] = None
    notes: Optional[str] = None
    source: Optional[str] = None

    @property
    def is_tentative(self) -> bool:
        return self.student_impact == StudentImpact.TENTATIVE_EXAM_CONSTRAINT

    @model_validator(mode="after")
    def validate_event(self) -> AcademicEvent:
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        if (self.start_time is None) != (self.end_time is None):
            raise ValueError("start_time and end_time must be provided together")
        if self.start_time is not None and self.start_time >= self.end_time:
            raise ValueError("end_time must be later than start_time")
        return self


class Semester(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    start_date: Date
    end_date: Date
    sessions: list[AcademicSession] = Field(default_factory=list)
    events: list[AcademicEvent] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_bounds(self) -> Semester:
        if self.end_date < self.start_date:
            raise ValueError("semester end_date must be on or after start_date")
        session_ids = [session.id for session in self.sessions]
        event_ids = [event.id for event in self.events]
        if len(session_ids) != len(set(session_ids)):
            raise ValueError("session ids must be unique within a semester")
        if len(event_ids) != len(set(event_ids)):
            raise ValueError("event ids must be unique within a semester")
        return self


class OverrideAction(str, Enum):
    CANCEL = "cancel"
    ADD = "add"
    REPLACE = "replace"


class ScheduleOverride(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: Date
    action: OverrideAction
    session_id: Optional[str] = None
    replacement: Optional[AcademicSession] = None

    @model_validator(mode="after")
    def validate_override(self) -> ScheduleOverride:
        if self.action == OverrideAction.ADD:
            if self.session_id is not None or self.replacement is None:
                raise ValueError("add override requires replacement and no session_id")
        elif self.action == OverrideAction.CANCEL:
            if not self.session_id or self.replacement is not None:
                raise ValueError("cancel override requires session_id and no replacement")
        elif not self.session_id or self.replacement is None:
            raise ValueError("replace override requires session_id and replacement")
        if self.replacement and self.replacement.date != self.date:
            raise ValueError("replacement session date must match override date")
        return self


class TripPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    duration_days: int = Field(ge=2, le=21)
    earliest_departure: Date
    latest_return: Date
    excluded_dates: list[Date] = Field(default_factory=list)
    block_on_exams: bool = True
    max_results: int = Field(default=5, ge=1, le=5)
    student_subgroup: Optional[str] = None
    student_section: Optional[str] = None
    student_lab_batch: Optional[Literal["1", "2"]] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_student_preferences(cls, data: object) -> object:
        if not isinstance(data, dict):
            return data

        student_subgroup = data.get("student_subgroup")
        student_lab_batch = data.get("student_lab_batch")
        student_section = data.get("student_section")

        # Normalize student_lab_batch
        if isinstance(student_lab_batch, str):
            lb_str = student_lab_batch.strip().lower()
            if lb_str in ("1", "batch 1", "b1"):
                data["student_lab_batch"] = "1"
            elif lb_str in ("2", "batch 2", "b2"):
                data["student_lab_batch"] = "2"
            else:
                data["student_lab_batch"] = None

        # Derive lab batch from student_subgroup if present (e.g. "H1", "A2", "Batch 1")
        if student_subgroup and isinstance(student_subgroup, str) and not data.get("student_lab_batch"):
            sg = student_subgroup.strip()
            import re
            m = re.search(r"\b[A-Z]?([12])\b|\bbatch\s*[:#-]?\s*([12])\b", sg, re.IGNORECASE)
            if m:
                digit = m.group(1) or m.group(2)
                data["student_lab_batch"] = digit

        return data

    @model_validator(mode="after")
    def validate_window(self) -> TripPreferences:
        if self.latest_return < self.earliest_departure:
            raise ValueError("latest_return must be on or after earliest_departure")
        return self


DEFAULT_SESSION_WEIGHTS: dict[SessionType, float] = {
    SessionType.LECTURE: 1.0,
    SessionType.TUTORIAL: 1.0,
    SessionType.PRACTICAL: 4.0,
    SessionType.QUIZ: 15.0,
    SessionType.ASSIGNMENT: 15.0,
    SessionType.EXAMINATION: 15.0,
}


class MissedSession(BaseModel):
    date: Date
    session_id: str
    subject: str
    subject_code: Optional[str] = None
    session_type: SessionType
    start_time: time
    end_time: time
    weight: float = Field(ge=0)


class Recommendation(BaseModel):
    departure_date: Date
    return_date: Date
    duration_days: int = Field(ge=1)
    missed_sessions: list[MissedSession]
    missed_lectures: int = Field(ge=0)
    missed_tutorials: int = Field(ge=0)
    missed_practicals: int = Field(ge=0)
    missed_assessments: int = Field(ge=0)
    weighted_penalty: float = Field(ge=0)
    hard_constraint_conflicts: list[str] = Field(default_factory=list)
    eligible: bool
    explanation: str


class OptimizationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    semester: Semester
    preferences: TripPreferences
    overrides: list[ScheduleOverride] = Field(default_factory=list)
    weights: dict[SessionType, float] = Field(default_factory=lambda: dict(DEFAULT_SESSION_WEIGHTS))

    @field_validator("weights", mode="before")
    @classmethod
    def merge_default_weights(cls, value: object) -> object:
        defaults: dict[SessionType, float] = dict(DEFAULT_SESSION_WEIGHTS)
        if value is None:
            return defaults
        if not isinstance(value, dict):
            return value
        defaults.update(value)
        return defaults

    @model_validator(mode="after")
    def validate_weights(self) -> OptimizationRequest:
        if any(value < 0 for value in self.weights.values()):
            raise ValueError("weights must be non-negative")
        return self


class OptimizationResponse(BaseModel):
    recommendations: list[Recommendation]
    windows_evaluated: int = Field(ge=0)
    windows_rejected: int = Field(ge=0)
