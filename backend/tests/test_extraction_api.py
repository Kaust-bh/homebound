from __future__ import annotations

import csv
import io

from fastapi.testclient import TestClient

from app.main import app
from conftest import create_test_semester


client = TestClient(app)


def csv_bytes(rows: list[list[str]]) -> bytes:
    stream = io.StringIO()
    csv.writer(stream).writerows(rows)
    return stream.getvalue().encode()


def upload_timetable(rows: list[list[str]]) -> dict:
    semester_id = create_test_semester(client)
    response = client.post(
        "/api/upload/timetable",
        files={"file": ("schedule.csv", csv_bytes(rows), "text/csv")},
        data={"semester_id": semester_id},
    )
    assert response.status_code == 201
    return response.json()


def test_upload_correction_verification_and_optimizer_compatibility() -> None:
    extraction = upload_timetable([
        ["Subject", "Day", "Start Time", "End Time", "Type"],
        ["", "Monday", "09:00", "", ""],
    ])
    assert extraction["status"] == "needs_review"
    session_id = extraction["sessions"][0]["id"]

    blocked = client.post(f"/api/extraction/{extraction['id']}/verify")
    assert blocked.status_code == 422

    patched = client.patch(f"/api/extraction/{extraction['id']}", json={
        "sessions": [{
            "id": session_id,
            "subject": "Synthetic calculus",
            "subject_code": "MATH101",
            "session_type": "lecture",
            "day": "monday",
            "start_time": "09:00",
            "end_time": "10:00",
            "room": "Room 4",
            "warnings": [],
        }],
    })
    assert patched.status_code == 200
    assert patched.json()["status"] == "needs_review"
    verified = client.post(f"/api/extraction/{extraction['id']}/verify")
    assert verified.status_code == 200
    body = verified.json()
    assert body["status"] == "verified"
    assert body["sessions"][0]["subject"] == "Synthetic calculus"
    assert body["sessions"][0]["day"] == "monday"
    stored = client.get(f"/api/extraction/{extraction['id']}")
    assert stored.json()["status"] == "verified"

    optimizer = client.post("/api/optimize", json={
        "semester": {
            "id": "synthetic-from-extraction",
            "name": "Synthetic semester",
            "start_date": "2027-01-04",
            "end_date": "2027-01-10",
            "sessions": body["verified_sessions"],
            "events": [],
        },
        "preferences": {
            "duration_days": 2,
            "earliest_departure": "2027-01-04",
            "latest_return": "2027-01-10",
        },
    })
    assert optimizer.status_code == 200, optimizer.json()


def test_multi_word_subject_survives_upload_verification_persistence_and_recommendation_details(client: TestClient) -> None:
    # Keep the test data synthetic; the exact subject includes the word that
    # previously got mistaken for session-type metadata.
    semester_id = create_test_semester(client)
    uploaded = client.post(
        "/api/upload/timetable",
        files={"file": ("schedule.csv", csv_bytes([
            ["Subject", "Day", "Start", "End", "Type"],
            ["Synthetic lecture", "Monday", "09:00", "10:00", "Lecture"],
            ["Synthetic lab", "Wednesday", "13:00", "15:00", "Practical"],
        ]), "text/csv")},
        data={"semester_id": semester_id},
    )
    assert uploaded.status_code == 201, uploaded.text
    assert uploaded.json()["sessions"][0]["subject"] == "Synthetic lecture"

    verified = client.post(f"/api/extraction/{uploaded.json()['id']}/verify")
    assert verified.status_code == 200, verified.text
    assert verified.json()["sessions"][0]["subject"] == "Synthetic lecture"

    calendar = client.post(
        "/api/upload/calendar",
        files={"file": ("calendar.csv", csv_bytes([
            ["Date", "Event", "Category"],
            ["2027-01-15", "Synthetic break", "Holiday"],
        ]), "text/csv")},
        data={"semester_id": semester_id},
    )
    assert calendar.status_code == 201, calendar.text
    assert client.post(f"/api/extraction/{calendar.json()['id']}/verify").status_code == 200

    semester = client.get(f"/api/semesters/{semester_id}")
    assert semester.status_code == 200
    assert semester.json()["sessions"][0]["subject"] == "Synthetic lecture"

    run = client.post(f"/api/semesters/{semester_id}/optimize", json={"preferences": {
        "duration_days": 2,
        "earliest_departure": "2027-01-04",
        "latest_return": "2027-01-05",
        "excluded_dates": [],
        "block_on_exams": True,
    }})
    assert run.status_code == 201, run.text
    run_body = run.json()
    assert any(session["subject"] == "Synthetic lecture"
               for session in run_body["input_snapshot"]["semester"]["sessions"])
    assert any(missed["subject"] == "Synthetic lecture"
               for recommendation in run_body["recommendations"]
               for missed in recommendation["missed_sessions"])

    details = client.get(f"/api/optimization-runs/{run_body['id']}")
    assert details.status_code == 200
    assert any(missed["subject"] == "Synthetic lecture"
               for recommendation in details.json()["recommendations"]
               for missed in recommendation["missed_sessions"])


def test_calendar_upload_allows_correction_of_ambiguous_date() -> None:
    semester_id = create_test_semester(client)
    upload = client.post(
        "/api/upload/calendar",
        files={"file": ("calendar.csv", csv_bytes([
            ["Date", "Event", "Category"],
            ["03/04/2027", "Midterm examinations", "Examination"],
        ]), "text/csv")},
        data={"semester_id": semester_id},
    )
    assert upload.status_code == 201
    record = upload.json()
    assert record["events"][0]["start_date"] is None

    event = record["events"][0]
    corrected = {**event, "start_date": "2027-04-03", "end_date": "2027-04-05", "event_type": "examination", "warnings": []}
    response = client.patch(f"/api/extraction/{record['id']}", json={"events": [corrected]})
    assert response.status_code == 200
    verified = client.post(f"/api/extraction/{record['id']}/verify")
    assert verified.status_code == 200
    assert verified.json()["events"][0]["start_date"] == "2027-04-03"
    assert verified.json()["events"][0]["end_date"] == "2027-04-05"


def test_invalid_upload_and_missing_extraction_return_useful_statuses() -> None:
    semester_id = create_test_semester(client)
    invalid = client.post("/api/upload/timetable", files={"file": ("notes.docx", b"document", "application/octet-stream")}, data={"semester_id": semester_id})
    assert invalid.status_code == 415
    assert "PDF, XLSX, or CSV" in invalid.json()["detail"]
    missing = client.get("/api/extraction/not-a-real-id")
    assert missing.status_code == 404


def test_other_user_cannot_read_extraction_semester_or_private_document() -> None:
    semester_id = create_test_semester(client)
    extraction = client.post(
        "/api/upload/timetable",
        files={"file": ("schedule.csv", csv_bytes([["Subject", "Day", "Start", "End", "Type"], ["Synthetic class", "Monday", "09:00", "10:00", "Lecture"]]), "text/csv")},
        data={"semester_id": semester_id},
    )
    assert extraction.status_code == 201
    document_id = client.get(f"/api/semesters/{semester_id}").json()["documents"][0]["id"]
    other_user = {"X-Test-User": "other-user"}
    assert client.get(f"/api/semesters/{semester_id}", headers=other_user).status_code == 404
    assert client.get(f"/api/extraction/{extraction.json()['id']}", headers=other_user).status_code == 404
    assert client.get(f"/api/documents/{document_id}/download", headers=other_user).status_code == 404


def test_patch_after_verification_requires_reverification() -> None:
    record = upload_timetable([
        ["Subject", "Day", "Start", "End", "Type"],
        ["Sample course", "Tuesday", "10:00", "11:00", "Lecture"],
    ])
    assert client.post(f"/api/extraction/{record['id']}/verify").status_code == 200
    saved = client.get(f"/api/extraction/{record['id']}").json()
    draft = saved["sessions"][0]
    draft["subject"] = "Corrected sample course"
    patched = client.patch(f"/api/extraction/{record['id']}", json={"sessions": [draft]})
    assert patched.status_code == 200
    assert patched.json()["status"] == "needs_review"
    assert patched.json()["verified_sessions"] is None


def test_extraction_record_includes_semester_id_and_verifies_to_completion() -> None:
    semester_id = create_test_semester(client)
    res = client.post(
        "/api/upload/timetable",
        files={"file": ("schedule.csv", csv_bytes([["Subject", "Day", "Start", "End", "Type"], ["Physics II", "Wednesday", "11:00", "12:00", "Lecture"]]), "text/csv")},
        data={"semester_id": semester_id},
    )
    assert res.status_code == 201
    record = res.json()
    assert record["semester_id"] == semester_id
    assert record["status"] == "needs_review"

    # Verify confirmation endpoint returns verified status and preserves semester_id
    verify_res = client.post(f"/api/extraction/{record['id']}/verify")
    assert verify_res.status_code == 200
    verified_data = verify_res.json()
    assert verified_data["status"] == "verified"
    assert verified_data["semester_id"] == semester_id
    assert len(verified_data["verified_sessions"]) == 1
    assert verified_data["verified_sessions"][0]["subject"] == "Physics II"
