from __future__ import annotations

import csv
import io
from datetime import date

import pytest
from openpyxl import Workbook
from pydantic import ValidationError
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle

from app.domain.models import EventType, SessionType, Weekday
from app.services.extraction.files import DocumentError, parse_document
from app.services.extraction.schemas import ExtractionKind
from app.services.extraction.service import extract_file


def make_pdf(table: list[list[str]]) -> bytes:
    buffer = io.BytesIO()
    document = SimpleDocTemplate(buffer, pagesize=letter)
    grid = Table(table, repeatRows=1)
    grid.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.6, colors.black),
        ("BACKGROUND", (0, 0), (-1, 0), colors.lightgrey),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    document.build([grid])
    return buffer.getvalue()


def make_csv(rows: list[list[str]]) -> bytes:
    buffer = io.StringIO()
    csv.writer(buffer).writerows(rows)
    return buffer.getvalue().encode()


def test_csv_long_timetable_extracts_model_fields_and_source() -> None:
    content = make_csv([
        ["Subject", "Code", "Day", "Start Time", "End Time", "Type", "Room", "Faculty", "Batch"],
        ["Calculus", "MATH101", "Monday", "09:00", "10:00", "Lecture", "Room 1", "Prof Sample", "B1"],
    ])
    result = extract_file("timetable.csv", content, ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 1
    session = result.sessions[0]
    assert session.subject == "Calculus"
    assert session.subject_code == "MATH101"
    assert session.day == Weekday.MONDAY
    assert session.session_type == SessionType.LECTURE
    assert session.room == "Room 1"
    assert session.faculty == "Prof Sample"
    assert session.batch == "B1"
    assert session.source and session.source.row == 2


def test_multiple_classes_in_one_grid_cell_are_separate_and_flagged() -> None:
    content = make_csv([
        ["Time", "Monday", "Tuesday"],
        ["09:00-10:00", "MATH101 Calculus (Lecture)\nCS102 Systems (Lab)", ""],
    ])
    result = extract_file("grid.csv", content, ExtractionKind.TIMETABLE)
    assert [item.subject_code for item in result.sessions] == ["MATH101", "CS102"]
    assert result.sessions[0].session_type == SessionType.LECTURE
    assert result.sessions[1].session_type == SessionType.PRACTICAL
    assert any(w.code == "shared_cell_time" for w in result.warnings)


def test_merged_excel_time_cell_is_carried_across_rows() -> None:
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["Time", "Monday", "Tuesday"])
    sheet.append(["09:00-10:00", "MATH101 Calculus (Lecture)", ""])
    sheet.append([None, "", "PHYS102 Physics (Tutorial)"])
    sheet.merge_cells("A2:A3")
    buffer = io.BytesIO()
    workbook.save(buffer)
    result = extract_file("week.xlsx", buffer.getvalue(), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 2
    assert result.sessions[0].day == Weekday.MONDAY
    assert result.sessions[1].day == Weekday.TUESDAY
    assert result.sessions[1].start_time == "09:00:00"
    assert result.sessions[1].source and result.sessions[1].source.sheet == "Sheet"


def test_pdf_timetable_with_table_and_multiple_classes_is_parsed() -> None:
    content = make_pdf([
        ["Time", "Monday", "Tuesday"],
        ["09:00-10:00", "MATH101 Calculus (Lecture)\nCS102 Systems (Lab)", "PHYS103 Physics (Tutorial)"],
    ])
    result = extract_file("sample.pdf", content, ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 3
    assert result.sessions[2].session_type == SessionType.TUTORIAL
    assert result.sessions[0].source and result.sessions[0].source.page == 1


def test_pdf_calendar_table_preserves_date_range_and_classification() -> None:
    content = make_pdf([
        ["Start Date", "End Date", "Event", "Category"],
        ["12 Mar 2027", "18 Mar 2027", "Spring recess", "Academic break"],
        ["20 Mar 2027", "20 Mar 2027", "Assignment deadline", "Assignment"],
    ])
    result = extract_file("calendar.pdf", content, ExtractionKind.CALENDAR)
    assert len(result.events) == 2
    assert result.events[0].start_date == "2027-03-12"
    assert result.events[0].end_date == "2027-03-18"
    assert result.events[0].event_type == EventType.HOLIDAY
    assert result.events[1].event_type == EventType.ASSIGNMENT


def test_calendar_csv_extracts_assessment_and_range() -> None:
    content = make_csv([
        ["Start Date", "End Date", "Event", "Type"],
        ["2027-04-02", "2027-04-05", "Midterm examinations", "Midterm"],
        ["2027-04-08", "2027-04-08", "Quiz 1", "Quiz"],
    ])
    result = extract_file("calendar.csv", content, ExtractionKind.CALENDAR)
    assert result.events[0].start_date == "2027-04-02"
    assert result.events[0].end_date == "2027-04-05"
    assert result.events[0].event_type == EventType.EXAMINATION
    assert result.events[1].event_type == EventType.QUIZ


def test_excel_calendar_supports_inline_multi_day_date_ranges() -> None:
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["Date", "Event", "Category"])
    sheet.append(["12 Mar 2027 - 18 Mar 2027", "Reading week", "Academic break"])
    buffer = io.BytesIO()
    workbook.save(buffer)
    result = extract_file("calendar.xlsx", buffer.getvalue(), ExtractionKind.CALENDAR)
    assert result.events[0].start_date == "2027-03-12"
    assert result.events[0].end_date == "2027-03-18"
    assert result.events[0].event_type == EventType.HOLIDAY


def test_ambiguous_calendar_date_is_not_guessed() -> None:
    content = make_csv([
        ["Date", "Event", "Category"],
        ["03/04/2027", "Midterm", "Examination"],
    ])
    result = extract_file("ambiguous.csv", content, ExtractionKind.CALENDAR)
    assert result.events[0].start_date is None
    assert any("ambiguous" in warning.message for warning in result.warnings)
    assert any("ambiguous" in warning for warning in result.events[0].warnings)


def test_missing_timetable_values_remain_blank_with_review_warnings() -> None:
    content = make_csv([
        ["Subject", "Day", "Start Time", "End Time", "Type"],
        ["", "Monday", "09:00", "", ""],
    ])
    result = extract_file("missing.csv", content, ExtractionKind.TIMETABLE)
    draft = result.sessions[0]
    assert draft.subject is None
    assert draft.end_time is None
    assert draft.session_type is None
    assert len(draft.warnings) >= 2


def test_duplicate_sessions_are_kept_and_marked() -> None:
    content = make_csv([
        ["Subject", "Day", "Start Time", "End Time", "Type"],
        ["Calculus", "Monday", "09:00", "10:00", "Lecture"],
        ["Calculus", "Monday", "09:00", "10:00", "Lecture"],
    ])
    result = extract_file("duplicate.csv", content, ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 2
    assert any(w.code == "possible_duplicate" for w in result.warnings)


@pytest.mark.parametrize(("file_name", "content", "message"), [
    ("table.docx", b"data", "Unsupported file type"),
    ("table.pdf", b"not a pdf", "not a valid PDF"),
    ("table.xlsx", b"not an xlsx", "not a valid Excel workbook"),
    ("table.csv", b"\xff\xfe", "UTF-8"),
])
def test_invalid_documents_return_clear_errors(file_name: str, content: bytes, message: str) -> None:
    with pytest.raises(DocumentError, match=message):
        parse_document(file_name, content)


def test_timetable_extraction_records_are_drafts_until_verified() -> None:
    content = make_csv([
        ["Subject", "Day", "Start", "End", "Type"],
        ["Calculus", "Monday", "09:00", "10:00", "Lecture"],
    ])
    result = extract_file("table.csv", content, ExtractionKind.TIMETABLE)
    assert result.status.value == "needs_review"
    assert result.verified_sessions is None


def test_ai_prompt_csv_schema_and_sample_parses_cleanly() -> None:
    csv_text = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup\n"
        "Computer Systems,CS201,Monday,09:00,10:30,Lecture,Hall A,Dr. Ada Lovelace,Section H,both,\n"
        "Operating Systems Lab,CS202,Tuesday,14:00,16:00,Practical,Lab 3,Prof. Alan Turing,Section H,1,H1\n"
        "Linear Algebra,MATH205,Wednesday,11:00,12:00,Tutorial,Room 102,Dr. Carl Gauss,Section H,both,\n"
        "Computer Networks,CS203,Thursday,10:00,11:30,Lecture,Hall B,Dr. Claude Shannon,Section H,both,\n"
        "Software Engineering Workshop,CS204,Friday,13:30,15:30,Lab,Lab 1,Dr. Grace Hopper,Section A,1,Group A\n"
    )
    result = extract_file("ai_timetable.csv", csv_text.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 5
    assert not result.warnings

    s1 = result.sessions[0]
    assert s1.subject == "Computer Systems"
    assert s1.subject_code == "CS201"
    assert s1.day == Weekday.MONDAY
    assert s1.start_time == "09:00:00"
    assert s1.end_time == "10:30:00"
    assert s1.session_type == SessionType.LECTURE
    assert s1.room == "Hall A"
    assert s1.faculty == "Dr. Ada Lovelace"
    assert s1.batch is None

    s2 = result.sessions[1]
    assert s2.subject == "Operating Systems Lab"
    assert s2.subject_code == "CS202"
    assert s2.day == Weekday.TUESDAY
    assert s2.start_time == "14:00:00"
    assert s2.end_time == "16:00:00"
    assert s2.session_type == SessionType.PRACTICAL
    assert s2.room == "Lab 3"
    assert s2.faculty == "Prof. Alan Turing"
    assert s2.parent_section == "Section H"
    assert s2.lab_batch == "1"
    assert s2.original_subgroup == "H1"

    s3 = result.sessions[2]
    assert s3.subject == "Linear Algebra"
    assert s3.subject_code == "MATH205"
    assert s3.day == Weekday.WEDNESDAY
    assert s3.start_time == "11:00:00"
    assert s3.end_time == "12:00:00"
    assert s3.session_type == SessionType.TUTORIAL
    assert s3.room == "Room 102"
    assert s3.faculty == "Dr. Carl Gauss"

    s4 = result.sessions[3]
    assert s4.subject == "Computer Networks"
    assert s4.subject_code == "CS203"
    assert s4.day == Weekday.THURSDAY
    assert s4.start_time == "10:00:00"
    assert s4.end_time == "11:30:00"
    assert s4.session_type == SessionType.LECTURE

    s5 = result.sessions[4]
    assert s5.subject == "Software Engineering Workshop"
    assert s5.subject_code == "CS204"
    assert s5.day == Weekday.FRIDAY
    assert s5.start_time == "13:30:00"
    assert s5.end_time == "15:30:00"
    assert s5.session_type == SessionType.PRACTICAL
    assert s5.room == "Lab 1"
    assert s5.faculty == "Dr. Grace Hopper"
    assert s5.parent_section == "Section A"
    assert s5.lab_batch == "1"
    assert s5.original_subgroup == "Group A"


def test_extraction_with_section_lab_batch_and_original_subgroup() -> None:
    csv_text = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup\n"
        "Data Structures,CS101,Monday,09:00,10:00,Lecture,AB5 201,Dr. Rao,Section H,both,\n"
        "Data Structures Lab,CS102,Tuesday,14:00,16:00,Practical,Lab 1,Dr. Rao,Section H,1,H1\n"
        "Data Structures Lab,CS102,Tuesday,16:00,18:00,Practical,Lab 2,Dr. Rao,Section H,2,H2\n"
        "Physics Lab,PH102,Wednesday,14:00,16:00,Practical,Physics Lab,Dr. Bose,Section H,unknown,\n"
    )
    result = extract_file("v21_timetable.csv", csv_text.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 4

    s1, s2, s3, s4 = result.sessions
    # Lecture: both batches
    assert s1.parent_section == "Section H"
    assert s1.lab_batch == "both"

    # Lab 1: Batch 1, subgroup H1
    assert s2.parent_section == "Section H"
    assert s2.lab_batch == "1"
    assert s2.original_subgroup == "H1"

    # Lab 2: Batch 2, subgroup H2
    assert s3.parent_section == "Section H"
    assert s3.lab_batch == "2"
    assert s3.original_subgroup == "H2"

    # Lab 4: Unknown batch, emits ambiguous_lab_batch warning
    assert s4.lab_batch == "unknown"
    assert any(w.code == "ambiguous_lab_batch" for w in result.warnings)


def test_zero_input_batch_resolution_across_llm_output_variations() -> None:
    """LLMs emit varied MIT Manipal batch labels (B1/B2 under Section H, Group 1/2, Batch I/II, H1/H2 with unknown Lab_Batch)."""
    csv_text = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup\n"
        "Operating Systems Lab,CSL202,Monday,14:00,16:30,Practical,Lab 1,Dr. Rao,Section H,1,B1\n"
        "Database Lab,CSL203,Monday,14:00,16:30,Practical,Lab 2,Dr. Shah,Section H,2,B2\n"
        "Networks Lab,CSL204,Tuesday,09:00,11:30,Practical,Lab 3,Dr. Nair,Section H,unknown,H1\n"
        "Algorithms Lab (H2),CSL205,Tuesday,14:00,16:30,Practical,Lab 4,Dr. Nair,Section H,,\n"
        "Microprocessors Lab,CSL206,Wednesday,14:00,16:30,Practical,Lab 1,Dr. Iyer,Section H,Batch I,Group 1\n"
        "Embedded Lab,CSL207,Wednesday,14:00,16:30,Practical,Lab 2,Dr. Iyer,Section H,Batch II,Group 2\n"
        "Common Workshop,ME101,Thursday,14:00,16:30,Practical,Workshop 1,Dr. Das,Section H,B1 & B2,\n"
        "Unlabeled Lab,CSL299,Friday,14:00,16:30,Practical,Lab 1,Dr. Sen,Section H,,\n"
    )
    result = extract_file("llm_variations.csv", csv_text.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 8

    # B1/B2 under Section H must NOT trigger false section conflict with Section B
    assert result.sessions[0].lab_batch == "1"
    assert result.sessions[0].parent_section == "Section H"
    assert not result.sessions[0].warnings

    assert result.sessions[1].lab_batch == "2"
    assert result.sessions[1].parent_section == "Section H"
    assert not result.sessions[1].warnings

    # Even if LLM wrote Lab_Batch="unknown", Original_Subgroup="H1" resolves automatically to "1"
    assert result.sessions[2].lab_batch == "1"
    assert result.sessions[2].original_subgroup == "H1"
    assert not result.sessions[2].warnings

    # Subject tag "(H2)" with blank batch columns resolves automatically to "2"
    assert result.sessions[3].lab_batch == "2"
    assert result.sessions[3].original_subgroup == "H2"
    assert not result.sessions[3].warnings

    # Roman numerals Batch I / Batch II + Group 1 / Group 2
    assert result.sessions[4].lab_batch == "1"
    assert result.sessions[5].lab_batch == "2"
    assert not result.sessions[4].warnings
    assert not result.sessions[5].warnings

    # Explicit shared lab "B1 & B2" -> "both"
    assert result.sessions[6].lab_batch == "both"
    assert not result.sessions[6].warnings

    # Truly unlabeled lab in "Lab 1" room MUST NOT confuse "Lab 1" room with Batch 1
    assert result.sessions[7].lab_batch == "unknown"


def test_dual_batch_combined_csv_row_and_grid_cell_auto_split() -> None:
    """Combined dual-batch lab cells like 'OS Lab (B1) / DBMS Lab (B2)' automatically split into Batch 1 and Batch 2 rows."""
    csv_text = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup\n"
        "OS Lab (B1) / DBMS Lab (B2),CSL201 / CSL202,Tuesday,14:00,16:30,Practical,Lab 1 / Lab 2,Dr. A / Dr. B,Section H,1/2,B1/B2\n"
        "AI/ML Lab (B1),CSL203,Wednesday,14:00,16:30,Practical,Lab 3,Dr. C,Section H,1,B1\n"
    )
    result = extract_file("combined_labs.csv", csv_text.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 3

    s1, s2, s3 = result.sessions
    assert s1.subject == "OS Lab"
    assert s1.subject_code == "CSL201"
    assert s1.room == "Lab 1"
    assert s1.faculty == "Dr. A"
    assert s1.lab_batch == "1"
    assert s1.original_subgroup == "B1"
    assert not s1.warnings

    assert s2.subject == "DBMS Lab"
    assert s2.subject_code == "CSL202"
    assert s2.room == "Lab 2"
    assert s2.faculty == "Dr. B"
    assert s2.lab_batch == "2"
    assert s2.original_subgroup == "B2"
    assert not s2.warnings

    # "AI/ML Lab (B1)" has a slash inside the subject name, NOT two batches -> must stay 1 session
    assert s3.subject == "AI/ML Lab (B1)"
    assert s3.lab_batch == "1"
    assert not s3.warnings


def test_staggered_same_course_labs_on_same_day_do_not_flag_timing_discrepancy() -> None:
    """Batch 1 morning lab and Batch 2 afternoon lab for the same course on the same day must not trigger Pass-2 timing warnings."""
    csv_text = (
        "Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup\n"
        "Data Structures Lab,CSL102,Tuesday,09:00,11:30,Practical,Lab 1,Dr. Rao,Section H,1,H1\n"
        "Data Structures Lab,CSL102,Tuesday,14:00,16:30,Practical,Lab 1,Dr. Rao,Section H,2,H2\n"
    )
    result = extract_file("staggered_labs.csv", csv_text.encode("utf-8"), ExtractionKind.TIMETABLE)
    assert len(result.sessions) == 2
    assert result.sessions[0].lab_batch == "1"
    assert result.sessions[1].lab_batch == "2"
    assert not any(w.code == "discrepancy_flagged" for w in result.warnings)


def test_matrix_grid_dual_batch_lab_cell_splits_cleanly() -> None:
    """Matrix grid cell containing 'H1: Networks Lab / H2: OS Lab' splits into Batch 1 and Batch 2 without warnings."""
    csv_text = (
        "Time,Monday,Tuesday\n"
        "14:00-16:30,H1: Networks Lab / H2: OS Lab,Algorithms Lecture\n"
    )
    result = extract_file("matrix_dual_batch.csv", csv_text.encode("utf-8"), ExtractionKind.TIMETABLE)
    monday_sessions = [s for s in result.sessions if s.day == Weekday.MONDAY]
    assert len(monday_sessions) == 2
    assert {s.lab_batch for s in monday_sessions} == {"1", "2"}
    assert not any(w.code == "shared_cell_time" for w in result.warnings)
    assert not any(w.code == "ambiguous_lab_batch" for w in result.warnings)
