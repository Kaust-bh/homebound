from __future__ import annotations

import os
import subprocess
import sys
import uuid

import pytest
from alembic import command
from alembic.config import Config
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timezone

from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.db.models import (
    AcademicSession,
    AcademicEvent,
    MissedSessionDetail,
    OptimizationRun,
    RecommendationRecord,
    Semester,
    Timetable,
    TimetableVersion,
    TripPreferencesRecord,
    User,
)
from app.db.session import make_engine
from app.api.schemas import OptimizeSavedSemesterRequest
from app.auth import AuthenticatedUser
from app.domain.models import TripPreferences
from app.services.optimization_service import optimization_run_detail, optimize_saved_semester
from app.services.semester_service import ServiceError, get_owned_semester


def test_postgresql_migration_ddl_compiles_offline() -> None:
    config_path = str(__import__("pathlib").Path(__file__).parents[1] / "alembic.ini")
    env = {**os.environ, "DATABASE_URL": "postgresql+psycopg://offline:offline@localhost/homebound"}
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "-c", config_path, "upgrade", "head", "--sql"],
        env=env,
        check=True,
        capture_output=True,
        text=True,
    )
    assert "CREATE TABLE optimization_runs" in result.stdout
    assert "CREATE TABLE missed_session_details" in result.stdout
    assert "WHERE is_current = true" in result.stdout
    assert "CREATE TABLE central_academic_calendars" in result.stdout
    assert "CREATE TABLE central_calendar_events" in result.stdout


def test_postgresql_migration_from_production_schema_ddl_compiles_offline() -> None:
    config_path = str(__import__("pathlib").Path(__file__).parents[1] / "alembic.ini")
    env = {**os.environ, "DATABASE_URL": "postgresql+psycopg://offline:offline@localhost/homebound"}
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "-c", config_path, "upgrade", "29cd400ddbd3:head", "--sql"],
        env=env,
        check=True,
        capture_output=True,
        text=True,
    )
    assert "CREATE TABLE central_academic_calendars" in result.stdout
    assert "CREATE TABLE central_calendar_events" in result.stdout
    # Corrective migration assertions
    assert "UPDATE central_calendar_events SET start_date = '2026-10-14'" in result.stdout
    assert "UPDATE central_calendar_events SET start_date = '2027-02-17'" in result.stdout
    assert "UPDATE central_calendar_events SET end_date = '2027-04-09'" in result.stdout
    assert "including Sunday September 27" in result.stdout
    assert "UPDATE central_academic_calendars SET is_active = true WHERE id = 'mit-manipal-2026-2027'" in result.stdout


def test_postgresql_downgrade_to_production_schema_ddl_compiles_offline() -> None:
    config_path = str(__import__("pathlib").Path(__file__).parents[1] / "alembic.ini")
    env = {**os.environ, "DATABASE_URL": "postgresql+psycopg://offline:offline@localhost/homebound"}
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "-c", config_path, "downgrade", "head:29cd400ddbd3", "--sql"],
        env=env,
        check=True,
        capture_output=True,
        text=True,
    )
    assert "DROP TABLE central_calendar_events" in result.stdout
    assert "DROP TABLE central_academic_calendars" in result.stdout
    assert "UPDATE alembic_version SET version_num='29cd400ddbd3'" in result.stdout


@pytest.mark.skipif(not os.getenv("TEST_POSTGRES_URL"), reason="Set TEST_POSTGRES_URL to run isolated PostgreSQL migration integration")
def test_postgresql_migrations_in_isolated_schema() -> None:
    admin_engine = make_engine(os.environ["TEST_POSTGRES_URL"])
    schema = f"homebound_test_{uuid.uuid4().hex[:12]}"
    config = Config(str(__import__("pathlib").Path(__file__).parents[1] / "alembic.ini"))
    try:
        with admin_engine.begin() as connection:
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')
        url = os.environ["TEST_POSTGRES_URL"]
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql+psycopg://", 1)
        elif url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"}, pool_pre_ping=True)
        with engine.connect() as connection:
            config.attributes["connection"] = connection
            command.upgrade(config, "head")
            table_names = set(inspect(connection).get_table_names())
            assert {"optimization_runs", "trip_preferences", "recommendations", "missed_session_details"} <= table_names
            command.downgrade(config, "base")
            assert set(inspect(connection).get_table_names()) <= {"alembic_version"}
            command.upgrade(config, "head")
        engine.dispose()
    finally:
        with admin_engine.begin() as connection:
            connection.exec_driver_sql(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE')
        admin_engine.dispose()


@pytest.mark.skipif(not os.getenv("TEST_POSTGRES_URL"), reason="Set TEST_POSTGRES_URL to run PostgreSQL CRUD and concurrency integration")
def test_postgresql_crud_transactions_foreign_keys_indexes_and_concurrent_writes() -> None:
    admin_engine = make_engine(os.environ["TEST_POSTGRES_URL"])
    schema = f"homebound_test_{uuid.uuid4().hex[:12]}"
    try:
        with admin_engine.begin() as connection:
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')
        url = os.environ["TEST_POSTGRES_URL"]
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql+psycopg://", 1)
        elif url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"}, pool_pre_ping=True)
        config = Config(str(__import__("pathlib").Path(__file__).parents[1] / "alembic.ini"))
        with engine.connect() as connection:
            config.attributes["connection"] = connection
            command.upgrade(config, "head")
        sessions = sessionmaker(bind=engine, expire_on_commit=False)
        with sessions() as db:
            user = User(id=str(uuid.uuid4()), email="synthetic-beta@example.test")
            semester = Semester(user=user, name="Synthetic PostgreSQL semester", start_date=date(2027, 1, 1), end_date=date(2027, 5, 31), calendar_verified_at=datetime.now(timezone.utc))
            semester.events.append(AcademicEvent(title="Synthetic break", event_type="holiday", start_date=date(2027, 1, 15), end_date=date(2027, 1, 15)))
            timetable = Timetable(semester=semester)
            version = TimetableVersion(timetable=timetable, version_number=1, is_current=True)
            version.sessions.append(AcademicSession(
                source_session_id="synthetic-session",
                subject="Synthetic class",
                session_type="lecture",
                day="monday",
                start_time=time(9),
                end_time=time(10),
            ))
            db.add(user)
            db.commit()
            semester_id, user_id, version_id = semester.id, user.id, version.id

            rolled_back = Semester(user_id=user_id, name="Rollback check", start_date=date(2027, 1, 1), end_date=date(2027, 1, 2))
            db.add(rolled_back)
            db.flush()
            rolled_back_id = rolled_back.id
            db.rollback()
            assert db.get(Semester, rolled_back_id) is None

            invalid = Semester(user_id="missing-user", name="Invalid FK", start_date=date(2027, 1, 1), end_date=date(2027, 1, 2))
            db.add(invalid)
            with pytest.raises(IntegrityError):
                db.flush()
            db.rollback()

        def insert_run(index: int) -> str:
            run_id = str(uuid.uuid4())
            with sessions() as db:
                run = OptimizationRun(
                    id=run_id,
                    user_id=user_id,
                    semester_id=semester_id,
                    timetable_version_id=version_id,
                    optimizer_version="1",
                    academic_data_revision=1,
                    input_snapshot={"synthetic_case": index},
                    windows_evaluated=2,
                    windows_rejected=0,
                    preferences=TripPreferencesRecord(
                        duration_days=2,
                        earliest_departure=date(2027, 1, 1),
                        latest_return=date(2027, 2, 1),
                        excluded_dates=[],
                        block_on_exams=True,
                        max_results=5,
                        weights={"lecture": 1.0},
                    ),
                )
                run.recommendations.append(RecommendationRecord(
                    rank=1,
                    departure_date=date(2027, 1, 4 + index),
                    return_date=date(2027, 1, 5 + index),
                    duration_days=2,
                    missed_lectures=1,
                    missed_tutorials=0,
                    missed_practicals=0,
                    missed_assessments=0,
                    weighted_penalty=1,
                    hard_constraint_conflicts=[],
                    eligible=True,
                    explanation="Synthetic PostgreSQL integration result.",
                    missed_sessions=[MissedSessionDetail(
                        session_key=f"session-{index}",
                        subject="Synthetic class",
                        session_type="lecture",
                        session_date=date(2027, 1, 4 + index),
                        start_time=time(9),
                        end_time=time(10),
                        weight=1,
                    )],
                ))
                db.add(run)
                db.commit()
            return run_id

        def submit_optimization(_index: int) -> str:
            with sessions() as db:
                result = optimize_saved_semester(
                    db,
                    AuthenticatedUser(id=user_id),
                    semester_id,
                    OptimizeSavedSemesterRequest(preferences=TripPreferences(
                        duration_days=2,
                        earliest_departure=date(2027, 1, 1),
                        latest_return=date(2027, 1, 31),
                    )),
                )
                return result.id

        with ThreadPoolExecutor(max_workers=2) as executor:
            optimized_run_ids = list(executor.map(submit_optimization, [0, 1]))
        with sessions() as db:
            assert len(set(optimized_run_ids)) == 2
            assert len(list(db.scalars(select(OptimizationRun).where(OptimizationRun.id.in_(optimized_run_ids))))) == 2
            with pytest.raises(ServiceError) as denied_run:
                optimization_run_detail(db, "different-user", optimized_run_ids[0])
            assert denied_run.value.status_code == 404
            with pytest.raises(ServiceError) as denied_semester:
                get_owned_semester(db, "different-user", semester_id)
            assert denied_semester.value.status_code == 404

        with ThreadPoolExecutor(max_workers=2) as executor:
            run_ids = list(executor.map(insert_run, [0, 1]))
        with sessions() as db:
            runs = list(db.scalars(select(OptimizationRun).where(OptimizationRun.id.in_(run_ids))))
            assert len(runs) == 2
            db.get(Semester, semester_id).name = "Updated synthetic semester"
            db.commit()
        engine.dispose()

        with engine.connect() as connection:
            assert connection.execute(text("SELECT name FROM semesters WHERE id = :id"), {"id": semester_id}).scalar_one() == "Updated synthetic semester"
            connection.exec_driver_sql("SET enable_seqscan = off")
            plan = connection.execute(text("EXPLAIN SELECT * FROM recommendations WHERE optimization_run_id = :run_id"), {"run_id": run_ids[0]}).scalars().all()
            assert any("ix_recommendations_optimization_run_id" in line for line in plan)
            indexes = {item["name"] for item in inspect(connection).get_indexes("missed_session_details")}
            assert "ix_missed_session_recommendation_date" in indexes
        engine.dispose()
    finally:
        with admin_engine.begin() as connection:
            connection.exec_driver_sql(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE')
        admin_engine.dispose()
