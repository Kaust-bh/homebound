from __future__ import annotations

from io import BytesIO
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.auth import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.services.extraction.files import MAX_UPLOAD_BYTES, DocumentError
from app.services.extraction.persistence import (
    get_extraction,
    patch_extraction,
    upload_and_extract,
    verify_extraction,
)
from app.services.extraction.schemas import (
    ExtractionCorrection,
    ExtractionKind,
    ExtractionRecord,
)
from app.services.semester_service import ServiceError, owned_document
from app.storage import PrivateStorage, get_private_storage


router = APIRouter(prefix="/api", tags=["document extraction"])


@router.post("/upload/timetable", response_model=ExtractionRecord, status_code=201)
async def upload_timetable(
    file: UploadFile = File(...),
    semester_id: str = Form(...),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: PrivateStorage = Depends(get_private_storage),
) -> ExtractionRecord:
    return await _upload(file, semester_id, ExtractionKind.TIMETABLE, user, db, storage)


@router.post("/upload/calendar", response_model=ExtractionRecord, status_code=201)
async def upload_calendar(
    file: UploadFile = File(...),
    semester_id: str = Form(...),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: PrivateStorage = Depends(get_private_storage),
) -> ExtractionRecord:
    return await _upload(file, semester_id, ExtractionKind.CALENDAR, user, db, storage)


@router.get("/extraction/{extraction_id}", response_model=ExtractionRecord)
def get_extraction_route(
    extraction_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExtractionRecord:
    return _service_call(get_extraction, db, user.id, extraction_id)


@router.patch("/extraction/{extraction_id}", response_model=ExtractionRecord)
def update_extraction(
    extraction_id: str,
    correction: ExtractionCorrection,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExtractionRecord:
    sessions = correction.sessions if "sessions" in correction.model_fields_set else None
    events = correction.events if "events" in correction.model_fields_set else None
    return _service_call(patch_extraction, db, user.id, extraction_id, sessions, events)


@router.post("/extraction/{extraction_id}/verify", response_model=ExtractionRecord)
def verify_extraction_route(
    extraction_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExtractionRecord:
    return _service_call(verify_extraction, db, user.id, extraction_id)


@router.get("/documents/{document_id}/download")
def download_document(
    document_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: PrivateStorage = Depends(get_private_storage),
) -> StreamingResponse:
    document = _service_call(owned_document, db, user.id, document_id)
    try:
        content = storage.get(document.storage_key)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Stored document not found.") from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Private document retrieval failed.") from exc
    filename = quote(document.file_name)
    return StreamingResponse(
        BytesIO(content),
        media_type=document.content_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}", "Cache-Control": "private, no-store"},
    )


async def _upload(
    file: UploadFile,
    semester_id: str,
    kind: ExtractionKind,
    user: AuthenticatedUser,
    db: Session,
    storage: PrivateStorage,
) -> ExtractionRecord:
    file_name = file.filename or ""
    if not file_name:
        raise HTTPException(status_code=400, detail="A file name is required.")
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    await file.close()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="The uploaded document exceeds the 10 MB limit.")
    try:
        return await run_upload(db, user, semester_id, file_name, file.content_type, content, kind, storage)
    except DocumentError as exc:
        status_code = 415 if "Unsupported file type" in str(exc) else 400
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="The document could not be stored securely.") from exc


async def run_upload(db, user, semester_id, file_name, content_type, content, kind, storage):
    from starlette.concurrency import run_in_threadpool
    return await run_in_threadpool(
        upload_and_extract, db, user, semester_id, file_name, content_type, content, kind, storage
    )


def _service_call(function, *args):
    try:
        return function(*args)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
