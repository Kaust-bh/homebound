from __future__ import annotations

from datetime import date, time, timedelta
import pytest

from app.domain.models import (
    AcademicEvent,
    AcademicSession,
    EventType,
    OptimizationRequest,
    OptimizationResponse,
    Recommendation,
    Semester,
    SessionType,
    StudentImpact,
    TripPreferences,
    Weekday,
)
from app.domain.optimizer import generate_occurrences, optimize
from app.services.mit_manipal_calendar_data import MIT_MANIPAL_2026_2027_EVENTS
from app.services.extraction.files import parse_document
from app.services.extraction.timetable import extract_timetable


@pytest.fixture
def mit_manipal_calendar_events() -> list[AcademicEvent]:
    """Convert the official 45 seed events to domain AcademicEvent models."""
    events: list[AcademicEvent] = []
    for ev in MIT_MANIPAL_2026_2027_EVENTS:
        events.append(
            AcademicEvent(
                id=ev["id"],
                title=ev["title"],
                event_type=EventType(ev["event_type"]),
                start_date=ev["start_date"],
                end_date=ev["end_date"],
                start_time=ev.get("start_time"),
                end_time=ev.get("end_time"),
                student_impact=StudentImpact(ev["student_impact"]) if ev.get("student_impact") else None,
                session_cutoff_time=ev.get("session_cutoff_time"),
                timetable_override=Weekday(ev["timetable_override"].lower()) if ev.get("timetable_override") else None,
                notes=ev.get("notes"),
                source=ev.get("source"),
            )
        )
    return events


@pytest.fixture
def mit_semester_odd(mit_manipal_calendar_events: list[AcademicEvent]) -> Semester:
    """MIT Manipal Odd Semester 2026-27."""
    return Semester(
        id="mit-odd-2026-27",
        name="MIT Manipal Odd Semester 2026-27",
        start_date=date(2026, 7, 13),
        end_date=date(2026, 12, 21),
        sessions=[],
        events=mit_manipal_calendar_events,
    )


@pytest.fixture
def mit_academic_year(mit_manipal_calendar_events: list[AcademicEvent]) -> Semester:
    """Full MIT Manipal Academic Year 2026-27 covering both semesters."""
    return Semester(
        id="mit-ay-2026-27",
        name="MIT Manipal Academic Year 2026-27",
        start_date=date(2026, 7, 13),
        end_date=date(2027, 6, 30),
        sessions=[],
        events=mit_manipal_calendar_events,
    )


def test_scenario_1_and_2_cse_h2_student_with_h1_and_h2_practicals(mit_semester_odd: Semester):
    """Scenario 1 & 2: CSE H2 student has shared lecture and H2 practical.

    H1-only practicals are skipped for H2 student.
    """
    lecture = AcademicSession(
        id="lec-algo",
        subject="Design & Analysis of Algorithms",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
        parent_section="CSE H",
        subgroup=None,  # Shared across all subgroups
    )
    h1_lab = AcademicSession(
        id="lab-nw-h1",
        subject="Networks Lab (H1)",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
        parent_section="CSE H",
        subgroup="H1",  # H1 only
    )
    h2_lab = AcademicSession(
        id="lab-os-h2",
        subject="Operating Systems Lab (H2)",
        session_type=SessionType.PRACTICAL,
        day=Weekday.THURSDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
        parent_section="CSE H",
        subgroup="H2",  # H2 only
    )

    mit_semester_odd.sessions = [lecture, h1_lab, h2_lab]

    # Evaluate for H2 student: travel from Monday 2026-08-10 to Wednesday 2026-08-12 (3 days)
    # On Wednesday, only H1 lab occurs. H2 student is free!
    prefs_h2 = TripPreferences(
        duration_days=3,
        earliest_departure=date(2026, 8, 10),  # Mon
        latest_return=date(2026, 8, 12),       # Wed
        student_subgroup="H2",
        block_on_exams=True,
    )
    req = OptimizationRequest(semester=mit_semester_odd, preferences=prefs_h2)
    resp = optimize(req)
    assert len(resp.recommendations) > 0
    rec = resp.recommendations[0]

    # Only the Monday lecture was missed (1.0 pt), NOT the Wednesday H1 lab!
    assert rec.missed_lectures == 1
    assert rec.missed_practicals == 0
    assert rec.weighted_penalty == 1.0


def test_scenario_3_parallel_practical_batches(mit_semester_odd: Semester):
    """Scenario 3: H1 and H2 labs run concurrently on Wednesday 14:00-17:00."""
    h1_lab = AcademicSession(
        id="lab-parallel-h1",
        subject="Hardware Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
        room="Lab 3",
        subgroup="H1",
    )
    h2_lab = AcademicSession(
        id="lab-parallel-h2",
        subject="Software Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
        room="Lab 4",
        subgroup="H2",
    )
    mit_semester_odd.sessions = [h1_lab, h2_lab]

    # For an H2 student traveling on Wednesday 2026-08-19 to Thursday 2026-08-20 (2 days)
    prefs = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 8, 19),
        latest_return=date(2026, 8, 20),
        student_subgroup="H2",
    )
    resp = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs))
    assert len(resp.recommendations) == 1
    rec = resp.recommendations[0]
    # Only 1 lab missed (H2 lab), exactly 4.0 penalty, not 8.0!
    assert rec.missed_practicals == 1
    assert rec.weighted_penalty == 4.0
    assert rec.missed_sessions[0].subject == "Software Lab"


def test_scenario_4_multiple_labs_same_day(mit_semester_odd: Semester):
    """Scenario 4: Multiple labs on the same day for a student."""
    lab1 = AcademicSession(
        id="lab-morning",
        subject="Data Structures Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.TUESDAY,
        start_time=time(9, 0),
        end_time=time(12, 0),
        subgroup="H2",
    )
    lab2 = AcademicSession(
        id="lab-afternoon",
        subject="Web Tech Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.TUESDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
        subgroup="H2",
    )
    mit_semester_odd.sessions = [lab1, lab2]

    prefs = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 8, 18),  # Tue
        latest_return=date(2026, 8, 19),       # Wed
        student_subgroup="H2",
    )
    resp = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs))
    rec = resp.recommendations[0]
    # 2 labs missed = 2 * 4.0 = 8.0 points
    assert rec.missed_practicals == 2
    assert rec.weighted_penalty == 8.0


def test_scenario_5_saturday_timetable_override(mit_academic_year: Semester):
    """Scenario 5: All 4 approved Saturday timetable overrides independently verified.

    On each of these dates, the regular weekday classes are NOT scheduled,
    and Saturday classes ARE scheduled instead:
    - 2026-09-02 (Wednesday) -> mit-2026-27-003
    - 2026-09-15 (Tuesday)   -> mit-2026-27-006
    - 2027-03-15 (Monday)    -> mit-2026-27-029
    - 2027-04-13 (Tuesday)   -> mit-2026-27-035
    """
    mon_lecture = AcademicSession(
        id="mon-regular-lec",
        subject="Monday Regular Lecture",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    tue_lecture = AcademicSession(
        id="tue-regular-lec",
        subject="Tuesday Regular Lecture",
        session_type=SessionType.LECTURE,
        day=Weekday.TUESDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    wed_lecture = AcademicSession(
        id="wed-regular-lec",
        subject="Wednesday Regular Lecture",
        session_type=SessionType.LECTURE,
        day=Weekday.WEDNESDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    sat_lab = AcademicSession(
        id="sat-special-lab",
        subject="Saturday Special Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.SATURDAY,
        start_time=time(9, 0),
        end_time=time(12, 0),
    )
    mit_academic_year.sessions = [mon_lecture, tue_lecture, wed_lecture, sat_lab]

    override_test_cases = [
        (date(2026, 9, 2), "Wednesday Regular Lecture"),
        (date(2026, 9, 15), "Tuesday Regular Lecture"),
        (date(2027, 3, 15), "Monday Regular Lecture"),
        (date(2027, 4, 13), "Tuesday Regular Lecture"),
    ]

    for ov_date, expected_suppressed_lecture in override_test_cases:
        prefs = TripPreferences(
            duration_days=2,
            earliest_departure=ov_date,
            latest_return=ov_date + timedelta(days=1),
            block_on_exams=False,
        )
        resp = optimize(OptimizationRequest(semester=mit_academic_year, preferences=prefs))
        assert len(resp.recommendations) >= 1, f"No recommendations for {ov_date}"
        rec = resp.recommendations[0]

        # On the override date itself, Saturday lab MUST be missed, and weekday lecture MUST NOT be scheduled
        ov_missed = [s for s in rec.missed_sessions if s.date == ov_date]
        ov_missed_names = [s.subject for s in ov_missed]
        assert "Saturday Special Lab" in ov_missed_names, f"Failed on {ov_date}: Saturday lab not scheduled"
        assert expected_suppressed_lecture not in ov_missed_names, f"Failed on {ov_date}: {expected_suppressed_lecture} was not overridden"
        # The academic penalty incurred on the override date is exactly 4.0 (for the 1 practical)
        ov_penalty = sum(s.weight for s in ov_missed)
        assert ov_penalty == 4.0


def test_scenario_6_missing_or_ambiguous_subgroup(mit_semester_odd: Semester):
    """Scenario 6: Practical with missing subgroup is retained for all students unless specified."""
    unassigned_lab = AcademicSession(
        id="lab-unassigned",
        subject="Common General Workshop",
        session_type=SessionType.PRACTICAL,
        day=Weekday.FRIDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
        subgroup=None,  # No subgroup
    )
    mit_semester_odd.sessions = [unassigned_lab]

    # Student specifies H2
    prefs = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 8, 21),  # Fri
        latest_return=date(2026, 8, 22),       # Sat
        student_subgroup="H2",
    )
    resp = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs))
    rec = resp.recommendations[0]
    # Unassigned lab applies to all students
    assert rec.missed_practicals == 1
    assert rec.weighted_penalty == 4.0


def test_scenario_7_overlapping_sessions(mit_semester_odd: Semester):
    """Scenario 7: Overlapping sessions are both enumerated cleanly without crash."""
    lec1 = AcademicSession(
        id="lec-ov-1",
        subject="Elective A",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    lec2 = AcademicSession(
        id="lec-ov-2",
        subject="Elective B",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(10, 30),
        end_time=time(11, 30),
    )
    mit_semester_odd.sessions = [lec1, lec2]

    prefs = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 8, 24),  # Mon
        latest_return=date(2026, 8, 25),       # Tue
    )
    resp = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs))
    rec = resp.recommendations[0]
    assert rec.missed_lectures == 2
    assert rec.weighted_penalty == 2.0


def test_scenario_8_unusual_time_formats_parsing():
    """Scenario 8: Timetable CSV with unusual time formats."""
    csv_text = """Subject,Day,Start,End,Type
Calculus,Monday,9:00,10.00,Lecture
Physics,Tuesday,14:00:00,15:30:00,Lecture
Workshop,Wednesday,2:00 PM,4:00 PM,Practical
"""
    parsed_doc = parse_document("odd_times.csv", csv_text.encode("utf-8"))
    sessions, warnings = extract_timetable(parsed_doc)

    assert len(sessions) == 3
    assert sessions[0].start_time == "09:00:00"
    assert sessions[0].end_time == "10:00:00"
    assert sessions[1].start_time == "14:00:00"
    assert sessions[1].end_time == "15:30:00"
    assert sessions[2].start_time == "14:00:00"
    assert sessions[2].end_time == "16:00:00"


def test_scenario_9_examination_blocking_and_scoring(mit_semester_odd: Semester):
    """Scenario 9: Examination sessions incur 15x weight and block windows when block_on_exams=True."""
    exam_session = AcademicSession(
        id="exam-in-class",
        subject="Mid-Semester Exam",
        session_type=SessionType.EXAMINATION,
        day=Weekday.THURSDAY,
        start_time=time(10, 0),
        end_time=time(12, 0),
    )
    mit_semester_odd.sessions = [exam_session]

    # When block_on_exams is True, the window overlapping Thursday is rejected
    prefs_blocked = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 8, 27),  # Thu
        latest_return=date(2026, 8, 28),       # Fri
        block_on_exams=True,
    )
    resp_blocked = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs_blocked))
    assert len(resp_blocked.recommendations) == 0
    assert resp_blocked.windows_rejected > 0

    # When block_on_exams is False, window is eligible with weight 15.0
    prefs_allowed = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 8, 27),
        latest_return=date(2026, 8, 28),
        block_on_exams=False,
    )
    resp_allowed = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs_allowed))
    assert len(resp_allowed.recommendations) == 1
    assert resp_allowed.recommendations[0].missed_assessments == 1
    assert resp_allowed.recommendations[0].weighted_penalty == 15.0


def test_scenario_10_dates_outside_detected_semester(mit_semester_odd: Semester):
    """Scenario 10: Date-specific sessions outside the semester are safely ignored."""
    outside_session = AcademicSession(
        id="outside-sess",
        subject="Summer Camp Prior to Semester",
        session_type=SessionType.LECTURE,
        date=date(2026, 6, 15),  # Before semester start 2026-07-13
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    mit_semester_odd.sessions = [outside_session]

    occurrences = generate_occurrences(mit_semester_odd)
    # The session on 2026-06-15 must not appear in semester occurrences
    assert len(occurrences) == 0


def test_tech_tatva_and_revels_cutoff_rules(mit_semester_odd: Semester):
    """Verify Tech Tatva rule: sessions at or after 13:00 are cancelled on Oct 14-16."""
    morning_lec = AcademicSession(
        id="tt-morning",
        subject="Morning Lecture",
        session_type=SessionType.LECTURE,
        day=Weekday.WEDNESDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
    )
    afternoon_lab = AcademicSession(
        id="tt-afternoon",
        subject="Afternoon Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
    )
    mit_semester_odd.sessions = [morning_lec, afternoon_lab]

    # Wednesday 2026-10-14 is Tech Tatva Day 1
    occurrences = generate_occurrences(mit_semester_odd)
    oct14_sessions = [sess for day, sess in occurrences if day == date(2026, 10, 14)]

    # Morning lecture is preserved; afternoon lab is cancelled!
    assert len(oct14_sessions) == 1
    assert oct14_sessions[0].subject == "Morning Lecture"


def test_utsav_does_not_cancel_classes():
    """Verify UTSAV (2027-04-07 to 2027-04-09) does not cancel normal classes."""
    even_events = [
        AcademicEvent(
            id=ev["id"],
            title=ev["title"],
            event_type=EventType(ev["event_type"]),
            start_date=ev["start_date"],
            end_date=ev["end_date"],
            student_impact=StudentImpact(ev["student_impact"]) if ev.get("student_impact") else None,
            session_cutoff_time=ev.get("session_cutoff_time"),
            timetable_override=Weekday(ev["timetable_override"].lower()) if ev.get("timetable_override") else None,
            notes=ev.get("notes"),
        )
        for ev in MIT_MANIPAL_2026_2027_EVENTS
    ]

    even_semester = Semester(
        id="mit-even-2026-27",
        name="MIT Manipal Even Semester 2026-27",
        start_date=date(2027, 1, 4),
        end_date=date(2027, 6, 26),
        sessions=[
            AcademicSession(
                id="utsav-afternoon-lab",
                subject="Microprocessors Lab",
                session_type=SessionType.PRACTICAL,
                day=Weekday.WEDNESDAY,
                start_time=time(14, 0),
                end_time=time(17, 0),
            )
        ],
        events=even_events,
    )

    # Wednesday 2027-04-07 is during UTSAV
    occurrences = generate_occurrences(even_semester)
    apr7_sessions = [sess for day, sess in occurrences if day == date(2027, 4, 7)]

    # UTSAV does NOT cancel classes; lab remains scheduled!
    assert len(apr7_sessions) == 1
    assert apr7_sessions[0].subject == "Microprocessors Lab"


def test_tentative_retest_window_does_not_block_travel(mit_semester_odd: Semester):
    """Verify tentative re-test window (mit-2026-27-012) does not block travel windows."""
    # Travel from Oct 22 to Oct 25 (inside tentative re-test window Oct 19 - Nov 6)
    prefs = TripPreferences(
        duration_days=4,
        earliest_departure=date(2026, 10, 22),
        latest_return=date(2026, 10, 25),
        block_on_exams=True,
    )
    resp = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs))
    # Must NOT be blocked by the tentative re-test window
    assert len(resp.recommendations) > 0


def test_odd_semester_endsem_exams_nov_14_to_nov_28_inclusive(mit_semester_odd: Semester):
    """Verify Odd semester End-semester Exams run Nov 14 to Nov 28, 2026, inclusive.

    1. November 14 is an exam day and is blocked when block_on_exams=True.
    2. November 28 is an exam day and is blocked when block_on_exams=True.
    3. Entire period Nov 14 - Nov 28 is blocked when block_on_exams=True.
    4. When block_on_exams=False, November 28 incurs the 15x exam penalty.
    5. Travel window immediately after November 28 (Nov 29 - Nov 30) is NOT blocked.
    """
    sample_lec = AcademicSession(
        id="sample-mon-lec",
        subject="Engineering Ethics",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
    )
    mit_semester_odd.sessions = [sample_lec]

    # Check 1: Window overlapping first day Nov 14 (Nov 13-15) blocked
    prefs_start = TripPreferences(
        duration_days=3,
        earliest_departure=date(2026, 11, 13),
        latest_return=date(2026, 11, 15),
        block_on_exams=True,
    )
    resp_start = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs_start))
    assert len(resp_start.recommendations) == 0
    assert resp_start.windows_rejected > 0

    # Check 2: Window overlapping last day Nov 28 (Nov 27-29) blocked
    prefs_end = TripPreferences(
        duration_days=3,
        earliest_departure=date(2026, 11, 27),
        latest_return=date(2026, 11, 29),
        block_on_exams=True,
    )
    resp_end = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs_end))
    assert len(resp_end.recommendations) == 0
    assert resp_end.windows_rejected > 0

    # Check 3: Window exactly starting on Nov 28 (Nov 28-29, 2 days) blocked
    prefs_exact_28 = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 11, 28),
        latest_return=date(2026, 11, 29),
        block_on_exams=True,
    )
    resp_exact_28 = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs_exact_28))
    assert len(resp_exact_28.recommendations) == 0
    assert resp_exact_28.windows_rejected == 1

    # Check 4: When block_on_exams=False, Nov 28 is allowed but incurs 15.0 exam penalty
    prefs_allowed = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 11, 28),
        latest_return=date(2026, 11, 29),
        block_on_exams=False,
    )
    resp_allowed = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs_allowed))
    assert len(resp_allowed.recommendations) == 1
    rec = resp_allowed.recommendations[0]
    assert rec.missed_assessments == 1
    assert rec.weighted_penalty == 15.0

    # Check 5: Window after Nov 28 (Nov 29-30) is NOT blocked
    prefs_after = TripPreferences(
        duration_days=2,
        earliest_departure=date(2026, 11, 29),
        latest_return=date(2026, 11, 30),
        block_on_exams=True,
    )
    resp_after = optimize(OptimizationRequest(semester=mit_semester_odd, preferences=prefs_after))
    assert len(resp_after.recommendations) == 1
    assert resp_after.recommendations[0].eligible is True
