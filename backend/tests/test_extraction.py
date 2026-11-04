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
