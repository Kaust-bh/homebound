from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.schemas import (
    OptimizationRunDetail,
    OptimizationRunSummary,
    OptimizeSavedSemesterRequest,
    SaveRecommendationRequest,
    SavedRecommendation,
)
from app.auth import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.services.optimization_service import (
    list_optimization_runs,
    optimization_run_detail,
    optimize_saved_semester,
    set_recommendation_saved,
)
from app.services.semester_service import ServiceError


router = APIRouter(prefix="/api", tags=["authenticated optimization"])


@router.post("/semesters/{semester_id}/optimize", response_model=OptimizationRunDetail, status_code=201)
def optimize_semester_route(
    semester_id: str,
    payload: OptimizeSavedSemesterRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OptimizationRunDetail:
    return _call(optimize_saved_semester, db, user, semester_id, payload)


@router.get("/semesters/{semester_id}/optimization-runs", response_model=list[OptimizationRunSummary])
def list_runs_route(
    semester_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OptimizationRunSummary]:
    return _call(list_optimization_runs, db, user.id, semester_id)


@router.get("/optimization-runs/{run_id}", response_model=OptimizationRunDetail)
def get_run_route(
    run_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OptimizationRunDetail:
    return _call(optimization_run_detail, db, user.id, run_id)


@router.patch("/recommendations/{recommendation_id}", response_model=SavedRecommendation)
def save_recommendation_route(
    recommendation_id: str,
    payload: SaveRecommendationRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SavedRecommendation:
    return _call(set_recommendation_saved, db, user.id, recommendation_id, payload.is_saved)


def _call(function, *args):
    try:
        return function(*args)
    except ServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
