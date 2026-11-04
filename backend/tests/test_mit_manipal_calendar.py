from __future__ import annotations

from datetime import date, time
import pytest
from starlette.testclient import TestClient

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
from app.domain.optimizer import generate_occurrences, optimize
from app.main import app
from app.services.calendar_service import (
    get_active_central_calendar,
    seed_mit_manipal_calendar,
    verify_single_active_calendar,
)
from app.db.models import CentralAcademicCalendar
from app.db.session import get_db


@pytest.fixture
def client():
    return TestClient(app)


def test_mit_calendar_has_all_45_events_and_columns(client: TestClient) -> None:
    response = client.get("/api/academic-calendar/current")
    assert response.status_code == 200
    data = response.json()
    assert data["institution"] == "mit_manipal"
    assert data["name"] == "MIT Manipal Academic Calendar 2026–2027"
    assert data["start_date"] == "2026-07-18"
    assert data["end_date"] == "2027-06-26"
    assert data["version_number"] >= 1
    assert data["is_active"] is True

    events = data["events"]
    assert len(events) == 45

    # Check 1: Midsems include Sunday Sep 27
    midsem = next(e for e in events if e["id"] == "mit-2026-27-008")
    assert midsem["start_date"] == "2026-09-25"
    assert midsem["end_date"] == "2026-10-01"
    assert "including Sunday September 27" in midsem["notes"]

    # Check 2: Revels is Feb 17 to Feb 19, 2027, with 13:00 cutoff and Feb 20 holiday
    revels = next(e for e in events if e["id"] == "mit-2026-27-026")
    assert revels["start_date"] == "2027-02-17"
    assert revels["end_date"] == "2027-02-19"
    assert revels["session_cutoff_time"] == "13:00:00"
    rev_hol = next(e for e in events if e["id"] == "mit-2026-27-027")
    assert rev_hol["start_date"] == "2027-02-20"
    assert rev_hol["end_date"] == "2027-02-20"
    assert rev_hol["student_impact"] == "no_classes_all_day"

    # Check 3: Tech Tatva is Oct 14 to Oct 16, 2026, with 13:00 cutoff and Oct 17 holiday
    tt = next(e for e in events if e["id"] == "mit-2026-27-010")
    assert tt["start_date"] == "2026-10-14"
    assert tt["end_date"] == "2026-10-16"
    assert tt["session_cutoff_time"] == "13:00:00"
    tt_hol = next(e for e in events if e["id"] == "mit-2026-27-011")
    assert tt_hol["start_date"] == "2026-10-17"
    assert tt_hol["end_date"] == "2026-10-17"
    assert tt_hol["student_impact"] == "no_classes_all_day"

    # Check 4: UTSAV is April 7 to April 9, 2027, normal timetable
    utsav = next(e for e in events if e["id"] == "mit-2026-27-034")
    assert utsav["start_date"] == "2027-04-07"
    assert utsav["end_date"] == "2027-04-09"
    assert utsav["student_impact"] == "normal_timetable"

    # Check 5: Odd semester End-semester Exams run 14 Nov 2026 to 28 Nov 2026 inclusive
    odd_endsem = next(e for e in events if e["id"] == "mit-2026-27-018")
    assert odd_endsem["start_date"] == "2026-11-14"
    assert odd_endsem["end_date"] == "2026-11-28"
    assert odd_endsem["student_impact"] == "exam_constraint"

    # Check columns are intact across events
    cutoffs = [e for e in events if e.get("session_cutoff_time") is not None]
    assert len(cutoffs) == 2  # Tech Tatva & Revels
    for c in cutoffs:
        assert c["session_cutoff_time"] == "13:00:00"

    overrides = [e for e in events if e.get("timetable_override") is not None]
    assert len(overrides) == 4  # 4 Saturday timetable overrides
    for o in overrides:
        assert o["timetable_override"] == "saturday"
    override_dates = sorted([(e["start_date"], e["end_date"]) for e in overrides])
    assert override_dates == [
        ("2026-09-02", "2026-09-02"),
        ("2026-09-15", "2026-09-15"),
        ("2027-03-15", "2027-03-15"),
        ("2027-04-13", "2027-04-13"),
    ]

    tentative = [e for e in events if e.get("is_tentative") is True]
    assert len(tentative) == 2  # Odd and Even Mid-term re-test windows
    for t in tentative:
        assert t["student_impact"] == "tentative_exam_constraint"

    exam_constraints = [e for e in events if e.get("student_impact") == "exam_constraint"]
    assert len(exam_constraints) == 6  # 2 midsems, 2 endsems, 2 makeups

    # Check notes and sources are preserved
    assert all(e.get("source") is not None for e in events)


def test_saturday_timetable_overrides() -> None:
    """Verify all 4 confirmed Saturday overrides: 2026-09-02 (Wed), 2026-09-15 (Tue), 2027-03-15 (Mon), 2027-04-13 (Tue)."""
    wed_session = AcademicSession(
        id="s-wed",
        subject="Algorithms (Wednesday Class)",
        session_type=SessionType.LECTURE,
        day=Weekday.WEDNESDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    tue_session = AcademicSession(
        id="s-tue",
        subject="Compiler Design (Tuesday Class)",
        session_type=SessionType.LECTURE,
        day=Weekday.TUESDAY,
        start_time=time(11, 0),
        end_time=time(12, 0),
    )
    mon_session = AcademicSession(
        id="s-mon",
        subject="Networks (Monday Class)",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    sat_session = AcademicSession(
        id="s-sat",
        subject="Networks Lab (Saturday Class)",
        session_type=SessionType.PRACTICAL,
        day=Weekday.SATURDAY,
        start_time=time(9, 0),
        end_time=time(12, 0),
    )

    override_dates = [
        (date(2026, 9, 2), Weekday.WEDNESDAY, "s-wed"),
        (date(2026, 9, 15), Weekday.TUESDAY, "s-tue"),
        (date(2027, 3, 15), Weekday.MONDAY, "s-mon"),
        (date(2027, 4, 13), Weekday.TUESDAY, "s-tue"),
    ]

    for ov_date, weekday, expected_excluded_id in override_dates:
        override_event = AcademicEvent(
            id=f"ev-override-{ov_date}",
            title="Saturday Timetable",
            event_type=EventType.TIMETABLE_OVERRIDE,
            start_date=ov_date,
            end_date=ov_date,
            student_impact=StudentImpact.SPECIAL_TIMETABLE,
            timetable_override=Weekday.SATURDAY,
        )
        semester = Semester(
            id=f"sem-{ov_date}",
            name=f"Override Test {ov_date}",
            start_date=ov_date,
            end_date=ov_date,
            sessions=[wed_session, tue_session, mon_session, sat_session],
            events=[override_event],
        )
        occurrences = generate_occurrences(semester)
        day_sessions = [s for day, s in occurrences if day == ov_date]

        # Normal weekday session must NOT run; Saturday session MUST run
        assert len(day_sessions) == 1
        assert day_sessions[0].id == "s-sat"
        assert day_sessions[0].subject == "Networks Lab (Saturday Class)"


def test_tech_tatva_afternoon_cancellation_rule() -> None:
    """All classes and labs starting at or after 13:00 are cancelled on all three Tech Tatva days (Oct 14-16, 2026)."""
    # Sessions on Wednesday (Oct 14)
    wed_morn = AcademicSession(
        id="s-tt-wed-morn",
        subject="Data Structures",
        session_type=SessionType.LECTURE,
        day=Weekday.WEDNESDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    wed_aft = AcademicSession(
        id="s-tt-wed-aft",
        subject="Data Structures Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
    )

    # Sessions on Thursday (Oct 15)
    thu_morn = AcademicSession(
        id="s-tt-thu-morn",
        subject="Operating Systems",
        session_type=SessionType.LECTURE,
        day=Weekday.THURSDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    thu_noon = AcademicSession(
        id="s-tt-thu-noon",
        subject="DBMS Lecture",
        session_type=SessionType.LECTURE,
        day=Weekday.THURSDAY,
        start_time=time(12, 0),
        end_time=time(13, 0),
    )
    thu_cutoff = AcademicSession(
        id="s-tt-thu-cutoff",
        subject="Tutorial at 13:00",
        session_type=SessionType.TUTORIAL,
        day=Weekday.THURSDAY,
        start_time=time(13, 0),
        end_time=time(14, 0),
    )
    thu_aft = AcademicSession(
        id="s-tt-thu-aft",
        subject="Compiler Design Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.THURSDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
    )

    # Sessions on Friday (Oct 16)
    fri_morn = AcademicSession(
        id="s-tt-fri-morn",
        subject="Computer Networks",
        session_type=SessionType.LECTURE,
        day=Weekday.FRIDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    fri_aft = AcademicSession(
        id="s-tt-fri-aft",
        subject="Networks Practical",
        session_type=SessionType.PRACTICAL,
        day=Weekday.FRIDAY,
        start_time=time(14, 30),
        end_time=time(17, 30),
    )

    tech_tatva = AcademicEvent(
        id="ev-tt",
        title="Tech Tatva",
        event_type=EventType.FESTIVAL,
        start_date=date(2026, 10, 14),  # Wednesday
        end_date=date(2026, 10, 16),    # Friday
        student_impact=StudentImpact.CANCEL_AFTER_CUTOFF,
        session_cutoff_time=time(13, 0),
    )
    semester = Semester(
        id="sem-tt",
        name="Tech Tatva 3-Day Test",
        start_date=date(2026, 10, 14),
        end_date=date(2026, 10, 16),
        sessions=[wed_morn, wed_aft, thu_morn, thu_noon, thu_cutoff, thu_aft, fri_morn, fri_aft],
        events=[tech_tatva],
    )

    occurrences = generate_occurrences(semester)
    scheduled_ids = {s.id for day, s in occurrences}

    # Morning & noon (< 13:00) on all three days must remain scheduled
    assert "s-tt-wed-morn" in scheduled_ids
    assert "s-tt-thu-morn" in scheduled_ids
    assert "s-tt-thu-noon" in scheduled_ids
    assert "s-tt-fri-morn" in scheduled_ids

    # 13:00 and afternoon (>= 13:00) on all three days must be cancelled
    assert "s-tt-wed-aft" not in scheduled_ids
    assert "s-tt-thu-cutoff" not in scheduled_ids
    assert "s-tt-thu-aft" not in scheduled_ids
    assert "s-tt-fri-aft" not in scheduled_ids


def test_revels_afternoon_cancellation_rule() -> None:
    """All classes and labs starting at or after 13:00 are cancelled on all three days of Revels (Feb 17-19).

    Sessions before 13:00 remain scheduled; sessions at or after 13:00 are cancelled.
    """
    # Day 1 (Feb 17 Wednesday)
    wed_morn = AcademicSession(
        id="s-rev-wed-morn",
        subject="Computer Architecture",
        session_type=SessionType.LECTURE,
        day=Weekday.WEDNESDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    wed_noon = AcademicSession(
        id="s-rev-wed-noon",
        subject="Architecture Pre-lab (Ends at 13:00)",
        session_type=SessionType.LECTURE,
        day=Weekday.WEDNESDAY,
        start_time=time(12, 0),
        end_time=time(13, 0),
    )
    wed_cutoff = AcademicSession(
        id="s-rev-wed-cutoff",
        subject="Architecture Tutorial (Starts at 13:00)",
        session_type=SessionType.TUTORIAL,
        day=Weekday.WEDNESDAY,
        start_time=time(13, 0),
        end_time=time(14, 0),
    )
    wed_aft = AcademicSession(
        id="s-rev-wed-aft",
        subject="Architecture Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
    )

    # Day 2 (Feb 18 Thursday)
    thu_morn = AcademicSession(
        id="s-rev-thu-morn",
        subject="Database Systems",
        session_type=SessionType.LECTURE,
        day=Weekday.THURSDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    thu_aft = AcademicSession(
        id="s-rev-thu-aft",
        subject="Database Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.THURSDAY,
        start_time=time(13, 0),
        end_time=time(16, 0),
    )

    # Day 3 (Feb 19 Friday)
    fri_morn = AcademicSession(
        id="s-rev-fri-morn",
        subject="Software Engineering",
        session_type=SessionType.LECTURE,
        day=Weekday.FRIDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    fri_aft = AcademicSession(
        id="s-rev-fri-aft",
        subject="Embedded Systems Practical",
        session_type=SessionType.PRACTICAL,
        day=Weekday.FRIDAY,
        start_time=time(13, 30),
        end_time=time(16, 30),
    )

    revels = AcademicEvent(
        id="ev-revels",
        title="Revels",
        event_type=EventType.FESTIVAL,
        start_date=date(2027, 2, 17),
        end_date=date(2027, 2, 19),
        student_impact=StudentImpact.CANCEL_AFTER_CUTOFF,
        session_cutoff_time=time(13, 0),
    )
    semester = Semester(
        id="sem-rev",
        name="Revels 3-Day Test",
        start_date=date(2027, 2, 17),
        end_date=date(2027, 2, 19),
        sessions=[wed_morn, wed_noon, wed_cutoff, wed_aft, thu_morn, thu_aft, fri_morn, fri_aft],
        events=[revels],
    )

    occurrences = generate_occurrences(semester)
    scheduled = {s.id for day, s in occurrences}

    # All morning sessions (< 13:00) must run on all three days
    assert "s-rev-wed-morn" in scheduled
    assert "s-rev-wed-noon" in scheduled
    assert "s-rev-thu-morn" in scheduled
    assert "s-rev-fri-morn" in scheduled

    # All sessions starting at or after 13:00 must be cancelled on all three days
    assert "s-rev-wed-cutoff" not in scheduled
    assert "s-rev-wed-aft" not in scheduled
    assert "s-rev-thu-aft" not in scheduled
    assert "s-rev-fri-aft" not in scheduled


def test_revels_afternoon_cancellation_end_to_end_via_api(client: TestClient) -> None:
    """Verify Revels afternoon cancellation through the API against the active central calendar."""
    sessions = [
        {
            "id": "s-morn-wed",
            "subject": "Distributed Systems",
            "session_type": "lecture",
            "day": "wednesday",
            "start_time": "09:00:00",
            "end_time": "10:00:00",
        },
        {
            "id": "s-aft-wed",
            "subject": "Distributed Systems Lab",
            "session_type": "practical",
            "day": "wednesday",
            "start_time": "14:00:00",
            "end_time": "17:00:00",
        },
        {
            "id": "s-morn-thu",
            "subject": "Machine Learning",
            "session_type": "lecture",
            "day": "thursday",
            "start_time": "10:00:00",
            "end_time": "11:00:00",
        },
        {
            "id": "s-aft-thu",
            "subject": "Machine Learning Lab",
            "session_type": "practical",
            "day": "thursday",
            "start_time": "14:00:00",
            "end_time": "17:00:00",
        },
    ]

    # Travel window Feb 17 to Feb 18 (2 days)
    response = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": sessions,
            "preferences": {
                "duration_days": 2,
                "earliest_departure": "2027-02-17",
                "latest_return": "2027-02-18",
                "block_on_exams": True,
            },
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert len(data["recommendations"]) == 1
    rec = data["recommendations"][0]
    # Morning lectures are missed (Wed 9:00 and Thu 10:00)
    assert rec["missed_lectures"] == 2
    # Afternoon practicals are NOT missed because Revels cancelled sessions >= 13:00!
    assert rec["missed_practicals"] == 0


def test_utsav_does_not_cancel_classes_or_labs(client: TestClient) -> None:
    """UTSAV (April 7 to April 9, 2027) does NOT cancel classes or labs; normal timetable continues."""
    # Test all 3 days: Wed Apr 7, Thu Apr 8, Fri Apr 9
    wed_morn = AcademicSession(
        id="s-u-wed-morn",
        subject="Distributed Computing",
        session_type=SessionType.LECTURE,
        day=Weekday.WEDNESDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    wed_aft = AcademicSession(
        id="s-u-wed-aft",
        subject="Cloud Computing Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
    )
    thu_morn = AcademicSession(
        id="s-u-thu-morn",
        subject="Cryptography",
        session_type=SessionType.LECTURE,
        day=Weekday.THURSDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    thu_aft = AcademicSession(
        id="s-u-thu-aft",
        subject="Network Security Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.THURSDAY,
        start_time=time(15, 0),
        end_time=time(17, 0),
    )
    fri_morn = AcademicSession(
        id="s-u-fri-morn",
        subject="Artificial Intelligence",
        session_type=SessionType.LECTURE,
        day=Weekday.FRIDAY,
        start_time=time(11, 0),
        end_time=time(12, 0),
    )
    fri_aft = AcademicSession(
        id="s-u-fri-aft",
        subject="AI Project Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.FRIDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
    )
    utsav = AcademicEvent(
        id="ev-utsav",
        title="UTSAV",
        event_type=EventType.FESTIVAL,
        start_date=date(2027, 4, 7),  # Wednesday
        end_date=date(2027, 4, 9),    # Friday
        student_impact=StudentImpact.NORMAL_TIMETABLE,
    )
    semester = Semester(
        id="sem-utsav",
        name="UTSAV Test",
        start_date=date(2027, 4, 7),
        end_date=date(2027, 4, 9),
        sessions=[wed_morn, wed_aft, thu_morn, thu_aft, fri_morn, fri_aft],
        events=[utsav],
    )

    occurrences = generate_occurrences(semester)
    scheduled = {s.id for day, s in occurrences}
    # All 6 morning and afternoon sessions across all three days must remain scheduled
    assert "s-u-wed-morn" in scheduled
    assert "s-u-wed-aft" in scheduled
    assert "s-u-thu-morn" in scheduled
    assert "s-u-thu-aft" in scheduled
    assert "s-u-fri-morn" in scheduled
    assert "s-u-fri-aft" in scheduled

    # API check: optimization across UTSAV counts both lectures and practicals
    response = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": [
                s.model_dump(mode="json")
                for s in [wed_morn, wed_aft, thu_morn, thu_aft, fri_morn, fri_aft]
            ],
            "preferences": {
                "duration_days": 3,
                "earliest_departure": "2027-04-07",
                "latest_return": "2027-04-09",
                "block_on_exams": True,
            },
        },
    )
    assert response.status_code == 200
    res = response.json()
    assert len(res["recommendations"]) == 1
    # Both 3 lectures and 3 practicals are missed because UTSAV has normal timetable
    assert res["recommendations"][0]["missed_lectures"] == 3
    assert res["recommendations"][0]["missed_practicals"] == 3


def test_festival_full_day_holidays_cancel_all_sessions() -> None:
    """Festival Saturday holidays (Tech Tatva Oct 17, 2026, and Revels Feb 20, 2027) cancel all sessions."""
    sat_lab = AcademicSession(
        id="s-sat-lab",
        subject="Physics Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.SATURDAY,
        start_time=time(9, 0),
        end_time=time(12, 0),
    )
    tt_holiday = AcademicEvent(
        id="ev-tt-sat",
        title="Holiday / Tech Tatva",
        event_type=EventType.HOLIDAY,
        start_date=date(2026, 10, 17),  # Saturday
        end_date=date(2026, 10, 17),
        student_impact=StudentImpact.NO_CLASSES_ALL_DAY,
    )
    rev_holiday = AcademicEvent(
        id="ev-rev-sat",
        title="Holiday / Revels",
        event_type=EventType.HOLIDAY,
        start_date=date(2027, 2, 20),  # Saturday
        end_date=date(2027, 2, 20),
        student_impact=StudentImpact.NO_CLASSES_ALL_DAY,
    )
    semester = Semester(
        id="sem-fest-hol",
        name="Festival Holiday Test",
        start_date=date(2026, 10, 17),
        end_date=date(2027, 2, 20),
        sessions=[sat_lab],
        events=[tt_holiday, rev_holiday],
    )

    occurrences = generate_occurrences(semester)
    oct_17_sessions = [s for day, s in occurrences if day == date(2026, 10, 17)]
    feb_20_sessions = [s for day, s in occurrences if day == date(2027, 2, 20)]
    assert len(oct_17_sessions) == 0
    assert len(feb_20_sessions) == 0


def test_confirmed_exam_periods_block_travel_windows() -> None:
    """Confirmed exams with student_impact=exam_constraint block travel windows when block_on_exams=True."""
    session = AcademicSession(
        id="s-1",
        subject="Mathematics",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    exam_event = AcademicEvent(
        id="ev-midsem",
        title="Odd semester Mid-term Exams",
        event_type=EventType.EXAM_PERIOD,
        start_date=date(2026, 9, 25),
        end_date=date(2026, 10, 1),
        student_impact=StudentImpact.EXAM_CONSTRAINT,
    )
    semester = Semester(
        id="sem-exams",
        name="Exam Test",
        start_date=date(2026, 9, 20),
        end_date=date(2026, 10, 10),
        sessions=[session],
        events=[exam_event],
    )

    req = OptimizationRequest(
        semester=semester,
        preferences=TripPreferences(
            duration_days=5,
            earliest_departure=date(2026, 9, 24),
            latest_return=date(2026, 9, 30),
            block_on_exams=True,
        ),
    )
    res = optimize(req)
    assert res.windows_rejected > 0
    assert len(res.recommendations) == 0


def test_tentative_exam_window_does_not_block_travel_windows() -> None:
    """Tentative re-test windows (student_impact=tentative_exam_constraint) must NOT trigger block_on_exams."""
    session = AcademicSession(
        id="s-1",
        subject="Mathematics",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    tentative_event = AcademicEvent(
        id="ev-retest",
        title="Odd semester Mid-term Re-test window",
        event_type=EventType.EXAM_PERIOD,
        start_date=date(2026, 10, 19),
        end_date=date(2026, 11, 6),
        student_impact=StudentImpact.TENTATIVE_EXAM_CONSTRAINT,
    )
    semester = Semester(
        id="sem-tentative",
        name="Tentative Test",
        start_date=date(2026, 10, 15),
        end_date=date(2026, 11, 10),
        sessions=[session],
        events=[tentative_event],
    )

    req = OptimizationRequest(
        semester=semester,
        preferences=TripPreferences(
            duration_days=4,
            earliest_departure=date(2026, 10, 20),
            latest_return=date(2026, 10, 25),
            block_on_exams=True,
        ),
    )
    res = optimize(req)
    # Tentative window must NOT reject windows
    assert res.windows_rejected == 0
    assert len(res.recommendations) > 0
    # Window must be marked eligible
    assert res.recommendations[0].eligible is True
    assert len(res.recommendations[0].hard_constraint_conflicts) == 0


def test_informational_events_do_not_block_or_penalize_travel() -> None:
    """Informational milestones and deadlines do not block travel or count as missed assessments."""
    session = AcademicSession(
        id="s-1",
        subject="Mathematics",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    last_instructional = AcademicEvent(
        id="ev-last-day",
        title="Last Instructional Day",
        event_type=EventType.INSTRUCTIONAL_MILESTONE,
        start_date=date(2026, 11, 10),
        end_date=date(2026, 11, 10),
        student_impact=StudentImpact.INFORMATIONAL,
    )
    ia_deadline = AcademicEvent(
        id="ev-ia-deadline",
        title="Last day for finalizing IA marks",
        event_type=EventType.ACADEMIC_DEADLINE,
        start_date=date(2026, 11, 12),
        end_date=date(2026, 11, 12),
        student_impact=StudentImpact.INFORMATIONAL,
    )
    labs_start = AcademicEvent(
        id="ev-labs-start",
        title="Winter Labs Start",
        event_type=EventType.ACADEMIC_MILESTONE,
        start_date=date(2026, 11, 30),
        end_date=date(2026, 11, 30),
        student_impact=StudentImpact.INFORMATIONAL,
    )
    semester = Semester(
        id="sem-info",
        name="Info Milestones Test",
        start_date=date(2026, 11, 8),
        end_date=date(2026, 12, 5),
        sessions=[session],
        events=[last_instructional, ia_deadline, labs_start],
    )

    req = OptimizationRequest(
        semester=semester,
        preferences=TripPreferences(
            duration_days=5,
            earliest_departure=date(2026, 11, 9),
            latest_return=date(2026, 11, 15),
            block_on_exams=True,
        ),
    )
    res = optimize(req)
    assert res.windows_rejected == 0
    assert len(res.recommendations) > 0
    # No assessments missed from informational milestones
    assert all(r.missed_assessments == 0 for r in res.recommendations)


def test_september_midsem_exam_period_includes_sunday_sep_27(client: TestClient) -> None:
    """Correction 1: September midsem period (Sep 25 to Oct 1) INCLUDES Sunday Sep 27.

    A travel window covering Sunday Sep 27 must be blocked when block_on_exams=True.
    """
    session = AcademicSession(
        id="s-mon",
        subject="Discrete Mathematics",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    # Sunday Sep 27 travel window (Sep 26 Saturday to Sep 28 Monday, 3 days)
    opt_res = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": [session.model_dump(mode="json")],
            "preferences": {
                "duration_days": 3,
                "earliest_departure": "2026-09-26",
                "latest_return": "2026-09-28",
                "block_on_exams": True,
            },
        },
    )
    assert opt_res.status_code == 200
    res = opt_res.json()
    # Must be rejected because Sunday Sep 27 is included in the examination period
    assert res["windows_rejected"] > 0
    assert len(res["recommendations"]) == 0

    # Also test Sunday-only departure (2026-09-27 to 2026-09-29)
    opt_res2 = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": [session.model_dump(mode="json")],
            "preferences": {
                "duration_days": 3,
                "earliest_departure": "2026-09-27",
                "latest_return": "2026-09-29",
                "block_on_exams": True,
            },
        },
    )
    assert opt_res2.status_code == 200
    res2 = opt_res2.json()
    assert res2["windows_rejected"] > 0
    assert len(res2["recommendations"]) == 0


def test_september_midsem_daily_coverage(client: TestClient) -> None:
    """Verify that every single day from Sep 25 through Oct 1 inclusive is blocked by the midsem constraint."""
    from datetime import timedelta

    session = AcademicSession(
        id="s-daily-mon",
        subject="Algorithms",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )

    # Every single day from Sep 25 through Oct 1 (7 days)
    midsem_start = date(2026, 9, 25)
    for i in range(7):
        target_day = midsem_start + timedelta(days=i)
        response = client.post(
            "/api/optimize/anonymous",
            json={
                "sessions": [session.model_dump(mode="json")],
                "preferences": {
                    "duration_days": 2,
                    "earliest_departure": target_day.isoformat(),
                    "latest_return": (target_day + timedelta(days=1)).isoformat(),
                    "block_on_exams": True,
                },
            },
        )
        assert response.status_code == 200
        data = response.json()
        assert data["windows_rejected"] >= 1, f"Day {target_day} was not blocked by midsem exam constraint!"
        assert len(data["recommendations"]) == 0, f"Day {target_day} yielded recommendations during midsem exam block!"


def test_all_four_saturday_overrides_via_api(client: TestClient) -> None:
    """Verify via the API that all four Saturday overrides replace the weekday classes with Saturday classes."""
    from datetime import timedelta

    mon_lecture = AcademicSession(
        id="s-mon-lec",
        subject="Monday Lecture",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    tue_lecture = AcademicSession(
        id="s-tue-lec",
        subject="Tuesday Lecture",
        session_type=SessionType.LECTURE,
        day=Weekday.TUESDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    wed_lecture = AcademicSession(
        id="s-wed-lec",
        subject="Wednesday Lecture",
        session_type=SessionType.LECTURE,
        day=Weekday.WEDNESDAY,
        start_time=time(11, 0),
        end_time=time(12, 0),
    )
    sat_practical = AcademicSession(
        id="s-sat-prac",
        subject="Saturday Practical",
        session_type=SessionType.PRACTICAL,
        day=Weekday.SATURDAY,
        start_time=time(9, 0),
        end_time=time(12, 0),
    )

    sessions_payload = [
        s.model_dump(mode="json")
        for s in [mon_lecture, tue_lecture, wed_lecture, sat_practical]
    ]

    # The 4 confirmed overrides
    cases = [
        (date(2026, 9, 2), "Wednesday"),
        (date(2026, 9, 15), "Tuesday"),
        (date(2027, 3, 15), "Monday"),
        (date(2027, 4, 13), "Tuesday"),
    ]

    for ov_date, weekday_name in cases:
        response = client.post(
            "/api/optimize/anonymous",
            json={
                "sessions": sessions_payload,
                "preferences": {
                    "duration_days": 2,
                    "earliest_departure": ov_date.isoformat(),
                    "latest_return": (ov_date + timedelta(days=1)).isoformat(),
                    "block_on_exams": False,
                },
            },
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data["recommendations"]) >= 1
        rec = data["recommendations"][0]

        # The regular weekday lecture for that day MUST NOT be missed!
        missed_subjects = [m["subject"] for m in rec["missed_sessions"] if m["date"] == ov_date.isoformat()]
        assert f"{weekday_name} Lecture" not in missed_subjects, (
            f"On {ov_date} ({weekday_name}), the {weekday_name} lecture should have been replaced!"
        )

        # The Saturday practical MUST be missed on that day!
        assert "Saturday Practical" in missed_subjects, (
            f"On {ov_date} ({weekday_name}), the Saturday practical should have been scheduled!"
        )


def test_database_contains_exactly_one_active_mit_manipal_calendar() -> None:
    """Verify that exactly one active MIT Manipal calendar exists in the database."""
    session_gen = app.dependency_overrides[get_db]()
    db = next(session_gen)
    try:
        # 1. Seeding idempotently should guarantee single active calendar
        calendar = seed_mit_manipal_calendar(db)
        assert calendar is not None

        # 2. verify_single_active_calendar succeeds and returns the active calendar
        active_cal = verify_single_active_calendar(db, "mit_manipal")
        assert active_cal.id == "mit-manipal-2026-2027"
        assert active_cal.is_active is True

        # 3. Direct count query confirms exactly 1 active calendar
        stmt = (
            CentralAcademicCalendar.institution == "mit_manipal",
            CentralAcademicCalendar.is_active == True,
        )
        active_count = len(list(db.query(CentralAcademicCalendar).filter(*stmt).all()))
        assert active_count == 1
    finally:
        session_gen.close()


def test_odd_semester_endsem_exams_nov_14_to_nov_28_inclusive(client: TestClient) -> None:
    """Verify that Odd semester End-semester Exams run 14 Nov to 28 Nov 2026, inclusive.

    - 14 Nov 2026 is an exam day and is blocked when block_on_exams=True.
    - 28 Nov 2026 is an exam day and is blocked when block_on_exams=True.
    - Full inclusive range 14 Nov to 28 Nov is blocked when block_on_exams=True.
    - Windows after 28 Nov (e.g. 29-30 Nov) are not blocked by endsems.
    """
    lec = AcademicSession(
        id="s-daily-lec",
        subject="Daily Engineering Lecture",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    sessions_payload = [lec.model_dump(mode="json")]

    # 1. Travel window covering the start day (14 Nov 2026)
    res_start = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": sessions_payload,
            "preferences": {
                "duration_days": 2,
                "earliest_departure": "2026-11-13",
                "latest_return": "2026-11-15",
                "block_on_exams": True,
            },
        },
    )
    assert res_start.status_code == 200
    data_start = res_start.json()
    for rec in data_start["recommendations"]:
        dep = date.fromisoformat(rec["departure_date"])
        ret = date.fromisoformat(rec["return_date"])
        assert not (dep <= date(2026, 11, 14) <= ret), f"Window {dep} to {ret} improperly allowed on 14 Nov exam day"

    # 2. Travel window covering the end day (28 Nov 2026)
    res_end = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": sessions_payload,
            "preferences": {
                "duration_days": 2,
                "earliest_departure": "2026-11-27",
                "latest_return": "2026-11-29",
                "block_on_exams": True,
            },
        },
    )
    assert res_end.status_code == 200
    data_end = res_end.json()
    for rec in data_end["recommendations"]:
        dep = date.fromisoformat(rec["departure_date"])
        ret = date.fromisoformat(rec["return_date"])
        assert not (dep <= date(2026, 11, 28) <= ret), f"Window {dep} to {ret} improperly allowed on 28 Nov exam day"

    # 3. Direct window on 28 Nov specifically (28 Nov to 29 Nov) with block_on_exams=True must have 0 eligible recommendations
    res_exact_28 = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": sessions_payload,
            "preferences": {
                "duration_days": 2,
                "earliest_departure": "2026-11-28",
                "latest_return": "2026-11-29",
                "block_on_exams": True,
            },
        },
    )
    assert res_exact_28.status_code == 200
    assert len(res_exact_28.json()["recommendations"]) == 0
    assert res_exact_28.json()["windows_rejected"] > 0

    # 4. Travel window starting immediately after endsems (29 Nov to 30 Nov) must NOT be blocked by endsems
    res_after = client.post(
        "/api/optimize/anonymous",
        json={
            "sessions": sessions_payload,
            "preferences": {
                "duration_days": 2,
                "earliest_departure": "2026-11-29",
                "latest_return": "2026-11-30",
                "block_on_exams": True,
            },
        },
    )
    assert res_after.status_code == 200
    data_after = res_after.json()
    assert len(data_after["recommendations"]) == 1
    assert data_after["recommendations"][0]["departure_date"] == "2026-11-29"
    assert data_after["recommendations"][0]["eligible"] is True
