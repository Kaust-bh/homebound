from __future__ import annotations

import io
from datetime import date
import pytest
from fastapi.testclient import TestClient

from app.db.base import Base
from app.db.models import CentralAcademicCalendar
from app.db.session import SessionLocal, get_db
from app.main import app
from app.services.calendar_service import get_active_central_calendar


@pytest.fixture
def client():
    return TestClient(app)


def test_get_current_central_calendar(client: TestClient) -> None:
    response = client.get("/api/academic-calendar/current")
    assert response.status_code == 200
    data = response.json()
    assert data["institution"] == "mit_manipal"
    assert "MIT Manipal" in data["name"]
    assert data["version_number"] >= 1
    assert data["is_active"] is True
    assert len(data["events"]) >= 5
    # Verify exam events exist
    exam_events = [
        e for e in data["events"]
        if e["event_type"] in ("examination", "exam_period") or e.get("student_impact") == "exam_constraint"
    ]
    assert len(exam_events) >= 2


def test_admin_publish_calendar_and_auth(client: TestClient) -> None:
    # Unauthorized attempt
    bad_res = client.post("/api/academic-calendar", json={
        "institution": "mit_manipal",
        "name": "MIT Manipal Future Term",
        "start_date": "2027-08-01",
        "end_date": "2027-12-15",
        "events": [],
    })
    assert bad_res.status_code == 403

    # Authorized with admin token
    auth_res = client.post(
        "/api/academic-calendar",
        headers={"X-Admin-Token": "dev-admin-secret"},
        json={
            "institution": "mit_manipal",
            "name": "MIT Manipal Updated 2027 Term",
            "start_date": "2027-01-04",
            "end_date": "2027-05-28",
            "is_active": True,
            "events": [
                {
                    "title": "Republic Day",
                    "event_type": "holiday",
                    "start_date": "2027-01-26",
                    "end_date": "2027-01-26",
                },
                {
                    "title": "Mid-Term Examinations",
                    "event_type": "examination",
                    "start_date": "2027-03-08",
                    "end_date": "2027-03-13",
                },
            ],
        },
    )
    assert auth_res.status_code == 201
    created = auth_res.json()
    assert created["name"] == "MIT Manipal Updated 2027 Term"
    assert created["version_number"] >= 2
    assert len(created["events"]) == 2

    # Check that current endpoint returns this newly active calendar
    current_res = client.get("/api/academic-calendar/current")
    assert current_res.status_code == 200
    assert current_res.json()["name"] == "MIT Manipal Updated 2027 Term"


def test_stateless_timetable_extraction(client: TestClient) -> None:
    csv_content = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Batch\n"
        "Operating Systems,CS201,Monday,09:00,10:00,Lecture,NLH-101,Dr. Kumar,\n"
        "Data Structures Lab,CS202,Wednesday,14:00,16:00,Practical,Lab 4,Prof. Rao,B1\n"
    )
    file_bytes = io.BytesIO(csv_content.encode("utf-8"))
    response = client.post(
        "/api/timetable/extract",
        files={"file": ("timetable.csv", file_bytes, "text/csv")},
    )
    assert response.status_code == 200
    data = response.json()
    assert "sessions" in data
    assert len(data["sessions"]) == 2
    s1 = data["sessions"][0]
    assert s1["subject"] == "Operating Systems"
    assert s1["session_type"] == "lecture"
    assert s1["day"] == "monday"
    s2 = data["sessions"][1]
    assert s2["subject"] == "Data Structures Lab"
    assert s2["session_type"] == "practical"
    assert s2["day"] == "wednesday"


def test_stateless_timetable_extraction_validation(client: TestClient) -> None:
    # Invalid extension
    bad_ext = client.post(
        "/api/timetable/extract",
        files={"file": ("malicious.exe", io.BytesIO(b"binary"), "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    # Empty file
    empty_res = client.post(
        "/api/timetable/extract",
        files={"file": ("empty.csv", io.BytesIO(b""), "text/csv")},
    )
    assert empty_res.status_code == 400


def test_anonymous_optimization_against_central_calendar(client: TestClient) -> None:
    # Set up valid sessions from timetable
    sessions = [
        {
            "id": "s-1",
            "subject": "Computer Architecture",
            "subject_code": "CS203",
            "session_type": "lecture",
            "day": "monday",
            "start_time": "09:00:00",
            "end_time": "10:00:00",
        },
        {
            "id": "s-2",
            "subject": "Algorithms Lab",
            "subject_code": "CS204",
            "session_type": "practical",
            "day": "friday",
            "start_time": "14:00:00",
            "end_time": "16:00:00",
        },
    ]

    opt_res = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": sessions,
            "preferences": {
                "duration_days": 4,
                "earliest_departure": "2027-01-22",
                "latest_return": "2027-02-05",
                "excluded_dates": [],
                "block_on_exams": True,
                "max_results": 5,
            },
            "overrides": [],
        },
    )
    assert opt_res.status_code == 200
    result = opt_res.json()
    assert result["calendar_id"]
    assert "MIT Manipal" in result["calendar_name"]
    assert len(result["recommendations"]) == 5

    # Each recommendation has required fields
    for rec in result["recommendations"]:
        assert "departure_date" in rec
        assert "return_date" in rec
        assert rec["duration_days"] == 4
        assert "missed_lectures" in rec
        assert "missed_practicals" in rec
        assert "weighted_penalty" in rec
        assert "explanation" in rec
        assert isinstance(rec["explanation"], str)
        assert len(rec["explanation"]) > 0


def test_anonymous_optimization_enforces_exam_constraints(client: TestClient) -> None:
    sessions = [
        {
            "id": "s-1",
            "subject": "Discrete Mathematics",
            "session_type": "lecture",
            "day": "monday",
            "start_time": "09:00:00",
            "end_time": "10:00:00",
        },
    ]

    # Try searching across the Mid-Term Exam week (2027-03-01 to 2027-03-06) with block_on_exams=True
    opt_res = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": sessions,
            "preferences": {
                "duration_days": 3,
                "earliest_departure": "2027-03-01",
                "latest_return": "2027-03-05",
                "block_on_exams": True,
            },
        },
    )
    assert opt_res.status_code == 200
    res = opt_res.json()
    # Windows falling within the exam dates must be rejected
    assert res["windows_rejected"] > 0
    assert len(res["recommendations"]) == 0


def test_missing_or_unpublished_calendar(client: TestClient) -> None:
    # Deactivate all active calendars in the test database
    session_gen = app.dependency_overrides[get_db]()
    session = next(session_gen)
    try:
        from sqlalchemy import update
        session.execute(update(CentralAcademicCalendar).values(is_active=False))
        session.commit()
    finally:
        session.close()

    # GET /api/academic-calendar/current must return 404
    cal_res = client.get("/api/academic-calendar/current")
    assert cal_res.status_code == 404
    assert "Planning is unavailable" in cal_res.json()["detail"]

    # POST /api/optimize/anonymous must return 404
    opt_res = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": [
                {
                    "id": "s-1",
                    "subject": "Math",
                    "session_type": "lecture",
                    "day": "monday",
                    "start_time": "09:00:00",
                    "end_time": "10:00:00",
                }
            ],
            "preferences": {
                "duration_days": 3,
                "earliest_departure": "2027-01-20",
                "latest_return": "2027-01-25",
            },
        },
    )
    assert opt_res.status_code == 404
    assert "Planning is unavailable" in opt_res.json()["detail"]


def test_admin_auth_constant_time_verification(monkeypatch) -> None:
    from app.services.calendar_service import verify_admin_authorization

    monkeypatch.setenv("HOMEBOUND_ENV", "production")
    monkeypatch.setenv("HOMEBOUND_ADMIN_TOKEN", "prod-secret-token-xyz")
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)

    # Valid token via header
    assert verify_admin_authorization(token_header="prod-secret-token-xyz") is True
    # Valid token via Bearer auth
    assert verify_admin_authorization(auth_header="Bearer prod-secret-token-xyz") is True
    # Invalid token
    assert verify_admin_authorization(token_header="wrong-token") is False
    # Missing tokens
    assert verify_admin_authorization() is False
