from __future__ import annotations

from datetime import date, time
import pytest

from app.domain.models import (
    AcademicSession,
    DEFAULT_SESSION_WEIGHTS,
    OptimizationRequest,
    Semester,
    SessionType,
    TripPreferences,
    Weekday,
)
from app.domain.optimizer import generate_occurrences, optimize


def _make_semester(sessions: list[AcademicSession]) -> Semester:
    return Semester(
        id="sem-2026-test",
        name="Test Semester",
        start_date=date(2026, 10, 1),
        end_date=date(2026, 10, 31),
        sessions=sessions,
        events=[],
    )


def test_h1_student_counts_h1_practical() -> None:
    h1_lab = AcademicSession(
        id="lab-h1",
        subject="Networks Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.MONDAY,
        start_time=time(14, 0),
        end_time=time(16, 0),
        parent_section="Section H",
        subgroup="H1",
    )
    semester = _make_semester([h1_lab])
    prefs = TripPreferences(
        duration_days=3,
        earliest_departure=date(2026, 10, 5),
        latest_return=date(2026, 10, 7),
        student_subgroup="H1",
    )
    occurrences = generate_occurrences(semester, student_subgroup="H1")
    assert len(occurrences) > 0
    assert any(s.id == "lab-h1" for _, s in occurrences)

    req = OptimizationRequest(semester=semester, preferences=prefs)
    res = optimize(req)
    assert len(res.recommendations) > 0
    rec = res.recommendations[0]
    assert rec.missed_practicals == 1
    assert rec.weighted_penalty == DEFAULT_SESSION_WEIGHTS[SessionType.PRACTICAL]
    assert rec.weighted_penalty == 4.0


def test_h2_student_counts_h2_practical() -> None:
    h2_lab = AcademicSession(
        id="lab-h2",
        subject="Database Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.TUESDAY,
        start_time=time(14, 0),
        end_time=time(16, 0),
        parent_section="Section H",
        subgroup="H2",
    )
    semester = _make_semester([h2_lab])
    occurrences = generate_occurrences(semester, student_subgroup="H2")
    assert any(s.id == "lab-h2" for _, s in occurrences)

    prefs = TripPreferences(
        duration_days=3,
        earliest_departure=date(2026, 10, 6),
        latest_return=date(2026, 10, 8),
        student_subgroup="H2",
    )
    req = OptimizationRequest(semester=semester, preferences=prefs)
    res = optimize(req)
    assert res.recommendations[0].missed_practicals == 1
    assert res.recommendations[0].weighted_penalty == 4.0


def test_h2_student_during_h1_only_practical_does_not_count() -> None:
    h1_lab = AcademicSession(
        id="lab-h1",
        subject="Networks Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.MONDAY,
        start_time=time(14, 0),
        end_time=time(16, 0),
        parent_section="Section H",
        subgroup="H1",
    )
    semester = _make_semester([h1_lab])
    occurrences = generate_occurrences(semester, student_subgroup="H2")
    # H2 student has free time during H1 practical
    assert len(occurrences) == 0

    prefs = TripPreferences(
        duration_days=3,
        earliest_departure=date(2026, 10, 5),
        latest_return=date(2026, 10, 7),
        student_subgroup="H2",
    )
    req = OptimizationRequest(semester=semester, preferences=prefs)
    res = optimize(req)
    rec = res.recommendations[0]
    assert rec.missed_practicals == 0
    assert rec.weighted_penalty == 0.0


def test_shared_lecture_counts_for_all_subgroups() -> None:
    shared_lecture = AcademicSession(
        id="lec-math",
        subject="Mathematics III",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
        parent_section="Section H",
        subgroup=None,  # Section-wide lecture
    )
    semester = _make_semester([shared_lecture])

    # Should count for H1
    occ_h1 = generate_occurrences(semester, student_subgroup="H1")
    assert len(occ_h1) > 0
    assert occ_h1[0][1].id == "lec-math"

    # Should count for H2
    occ_h2 = generate_occurrences(semester, student_subgroup="H2")
    assert len(occ_h2) > 0
    assert occ_h2[0][1].id == "lec-math"

    # Weight of 1 lecture must be 1.0
    prefs = TripPreferences(
        duration_days=3,
        earliest_departure=date(2026, 10, 5),
        latest_return=date(2026, 10, 7),
        student_subgroup="H2",
    )
    res = optimize(OptimizationRequest(semester=semester, preferences=prefs))
    assert res.recommendations[0].missed_lectures == 1
    assert res.recommendations[0].weighted_penalty == 1.0


def test_practical_with_missing_subgroup_metadata_is_not_silently_discarded() -> None:
    generic_lab = AcademicSession(
        id="lab-generic",
        subject="Physics Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
        subgroup=None,  # Unspecified subgroup
    )
    semester = _make_semester([generic_lab])
    occurrences = generate_occurrences(semester, student_subgroup="H2")
    # Must not be silently dropped
    assert any(s.id == "lab-generic" for _, s in occurrences)


def test_parallel_subgroup_sessions_isolated_correctly() -> None:
    h1_lab = AcademicSession(
        id="lab-h1",
        subject="Microprocessors Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.THURSDAY,
        start_time=time(14, 0),
        end_time=time(16, 0),
        subgroup="H1",
    )
    h2_lab = AcademicSession(
        id="lab-h2",
        subject="Software Engineering Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.THURSDAY,
        start_time=time(14, 0),
        end_time=time(16, 0),
        subgroup="H2",
    )
    semester = _make_semester([h1_lab, h2_lab])

    # H1 student only gets H1 lab
    occ_h1 = generate_occurrences(semester, student_subgroup="H1")
    assert all(s.id != "lab-h2" for _, s in occ_h1)
    assert any(s.id == "lab-h1" for _, s in occ_h1)

    # H2 student only gets H2 lab
    occ_h2 = generate_occurrences(semester, student_subgroup="H2")
    assert all(s.id != "lab-h1" for _, s in occ_h2)
    assert any(s.id == "lab-h2" for _, s in occ_h2)


def test_centralized_weights_and_explanation_breakdown() -> None:
    lecture = AcademicSession(
        id="lec-1", subject="Algorithms", session_type=SessionType.LECTURE,
        day=Weekday.FRIDAY, start_time=time(9, 0), end_time=time(10, 0),
    )
    practical = AcademicSession(
        id="lab-1", subject="Algorithms Lab", session_type=SessionType.PRACTICAL,
        day=Weekday.FRIDAY, start_time=time(14, 0), end_time=time(16, 0),
    )
    exam = AcademicSession(
        id="exam-1", subject="Algorithms Midsem", session_type=SessionType.EXAMINATION,
        date=date(2026, 10, 9), start_time=time(10, 0), end_time=time(12, 0),
    )
    semester = _make_semester([lecture, practical, exam])
    prefs = TripPreferences(
        duration_days=3,
        earliest_departure=date(2026, 10, 9),
        latest_return=date(2026, 10, 11),
        block_on_exams=False,
    )
    res = optimize(OptimizationRequest(semester=semester, preferences=prefs))
    rec = res.recommendations[0]
    assert rec.missed_lectures == 1
    assert rec.missed_practicals == 1
    assert rec.missed_assessments == 1
    # 1 lecture (1) + 1 practical (4) + 1 exam (15) = 20 points
    assert rec.weighted_penalty == 20.0
    assert "1 lecture(s)" in rec.explanation
    assert "1 practical(s)" in rec.explanation
    assert "20" in rec.explanation
