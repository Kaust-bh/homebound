from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.schemas import AcademicEventCreate, ScheduleOverridesUpdate, SemesterCreate, SemesterDetail, SemesterSummary, SemesterUpdate
from app.auth import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.services.semester_service import (
    ServiceError,
    create_semester,
    delete_semester,
    get_owned_semester,
    list_semesters,
    semester_detail,
    semester_summary,
    update_semester,
)
from app.services.schedule_management import add_academic_event, list_schedule_overrides, replace_schedule_overrides
from app.domain.models import AcademicEvent, ScheduleOverride
from app.storage import PrivateStorage, get_private_storage


router = APIRouter(prefix="/api/semesters", tags=["semesters"])


@router.post("", response_model=SemesterDetail, status_code=status.HTTP_201_CREATED)
def create_semester_route(
    data: SemesterCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SemesterDetail:
    row = _call(create_semester, db, user, data)
    return semester_detail(db, row)


@router.get("", response_model=list[SemesterSummary])
def list_semesters_route(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SemesterSummary]:
    return [semester_summary(db, row) for row in list_semesters(db, user.id)]


@router.get("/{semester_id}", response_model=SemesterDetail)
def get_semester_route(
    semester_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SemesterDetail:
    row = _call(get_owned_semester, db, user.id, semester_id)
    return semester_detail(db, row)


@router.patch("/{semester_id}", response_model=SemesterDetail)
def update_semester_route(
    semester_id: str,
    data: SemesterUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SemesterDetail:
    row = _call(update_semester, db, user.id, semester_id, data)
    return semester_detail(db, row)


@router.delete("/{semester_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_semester_route(
    semester_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: PrivateStorage = Depends(get_private_storage),
) -> Response:
    _call(delete_semester, db, user.id, semester_id, storage)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{semester_id}/schedule-overrides", response_model=list[ScheduleOverride])
def get_schedule_overrides_route(
    semester_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ScheduleOverride]:
    return _call(list_schedule_overrides, db, user.id, semester_id)


@router.put("/{semester_id}/schedule-overrides", response_model=list[ScheduleOverride])
def replace_schedule_overrides_route(
    semester_id: str,
    payload: ScheduleOverridesUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ScheduleOverride]:
    return _call(replace_schedule_overrides, db, user.id, semester_id, payload.overrides)


@router.post("/{semester_id}/academic-events", response_model=AcademicEvent, status_code=status.HTTP_201_CREATED)
def add_academic_event_route(
    semester_id: str,
    payload: AcademicEventCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AcademicEvent:
    return _call(add_academic_event, db, user.id, semester_id, payload)


def _call(function, *args):
    try:
        return function(*args)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
