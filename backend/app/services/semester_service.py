from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.schemas import SemesterCreate, SemesterDetail, SemesterSummary, SemesterUpdate, UploadedDocumentSummary
from app.auth import AuthenticatedUser
from app.db.models import (
    AcademicEvent as AcademicEventRow,
    AcademicSession as AcademicSessionRow,
    ExtractionRecord,
    ScheduleOverride as ScheduleOverrideRow,
    Semester,
    Timetable,
    TimetableVersion,
    UploadedDocument,
    User,
)
from app.domain.models import AcademicEvent, AcademicSession, EventType, SessionType, Weekday
from app.storage import PrivateStorage


class ServiceError(Exception):
    def __init__(self, status_code: int, detail: str) -> None:
        self.status_code = status_code
        self.detail = detail
        super().__init__(detail)


def ensure_user(db: Session, user: AuthenticatedUser) -> User:
    row = db.get(User, user.id)
    if row is None:
        row = User(id=user.id, email=user.email)
        db.add(row)
        db.flush()
    elif row.email != user.email and user.email is not None:
        row.email = user.email
    return row


def create_semester(db: Session, user: AuthenticatedUser, data: SemesterCreate) -> Semester:
    try:
        ensure_user(db, user)
        row = Semester(
            user_id=user.id,
            name=data.name.strip(),
            start_date=data.start_date,
            end_date=data.end_date,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
        return row
    except Exception:
        db.rollback()
        raise


def list_semesters(db: Session, user_id: str) -> list[Semester]:
    return list(db.scalars(select(Semester).where(Semester.user_id == user_id).order_by(Semester.start_date.desc(), Semester.created_at.desc())))


def get_owned_semester(db: Session, user_id: str, semester_id: str) -> Semester:
    row = db.scalar(
        select(Semester)
        .where(Semester.id == semester_id, Semester.user_id == user_id)
        .options(selectinload(Semester.timetable).selectinload(Timetable.versions))
    )
    if row is None:
        raise ServiceError(404, "Semester not found.")
    return row


def update_semester(db: Session, user_id: str, semester_id: str, data: SemesterUpdate) -> Semester:
    row = get_owned_semester(db, user_id, semester_id)
    values = data.model_dump(exclude_unset=True)
    name = values.get("name", row.name)
    start_date = values.get("start_date", row.start_date)
    end_date = values.get("end_date", row.end_date)
    if end_date < start_date:
        raise ServiceError(422, "end_date must be on or after start_date")
    dates_changed = start_date != row.start_date or end_date != row.end_date
    row.name = name.strip() if name is not None else row.name
    row.start_date = start_date
    row.end_date = end_date
    if dates_changed:
        row.academic_data_revision += 1
    db.commit()
    db.refresh(row)
    return row


def delete_semester(db: Session, user_id: str, semester_id: str, storage: PrivateStorage) -> None:
    row = get_owned_semester(db, user_id, semester_id)
    documents = list(db.scalars(select(UploadedDocument).where(UploadedDocument.semester_id == semester_id)))
    try:
        storage_keys = [document.storage_key for document in documents]
        db.delete(row)
        db.commit()
        for storage_key in storage_keys:
            storage.delete(storage_key)
    except Exception:
        db.rollback()
        raise


def semester_summary(db: Session, row: Semester) -> SemesterSummary:
    current = _current_version(db, row.id)
    return SemesterSummary(
        id=row.id,
        name=row.name,
        start_date=row.start_date,
        end_date=row.end_date,
        timetable_version=current.version_number if current else None,
        calendar_verified_at=row.calendar_verified_at,
        academic_data_revision=row.academic_data_revision,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def semester_detail(db: Session, row: Semester) -> SemesterDetail:
    current = _current_version(db, row.id)
    replacement_ids = set(db.scalars(
        select(ScheduleOverrideRow.replacement_session_id).where(
            ScheduleOverrideRow.timetable_version_id == current.id,
            ScheduleOverrideRow.replacement_session_id.is_not(None),
        )
    )) if current else set()
    sessions = [_to_domain_session(item) for item in current.sessions if item.id not in replacement_ids] if current else []
    events = [
        _to_domain_event(item)
        for item in db.scalars(select(AcademicEventRow).where(AcademicEventRow.semester_id == row.id).order_by(AcademicEventRow.start_date, AcademicEventRow.title))
    ]
    documents = []
    for document in db.scalars(select(UploadedDocument).where(UploadedDocument.semester_id == row.id).order_by(UploadedDocument.created_at.desc())):
        extraction = db.scalar(select(ExtractionRecord).where(ExtractionRecord.document_id == document.id))
        documents.append(UploadedDocumentSummary(
            id=document.id,
            file_name=document.file_name,
            document_kind=document.document_kind,
            content_type=document.content_type,
            size_bytes=document.size_bytes,
            created_at=document.created_at,
            extraction_status=extraction.status if extraction else None,
        ))
    summary = semester_summary(db, row)
    return SemesterDetail(**summary.model_dump(), sessions=sessions, events=events, documents=documents)


def current_timetable_version(db: Session, semester_id: str) -> TimetableVersion | None:
    return _current_version(db, semester_id)


def owned_document(db: Session, user_id: str, document_id: str) -> UploadedDocument:
    row = db.scalar(select(UploadedDocument).where(UploadedDocument.id == document_id, UploadedDocument.user_id == user_id))
    if row is None:
        raise ServiceError(404, "Document not found.")
    return row


def _current_version(db: Session, semester_id: str) -> TimetableVersion | None:
    return db.scalar(
        select(TimetableVersion)
        .join(Timetable, TimetableVersion.timetable_id == Timetable.id)
        .where(Timetable.semester_id == semester_id, TimetableVersion.is_current.is_(True))
        .options(selectinload(TimetableVersion.sessions).selectinload(AcademicSessionRow.weeks))
    )


def _to_domain_session(row: AcademicSessionRow) -> AcademicSession:
    return AcademicSession(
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
        weeks=[item.week_index for item in row.weeks] if row.weeks else None,
        week_offset=row.week_offset,
    )


def _to_domain_event(row: AcademicEventRow) -> AcademicEvent:
    return AcademicEvent(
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
