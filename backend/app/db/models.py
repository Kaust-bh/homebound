from __future__ import annotations

from datetime import date, datetime, time, timezone
from uuid import uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Time,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def new_id() -> str:
    return str(uuid4())


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    semesters: Mapped[list[Semester]] = relationship(back_populates="user", passive_deletes=True)
    documents: Mapped[list[UploadedDocument]] = relationship(back_populates="user", passive_deletes=True)


class Semester(Base):
    __tablename__ = "semesters"
    __table_args__ = (
        CheckConstraint("end_date >= start_date", name="ck_semester_dates"),
        CheckConstraint("academic_data_revision >= 1", name="ck_semester_data_revision"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    calendar_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    academic_data_revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default=text("1"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    user: Mapped[User] = relationship(back_populates="semesters")
    timetable: Mapped[Timetable | None] = relationship(back_populates="semester", cascade="all, delete-orphan", passive_deletes=True, uselist=False)
    events: Mapped[list[AcademicEvent]] = relationship(back_populates="semester", cascade="all, delete-orphan", passive_deletes=True)
    overrides: Mapped[list[ScheduleOverride]] = relationship(back_populates="semester", cascade="all, delete-orphan", passive_deletes=True)
    documents: Mapped[list[UploadedDocument]] = relationship(back_populates="semester", passive_deletes=True)


class Timetable(Base):
    __tablename__ = "timetables"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    semester_id: Mapped[str] = mapped_column(ForeignKey("semesters.id", ondelete="CASCADE"), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    semester: Mapped[Semester] = relationship(back_populates="timetable")
    versions: Mapped[list[TimetableVersion]] = relationship(back_populates="timetable", cascade="all, delete-orphan", passive_deletes=True)


class TimetableVersion(Base):
    __tablename__ = "timetable_versions"
    __table_args__ = (
        UniqueConstraint("timetable_id", "version_number", name="uq_timetable_version_number"),
        Index("uq_timetable_current_version", "timetable_id", unique=True, sqlite_where=text("is_current = 1"), postgresql_where=text("is_current = true")),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    timetable_id: Mapped[str] = mapped_column(ForeignKey("timetables.id", ondelete="CASCADE"), index=True, nullable=False)
    extraction_record_id: Mapped[str | None] = mapped_column(ForeignKey("extraction_records.id", ondelete="SET NULL"), index=True)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    is_current: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    timetable: Mapped[Timetable] = relationship(back_populates="versions")
    sessions: Mapped[list[AcademicSession]] = relationship(back_populates="timetable_version", cascade="all, delete-orphan", passive_deletes=True)
    extraction_record: Mapped[ExtractionRecord | None] = relationship(back_populates="timetable_version")


class AcademicSession(Base):
    __tablename__ = "academic_sessions"
    __table_args__ = (
        CheckConstraint("end_time > start_time", name="ck_academic_session_time"),
        CheckConstraint("(day IS NOT NULL AND session_date IS NULL) OR (day IS NULL AND session_date IS NOT NULL)", name="ck_academic_session_schedule_mode"),
        Index("ix_academic_session_day_time", "day", "start_time"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    timetable_version_id: Mapped[str] = mapped_column(ForeignKey("timetable_versions.id", ondelete="CASCADE"), index=True, nullable=False)
    source_session_id: Mapped[str] = mapped_column(String(100), nullable=False)
    subject: Mapped[str] = mapped_column(String(240), nullable=False)
    subject_code: Mapped[str | None] = mapped_column(String(80))
    session_type: Mapped[str] = mapped_column(String(32), nullable=False)
    day: Mapped[str | None] = mapped_column(String(12))
    session_date: Mapped[date | None] = mapped_column(Date)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    room: Mapped[str | None] = mapped_column(String(160))
    faculty: Mapped[str | None] = mapped_column(String(160))
    batch: Mapped[str | None] = mapped_column(String(80))
    week_offset: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    timetable_version: Mapped[TimetableVersion] = relationship(back_populates="sessions")
    weeks: Mapped[list[SessionWeek]] = relationship(back_populates="session", cascade="all, delete-orphan", passive_deletes=True)
    overrides: Mapped[list[ScheduleOverride]] = relationship(back_populates="session", foreign_keys="ScheduleOverride.session_id")


class SessionWeek(Base):
    __tablename__ = "session_weeks"
    __table_args__ = (UniqueConstraint("academic_session_id", "week_index", name="uq_session_week"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    academic_session_id: Mapped[str] = mapped_column(ForeignKey("academic_sessions.id", ondelete="CASCADE"), nullable=False)
    week_index: Mapped[int] = mapped_column(Integer, nullable=False)

    session: Mapped[AcademicSession] = relationship(back_populates="weeks")


class AcademicEvent(Base):
    __tablename__ = "academic_events"
    __table_args__ = (
        CheckConstraint("end_date >= start_date", name="ck_academic_event_dates"),
        CheckConstraint("(start_time IS NULL AND end_time IS NULL) OR (start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)", name="ck_academic_event_times"),
        Index("ix_academic_event_dates", "semester_id", "start_date", "end_date"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    semester_id: Mapped[str] = mapped_column(ForeignKey("semesters.id", ondelete="CASCADE"), index=True, nullable=False)
    source_extraction_id: Mapped[str | None] = mapped_column(ForeignKey("extraction_records.id", ondelete="SET NULL"), index=True)
    source_event_id: Mapped[str | None] = mapped_column(String(100))
    session_id: Mapped[str | None] = mapped_column(ForeignKey("academic_sessions.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time | None] = mapped_column(Time)
    end_time: Mapped[time | None] = mapped_column(Time)
    description: Mapped[str | None] = mapped_column(String(2000))
    student_impact: Mapped[str | None] = mapped_column(String(64))
    session_cutoff_time: Mapped[time | None] = mapped_column(Time)
    timetable_override: Mapped[str | None] = mapped_column(String(32))
    notes: Mapped[str | None] = mapped_column(String(2000))
    source: Mapped[str | None] = mapped_column(String(500))
    is_tentative: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    semester: Mapped[Semester] = relationship(back_populates="events")
    source_extraction: Mapped[ExtractionRecord | None] = relationship(back_populates="academic_events")


class ScheduleOverride(Base):
    __tablename__ = "schedule_overrides"
    __table_args__ = (
        CheckConstraint(
            "(action = 'cancel' AND session_id IS NOT NULL AND replacement_session_id IS NULL) OR "
            "(action = 'add' AND session_id IS NULL AND replacement_session_id IS NOT NULL) OR "
            "(action = 'replace' AND session_id IS NOT NULL AND replacement_session_id IS NOT NULL)",
            name="ck_schedule_override_action",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    semester_id: Mapped[str] = mapped_column(ForeignKey("semesters.id", ondelete="CASCADE"), index=True, nullable=False)
    timetable_version_id: Mapped[str] = mapped_column(ForeignKey("timetable_versions.id", ondelete="CASCADE"), nullable=False)
    override_date: Mapped[date] = mapped_column(Date, nullable=False)
    action: Mapped[str] = mapped_column(String(16), nullable=False)
    session_id: Mapped[str | None] = mapped_column(ForeignKey("academic_sessions.id", ondelete="CASCADE"))
    replacement_session_id: Mapped[str | None] = mapped_column(ForeignKey("academic_sessions.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    semester: Mapped[Semester] = relationship(back_populates="overrides")
    session: Mapped[AcademicSession | None] = relationship(back_populates="overrides", foreign_keys=[session_id])


class UploadedDocument(Base):
    __tablename__ = "uploaded_documents"
    __table_args__ = (CheckConstraint("size_bytes >= 0", name="ck_uploaded_document_size"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    semester_id: Mapped[str] = mapped_column(ForeignKey("semesters.id", ondelete="CASCADE"), index=True, nullable=False)
    document_kind: Mapped[str] = mapped_column(String(20), nullable=False)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(160), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(512), unique=True, nullable=False)
    is_current: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    user: Mapped[User] = relationship(back_populates="documents")
    semester: Mapped[Semester] = relationship(back_populates="documents")
    extraction: Mapped[ExtractionRecord | None] = relationship(back_populates="document", cascade="all, delete-orphan", passive_deletes=True, uselist=False)


class ExtractionRecord(Base):
    __tablename__ = "extraction_records"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    document_id: Mapped[str] = mapped_column(ForeignKey("uploaded_documents.id", ondelete="CASCADE"), unique=True, nullable=False)
    extraction_kind: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="needs_review", nullable=False, index=True)
    draft_data: Mapped[dict] = mapped_column(JSON, nullable=False)
    warning_data: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    document: Mapped[UploadedDocument] = relationship(back_populates="extraction")
    timetable_version: Mapped[TimetableVersion | None] = relationship(back_populates="extraction_record", uselist=False)
    academic_events: Mapped[list[AcademicEvent]] = relationship(back_populates="source_extraction")


class OptimizationRun(Base):
    __tablename__ = "optimization_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    semester_id: Mapped[str] = mapped_column(ForeignKey("semesters.id", ondelete="CASCADE"), index=True, nullable=False)
    timetable_version_id: Mapped[str] = mapped_column(ForeignKey("timetable_versions.id", ondelete="CASCADE"), index=True, nullable=False)
    calendar_extraction_id: Mapped[str | None] = mapped_column(ForeignKey("extraction_records.id", ondelete="SET NULL"), index=True)
    optimizer_version: Mapped[str] = mapped_column(String(32), nullable=False, default="1")
    academic_data_revision: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    input_snapshot: Mapped[dict] = mapped_column(JSON, nullable=False)
    windows_evaluated: Mapped[int] = mapped_column(Integer, nullable=False)
    windows_rejected: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)

    preferences: Mapped[TripPreferencesRecord] = relationship(back_populates="run", cascade="all, delete-orphan", uselist=False)
    recommendations: Mapped[list[RecommendationRecord]] = relationship(back_populates="run", cascade="all, delete-orphan", order_by="RecommendationRecord.rank")


class TripPreferencesRecord(Base):
    __tablename__ = "trip_preferences"
    __table_args__ = (
        CheckConstraint("duration_days >= 2 AND duration_days <= 21", name="ck_trip_preferences_duration"),
        CheckConstraint("latest_return >= earliest_departure", name="ck_trip_preferences_dates"),
        CheckConstraint("max_results >= 1 AND max_results <= 5", name="ck_trip_preferences_max_results"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    optimization_run_id: Mapped[str] = mapped_column(ForeignKey("optimization_runs.id", ondelete="CASCADE"), unique=True, nullable=False)
    duration_days: Mapped[int] = mapped_column(Integer, nullable=False)
    earliest_departure: Mapped[date] = mapped_column(Date, nullable=False)
    latest_return: Mapped[date] = mapped_column(Date, nullable=False)
    excluded_dates: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    block_on_exams: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    max_results: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    weights: Mapped[dict] = mapped_column(JSON, nullable=False)

    run: Mapped[OptimizationRun] = relationship(back_populates="preferences")


class RecommendationRecord(Base):
    __tablename__ = "recommendations"
    __table_args__ = (
        UniqueConstraint("optimization_run_id", "rank", name="uq_recommendation_run_rank"),
        CheckConstraint("rank >= 1 AND rank <= 5", name="ck_recommendation_rank"),
        CheckConstraint("duration_days >= 2 AND duration_days <= 21", name="ck_recommendation_duration"),
        Index("ix_recommendation_departure", "departure_date"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    optimization_run_id: Mapped[str] = mapped_column(ForeignKey("optimization_runs.id", ondelete="CASCADE"), index=True, nullable=False)
    rank: Mapped[int] = mapped_column(Integer, nullable=False)
    departure_date: Mapped[date] = mapped_column(Date, nullable=False)
    return_date: Mapped[date] = mapped_column(Date, nullable=False)
    duration_days: Mapped[int] = mapped_column(Integer, nullable=False)
    missed_lectures: Mapped[int] = mapped_column(Integer, nullable=False)
    missed_tutorials: Mapped[int] = mapped_column(Integer, nullable=False)
    missed_practicals: Mapped[int] = mapped_column(Integer, nullable=False)
    missed_assessments: Mapped[int] = mapped_column(Integer, nullable=False)
    weighted_penalty: Mapped[float] = mapped_column(nullable=False)
    hard_constraint_conflicts: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    eligible: Mapped[bool] = mapped_column(Boolean, nullable=False)
    explanation: Mapped[str] = mapped_column(String(2000), nullable=False)
    is_saved: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    run: Mapped[OptimizationRun] = relationship(back_populates="recommendations")
    missed_sessions: Mapped[list[MissedSessionDetail]] = relationship(
        back_populates="recommendation",
        cascade="all, delete-orphan",
        order_by=lambda: [MissedSessionDetail.session_date, MissedSessionDetail.start_time, MissedSessionDetail.session_key],
    )


class MissedSessionDetail(Base):
    __tablename__ = "missed_session_details"
    __table_args__ = (
        CheckConstraint("end_time > start_time", name="ck_missed_session_time"),
        Index("ix_missed_session_recommendation_date", "recommendation_id", "session_date"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    recommendation_id: Mapped[str] = mapped_column(ForeignKey("recommendations.id", ondelete="CASCADE"), index=True, nullable=False)
    session_key: Mapped[str] = mapped_column(String(120), nullable=False)
    subject: Mapped[str] = mapped_column(String(240), nullable=False)
    subject_code: Mapped[str | None] = mapped_column(String(80))
    session_type: Mapped[str] = mapped_column(String(32), nullable=False)
    session_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    weight: Mapped[float] = mapped_column(nullable=False)

    recommendation: Mapped[RecommendationRecord] = relationship(back_populates="missed_sessions")


class CentralAcademicCalendar(Base):
    __tablename__ = "central_academic_calendars"
    __table_args__ = (
        CheckConstraint("end_date >= start_date", name="ck_central_calendar_dates"),
        CheckConstraint("version_number >= 1", name="ck_central_calendar_version"),
        Index("ix_central_calendar_institution_active", "institution", "is_active"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    institution: Mapped[str] = mapped_column(String(80), nullable=False, default="mit_manipal")
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default=text("1"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    published_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    events: Mapped[list[CentralCalendarEvent]] = relationship(
        back_populates="calendar",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="CentralCalendarEvent.start_date",
    )


class CentralCalendarEvent(Base):
    __tablename__ = "central_calendar_events"
    __table_args__ = (
        CheckConstraint("end_date >= start_date", name="ck_central_event_dates"),
        CheckConstraint(
            "(start_time IS NULL AND end_time IS NULL) OR (start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)",
            name="ck_central_event_times",
        ),
        Index("ix_central_event_dates", "calendar_id", "start_date", "end_date"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    calendar_id: Mapped[str] = mapped_column(ForeignKey("central_academic_calendars.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time | None] = mapped_column(Time)
    end_time: Mapped[time | None] = mapped_column(Time)
    description: Mapped[str | None] = mapped_column(String(2000))
    student_impact: Mapped[str | None] = mapped_column(String(64))
    session_cutoff_time: Mapped[time | None] = mapped_column(Time)
    timetable_override: Mapped[str | None] = mapped_column(String(32))
    notes: Mapped[str | None] = mapped_column(String(2000))
    source: Mapped[str | None] = mapped_column(String(500))
    is_tentative: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    calendar: Mapped[CentralAcademicCalendar] = relationship(back_populates="events")
