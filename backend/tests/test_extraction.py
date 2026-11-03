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
