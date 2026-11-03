from __future__ import annotations

import re
from datetime import time
from typing import Optional

from app.domain.models import SessionType, Weekday
from app.services.extraction.files import ParsedDocument, SourceRow
from app.services.extraction.normalize import (
    classify_session_type,
    normalize_label,
    parse_time,
    parse_time_range,
    parse_time_ranges,
    parse_weekday,
)
from app.services.extraction.schemas import ExtractionWarning, SessionDraft, SourceReference


HEADER_ALIASES = {
    "subject": {"subject", "course", "course name", "class", "title", "paper"},
    "code": {"subject code", "course code", "code", "paper code"},
    "day": {"day", "weekday", "week day"},
    "date": {"date", "class date", "session date"},
    "start": {"start", "start time", "from", "begin"},
    "end": {"end", "end time", "to", "finish"},
    "time": {"time", "timing", "time slot", "slot"},
    "type": {"type", "session type", "class type", "activity"},
    "room": {"room", "venue", "location"},
    "faculty": {"faculty", "teacher", "instructor"},
    "batch": {"batch", "section", "group"},
}

CODE_RE = re.compile(r"\b[A-Z]{2,}[A-Z0-9-]*\s?\d{2,4}[A-Z]?(?:-\d+)?\b", re.IGNORECASE)
ROOM_RE = re.compile(r"\b(?:room|rm|venue)\s*[:#-]?\s*([A-Z0-9-]+)\b", re.IGNORECASE)
FACULTY_RE = re.compile(r"\b(?:faculty|teacher|instructor)\s*[:#-]?\s*([A-Z .'-]+)", re.IGNORECASE)
BATCH_RE = re.compile(r"\b(?:batch|section|group)\s*[:#-]?\s*([A-Z0-9-]+)\b", re.IGNORECASE)
TYPE_TAG_RE = re.compile(r"\b(lecture|lec|tutorial|tut|practical|prac|lab|quiz|exam|examination|midterm|assignment)\b", re.IGNORECASE)
LETTER_TYPE_TAG_RE = re.compile(r"\(([LTP])\)", re.IGNORECASE)


def extract_timetable(document: ParsedDocument) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
    warnings = [ExtractionWarning(code="pdf_page", message=message) for message in document.warnings]
    sessions: list[SessionDraft] = []
    handled_rows: set[int] = set()

    for index, row in enumerate(document.rows):
        header = _header_map(row.cells)
        if _is_long_format(header):
            next_index = index + 1
            while next_index < len(document.rows):
                data_row = document.rows[next_index]
                if _header_map(data_row.cells):
                    break
                draft, row_warnings = _long_row_to_drafts(data_row, header)
                sessions.extend(draft)
                warnings.extend(row_warnings)
                handled_rows.add(next_index)
                next_index += 1

    for index, row in enumerate(document.rows):
        if index in handled_rows:
            continue
        days = [(column, parse_weekday(cell)) for column, cell in enumerate(row.cells)]
        day_columns = [(column, day) for column, day in days if day is not None]
        if len(day_columns) < 2:
            continue
        table_was_used = False
        time_column = next((i for i, value in enumerate(row.cells)
                            if normalize_label(value) in {"time", "timing", "time slot", "period"}), 0)
        for data_index, data_row in enumerate(document.rows[index + 1:], start=index + 1):
            if _header_map(data_row.cells):
                break
            if all(not cell.strip() for cell in data_row.cells):
                continue
            row_times = parse_time_ranges(data_row.cells[time_column] if time_column < len(data_row.cells) else "")
            if not row_times:
                for cell in data_row.cells:
                    start, end = parse_time_range(cell)
                    if start is not None and end is not None:
                        row_times = [(start, end)]
                        break
            for column, weekday in day_columns:
                if column >= len(data_row.cells) or not data_row.cells[column].strip():
                    continue
                cell_drafts, cell_warnings = _grid_cell_to_drafts(
                    data_row.cells[column], weekday, row_times, data_row
                )
                sessions.extend(cell_drafts)
                warnings.extend(cell_warnings)
                table_was_used = True
            if table_was_used:
                handled_rows.add(data_index)
        if table_was_used:
            handled_rows.add(index)

    for index, row in enumerate(document.rows):
        if index in handled_rows:
            continue
        for cell in row.cells:
            line = cell.strip()
            match = re.match(
                r"^(Monday|Mon|Tuesday|Tue|Wednesday|Wed|Thursday|Thu|Friday|Fri|Saturday|Sat|Sunday|Sun)\s+(.+)$",
                line,
                flags=re.IGNORECASE,
            )
            if not match:
                continue
            weekday = parse_weekday(match.group(1))
            content = match.group(2)
            time_ranges = parse_time_ranges(content)
            chunks = _split_classes(content)
            for chunk_index, chunk in enumerate(chunks):
                start, end = time_ranges[min(chunk_index, len(time_ranges) - 1)] if time_ranges else (None, None)
                draft, draft_warnings = _build_draft(
                    chunk, weekday, None, start, end, _source(row, chunk),
                )
                sessions.append(draft)
                warnings.extend(draft_warnings)
                handled_rows.add(index)

    if not sessions:
        warnings.append(ExtractionWarning(
            code="layout_unrecognized",
            message="No timetable rows were recognized. Add entries manually or check that the document has selectable text.",
        ))
    _mark_duplicates(sessions, warnings)
    sessions = [session.model_copy(update={"id": f"session-{index:04d}"})
                for index, session in enumerate(sessions, start=1)]
    return sessions, warnings


def _header_map(cells: list[str]) -> dict[str, int]:
    result: dict[str, int] = {}
    for index, cell in enumerate(cells):
        label = normalize_label(cell)
        for field, aliases in HEADER_ALIASES.items():
            if label in aliases:
                result[field] = index
                break
    return result


def _is_long_format(header: dict[str, int]) -> bool:
    has_subject = "subject" in header
    has_day_or_date = "day" in header or "date" in header
    has_time = ("start" in header and "end" in header) or "time" in header
    return has_subject and has_day_or_date and has_time


def _long_row_to_drafts(row: SourceRow, header: dict[str, int]) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
    value = lambda key: row.cells[header[key]].strip() if key in header and header[key] < len(row.cells) else ""
    subject_text = value("subject")
    code = value("code") or _first_match(CODE_RE, subject_text)
    # Long-format documents have a dedicated Subject column. Its contents are
    # user data, so words such as "lecture" must not be stripped as session
    # type metadata (the Type column is parsed independently below).
    subject = re.sub(r"\s+", " ", subject_text).strip()
    day = parse_weekday(value("day")) if value("day") else None
    date_value = value("date")
    if date_value:
        parsed_date = _parse_iso_date(date_value)
    else:
        parsed_date = None
    start = parse_time(value("start")) if value("start") else None
    end = parse_time(value("end")) if value("end") else None
    if "time" in header and (start is None or end is None):
        start, end = parse_time_range(value("time"))
    type_value = value("type")
    session_type = classify_session_type(type_value or subject_text)
    notes = []
    if not subject:
        notes.append("Subject could not be identified.")
    if day is None and parsed_date is None:
        notes.append("A valid day or ISO date is required.")
    if start is None:
        notes.append("Start time is missing or could not be parsed.")
    if end is None:
        notes.append("End time is missing or could not be parsed.")
    if session_type is None:
        notes.append("Session type is unclear; choose a type during review.")
    draft = SessionDraft(
        id=f"session-{row.row or 1}",
        subject=subject or None,
        subject_code=code or None,
        session_type=session_type,
        day=day,
        date=parsed_date,
        start_time=start.isoformat() if start else None,
        end_time=end.isoformat() if end else None,
        room=value("room") or None,
        faculty=value("faculty") or None,
        batch=value("batch") or None,
        source=_source(row, " | ".join(row.cells)),
        warnings=notes,
    )
    return [draft], [ExtractionWarning(code="incomplete_session", message=note, source=draft.source)
                     for note in notes]


def _grid_cell_to_drafts(
    text: str, weekday: Weekday, row_times: list[tuple[time, time]], row: SourceRow
) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
    chunks = _split_classes(text)
    cell_times = parse_time_ranges(text)
    times = cell_times or row_times
    warnings: list[ExtractionWarning] = []
    if len(times) > 1 and len(chunks) not in (1, len(times)):
        warnings.append(ExtractionWarning(
            code="ambiguous_cell_times",
            message="This cell contains multiple time ranges and class descriptions that could not be paired reliably.",
            source=_source(row, text),
        ))
    if len(chunks) > 1 and len(times) == 1:
        warnings.append(ExtractionWarning(
            code="shared_cell_time",
            message="Multiple classes were listed in one cell; the row time was applied to each. Confirm each timing.",
            source=_source(row, text),
        ))
    drafts = []
    for chunk_index, chunk in enumerate(chunks):
        start, end = times[min(chunk_index, len(times) - 1)] if times else (None, None)
        draft, draft_warnings = _build_draft(chunk, weekday, None, start, end, _source(row, text))
        drafts.append(draft)
        warnings.extend(draft_warnings)
    return drafts, warnings


def _build_draft(
    raw: str,
    weekday: Optional[Weekday],
    session_date: Optional[str],
    start: Optional[time],
    end: Optional[time],
    source: SourceReference,
) -> tuple[SessionDraft, list[ExtractionWarning]]:
    explicit_range = parse_time_range(raw)
    if start is None and explicit_range[0] is not None:
        start, end = explicit_range
    code = _first_match(CODE_RE, raw)
    subject = _subject_without_metadata(raw)
    type_match = _first_match(TYPE_TAG_RE, raw) or _first_match(LETTER_TYPE_TAG_RE, raw)
    session_type = classify_session_type(type_match or "")
    room = _first_group(ROOM_RE, raw)
    faculty = _first_group(FACULTY_RE, raw)
    batch = _first_group(BATCH_RE, raw)
    warnings: list[str] = []
    if not subject:
        warnings.append("Subject could not be identified.")
    if start is None or end is None:
        warnings.append("Start or end time is missing; enter both times during review.")
    if session_type is None:
        warnings.append("Session type is unclear; choose a type during review.")
    draft = SessionDraft(
        subject=subject or None,
        subject_code=code,
        session_type=session_type,
        day=weekday,
        date=session_date,
        start_time=start.isoformat() if start else None,
        end_time=end.isoformat() if end else None,
        room=room,
        faculty=faculty,
        batch=batch,
        source=source,
        warnings=warnings,
    )
    return draft, [ExtractionWarning(code="incomplete_session", message=warning, source=source)
                   for warning in warnings]


def _split_classes(text: str) -> list[str]:
    chunks = [chunk.strip(" -\t") for chunk in re.split(r"[\n;]+", text) if chunk.strip(" -\t")]
    return chunks or [text.strip()]


def _subject_without_metadata(value: str) -> str:
    result = value
    result = re.sub(r"\b(?:room|rm|venue)\s*[:#-]?\s*[A-Z0-9-]+\b", "", result, flags=re.IGNORECASE)
    result = re.sub(r"\b(?:faculty|teacher|instructor)\s*[:#-]?\s*[A-Z .'-]+", "", result, flags=re.IGNORECASE)
    result = re.sub(r"\b(?:batch|section|group)\s*[:#-]?\s*[A-Z0-9-]+\b", "", result, flags=re.IGNORECASE)
    result = TYPE_TAG_RE.sub("", result)
    result = CODE_RE.sub("", result)
    result = re.sub(r"\b\d{1,2}(?::|\.\d{2})\d{2}\s*(?:-|–|—|to)\s*\d{1,2}(?::|\.\d{2})\d{2}\b", "", result, flags=re.IGNORECASE)
    result = re.sub(r"[()\[\]{}:,|]+", " ", result)
    return re.sub(r"\s+", " ", result).strip(" -")


def _parse_iso_date(value: str) -> Optional[str]:
    from datetime import date
    try:
        return date.fromisoformat(value.strip()).isoformat()
    except ValueError:
        return None


def _first_match(pattern: re.Pattern[str], value: str) -> Optional[str]:
    match = pattern.search(value)
    return match.group(0).strip() if match else None


def _first_group(pattern: re.Pattern[str], value: str) -> Optional[str]:
    match = pattern.search(value)
    return match.group(1).strip() if match else None


def _source(row: SourceRow, text: str) -> SourceReference:
    snippet = text if len(text) <= 2000 else text[:2000] + " … [source text truncated]"
    return SourceReference(page=row.page, sheet=row.sheet, row=row.row, raw_text=snippet)


def _mark_duplicates(sessions: list[SessionDraft], warnings: list[ExtractionWarning]) -> None:
    seen: dict[tuple[object, ...], SessionDraft] = {}
    for session in sessions:
        if not session.subject or not session.start_time or not session.end_time:
            continue
        key = (session.subject.casefold(), session.day, session.date, session.start_time, session.end_time)
        if key in seen:
            message = "This entry may duplicate another session with the same subject, day and time."
            session.warnings.append(message)
            previous = seen[key]
            if message not in previous.warnings:
                previous.warnings.append(message)
            warnings.append(ExtractionWarning(code="possible_duplicate", message=message, source=session.source))
        else:
            seen[key] = session
