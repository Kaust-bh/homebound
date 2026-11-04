from __future__ import annotations

from datetime import date, time, timedelta
import os
from pathlib import Path
import sqlite3
import subprocess
import sys

import pytest

from app.domain.models import (
    AcademicEvent,
    AcademicSession,
    EventType,
    OptimizationRequest,
    Semester,
    SessionType,
    StudentImpact,
    TripPreferences,
    Weekday,
)
from app.domain.optimizer import optimize


def test_migration_upgrade_and_downgrade_odd_endsem_to_nov_28(tmp_path: Path) -> None:
    """Regression test for forward-only migration 851917965c56.

    Verifies:
    1. Upgrade from d8f31b2e5a7c changes 27 November to 28 November for mit-2026-27-018.
    2. 28 November is included in the examination constraint.
    3. 29 November is outside the examination period.
    4. Downgrade restores the previous date (27 November).
    5. Reapplying the migration works cleanly.
    """
    db_file = tmp_path / "migration_test.db"
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{db_file}"}
    alembic_config = str(Path(__file__).parents[1] / "alembic.ini")

    # Step 1: Upgrade to previous revision d8f31b2e5a7c
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", alembic_config, "upgrade", "d8f31b2e5a7c"],
        env=env,
        check=True,
        capture_output=True,
    )

    # Verify event mit-2026-27-018 has end_date = 2026-11-27 before the new migration
    conn = sqlite3.connect(str(db_file))
    cur = conn.cursor()
    cur.execute(
        "SELECT id, title, start_date, end_date, student_impact, notes FROM central_calendar_events WHERE id = 'mit-2026-27-018'"
    )
    row_before = cur.fetchone()
    assert row_before is not None, "Event mit-2026-27-018 not found"
    assert row_before[3] == "2026-11-27", f"Expected initial end_date 2026-11-27, got {row_before[3]}"
    conn.close()

    # Step 2: Upgrade to new head 851917965c56
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", alembic_config, "upgrade", "851917965c56"],
        env=env,
        check=True,
        capture_output=True,
    )

    # Verify event mit-2026-27-018 has end_date = 2026-11-28
    conn = sqlite3.connect(str(db_file))
    cur = conn.cursor()
    cur.execute(
        "SELECT id, title, start_date, end_date, student_impact, notes FROM central_calendar_events WHERE id = 'mit-2026-27-018'"
    )
    row_after = cur.fetchone()
    assert row_after is not None
    assert row_after[3] == "2026-11-28", f"Expected upgraded end_date 2026-11-28, got {row_after[3]}"
    assert "Nov 28" in row_after[5]

    # Read all events to build domain Semester model
    cur.execute("SELECT id, title, event_type, start_date, end_date, student_impact, timetable_override, notes FROM central_calendar_events")
    all_rows = cur.fetchall()
    conn.close()

    domain_events: list[AcademicEvent] = []
    for r in all_rows:
        domain_events.append(
            AcademicEvent(
                id=r[0],
                title=r[1],
                event_type=EventType(r[2]),
                start_date=date.fromisoformat(r[3]),
                end_date=date.fromisoformat(r[4]),
                student_impact=StudentImpact(r[5]) if r[5] else None,
                timetable_override=Weekday(r[6].lower()) if r[6] else None,
                notes=r[7],
            )
        )

    test_semester = Semester(
        id="sem-migrated-odd",
        name="Migrated Semester Odd",
        start_date=date(2026, 7, 13),
        end_date=date(2026, 12, 21),
        sessions=[
            AcademicSession(
                id="lec-daily",
                subject="Mathematics",
                session_type=SessionType.LECTURE,
                day=Weekday.MONDAY,
                start_time=time(9, 0),
                end_time=time(10, 0),
            )
        ],
        events=domain_events,
    )

    # Step 3: Verify 28 November is included in examination constraint
    prefs_nov_28 = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 11, 28),
        latest_return=date(2026, 11, 29),
        block_on_exams=True,
    )
    resp_nov_28 = optimize(OptimizationRequest(semester=test_semester, preferences=prefs_nov_28))
    # Must be blocked by exam constraint on 28 November
    assert len(resp_nov_28.recommendations) == 0
    assert resp_nov_28.windows_rejected == 1

    # When block_on_exams=False, 28 Nov is eligible but penalised with exam weight (15.0)
    prefs_nov_28_allow = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 11, 28),
        latest_return=date(2026, 11, 29),
        block_on_exams=False,
    )
    resp_nov_28_allow = optimize(OptimizationRequest(semester=test_semester, preferences=prefs_nov_28_allow))
    assert len(resp_nov_28_allow.recommendations) == 1
    assert resp_nov_28_allow.recommendations[0].missed_assessments == 1
    assert resp_nov_28_allow.recommendations[0].weighted_penalty == 15.0

    # Step 4: Verify 29 November is outside the examination period
    prefs_nov_29 = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 11, 29),
        latest_return=date(2026, 11, 30),
        block_on_exams=True,
    )
    resp_nov_29 = optimize(OptimizationRequest(semester=test_semester, preferences=prefs_nov_29))
    # 29 November must NOT be blocked
    assert len(resp_nov_29.recommendations) == 1
    assert resp_nov_29.recommendations[0].departure_date == date(2026, 11, 29)
    assert resp_nov_29.recommendations[0].eligible is True

    # Step 5: Downgrade restores the previous date (2026-11-27)
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", alembic_config, "downgrade", "d8f31b2e5a7c"],
        env=env,
        check=True,
        capture_output=True,
    )

    conn = sqlite3.connect(str(db_file))
    cur = conn.cursor()
    cur.execute(
        "SELECT end_date, notes FROM central_calendar_events WHERE id = 'mit-2026-27-018'"
    )
    row_downgrade = cur.fetchone()
    assert row_downgrade is not None
    assert row_downgrade[0] == "2026-11-27", f"Expected downgraded date 2026-11-27, got {row_downgrade[0]}"
    assert "Nov 27" in row_downgrade[1]
    conn.close()

    # Step 6: Reapplying the migration works cleanly
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", alembic_config, "upgrade", "head"],
        env=env,
        check=True,
        capture_output=True,
    )

    conn = sqlite3.connect(str(db_file))
    cur = conn.cursor()
    cur.execute(
        "SELECT end_date, notes FROM central_calendar_events WHERE id = 'mit-2026-27-018'"
    )
    row_reapply = cur.fetchone()
    assert row_reapply is not None
    assert row_reapply[0] == "2026-11-28", f"Expected reapplied date 2026-11-28, got {row_reapply[0]}"
    conn.close()
