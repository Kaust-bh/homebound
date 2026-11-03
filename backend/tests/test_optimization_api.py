from __future__ import annotations

import csv
import io

from fastapi.testclient import TestClient

from conftest import create_test_semester


def csv_bytes(rows: list[list[str]]) -> bytes:
    output = io.StringIO()
    csv.writer(output).writerows(rows)
    return output.getvalue().encode()


def upload_verified_timetable(client: TestClient, semester_id: str, subject: str = "Synthetic lecture") -> dict:
    uploaded = client.post("/api/upload/timetable", files={"file": ("synthetic.csv", csv_bytes([
        ["Subject", "Day", "Start", "End", "Type"],
        [subject, "Monday", "09:00", "10:00", "Lecture"],
        ["Synthetic lab", "Wednesday", "13:00", "15:00", "Practical"],
    ]), "text/csv")}, data={"semester_id": semester_id})
    assert uploaded.status_code == 201, uploaded.text
    response = client.post(f"/api/extraction/{uploaded.json()['id']}/verify")
    assert response.status_code == 200, response.text
    return response.json()


def upload_verified_calendar(client: TestClient, semester_id: str) -> dict:
    uploaded = client.post("/api/upload/calendar", files={"file": ("synthetic-calendar.csv", csv_bytes([
        ["Date", "Event", "Category"],
        ["2027-01-20", "Synthetic midterm", "Examination"],
        ["2027-02-01", "Synthetic holiday", "Holiday"],
    ]), "text/csv")}, data={"semester_id": semester_id})
    assert uploaded.status_code == 201, uploaded.text
    response = client.post(f"/api/extraction/{uploaded.json()['id']}/verify")
    assert response.status_code == 200, response.text
    return response.json()


def prefs(**overrides) -> dict:
    return {
        "duration_days": 2,
        "earliest_departure": "2027-01-04",
        "latest_return": "2027-02-28",
        "excluded_dates": [],
        "block_on_exams": True,
        **overrides,
    }


def test_authenticated_optimization_persists_results_and_user_scopes_access(client: TestClient) -> None:
    semester_id = create_test_semester(client)
    upload_verified_timetable(client, semester_id)
    upload_verified_calendar(client, semester_id)

    optimized = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs(latest_return="2027-01-05")})
    assert optimized.status_code == 201, optimized.text
    run = optimized.json()
    assert run["timetable_version_number"] == 1
    assert 1 <= len(run["recommendations"]) <= 5
    assert run["input_snapshot"]["semester"]["sessions"]
    assert all(not (item["departure_date"] <= "2027-01-20" <= item["return_date"]) for item in run["recommendations"])

    assert any(item["missed_sessions"] for item in run["recommendations"])
    first = next(item for item in run["recommendations"] if item["missed_sessions"])
    saved = client.patch(f"/api/recommendations/{first['id']}", json={"is_saved": True})
    assert saved.status_code == 200 and saved.json()["is_saved"] is True
    retrieved = client.get(f"/api/optimization-runs/{run['id']}")
    assert retrieved.status_code == 200
    assert any(item["missed_sessions"] for item in retrieved.json()["recommendations"])
    assert client.get(f"/api/semesters/{semester_id}/optimization-runs").json()[0]["saved_recommendation_count"] == 1
    assert client.get(f"/api/optimization-runs/{run['id']}", headers={"X-Test-User": "other-user"}).status_code == 404
    assert client.patch(f"/api/recommendations/{first['id']}", json={"is_saved": False}, headers={"X-Test-User": "other-user"}).status_code == 404


def test_saved_run_remains_bound_to_exact_timetable_version(client: TestClient) -> None:
    semester_id = create_test_semester(client)
    upload_verified_timetable(client, semester_id, "Synthetic first timetable")
    upload_verified_calendar(client, semester_id)
    first = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs()}).json()

    upload_verified_timetable(client, semester_id, "Synthetic revised timetable")
    second = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs()}).json()
    assert first["timetable_version_number"] == 1
    assert second["timetable_version_number"] == 2
    assert "Synthetic first timetable" in str(first["input_snapshot"])
    assert "Synthetic revised timetable" in str(second["input_snapshot"])
    assert client.get(f"/api/optimization-runs/{first['id']}").json()["timetable_version_id"] == first["timetable_version_id"]


def test_readiness_and_invalid_dates_return_actionable_errors(client: TestClient) -> None:
    semester_id = create_test_semester(client)
    missing_both = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs()})
    assert missing_both.status_code == 409
    assert "verify a timetable" in missing_both.json()["detail"]
    assert "verify an academic calendar" in missing_both.json()["detail"]

    upload_verified_timetable(client, semester_id)
    missing_calendar = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs()})
    assert missing_calendar.status_code == 409
    assert "academic calendar" in missing_calendar.json()["detail"]

    upload_verified_calendar(client, semester_id)
    outside = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs(earliest_departure="2026-12-30")})
    assert outside.status_code == 409
    assert "on or after" in outside.json()["detail"]
    invalid_order = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs(earliest_departure="2027-02-05", latest_return="2027-02-01")})
    assert invalid_order.status_code == 422
    excluded_outside = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs(excluded_dates=["2026-12-31"])})
    assert excluded_outside.status_code == 409
    assert "excluded date must fall within" in excluded_outside.json()["detail"].lower()


def test_optimization_rejects_other_users_semester_and_preserves_stateless_route(client: TestClient) -> None:
    semester_id = create_test_semester(client)
    denied = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs()}, headers={"X-Test-User": "other-user"})
    assert denied.status_code == 404
    old_api = client.post("/api/optimize", json={
        "semester": {
            "id": "synthetic", "name": "Synthetic term", "start_date": "2027-01-01", "end_date": "2027-01-31",
            "sessions": [], "events": [],
        },
        "preferences": prefs(),
    })
    assert old_api.status_code == 200


def test_hard_examination_constraint_excludes_overlapping_windows(client: TestClient) -> None:
    semester_id = create_test_semester(client)
    upload_verified_timetable(client, semester_id)
    upload_verified_calendar(client, semester_id)
    response = client.post(f"/api/semesters/{semester_id}/optimize", json={
        "preferences": prefs(earliest_departure="2027-01-19", latest_return="2027-01-21"),
    })
    assert response.status_code == 201
    body = response.json()
    assert body["recommendations"] == []
    assert body["windows_rejected"] == 2
    assert body["input_snapshot"]["preferences"]["block_on_exams"] is True


def test_saved_schedule_overrides_and_manual_events_feed_new_runs_and_mark_old_runs_stale(client: TestClient) -> None:
    semester_id = create_test_semester(client)
    upload_verified_timetable(client, semester_id)
    upload_verified_calendar(client, semester_id)
    initial = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs(latest_return="2027-01-05")}).json()
    saved_sessions = client.get(f"/api/semesters/{semester_id}").json()["sessions"]
    monday_lecture = next(item for item in saved_sessions if item["day"] == "monday")
    replacement = {
        "id": "synthetic-makeup-lecture",
        "subject": "Synthetic makeup lecture",
        "session_type": "lecture",
        "date": "2027-01-05",
        "start_time": "14:00",
        "end_time": "15:00",
        "room": "Room B",
    }
    overrides = [
        {"date": "2027-01-04", "action": "cancel", "session_id": monday_lecture["id"]},
        {"date": "2027-01-05", "action": "add", "replacement": replacement},
    ]
    updated = client.put(f"/api/semesters/{semester_id}/schedule-overrides", json={"overrides": overrides})
    assert updated.status_code == 200, updated.text
    assert [item["action"] for item in client.get(f"/api/semesters/{semester_id}/schedule-overrides").json()] == ["cancel", "add"]
    assert len(client.get(f"/api/semesters/{semester_id}").json()["sessions"]) == 2

    event = client.post(f"/api/semesters/{semester_id}/academic-events", json={
        "title": "Synthetic extra assessment", "event_type": "examination",
        "start_date": "2027-01-05", "end_date": "2027-01-05",
    })
    assert event.status_code == 201, event.text
    updated_run = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": prefs(latest_return="2027-01-05", block_on_exams=False)}).json()
    assert updated_run["academic_data_revision"] > initial["academic_data_revision"]
    assert updated_run["is_outdated"] is False
    assert any(item["subject"] == "Synthetic makeup lecture" for item in updated_run["recommendations"][0]["missed_sessions"])
    assert any(item["subject"] == "Synthetic extra assessment" for item in updated_run["recommendations"][0]["missed_sessions"])
    previous = client.get(f"/api/optimization-runs/{initial['id']}")
    assert previous.status_code == 200 and previous.json()["is_outdated"] is True
    assert previous.json()["input_snapshot"]["overrides"] == []


def test_schedule_override_validation_and_user_isolation(client: TestClient) -> None:
    semester_id = create_test_semester(client)
    no_timetable = client.put(f"/api/semesters/{semester_id}/schedule-overrides", json={"overrides": []})
    assert no_timetable.status_code == 409
    upload_verified_timetable(client, semester_id)
    session_id = client.get(f"/api/semesters/{semester_id}").json()["sessions"][0]["id"]
    invalid_date = client.put(f"/api/semesters/{semester_id}/schedule-overrides", json={"overrides": [{"date": "2026-12-31", "action": "cancel", "session_id": session_id}]})
    assert invalid_date.status_code == 422
    unauthorized = client.get(f"/api/semesters/{semester_id}/schedule-overrides", headers={"X-Test-User": "someone-else"})
    assert unauthorized.status_code == 404


def test_replacing_practical_session_preserves_selected_schedule_values(client: TestClient) -> None:
    semester_id = create_test_semester(client)
    upload_verified_timetable(client, semester_id)
    sessions = client.get(f"/api/semesters/{semester_id}").json()["sessions"]
    practical = next(item for item in sessions if item["subject"] == "Synthetic lab")

    response = client.put(f"/api/semesters/{semester_id}/schedule-overrides", json={"overrides": [{
        "date": "2027-01-06",
        "action": "replace",
        "session_id": practical["id"],
        "replacement": {
            "id": "synthetic-practical-replacement",
            "subject": practical["subject"],
            "session_type": practical["session_type"],
            "date": "2027-01-06",
            "start_time": practical["start_time"],
            "end_time": practical["end_time"],
            "room": "Synthetic Lab Room B",
            "subject_code": practical["subject_code"],
            "faculty": practical["faculty"],
            "batch": practical["batch"],
        },
    }]})

    assert response.status_code == 200, response.text
    replacement = response.json()[0]["replacement"]
    assert replacement["subject"] == "Synthetic lab"
    assert replacement["session_type"] == "practical"
    assert replacement["start_time"] == "13:00:00"
    assert replacement["end_time"] == "15:00:00"
    assert replacement["room"] == "Synthetic Lab Room B"
    assert "warnings" not in replacement
