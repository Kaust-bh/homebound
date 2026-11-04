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


def test_batch_1_and_batch_2_universal_filtering() -> None:
    """Verify that student selecting Batch 1 only gets Batch 1 practicals and shared lectures."""
    lec = AcademicSession(
        id="lec-shared",
        subject="Database Management Systems",
        session_type=SessionType.LECTURE,
        day=Weekday.MONDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
        parent_section="Section A",
        lab_batch="both",
    )
    b1_lab = AcademicSession(
        id="lab-b1",
        subject="DBMS Lab (Batch 1)",
        session_type=SessionType.PRACTICAL,
        day=Weekday.MONDAY,
        start_time=time(14, 0),
        end_time=time(16, 0),
        parent_section="Section A",
        lab_batch="1",
        original_subgroup="A1",
    )
    b2_lab = AcademicSession(
        id="lab-b2",
        subject="DBMS Lab (Batch 2)",
        session_type=SessionType.PRACTICAL,
        day=Weekday.MONDAY,
        start_time=time(16, 0),
        end_time=time(18, 0),
        parent_section="Section A",
        lab_batch="2",
        original_subgroup="A2",
    )
    semester = _make_semester([lec, b1_lab, b2_lab])

    # Student in Batch 1
    occ_b1 = generate_occurrences(
        semester, student_section="Section A", student_lab_batch="1"
    )
    b1_ids = [s.id for _, s in occ_b1]
    assert "lec-shared" in b1_ids
    assert "lab-b1" in b1_ids
    assert "lab-b2" not in b1_ids

    # Student in Batch 2
    occ_b2 = generate_occurrences(
        semester, student_section="Section A", student_lab_batch="2"
    )
    b2_ids = [s.id for _, s in occ_b2]
    assert "lec-shared" in b2_ids
    assert "lab-b2" in b2_ids
    assert "lab-b1" not in b2_ids


def test_section_a_and_section_h_isolation() -> None:
    """Verify that section A student is isolated from section H sessions."""
    sec_a_lec = AcademicSession(
        id="lec-a",
        subject="Physics",
        session_type=SessionType.LECTURE,
        day=Weekday.TUESDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
        parent_section="Section A",
        lab_batch="both",
    )
    sec_h_lec = AcademicSession(
        id="lec-h",
        subject="Chemistry",
        session_type=SessionType.LECTURE,
        day=Weekday.TUESDAY,
        start_time=time(9, 0),
        end_time=time(10, 0),
        parent_section="Section H",
        lab_batch="both",
    )
    semester = _make_semester([sec_a_lec, sec_h_lec])

    occ_a = generate_occurrences(semester, student_section="Section A")
    assert set(s.id for _, s in occ_a) == {"lec-a"}

    occ_h = generate_occurrences(semester, student_section="Section H")
    assert set(s.id for _, s in occ_h) == {"lec-h"}


def test_practical_with_unknown_batch_remains_active_until_confirmed() -> None:
    """Unknown batch applicability is not dropped so students do not miss classes unintentionally."""
    unknown_lab = AcademicSession(
        id="lab-unknown",
        subject="Workshop Practical",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(16, 0),
        parent_section="Section H",
        lab_batch="unknown",
    )
    semester = _make_semester([unknown_lab])

    occ_b1 = generate_occurrences(semester, student_lab_batch="1")
    assert any(s.id == "lab-unknown" for _, s in occ_b1)

    occ_b2 = generate_occurrences(semester, student_lab_batch="2")
    assert any(s.id == "lab-unknown" for _, s in occ_b2)


def test_case_1_section_h_with_confirmed_h1_h2_mapping() -> None:
    """1. Section H with confirmed H1/H2 mapping: preserves parent section, original subgroup, and confirmed universal batch."""
    from app.services.extraction.service import extract_file
    from app.services.extraction.schemas import ExtractionKind

    csv_data = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup\n"
        "Networks Lab,CS301,Monday,14:00,16:00,Practical,Lab 1,Dr. Rao,Section H,1,H1\n"
        "Microprocessors Lab,CS302,Tuesday,14:00,16:00,Practical,Lab 2,Dr. Sharma,Section H,2,H2\n"
    )
    result = extract_file("sec_h_confirmed.csv", csv_data.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 2

    s1, s2 = result.sessions
    assert s1.parent_section == "Section H"
    assert s1.original_subgroup == "H1"
    assert s1.lab_batch == "1"

    assert s2.parent_section == "Section H"
    assert s2.original_subgroup == "H2"
    assert s2.lab_batch == "2"

    # Confirmed mapping emits no ambiguous batch warnings
    assert not any(w.code == "ambiguous_lab_batch" for w in result.warnings)


def test_case_2_section_a_with_confirmed_a1_a2_mapping() -> None:
    """2. Section A with confirmed A1/A2 mapping: handled using identical universal model."""
    from app.services.extraction.service import extract_file
    from app.services.extraction.schemas import ExtractionKind

    csv_data = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup\n"
        "Chemistry Lab,CH101,Wednesday,14:00,16:00,Practical,Lab 3,Dr. Bose,Section A,1,A1\n"
        "Physics Lab,PH101,Thursday,14:00,16:00,Practical,Lab 4,Dr. Raman,Section A,2,A2\n"
    )
    result = extract_file("sec_a_confirmed.csv", csv_data.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 2

    s1, s2 = result.sessions
    assert s1.parent_section == "Section A"
    assert s1.original_subgroup == "A1"
    assert s1.lab_batch == "1"

    assert s2.parent_section == "Section A"
    assert s2.original_subgroup == "A2"
    assert s2.lab_batch == "2"

    assert not any(w.code == "ambiguous_lab_batch" for w in result.warnings)


def test_case_3_section_h_with_no_confirmed_mapping() -> None:
    """3. Section H with no confirmed mapping: preserves H1/H2, marks lab_batch as unknown, emits ambiguous_lab_batch."""
    from app.services.extraction.service import extract_file
    from app.services.extraction.schemas import ExtractionKind

    csv_data = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Batch\n"
        "Networks Lab,CS301,Monday,14:00,16:00,Practical,Lab 1,Dr. Rao,H1\n"
    )
    result = extract_file("sec_h_unconfirmed.csv", csv_data.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 1

    s = result.sessions[0]
    assert s.parent_section == "Section H"
    assert s.original_subgroup == "H1"
    # Never assumed without confirmation
    assert s.lab_batch == "unknown"
    assert any(w.code == "ambiguous_lab_batch" for w in result.warnings)


def test_case_4_section_a_with_no_confirmed_mapping() -> None:
    """4. Section A with no confirmed mapping: preserves A1/A2, marks lab_batch as unknown, emits ambiguous_lab_batch."""
    from app.services.extraction.service import extract_file
    from app.services.extraction.schemas import ExtractionKind

    csv_data = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Batch\n"
        "Physics Lab,PH101,Thursday,14:00,16:00,Practical,Lab 4,Dr. Raman,A2\n"
    )
    result = extract_file("sec_a_unconfirmed.csv", csv_data.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 1

    s = result.sessions[0]
    assert s.parent_section == "Section A"
    assert s.original_subgroup == "A2"
    assert s.lab_batch == "unknown"
    assert any(w.code == "ambiguous_lab_batch" for w in result.warnings)


def test_case_5_conflicting_subgroup_and_batch_metadata() -> None:
    """5. Conflicting subgroup and batch metadata: flags conflicts, forces unknown, requires manual review."""
    from app.services.extraction.service import extract_file
    from app.services.extraction.schemas import ExtractionKind

    csv_data = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup\n"
        "Conflict Lab,CS301,Monday,14:00,16:00,Practical,Lab 1,Dr. Smith,Section H,1,H2\n"
        "Section Conflict Lab,CS302,Tuesday,14:00,16:00,Practical,Lab 2,Dr. Jones,Section A,both,H1\n"
    )
    result = extract_file("conflict.csv", csv_data.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 2

    s1 = result.sessions[0]
    assert s1.lab_batch == "unknown"
    assert any("Conflicting lab batch metadata" in w for w in s1.warnings)

    s2 = result.sessions[1]
    assert any("Conflicting section metadata" in w for w in s2.warnings)


def test_case_6_shared_lectures_apply_to_both_batches() -> None:
    """6. Shared lectures: section-wide lectures apply equally to both Batch 1 and Batch 2 without bias."""
    shared_lec = AcademicSession(
        id="lec-shared",
        subject="Algorithms",
        session_type=SessionType.LECTURE,
        day=Weekday.WEDNESDAY,
        start_time=time(10, 0),
        end_time=time(11, 0),
        parent_section="Section H",
        lab_batch="both",
    )
    semester = _make_semester([shared_lec])

    occ_b1 = generate_occurrences(semester, student_section="Section H", student_lab_batch="1")
    occ_b2 = generate_occurrences(semester, student_section="Section H", student_lab_batch="2")

    assert set(s.id for _, s in occ_b1) == {"lec-shared"}
    assert set(s.id for _, s in occ_b2) == {"lec-shared"}


def test_case_7_batch_specific_practicals_isolation() -> None:
    """7. Batch-specific practicals: confirmed Batch 1 practical does not constrain Batch 2, and vice versa."""
    h1_lab = AcademicSession(
        id="lab-h1",
        subject="Microprocessors Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.MONDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
        parent_section="Section H",
        lab_batch="1",
        original_subgroup="H1",
    )
    h2_lab = AcademicSession(
        id="lab-h2",
        subject="Networks Lab",
        session_type=SessionType.PRACTICAL,
        day=Weekday.FRIDAY,
        start_time=time(14, 0),
        end_time=time(17, 0),
        parent_section="Section H",
        lab_batch="2",
        original_subgroup="H2",
    )
    semester = _make_semester([h1_lab, h2_lab])

    # Batch 1 student has NO commitments on Friday
    occ_b1 = generate_occurrences(semester, student_section="Section H", student_lab_batch="1")
    assert set(s.id for _, s in occ_b1) == {"lab-h1"}
    assert all(s.id != "lab-h2" for _, s in occ_b1)

    # Batch 2 student has NO commitments on Monday
    occ_b2 = generate_occurrences(semester, student_section="Section H", student_lab_batch="2")
    assert set(s.id for _, s in occ_b2) == {"lab-h2"}
    assert all(s.id != "lab-h1" for _, s in occ_b2)


def test_case_8_unknown_batch_applicability_conservative_handling() -> None:
    """8. Unknown batch applicability: practicals with unconfirmed batch remain active for all batches so absences are never masked."""
    unconfirmed_lab = AcademicSession(
        id="lab-unconfirmed",
        subject="Workshop Practical",
        session_type=SessionType.PRACTICAL,
        day=Weekday.WEDNESDAY,
        start_time=time(14, 0),
        end_time=time(16, 0),
        parent_section="Section H",
        lab_batch="unknown",
        original_subgroup="H1",
    )
    semester = _make_semester([unconfirmed_lab])

    # Must be active for Batch 1
    occ_b1 = generate_occurrences(semester, student_section="Section H", student_lab_batch="1")
    assert any(s.id == "lab-unconfirmed" for _, s in occ_b1)

    # Must ALSO remain active for Batch 2 until student explicitly confirms mapping
    occ_b2 = generate_occurrences(semester, student_section="Section H", student_lab_batch="2")
    assert any(s.id == "lab-unconfirmed" for _, s in occ_b2)
