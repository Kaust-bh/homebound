from __future__ import annotations

import hashlib
import mimetypes
from datetime import datetime, timezone
from pathlib import PurePosixPath
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth import AuthenticatedUser
from app.db.models import (
    AcademicEvent as AcademicEventRow,
    AcademicSession as AcademicSessionRow,
    ExtractionRecord as ExtractionRow,
    ScheduleOverride,
    Semester,
    SessionWeek,
    Timetable,
    TimetableVersion,
    UploadedDocument,
)
from app.domain.models import AcademicEvent, AcademicSession, EventType, SessionType, Weekday
from app.services.extraction.files import DocumentError
from app.services.extraction.schemas import (
    EventDraft,
    ExtractionKind,
    ExtractionRecord,
    ExtractionStatus,
    ExtractionWarning,
    SessionDraft,
)
from app.services.extraction.service import extract_file
from app.services.extraction.verification import DraftValidationError, verify_event_draft, verify_session_draft
from app.services.semester_service import ServiceError
from app.storage import PrivateStorage


def upload_and_extract(
    db: Session,
    user: AuthenticatedUser,
    semester_id: str,
    file_name: str,
    content_type: str | None,
    content: bytes,
    kind: ExtractionKind,
    storage: PrivateStorage,
) -> ExtractionRecord:
    semester = _owned_semester(db, user.id, semester_id)
    safe_name = PurePosixPath(file_name.replace("\\", "/")).name
    extracted = extract_file(safe_name, content, kind)
    extension = PurePosixPath(safe_name).suffix.lower()
    normalized_type = content_type or mimetypes.guess_type(safe_name)[0] or "application/octet-stream"
    storage_key = f"{user.id}/{semester.id}/{kind.value}/{uuid4()}{extension}"
    storage.put(storage_key, content, normalized_type)
    document = UploadedDocument(
        user_id=user.id,
        semester_id=semester.id,
        document_kind=kind.value,
        file_name=safe_name[:255],
        content_type=normalized_type[:160],
        size_bytes=len(content),
        sha256=hashlib.sha256(content).hexdigest(),
        storage_key=storage_key,
        is_current=False,
    )
    draft_data = {
        "sessions": [draft.model_dump(mode="json") for draft in extracted.sessions],
        "events": [draft.model_dump(mode="json") for draft in extracted.events],
    }
    row = ExtractionRow(
        id=extracted.id,
        document=document,
        extraction_kind=kind.value,
        status=ExtractionStatus.NEEDS_REVIEW.value,
        draft_data=draft_data,
        warning_data=[warning.model_dump(mode="json") for warning in extracted.warnings],
    )
    try:
        db.add(row)
        db.commit()
        db.refresh(row)
    except Exception:
        db.rollback()
        storage.delete(storage_key)
        raise
    return extraction_record_response(db, row)


def get_extraction(db: Session, user_id: str, extraction_id: str) -> ExtractionRecord:
    row = _owned_extraction(db, user_id, extraction_id)
    return extraction_record_response(db, row)


def patch_extraction(
    db: Session,
    user_id: str,
    extraction_id: str,
    sessions: list[SessionDraft] | None,
    events: list[EventDraft] | None,
) -> ExtractionRecord:
    row = _owned_extraction(db, user_id, extraction_id)
    if sessions is None and events is None:
        raise ServiceError(422, "Provide sessions and/or events to update.")
    data = dict(row.draft_data)
    if sessions is not None:
        if row.extraction_kind != ExtractionKind.TIMETABLE.value:
            raise ServiceError(422, "Calendar extractions do not accept session edits.")
        data["sessions"] = [draft.model_dump(mode="json") for draft in sessions]
    if events is not None:
        if row.extraction_kind != ExtractionKind.CALENDAR.value:
            raise ServiceError(422, "Timetable extractions do not accept event edits.")
        data["events"] = [draft.model_dump(mode="json") for draft in events]
    row.draft_data = data
    row.status = ExtractionStatus.NEEDS_REVIEW.value
    row.verified_at = None
    db.commit()
    db.refresh(row)
    return extraction_record_response(db, row)


def verify_extraction(db: Session, user_id: str, extraction_id: str) -> ExtractionRecord:
    row = _owned_extraction(db, user_id, extraction_id)
    if row.status == ExtractionStatus.VERIFIED.value:
        return extraction_record_response(db, row)
    semester = _owned_semester(db, user_id, row.document.semester_id)
    kind = ExtractionKind(row.extraction_kind)
    if kind == ExtractionKind.TIMETABLE:
        drafts = [SessionDraft.model_validate(item) for item in row.draft_data.get("sessions", [])]
        if not drafts:
            raise ServiceError(422, "Add at least one timetable session before verification.")
        try:
            sessions = [verify_session_draft(draft) for draft in drafts]
        except DraftValidationError as exc:
            raise ServiceError(422, str(exc)) from exc
        timetable = db.scalar(select(Timetable).where(Timetable.semester_id == semester.id))
        if timetable is None:
            timetable = Timetable(semester_id=semester.id)
            db.add(timetable)
            db.flush()
        versions = list(db.scalars(select(TimetableVersion).where(TimetableVersion.timetable_id == timetable.id)))
        for version in versions:
            version.is_current = False
        number = max((version.version_number for version in versions), default=0) + 1
        version = TimetableVersion(
            timetable_id=timetable.id,
            extraction_record_id=row.id,
            version_number=number,
            is_current=True,
            verified_at=datetime.now(timezone.utc),
        )
        db.add(version)
        db.flush()
        session_map: dict[str, str] = {}
        for draft, session in zip(drafts, sessions, strict=True):
            row_session = AcademicSessionRow(
                timetable_version_id=version.id,
                source_session_id=draft.id,
                subject=session.subject,
                subject_code=session.subject_code,
                session_type=session.session_type.value,
                day=session.day.value if session.day else None,
                session_date=session.date,
                start_time=session.start_time,
                end_time=session.end_time,
                room=session.room,
                faculty=session.faculty,
                batch=session.batch,
                week_offset=session.week_offset,
            )
            db.add(row_session)
            db.flush()
            session_map[draft.id] = row_session.id
            for week_index in session.weeks or []:
                db.add(SessionWeek(academic_session_id=row_session.id, week_index=week_index))
        _persist_overrides(db, semester, version, drafts, session_map)
        for academic_event in db.scalars(
            select(AcademicEventRow).where(
                AcademicEventRow.semester_id == semester.id,
                AcademicEventRow.session_id.is_not(None),
            )
        ):
            previous_session = db.get(AcademicSessionRow, academic_event.session_id)
            source_id = previous_session.source_session_id if previous_session else None
            academic_event.session_id = session_map.get(source_id or "")
        db.query(UploadedDocument).filter(
            UploadedDocument.semester_id == semester.id,
            UploadedDocument.document_kind == ExtractionKind.TIMETABLE.value,
        ).update({"is_current": False}, synchronize_session=False)
        row.status = ExtractionStatus.VERIFIED.value
        row.verified_at = datetime.now(timezone.utc)
        row.document.is_current = True
    else:
        drafts = [EventDraft.model_validate(item) for item in row.draft_data.get("events", [])]
        if not drafts:
            raise ServiceError(422, "Add at least one academic event before verification.")
        try:
            events = [verify_event_draft(draft) for draft in drafts]
        except DraftValidationError as exc:
            raise ServiceError(422, str(exc)) from exc
        _supersede_calendar(db, semester.id, row.id)
        current_version = db.scalar(
            select(TimetableVersion)
            .join(Timetable, TimetableVersion.timetable_id == Timetable.id)
            .where(Timetable.semester_id == semester.id, TimetableVersion.is_current.is_(True))
            .options(selectinload(TimetableVersion.sessions))
        )
        session_map = {item.source_session_id: item.id for item in current_version.sessions} if current_version else {}
        for draft, event in zip(drafts, events, strict=True):
            linked_session_id = session_map.get(event.session_id or "")
            if event.session_id and linked_session_id is None:
                raise ServiceError(422, f"Event {draft.id} refers to an unknown timetable session.")
            row_event = AcademicEventRow(
                semester_id=semester.id,
                source_extraction_id=row.id,
                source_event_id=draft.id,
                session_id=linked_session_id,
                title=event.title,
                event_type=event.event_type.value,
                start_date=event.start_date,
                end_date=event.end_date,
                start_time=event.start_time,
                end_time=event.end_time,
                description=event.description,
            )
            db.add(row_event)
        row.status = ExtractionStatus.VERIFIED.value
        row.verified_at = datetime.now(timezone.utc)
        row.document.is_current = True
        semester.calendar_verified_at = row.verified_at
    semester.academic_data_revision += 1
    try:
        db.commit()
        db.refresh(row)
    except Exception:
        db.rollback()
        raise
    return extraction_record_response(db, row)


def _persist_overrides(
    db: Session,
    semester: Semester,
    version: TimetableVersion,
    drafts: list[SessionDraft],
    session_map: dict[str, str],
) -> None:
    # Override records are version-scoped; this extraction schema does not fabricate overrides.
    del db, semester, version, drafts, session_map


def _supersede_calendar(db: Session, semester_id: str, current_extraction_id: str) -> None:
    previous_ids = list(db.scalars(
        select(AcademicEventRow.source_extraction_id)
        .where(AcademicEventRow.semester_id == semester_id, AcademicEventRow.source_extraction_id.is_not(None))
        .distinct()
    ))
    db.query(AcademicEventRow).filter(
        AcademicEventRow.semester_id == semester_id,
        AcademicEventRow.source_extraction_id.is_not(None),
    ).delete(synchronize_session=False)
    if previous_ids:
        db.query(ExtractionRow).filter(
            ExtractionRow.id.in_(previous_ids),
            ExtractionRow.id != current_extraction_id,
            ExtractionRow.extraction_kind == ExtractionKind.CALENDAR.value,
        ).update({"status": ExtractionStatus.SUPERSEDED.value}, synchronize_session=False)
    db.query(UploadedDocument).filter(
        UploadedDocument.semester_id == semester_id,
        UploadedDocument.document_kind == ExtractionKind.CALENDAR.value,
    ).update({"is_current": False}, synchronize_session=False)


def extraction_record_response(db: Session, row: ExtractionRow) -> ExtractionRecord:
    data = row.draft_data
    sessions = [SessionDraft.model_validate(item) for item in data.get("sessions", [])]
    events = [EventDraft.model_validate(item) for item in data.get("events", [])]
    warnings = [ExtractionWarning.model_validate(item) for item in row.warning_data]
    verified_sessions = None
    verified_events = None
    status = ExtractionStatus(row.status)
    if status == ExtractionStatus.VERIFIED and row.extraction_kind == ExtractionKind.TIMETABLE.value:
        version = db.scalar(
            select(TimetableVersion)
            .where(TimetableVersion.extraction_record_id == row.id)
            .order_by(TimetableVersion.version_number.desc())
            .options(selectinload(TimetableVersion.sessions).selectinload(AcademicSessionRow.weeks))
        )
        if version:
            verified_sessions = [_session_domain(item) for item in version.sessions]
    elif status == ExtractionStatus.VERIFIED and row.extraction_kind == ExtractionKind.CALENDAR.value:
        event_rows = list(db.scalars(select(AcademicEventRow).where(AcademicEventRow.source_extraction_id == row.id)))
        verified_events = [_event_domain(item) for item in event_rows]
    return ExtractionRecord(
        id=row.id,
        kind=ExtractionKind(row.extraction_kind),
        status=status,
        file_name=row.document.file_name,
        semester_id=row.document.semester_id,
        created_at=row.created_at,
        sessions=sessions,
        events=events,
        warnings=warnings,
        verified_sessions=verified_sessions,
        verified_events=verified_events,
    )


def _owned_semester(db: Session, user_id: str, semester_id: str) -> Semester:
    row = db.scalar(select(Semester).where(Semester.id == semester_id, Semester.user_id == user_id))
    if row is None:
        raise ServiceError(404, "Semester not found.")
    return row


def _owned_extraction(db: Session, user_id: str, extraction_id: str) -> ExtractionRow:
    row = db.scalar(
        select(ExtractionRow)
        .join(UploadedDocument, ExtractionRow.document_id == UploadedDocument.id)
        .where(ExtractionRow.id == extraction_id, UploadedDocument.user_id == user_id)
        .options(selectinload(ExtractionRow.document))
    )
    if row is None:
        raise ServiceError(404, "Extraction not found.")
    return row


def _session_domain(row: AcademicSessionRow) -> AcademicSession:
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
        weeks=[week.week_index for week in row.weeks] or None,
        week_offset=row.week_offset,
    )


def _event_domain(row: AcademicEventRow) -> AcademicEvent:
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
