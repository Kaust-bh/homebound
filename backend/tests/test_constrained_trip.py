from __future__ import annotations

from datetime import date, time

from fastapi.testclient import TestClient

from app.domain.models import (
    AcademicEvent,
    AcademicSession,
    DEFAULT_SESSION_WEIGHTS,
    EventType,
    OverrideAction,
    ScheduleOverride,
    Semester,
    SessionType,
    StudentImpact,
    Weekday,
)
from app.domain.optimizer import (
    evaluate_interval,
    filter_candidate_events,
    generate_occurrences,
    optimize_constrained_trip,
)


def _sample_weekly_sessions() -> list[dict]:
    return [
        {
            "id": "mon-lec",
            "subject": "Probability and Optimization",
            "subject_code": "MAT 2201",
            "session_type": "lecture",
            "day": "monday",
            "start_time": "09:00",
            "end_time": "10:00",
        },
        {
            "id": "tue-lec",
            "subject": "Operating Systems",
            "subject_code": "CSE 2201",
            "session_type": "lecture",
            "day": "tuesday",
            "start_time": "10:00",
            "end_time": "11:00",
        },
        {
            "id": "wed-lec",
            "subject": "Database Systems",
            "subject_code": "CSE 2202",
            "session_type": "lecture",
            "day": "wednesday",
            "start_time": "09:00",
            "end_time": "10:00",
        },
        {
            "id": "thu-lab-b1",
            "subject": "Database Systems Lab",
            "subject_code": "CSE 2262",
            "session_type": "practical",
            "day": "thursday",
            "start_time": "14:00",
            "end_time": "16:30",
            "lab_batch": "1",
        },
        {
            "id": "fri-lec",
            "subject": "Design and Analysis of Algorithms",
            "subject_code": "CSE 2203",
            "session_type": "lecture",
            "day": "friday",
            "start_time": "11:00",
            "end_time": "12:00",
        },
    ]


def test_constrained_trip_feb_3_to_4_five_days(client: TestClient) -> None:
    """Scenario 1: Required home Feb 3-4, 2027, duration 5 days -> exact 4 windows, inclusive dates, optimal ranked first."""
    # Feb 3, 2027 is Wednesday; Feb 4, 2027 is Thursday.
    # Possible 5-day inclusive windows covering both Feb 3 and Feb 4:
    # 1. Jan 31 (Sun) - Feb 4 (Thu): Mon(1) + Tue(1) + Wed(1) + Thu lab(4) = 7
    # 2. Feb 1 (Mon) - Feb 5 (Fri): Mon(1) + Tue(1) + Wed(1) + Thu lab(4) + Fri(1) = 8
    # 3. Feb 2 (Tue) - Feb 6 (Sat): Tue(1) + Wed(1) + Thu lab(4) + Fri(1) = 7
    # 4. Feb 3 (Wed) - Feb 7 (Sun): Wed(1) + Thu lab(4) + Fri(1) = 6  <-- OPTIMAL!
    response = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-02-03",
            "required_home_end": "2027-02-04",
            "trip_duration_days": 5,
            "student_lab_batch": "1",
        },
    )
    assert response.status_code == 200, response.text
    data = response.json()

    assert data["required_home_start"] == "2027-02-03"
    assert data["required_home_end"] == "2027-02-04"
    assert data["trip_duration_days"] == 5
    assert data["windows_evaluated"] == 4
    assert data["windows_rejected"] == 0
    assert len(data["recommendations"]) == 4

    for rec in data["recommendations"]:
        assert rec["duration_days"] == 5
        assert rec["departure_date"] <= "2027-02-03"
        assert rec["return_date"] >= "2027-02-04"

    # Best window: Feb 3 (Wed) -> Feb 7 (Sun) wraps the weekend, penalty 6
    best = data["recommendations"][0]
    assert best["departure_date"] == "2027-02-03"
    assert best["return_date"] == "2027-02-07"
    assert best["weighted_penalty"] == 6.0
    assert best["missed_lectures"] == 2
    assert best["missed_practicals"] == 1
    assert best["missed_assessments"] == 0

    # Verify exact consistency with /api/optimize/evaluate-dates
    eval_resp = client.post(
        "/api/optimize/evaluate-dates",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "departure_date": best["departure_date"],
            "return_date": best["return_date"],
            "student_lab_batch": "1",
        },
    )
    assert eval_resp.status_code == 200
    eval_data = eval_resp.json()
    assert eval_data["weighted_penalty"] == best["weighted_penalty"]
    assert eval_data["missed_sessions"] == best["missed_sessions"]


def test_constrained_trip_spanning_weekend(client: TestClient) -> None:
    """Scenario 2: Required home dates spanning a weekend (Sat Feb 6 - Sun Feb 7, 2027), duration 4 days."""
    # Candidate 4-day windows covering Feb 6 (Sat) & Feb 7 (Sun):
    # - Feb 4 (Thu lab:4) - Feb 7 (Sun): Fri(1) + Thu lab(4) = 5
    # - Feb 5 (Fri:1) - Feb 8 (Mon:1): 2  <-- OPTIMAL
    # - Feb 6 (Sat) - Feb 9 (Tue): Mon(1) + Tue(1) = 2  (tie with Feb 5-8 -> earlier departure wins)
    response = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-02-06",
            "required_home_end": "2027-02-07",
            "trip_duration_days": 4,
            "student_lab_batch": "1",
        },
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["windows_evaluated"] == 3
    assert data["recommendations"][0]["departure_date"] == "2027-02-05"
    assert data["recommendations"][0]["return_date"] == "2027-02-08"
    assert data["recommendations"][0]["weighted_penalty"] == 2.0


def test_constrained_trip_overlapping_exam_blocked_and_unblocked(client: TestClient) -> None:
    """Scenario 3: Required home dates overlapping MIT Manipal Even Sem Mid-terms (Mar 1-6, 2027)."""
    # With block_on_exams=True (default): all windows rejected, conflicts & guidance clearly surfaced
    blocked_resp = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-03-02",
            "required_home_end": "2027-03-03",
            "trip_duration_days": 4,
            "block_on_exams": True,
        },
    )
    assert blocked_resp.status_code == 200, blocked_resp.text
    blocked = blocked_resp.json()
    assert blocked["windows_evaluated"] == 3
    assert blocked["windows_rejected"] == 3
    assert blocked["recommendations"] == []
    assert any("Mid-term" in item for item in blocked["conflict_warnings"])
    assert blocked["guidance"] is not None
    assert "Avoid Examinations" in blocked["guidance"]

    # With block_on_exams=False: windows returned with exam clearly scored (15x) & surfaced
    unblocked_resp = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-03-02",
            "required_home_end": "2027-03-03",
            "trip_duration_days": 4,
            "block_on_exams": False,
        },
    )
    assert unblocked_resp.status_code == 200, unblocked_resp.text
    unblocked = unblocked_resp.json()
    assert len(unblocked["recommendations"]) == 3
    assert unblocked["recommendations"][0]["missed_assessments"] >= 1
    assert unblocked["recommendations"][0]["weighted_penalty"] >= 15.0
    assert any(
        ms["session_type"] == "examination"
        for ms in unblocked["recommendations"][0]["missed_sessions"]
    )
    assert any("Mid-term" in item for item in unblocked["conflict_warnings"])


def test_constrained_trip_tie_breakers_exact_order() -> None:
    """Scenario 4: Identical weighted penalties ranked by: fewer practicals -> fewer assessments -> fewer total classes."""
    # Build synthetic 6-day semester where 2-day windows containing Wednesday have identical penalties
    # to test each tie-breaker deterministically.
    # Window A: Mon-Tue (contains Tue): 1 practical (weight 4) -> penalty 4, practicals=1, assessments=0, total=1
    # Window B: Tue-Wed (contains Tue): 4 lectures (weight 4) -> penalty 4, practicals=0, assessments=0, total=4
    semester_practical_tie = Semester(
        id="tie-1",
        name="Tie Test 1",
        start_date=date(2027, 2, 1),  # Monday
        end_date=date(2027, 2, 5),  # Friday
        sessions=[
            # Monday: 1 practical (weight 4)
            AcademicSession(
                id="mon-lab",
                subject="Lab A",
                session_type=SessionType.PRACTICAL,
                date=date(2027, 2, 1),
                start_time=time(9, 0),
                end_time=time(11, 0),
            ),
            # Wednesday: 4 lectures (weight 4 total)
            *[
                AcademicSession(
                    id=f"wed-l{i}",
                    subject=f"Course {i}",
                    session_type=SessionType.LECTURE,
                    date=date(2027, 2, 3),
                    start_time=time(8 + i, 0),
                    end_time=time(9 + i, 0),
                )
                for i in range(4)
            ],
        ],
        events=[],
    )
    res, _, _ = optimize_constrained_trip(
        semester=semester_practical_tie,
        required_home_start=date(2027, 2, 2),  # Tuesday (empty)
        required_home_end=date(2027, 2, 2),
        trip_duration_days=2,
    )
    assert len(res.recommendations) == 2
    assert res.recommendations[0].weighted_penalty == 4.0
    assert res.recommendations[1].weighted_penalty == 4.0
    # Fewer practicals wins: Tue-Wed (0 practicals) beats Mon-Tue (1 practical)
    assert res.recommendations[0].departure_date == date(2027, 2, 2)
    assert res.recommendations[0].missed_practicals == 0
    assert res.recommendations[1].departure_date == date(2027, 2, 1)
    assert res.recommendations[1].missed_practicals == 1

    # Tie-breaker 2: Equal penalty & equal practicals (0) -> fewer assessments wins over fewer total classes!
    # Mon: 1 quiz (weight 15, assessments=1, total=1)
    # Wed: 15 lectures? Use custom weights where quiz=4 and lecture=1 so Mon=1 quiz (4) vs Wed=4 lectures (4).
    semester_assessment_tie = Semester(
        id="tie-2",
        name="Tie Test 2",
        start_date=date(2027, 2, 1),
        end_date=date(2027, 2, 3),
        sessions=[
            AcademicSession(
                id="mon-quiz",
                subject="Quiz 1",
                session_type=SessionType.QUIZ,
                date=date(2027, 2, 1),
                start_time=time(9, 0),
                end_time=time(10, 0),
            ),
            *[
                AcademicSession(
                    id=f"wed-l{i}",
                    subject=f"Lecture {i}",
                    session_type=SessionType.LECTURE,
                    date=date(2027, 2, 3),
                    start_time=time(8 + i, 0),
                    end_time=time(9 + i, 0),
                )
                for i in range(4)
            ],
        ],
        events=[],
    )
    res2, _, _ = optimize_constrained_trip(
        semester=semester_assessment_tie,
        required_home_start=date(2027, 2, 2),
        required_home_end=date(2027, 2, 2),
        trip_duration_days=2,
        weights={SessionType.QUIZ: 4.0, SessionType.LECTURE: 1.0},
    )
    assert len(res2.recommendations) == 2
    assert res2.recommendations[0].weighted_penalty == 4.0
    assert res2.recommendations[1].weighted_penalty == 4.0
    # Fewer assessments wins: Tue-Wed (0 assessments, 4 classes) beats Mon-Tue (1 assessment, 1 class)
    assert res2.recommendations[0].departure_date == date(2027, 2, 2)
    assert res2.recommendations[0].missed_assessments == 0
    assert res2.recommendations[1].departure_date == date(2027, 2, 1)
    assert res2.recommendations[1].missed_assessments == 1

    # Tie-breaker 3: Equal penalty, equal practicals, equal assessments -> fewer total missed classes wins!
    semester_total_tie = Semester(
        id="tie-3",
        name="Tie Test 3",
        start_date=date(2027, 2, 1),
        end_date=date(2027, 2, 3),
        sessions=[
            AcademicSession(
                id="mon-l1",
                subject="L1",
                session_type=SessionType.LECTURE,
                date=date(2027, 2, 1),
                start_time=time(9, 0),
                end_time=time(10, 0),
            ),
            AcademicSession(
                id="mon-l2",
                subject="L2",
                session_type=SessionType.LECTURE,
                date=date(2027, 2, 1),
                start_time=time(10, 0),
                end_time=time(11, 0),
            ),
            AcademicSession(
                id="wed-tut",
                subject="Tut 1",
                session_type=SessionType.TUTORIAL,
                date=date(2027, 2, 3),
                start_time=time(9, 0),
                end_time=time(10, 0),
            ),
        ],
        events=[],
    )
    res3, _, _ = optimize_constrained_trip(
        semester=semester_total_tie,
        required_home_start=date(2027, 2, 2),
        required_home_end=date(2027, 2, 2),
        trip_duration_days=2,
        weights={SessionType.LECTURE: 1.0, SessionType.TUTORIAL: 2.0},
    )
    assert len(res3.recommendations) == 2
    assert res3.recommendations[0].weighted_penalty == 2.0
    assert res3.recommendations[1].weighted_penalty == 2.0
    # Fewer total missed classes wins: Tue-Wed (1 session) beats Mon-Tue (2 sessions)
    assert res3.recommendations[0].departure_date == date(2027, 2, 2)
    assert len(res3.recommendations[0].missed_sessions) == 1
    assert res3.recommendations[1].departure_date == date(2027, 2, 1)
    assert len(res3.recommendations[1].missed_sessions) == 2


def test_constrained_trip_no_valid_window_due_to_excluded_dates(client: TestClient) -> None:
    """Scenario 5: Excluded date overlapping required home dates leaves zero valid travel windows."""
    response = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-02-03",
            "required_home_end": "2027-02-04",
            "trip_duration_days": 5,
            "excluded_dates": ["2027-02-03"],
        },
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["windows_evaluated"] == 0
    assert data["recommendations"] == []
    assert data["guidance"] is not None
    assert "excluded dates" in data["guidance"].lower()


def test_constrained_trip_duration_shorter_than_required_range(client: TestClient) -> None:
    """Scenario 6: Trip duration shorter than required home date span -> HTTP 422."""
    response = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-02-03",
            "required_home_end": "2027-02-07",
            "trip_duration_days": 3,
        },
    )
    assert response.status_code == 422
    assert "trip_duration_days" in response.text


def test_constrained_trip_missing_timetable_data(client: TestClient) -> None:
    """Scenario 7: Missing or empty timetable data -> HTTP 422 with clear guidance."""
    # Empty sessions list
    resp_empty = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": [],
            "required_home_start": "2027-02-03",
            "required_home_end": "2027-02-04",
            "trip_duration_days": 5,
        },
    )
    assert resp_empty.status_code == 422
    assert "Timetable data is required" in resp_empty.json()["detail"]

    # Omitted sessions field
    resp_omitted = client.post(
        "/api/plan-constrained-trip",
        json={
            "required_home_start": "2027-02-03",
            "required_home_end": "2027-02-04",
            "trip_duration_days": 5,
        },
    )
    assert resp_omitted.status_code == 422
    assert "Timetable data is required" in resp_omitted.json()["detail"]


def test_constrained_trip_outside_calendar_and_invalid_ranges(client: TestClient) -> None:
    """Edge cases: dates outside calendar bounds, reversed required dates, unverified institution."""
    # Outside calendar
    resp_outside = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2028-01-10",
            "required_home_end": "2028-01-12",
            "trip_duration_days": 5,
        },
    )
    assert resp_outside.status_code == 422
    assert "academic calendar" in resp_outside.json()["detail"].lower()

    # Reversed dates
    resp_reversed = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-02-06",
            "required_home_end": "2027-02-03",
            "trip_duration_days": 5,
        },
    )
    assert resp_reversed.status_code == 422

    # Unverified institution (VIT Vellore) remains quarantined
    resp_vit = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "vit_vellore",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-02-03",
            "required_home_end": "2027-02-04",
            "trip_duration_days": 5,
        },
    )
    assert resp_vit.status_code == 422
    assert "verification pending" in resp_vit.json()["detail"].lower()


def test_constrained_trip_holidays_overrides_and_batch_filtering(client: TestClient) -> None:
    """Verify holidays (Republic Day Jan 26), Revels cutoff (Feb 17-19), Saturday override (Mar 15), and lab batch filtering."""
    # Batch 2 skips Batch 1's Thursday lab on Feb 4, 2027
    resp_b2 = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-02-03",
            "required_home_end": "2027-02-04",
            "trip_duration_days": 5,
            "student_lab_batch": "2",
        },
    )
    assert resp_b2.status_code == 200
    best_b2 = resp_b2.json()["recommendations"][0]
    assert best_b2["missed_practicals"] == 0
    assert best_b2["weighted_penalty"] == 2.0  # Only Wed & Fri lectures

    # Republic Day (Tue 2027-01-26) is a full-day MIT holiday -> Tue lecture is NOT counted
    resp_hol = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-01-26",
            "required_home_end": "2027-01-26",
            "trip_duration_days": 1,
        },
    )
    assert resp_hol.status_code == 200
    rec_hol = resp_hol.json()["recommendations"][0]
    assert rec_hol["weighted_penalty"] == 0.0
    assert rec_hol["missed_sessions"] == []

    # Revels (Thu 2027-02-18): 14:00 lab is cancelled (>= 13:00 cutoff)
    resp_revels = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-02-18",
            "required_home_end": "2027-02-18",
            "trip_duration_days": 1,
            "student_lab_batch": "1",
        },
    )
    assert resp_revels.status_code == 200
    rec_revels = resp_revels.json()["recommendations"][0]
    assert rec_revels["missed_practicals"] == 0
    assert rec_revels["weighted_penalty"] == 0.0

    # Saturday timetable override on Mon 2027-03-15 -> Monday lecture is NOT run; Saturday sessions run instead
    resp_override = client.post(
        "/api/plan-constrained-trip",
        json={
            "institution": "mit_manipal",
            "sessions": _sample_weekly_sessions(),
            "required_home_start": "2027-03-15",
            "required_home_end": "2027-03-15",
            "trip_duration_days": 1,
        },
    )
    assert resp_override.status_code == 200
    rec_override = resp_override.json()["recommendations"][0]
    assert rec_override["missed_sessions"] == []
    assert rec_override["weighted_penalty"] == 0.0
