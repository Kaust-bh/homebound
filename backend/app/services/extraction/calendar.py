from __future__ import annotations

import re
from datetime import date, datetime
from typing import Optional

from app.domain.models import EventType
from app.services.extraction.files import ParsedDocument, SourceRow
from app.services.extraction.normalize import normalize_label
from app.services.extraction.schemas import EventDraft, ExtractionWarning, SourceReference


ALIASES = {
    "start_date": {"start date", "from", "start", "date", "event date", "day"},
    "end_date": {"end date", "to", "through", "until"},
    "title": {"event", "event name", "title", "activity", "occasion"},
    "type": {"type", "category", "event type"},
    "description": {"details", "notes", "remarks", "description"},
}
DATE_PATTERN = re.compile(
    r"(?<!\d)(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|"
    r"\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})(?!\d)"
)


def extract_calendar(document: ParsedDocument) -> tuple[list[EventDraft], list[ExtractionWarning]]:
    warnings = [ExtractionWarning(code="pdf_page", message=message) for message in document.warnings]
    events: list[EventDraft] = []
    handled: set[int] = set()

    for index, row in enumerate(document.rows):
        header = _header_map(row.cells)
        if "title" not in header or not ("start_date" in header or "end_date" in header):
            continue
        next_index = index + 1
        while next_index < len(document.rows):
            current = document.rows[next_index]
            if _header_map(current.cells):
                break
            event, event_warnings = _row_to_event(current, header)
            events.append(event)
            warnings.extend(event_warnings)
            handled.add(next_index)
            next_index += 1

    for index, row in enumerate(document.rows):
        if index in handled:
            continue
        text = " | ".join(cell for cell in row.cells if cell)
        date_matches = list(DATE_PATTERN.finditer(text))
        if not date_matches:
            continue
        parsed = [_parse_date(match.group(0)) for match in date_matches[:2]]
        title = _remove_spans(text, [match.span() for match in date_matches[:2]])
        event = _build_event(title, parsed, "", None, _source(row, text))
        events.append(event)
        for message in event.warnings:
            warnings.append(ExtractionWarning(code="incomplete_event", message=message, source=event.source))
    if not events:
        warnings.append(ExtractionWarning(
            code="layout_unrecognized",
            message="No calendar entries with explicit dates were recognized. Add events manually or check the document text.",
        ))
    for index, event in enumerate(events, start=1):
        event.id = f"event-{index:04d}"
    return events, warnings


def _header_map(cells: list[str]) -> dict[str, int]:
    result: dict[str, int] = {}
    for index, cell in enumerate(cells):
        label = normalize_label(cell)
        for field, aliases in ALIASES.items():
            if label in aliases:
                result[field] = index
                break
    if "title" not in result:
        for index, cell in enumerate(cells):
            if normalize_label(cell) == "description":
                result["title"] = index
                break
    return result


def _row_to_event(row: SourceRow, header: dict[str, int]) -> tuple[EventDraft, list[ExtractionWarning]]:
    value = lambda key: row.cells[header[key]].strip() if key in header and header[key] < len(row.cells) else ""
    start_value = value("start_date")
    end_value = value("end_date")
    inline_dates = list(DATE_PATTERN.finditer(start_value))
    if len(inline_dates) >= 2:
        dates = [_parse_date(match.group(0)) for match in inline_dates[:2]]
    else:
        dates = [_parse_date(start_value)] if start_value else []
    if end_value:
        if len(dates) == 1:
            dates.append(_parse_date(end_value))
    event = _build_event(
        title=value("title"),
        date_results=dates,
        type_hint=value("type"),
        description=value("description") or None,
        source=_source(row, " | ".join(row.cells)),
    )
    event_warnings = [ExtractionWarning(code="incomplete_event", message=message, source=event.source)
                      for message in event.warnings]
    return event, event_warnings


def _build_event(
    title: str,
    date_results: list[tuple[Optional[date], Optional[str]]],
    type_hint: str,
    description: Optional[str],
    source: SourceReference,
) -> EventDraft:
    warnings: list[str] = []
    start_date = date_results[0][0] if date_results else None
    end_date = date_results[1][0] if len(date_results) > 1 else start_date
    for _, warning in date_results:
        if warning:
            warnings.append(warning)
    if start_date is None:
        warnings.append("A clear start date is required; review the source date format.")
    if len(date_results) > 1 and end_date is None:
        warnings.append("The event end date could not be determined.")
    if start_date and end_date and end_date < start_date:
        warnings.append("The end date is earlier than the start date; correct the range.")
    cleaned_title = re.sub(r"\s+", " ", title).strip(" ,:;|-\n")
    if not cleaned_title:
        warnings.append("Event title could not be identified.")
    event_type, category_warning = _event_type(type_hint or cleaned_title)
    if category_warning:
        warnings.append(category_warning)
    return EventDraft(
        title=cleaned_title or None,
        event_type=event_type,
        start_date=start_date.isoformat() if start_date else None,
        end_date=end_date.isoformat() if end_date else None,
        description=description,
        source=source,
        warnings=warnings,
    )


def _parse_date(value: str) -> tuple[Optional[date], Optional[str]]:
    value = value.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2} 00:00:00", value):
        value = value[:10]
    for fmt in ("%Y-%m-%d", "%Y/%m/%d"):
        try:
            return datetime.strptime(value, fmt).date(), None
        except ValueError:
            continue
    for fmt in ("%d %b %Y", "%d %B %Y", "%b %d %Y", "%B %d %Y"):
        try:
            normalized = value.replace(",", "")
            return datetime.strptime(normalized, fmt).date(), None
        except ValueError:
            continue
    numeric = re.fullmatch(r"(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})", value)
    if numeric:
        first, second, year = (int(part) for part in numeric.groups())
        if year < 100:
            year += 2000
        possibilities: set[date] = set()
        for month, day in ((first, second), (second, first)):
            try:
                possibilities.add(date(year, month, day))
            except ValueError:
                continue
        if len(possibilities) == 1:
            return next(iter(possibilities)), None
        if len(possibilities) > 1:
            return None, f"Date '{value}' is ambiguous between day/month and month/day formats."
    return None, f"Date '{value}' is not in a supported unambiguous format."


def _event_type(value: str) -> tuple[Optional[EventType], Optional[str]]:
    text = normalize_label(value)
    if any(word in text.split() for word in ("holiday", "break", "vacation", "recess")):
        return EventType.HOLIDAY, None
    if any(word in text.split() for word in ("midterm", "exam", "examination", "final")):
        return EventType.EXAMINATION, None
    if "quiz" in text.split() or "quizzes" in text.split():
        return EventType.QUIZ, None
    if "assignment" in text.split() or "deadline" in text.split() or "submission" in text.split():
        return EventType.ASSIGNMENT, None
    if text == "other":
        return EventType.OTHER, None
    if value.strip():
        return None, "Event category was not recognized; choose a category during review."
    return None, "Event category is missing; choose a category during review."


def _remove_spans(value: str, spans: list[tuple[int, int]]) -> str:
    for start, end in reversed(spans):
        value = value[:start] + " " + value[end:]
    value = re.sub(r"\b(?:from|to|through|until)\b", " ", value, flags=re.IGNORECASE)
    value = re.sub(r"\s+", " ", value)
    return value.strip(" ,:;|-\n")


def _source(row: SourceRow, text: str) -> SourceReference:
    snippet = text if len(text) <= 2000 else text[:2000] + " … [source text truncated]"
    return SourceReference(page=row.page, sheet=row.sheet, row=row.row, raw_text=snippet)
