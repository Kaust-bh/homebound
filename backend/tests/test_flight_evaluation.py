from __future__ import annotations

import datetime
from fastapi.testclient import TestClient

from app.domain.institutions import get_institution
from app.domain.models import AcademicSession, SessionType, Weekday
from app.domain.optimizer import evaluate_interval
from app.main import app


def test_institution_nearby_airports() -> None:
    mit = get_institution("mit_manipal")
    assert mit is not None
    assert len(mit.nearby_airports) == 3
    codes = [a.code for a in mit.nearby_airports]
    assert "IXE" in codes
    assert "BLR" in codes
    assert "GOI" in codes

    vellore = get_institution("vit_vellore")
    assert vellore is not None
    assert len(vellore.nearby_airports) == 3
    v_codes = [a.code for a in vellore.nearby_airports]
    assert "MAA" in v_codes
    assert "BLR" in v_codes
    assert "TIR" in v_codes

    chennai = get_institution("vit_chennai")
    assert chennai is not None
    assert len(chennai.nearby_airports) == 2
    c_codes = [a.code for a in chennai.nearby_airports]
    assert "MAA" in c_codes
    assert "BLR" in c_codes


def test_evaluate_interval_deterministic() -> None:
    monday_session = AcademicSession(
        id="sess-1",
        subject="Compiler Design",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=datetime.time(9, 0),
        end_time=datetime.time(10, 0),
    )
    occurrences = [
        (datetime.date(2026, 10, 19), monday_session),  # Monday
        (datetime.date(2026, 10, 26), monday_session),  # Next Monday
    ]
    weights = {SessionType.LECTURE: 1.0}

    # Window containing only the first Monday: Oct 18 - Oct 22
    rec = evaluate_interval(
        departure=datetime.date(2026, 10, 18),
        return_date=datetime.date(2026, 10, 22),
        occurrences=occurrences,
        candidate_events=[],
        weights=weights,
        block_on_exams=True,
    )
    assert rec.missed_lectures == 1
    assert rec.weighted_penalty == 1.0
    assert rec.eligible is True
    assert rec.duration_days == 5

    # Window extended to include second Monday: Oct 18 - Oct 28
    rec_extended = evaluate_interval(
        departure=datetime.date(2026, 10, 18),
        return_date=datetime.date(2026, 10, 28),
        occurrences=occurrences,
        candidate_events=[],
        weights=weights,
        block_on_exams=True,
    )
    assert rec_extended.missed_lectures == 2
    assert rec_extended.weighted_penalty == 2.0
    assert rec_extended.duration_days == 11


def test_api_evaluate_dates_mit_manipal(client: TestClient) -> None:
    payload = {
        "institution": "mit_manipal",
        "sessions": [
            {
                "id": "s1",
                "subject": "Distributed Systems",
                "session_type": "lecture",
                "day": "monday",
                "start_time": "09:00",
                "end_time": "10:00",
            },
            {
                "id": "s2",
                "subject": "Networks Lab",
                "session_type": "practical",
                "day": "wednesday",
                "start_time": "14:00",
                "end_time": "17:00",
            },
        ],
        "departure_date": "2026-10-18",
        "return_date": "2026-10-22",
        "block_on_exams": True,
    }

    res = client.post("/api/optimize/evaluate-dates", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["departure_date"] == "2026-10-18"
    assert data["return_date"] == "2026-10-22"
    assert data["duration_days"] == 5
    assert data["missed_lectures"] == 1  # Oct 19 is Monday
    assert data["missed_practicals"] == 1  # Oct 21 is Wednesday
    assert data["eligible"] is True


def test_api_evaluate_dates_exam_conflict(client: TestClient) -> None:
    # During November 2026 End-Semester Exams in MIT Manipal calendar
    payload = {
        "institution": "mit_manipal",
        "sessions": [
            {
                "id": "s1",
                "subject": "Algorithms",
                "session_type": "lecture",
                "day": "monday",
                "start_time": "09:00",
                "end_time": "10:00",
            }
        ],
        "departure_date": "2026-11-20",
        "return_date": "2026-11-26",
        "block_on_exams": True,
    }

    res = client.post("/api/optimize/evaluate-dates", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["eligible"] is False
    assert len(data["hard_constraint_conflicts"]) > 0
    assert any("End-Semester" in c or "Exam" in c for c in data["hard_constraint_conflicts"])


def test_api_evaluate_dates_rejects_unverified_institution(client: TestClient) -> None:
    payload = {
        "institution": "vit_vellore",
        "sessions": [
            {
                "id": "s1",
                "subject": "Operating Systems",
                "session_type": "lecture",
                "day": "monday",
                "start_time": "08:00",
                "end_time": "08:50",
            }
        ],
        "departure_date": "2026-10-18",
        "return_date": "2026-10-22",
    }

    res = client.post("/api/optimize/evaluate-dates", json=payload)
    assert res.status_code == 422
    assert "Academic calendar verification pending" in res.json()["detail"]


def test_api_evaluate_dates_validates_order(client: TestClient) -> None:
    payload = {
        "institution": "mit_manipal",
        "sessions": [
            {
                "id": "s1",
                "subject": "Operating Systems",
                "session_type": "lecture",
                "day": "monday",
                "start_time": "08:00",
                "end_time": "08:50",
            }
        ],
        "departure_date": "2026-10-25",
        "return_date": "2026-10-20",  # Return before departure
    }

    res = client.post("/api/optimize/evaluate-dates", json=payload)
    assert res.status_code == 422


def test_api_evaluate_dates_return_date_inclusivity(client: TestClient) -> None:
    # 2026-10-20 is Tuesday, 2026-10-22 is Thursday
    payload = {
        "institution": "mit_manipal",
        "sessions": [
            {
                "id": "s_thurs",
                "subject": "Cloud Computing",
                "session_type": "lecture",
                "day": "thursday",
                "start_time": "10:00",
                "end_time": "11:00",
            }
        ],
        "departure_date": "2026-10-20",
        "return_date": "2026-10-22",
    }
    res = client.post("/api/optimize/evaluate-dates", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["missed_lectures"] == 1
    assert data["weighted_penalty"] == 1.0
    assert data["missed_sessions"][0]["date"] == "2026-10-22"


def test_api_evaluate_dates_weekend_travel(client: TestClient) -> None:
    # 2026-10-24 is Saturday, 2026-10-25 is Sunday
    payload = {
        "institution": "mit_manipal",
        "sessions": [
            {
                "id": "s_mon",
                "subject": "Embedded Systems",
                "session_type": "lecture",
                "day": "monday",
                "start_time": "09:00",
                "end_time": "10:00",
            }
        ],
        "departure_date": "2026-10-24",
        "return_date": "2026-10-25",
    }
    res = client.post("/api/optimize/evaluate-dates", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["missed_lectures"] == 0
    assert data["weighted_penalty"] == 0.0
    assert len(data["missed_sessions"]) == 0
    assert data["eligible"] is True


def test_api_evaluate_dates_holiday_cancellation(client: TestClient) -> None:
    # 2026-10-02 is Friday (Gandhi Jayanti, full day holiday in MIT Manipal calendar)
    payload = {
        "institution": "mit_manipal",
        "sessions": [
            {
                "id": "s_fri",
                "subject": "Computer Graphics",
                "session_type": "lecture",
                "day": "friday",
                "start_time": "09:00",
                "end_time": "10:00",
            }
        ],
        "departure_date": "2026-10-02",
        "return_date": "2026-10-02",
    }
    res = client.post("/api/optimize/evaluate-dates", json=payload)
    assert res.status_code == 200
    data = res.json()
    # Holiday cancels Friday classes
    assert data["missed_lectures"] == 0
    assert data["weighted_penalty"] == 0.0


def test_api_evaluate_dates_midterm_exam_conflict(client: TestClient) -> None:
    # 2026-09-25 to 2026-10-01 is Odd semester Mid-term Exams
    payload = {
        "institution": "mit_manipal",
        "sessions": [
            {
                "id": "s_mon",
                "subject": "Algorithms",
                "session_type": "lecture",
                "day": "monday",
                "start_time": "09:00",
                "end_time": "10:00",
            }
        ],
        "departure_date": "2026-09-26",
        "return_date": "2026-09-28",
        "block_on_exams": True,
    }
    res = client.post("/api/optimize/evaluate-dates", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["eligible"] is False
    assert any("Mid-term" in c for c in data["hard_constraint_conflicts"])


def test_api_evaluate_dates_outside_calendar_bounds(client: TestClient) -> None:
    # MIT Manipal semester is 2026-07-18 to 2026-11-28
    base_payload = {
        "institution": "mit_manipal",
        "sessions": [
            {
                "id": "s1",
                "subject": "Algorithms",
                "session_type": "lecture",
                "day": "monday",
                "start_time": "09:00",
                "end_time": "10:00",
            }
        ],
    }
    # Before semester start
    res1 = client.post(
        "/api/optimize/evaluate-dates",
        json={**base_payload, "departure_date": "2026-07-01", "return_date": "2026-07-05"},
    )
    assert res1.status_code == 422
    assert "academic calendar dates" in res1.json()["detail"]

    # After semester end (calendar ends 2027-06-26)
    res2 = client.post(
        "/api/optimize/evaluate-dates",
        json={**base_payload, "departure_date": "2027-07-01", "return_date": "2027-07-05"},
    )
    assert res2.status_code == 422
    assert "academic calendar dates" in res2.json()["detail"]


def test_parity_between_optimizer_and_evaluate_interval(client: TestClient) -> None:
    sessions = [
        {
            "id": "s1",
            "subject": "Operating Systems",
            "session_type": "lecture",
            "day": "monday",
            "start_time": "09:00",
            "end_time": "10:00",
        },
        {
            "id": "s2",
            "subject": "Networks Lab",
            "session_type": "practical",
            "day": "wednesday",
            "start_time": "14:00",
            "end_time": "17:00",
        },
        {
            "id": "s3",
            "subject": "Mathematics Tutorial",
            "session_type": "tutorial",
            "day": "thursday",
            "start_time": "11:00",
            "end_time": "12:00",
        },
    ]

    opt_payload = {
        "institution": "mit_manipal",
        "sessions": sessions,
        "preferences": {
            "duration_days": 4,
            "earliest_departure": "2026-08-03",
            "latest_return": "2026-08-15",
            "excluded_dates": [],
            "block_on_exams": True,
            "max_results": 5,
        },
    }

    opt_res = client.post("/api/optimize/anonymous", json=opt_payload)
    assert opt_res.status_code == 200
    opt_data = opt_res.json()
    assert len(opt_data["recommendations"]) > 0

    first_rec = opt_data["recommendations"][0]
    dep = first_rec["departure_date"]
    ret = first_rec["return_date"]

    eval_payload = {
        "institution": "mit_manipal",
        "sessions": sessions,
        "departure_date": dep,
        "return_date": ret,
        "block_on_exams": True,
    }
    eval_res = client.post("/api/optimize/evaluate-dates", json=eval_payload)
    assert eval_res.status_code == 200
    eval_data = eval_res.json()

    # Exact equality across all scoring metrics
    assert eval_data["weighted_penalty"] == first_rec["weighted_penalty"]
    assert eval_data["missed_lectures"] == first_rec["missed_lectures"]
    assert eval_data["missed_practicals"] == first_rec["missed_practicals"]
    assert eval_data["missed_tutorials"] == first_rec["missed_tutorials"]
    assert eval_data["missed_assessments"] == first_rec["missed_assessments"]
    assert len(eval_data["missed_sessions"]) == len(first_rec["missed_sessions"])
    assert eval_data["eligible"] == first_rec["eligible"]
