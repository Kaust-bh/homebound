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
    "section": {"section", "parent section", "parent_section", "sec"},
    "lab_batch": {"lab_batch", "lab batch", "labbatch", "batch_num", "batch number"},
    "original_subgroup": {"original_subgroup", "original subgroup", "subgroup", "sub_group", "sub-group"},
    "batch": {"batch", "group"},
}

CODE_RE = re.compile(r"\b[A-Z]{2,}[A-Z0-9-]*\s?\d{2,4}[A-Z]?(?:-\d+)?\b", re.IGNORECASE)
ROOM_RE = re.compile(r"\b(?:room|rm|venue)\s*[:#-]?\s*([A-Z0-9-]+)\b", re.IGNORECASE)
FACULTY_RE = re.compile(r"\b(?:faculty|teacher|instructor)\s*[:#-]?\s*([A-Z .'-]+)", re.IGNORECASE)
BATCH_RE = re.compile(r"\b(?:batch|section|group|subgroup)\s*[:#-]?\s*([A-Z0-9-]+)\b", re.IGNORECASE)
SUBGROUP_EXPLICIT_RE = re.compile(r"\b([A-Z][1-9])\b", re.IGNORECASE)  # e.g. H1, H2, A1, B2
SECTION_EXPLICIT_RE = re.compile(
    r"\b(?:section|sec)\s*[:#-]?\s*([A-Z0-9]+)\b|\b(?:CSE|IT|CCE|ECE|EEE|MECH|CIVIL|AIML|DSE)\s+([A-Z])\b",
    re.IGNORECASE,
)
TYPE_TAG_RE = re.compile(
    r"\b(lecture|lec|tutorial|tut|practical|prac|lab|quiz|exam|examination|midterm|assignment)\b",
    re.IGNORECASE,
)
LETTER_TYPE_TAG_RE = re.compile(r"\(([LTP])\)", re.IGNORECASE)


def extract_timetable(document: ParsedDocument) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
    """Multi-pass timetable extraction pipeline.

    Pass 1: Primary structural extraction (tabular long-format or matrix grid).
    Pass 2: Independent verification pass scanning raw text and cells directly.
    Pass 3: Reconciliation, discrepancy detection, overlap analysis, and confidence scoring.
    """
    initial_warnings = [ExtractionWarning(code="pdf_page", message=message) for message in document.warnings]

    # PASS 1: Structural extraction
    pass1_sessions, pass1_warnings = _extract_pass_1(document)

    # PASS 2: Independent verification pass
    pass2_sessions = _extract_pass_2_independent(document)

    # PASS 3: Reconciliation and multi-pass validation
    final_sessions, reconciled_warnings = _reconcile_and_verify(
        pass1_sessions, pass2_sessions, document
    )

    all_warnings = initial_warnings + pass1_warnings + reconciled_warnings

    if not final_sessions:
        all_warnings.append(
            ExtractionWarning(
                code="layout_unrecognized",
                message="No timetable rows were recognized. Add entries manually or check that the document has selectable text.",
            )
        )

    # Unique sequential numbering for stable DOM rendering
    final_sessions = [
        session.model_copy(update={"id": f"session-{index:04d}"})
        for index, session in enumerate(final_sessions, start=1)
    ]
    return final_sessions, all_warnings


def _extract_pass_1(document: ParsedDocument) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
    """Pass 1: Structured table and matrix grid parsing."""
    sessions: list[SessionDraft] = []
    warnings: list[ExtractionWarning] = []
    handled_rows: set[int] = set()

    # 1. Long columnar format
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

    # 2. Matrix grid format
    for index, row in enumerate(document.rows):
        if index in handled_rows:
            continue
        days = [(column, parse_weekday(cell)) for column, cell in enumerate(row.cells)]
        day_columns = [(column, day) for column, day in days if day is not None]
        if len(day_columns) < 2:
            continue
        table_was_used = False
        time_column = next(
            (
                i
                for i, value in enumerate(row.cells)
                if normalize_label(value) in {"time", "timing", "time slot", "period"}
            ),
            0,
        )
        for data_index, data_row in enumerate(document.rows[index + 1 :], start=index + 1):
            if _header_map(data_row.cells):
                break
            if all(not cell.strip() for cell in data_row.cells):
                continue
            row_times = parse_time_ranges(
                data_row.cells[time_column] if time_column < len(data_row.cells) else ""
            )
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

    # 3. Line-based weekday entries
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
                start, end = (
                    time_ranges[min(chunk_index, len(time_ranges) - 1)] if time_ranges else (None, None)
                )
                draft, draft_warnings = _build_draft(
                    chunk, weekday, None, start, end, _source(row, chunk)
                )
                sessions.append(draft)
                warnings.extend(draft_warnings)
                handled_rows.add(index)

    return sessions, warnings


def _extract_pass_2_independent(document: ParsedDocument) -> list[SessionDraft]:
    """Pass 2: Independent verification pass.
    Re-examines document rows line by line to detect courses, weekdays, times, and subgroups
    independently from coordinate mapping.
    """
    candidates: list[SessionDraft] = []
    for row in document.rows:
        row_text = " ".join(c.strip() for c in row.cells if c.strip())
        if not row_text:
            continue

        # Check for course code or subject patterns
        code_match = CODE_RE.search(row_text)
        time_ranges = parse_time_ranges(row_text)

        # Detect any weekday mentioned in row
        weekday = None
        for word in row.cells + row_text.split():
            parsed_day = parse_weekday(word)
            if parsed_day:
                weekday = parsed_day
                break

        if code_match and time_ranges and weekday:
            start, end = time_ranges[0]
            type_match = TYPE_TAG_RE.search(row_text) or LETTER_TYPE_TAG_RE.search(row_text)
            session_type = classify_session_type(type_match.group(0) if type_match else "")
            section, subgroup, lab_batch, original_subgroup, _ = _extract_section_and_subgroup(
                row_text, session_type=session_type
            )
            subject = _subject_without_metadata(row_text)

            candidates.append(
                SessionDraft(
                    id=f"pass2-{len(candidates) + 1}",
                    subject=subject or code_match.group(0),
                    subject_code=code_match.group(0),
                    session_type=session_type or SessionType.LECTURE,
                    day=weekday,
                    start_time=start.isoformat(),
                    end_time=end.isoformat(),
                    parent_section=section,
                    subgroup=subgroup,
                    lab_batch=lab_batch,
                    original_subgroup=original_subgroup,
                    source=_source(row, row_text),
                )
            )
    return candidates


def _reconcile_and_verify(
    pass1_sessions: list[SessionDraft],
    pass2_sessions: list[SessionDraft],
    document: ParsedDocument,
) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
    """Pass 3: Reconcile passes, detect discrepancies, validate times, overlaps, and assign confidence."""
    reconciled: list[SessionDraft] = []
    warnings: list[ExtractionWarning] = []

    # Map Pass 2 by (day, normalized_subject or code)
    pass2_map: dict[tuple[object, str], SessionDraft] = {}
    for p2 in pass2_sessions:
        key = (p2.day, (p2.subject_code or p2.subject or "").casefold())
        pass2_map[key] = p2

    for s in pass1_sessions:
        session_warnings: list[str] = list(s.warnings)
        confidence = "high"

        # 1. Validate time bounds
        if s.start_time and s.end_time:
            if s.start_time >= s.end_time:
                msg = f"Invalid time range: start time ({s.start_time}) is not earlier than end time ({s.end_time})."
                session_warnings.append(msg)
                warnings.append(ExtractionWarning(code="invalid_time_range", message=msg, source=s.source))
                confidence = "low"
        else:
            confidence = "medium"

        # 2. Check for possible day-shift
        if s.day and s.source and s.source.raw_text:
            text_lower = s.source.raw_text.lower()
            for other_day in Weekday:
                if other_day != s.day and other_day.value in text_lower:
                    # Check if another day is mentioned in the immediate cell text
                    msg = f"Cell text mentions {other_day.value.capitalize()}, but session was assigned to {s.day.value.capitalize()}. Verify day assignment."
                    session_warnings.append(msg)
                    warnings.append(ExtractionWarning(code="possible_day_shift", message=msg, source=s.source))
                    confidence = "low"
                    break

        # 3. Check for practical subgroup/batch ambiguity
        if s.session_type == SessionType.PRACTICAL:
            if s.lab_batch == "unknown" or not s.lab_batch:
                if s.original_subgroup or s.subgroup:
                    msg = f"Practical session has subgroup '{s.original_subgroup or s.subgroup}' but universal batch mapping (Batch 1 vs Batch 2) is unconfirmed. Confirm which batch applies to you."
                else:
                    msg = "Practical session does not specify Batch 1 or Batch 2. Confirm which batch applies to you."
                session_warnings.append(msg)
                warnings.append(ExtractionWarning(code="ambiguous_lab_batch", message=msg, source=s.source))
                if confidence == "high":
                    confidence = "medium"

        # 4. Independent cross-verification with Pass 2
        p2_key = (s.day, (s.subject_code or s.subject or "").casefold())
        matching_p2 = pass2_map.get(p2_key)
        if matching_p2:
            # Check for timing discrepancy
            if matching_p2.start_time and s.start_time and matching_p2.start_time != s.start_time:
                msg = f"Timing discrepancy between extraction passes ({s.start_time} vs {matching_p2.start_time}). Confirm exact time."
                session_warnings.append(msg)
                warnings.append(ExtractionWarning(code="discrepancy_flagged", message=msg, source=s.source))
                confidence = "low"
            elif matching_p2.subgroup and not s.subgroup:
                # Recover subgroup from Pass 2 if found with high certainty
                s = s.model_copy(
                    update={
                        "subgroup": matching_p2.subgroup,
                        "lab_batch": matching_p2.lab_batch or s.lab_batch,
                        "original_subgroup": matching_p2.original_subgroup or s.original_subgroup,
                    }
                )

        # Final session draft with reconciled attributes
        updated_session = s.model_copy(
            update={
                "warnings": session_warnings,
                "confidence": confidence,
            }
        )
        reconciled.append(updated_session)

    # Check for duplicate sessions
    _mark_duplicates(reconciled, warnings)

    # Check for overlapping sessions
    _mark_overlaps(reconciled, warnings)

    return reconciled, warnings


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


def _long_row_to_drafts(
    row: SourceRow, header: dict[str, int]
) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
    value = lambda key: row.cells[header[key]].strip() if key in header and header[key] < len(row.cells) else ""
    subject_text = value("subject")
    code = value("code") or _first_match(CODE_RE, subject_text)
    subject = re.sub(r"\s+", " ", subject_text).strip()
    day = parse_weekday(value("day")) if value("day") else None
    date_value = value("date")
    parsed_date = _parse_iso_date(date_value) if date_value else None
    start = parse_time(value("start")) if value("start") else None
    end = parse_time(value("end")) if value("end") else None
    if "time" in header and (start is None or end is None):
        start, end = parse_time_range(value("time"))
    type_value = value("type")
    session_type = classify_session_type(type_value or subject_text)

    batch_text = value("batch")
    section_text = value("section")
    lab_batch_text = value("lab_batch")
    original_sg_text = value("original_subgroup")
    parent_section, subgroup, lab_batch, original_subgroup, conflicts = _extract_section_and_subgroup(
        subject_text,
        batch_val=batch_text,
        lab_batch_val=lab_batch_text,
        original_sg_val=original_sg_text,
        section_val=section_text,
        session_type=session_type,
    )

    notes: list[str] = []
    if conflicts:
        notes.extend(conflicts)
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
        batch=batch_text or None,
        parent_section=parent_section,
        subgroup=subgroup,
        lab_batch=lab_batch,
        original_subgroup=original_subgroup,
        confidence="medium" if notes else "high",
        source=_source(row, " | ".join(row.cells)),
        warnings=notes,
    )
    return [draft], [
        ExtractionWarning(code="incomplete_session", message=note, source=draft.source) for note in notes
    ]


def _grid_cell_to_drafts(
    text: str, weekday: Weekday, row_times: list[tuple[time, time]], row: SourceRow
) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
    chunks = _split_classes(text)
    cell_times = parse_time_ranges(text)
    times = cell_times or row_times
    warnings: list[ExtractionWarning] = []
    if len(times) > 1 and len(chunks) not in (1, len(times)):
        warnings.append(
            ExtractionWarning(
                code="ambiguous_cell_times",
                message="This cell contains multiple time ranges and class descriptions that could not be paired reliably.",
                source=_source(row, text),
            )
        )
    if len(chunks) > 1 and len(times) == 1:
        warnings.append(
            ExtractionWarning(
                code="shared_cell_time",
                message="Multiple classes were listed in one cell; the row time was applied to each. Confirm each timing.",
                source=_source(row, text),
            )
        )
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
    parent_section, subgroup, lab_batch, original_subgroup, conflicts = _extract_section_and_subgroup(
        raw, batch_val=batch or "", session_type=session_type
    )

    warnings: list[str] = []
    if conflicts:
        warnings.extend(conflicts)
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
        parent_section=parent_section,
        subgroup=subgroup,
        lab_batch=lab_batch,
        original_subgroup=original_subgroup,
        confidence="medium" if warnings else "high",
        source=source,
        warnings=warnings,
    )
    return draft, [
        ExtractionWarning(code="incomplete_session", message=warning, source=source) for warning in warnings
    ]


def _extract_section_and_subgroup(
    raw_text: str,
    batch_val: str = "",
    lab_batch_val: str = "",
    original_sg_val: str = "",
    section_val: str = "",
    session_type: Optional[SessionType] = None,
) -> tuple[Optional[str], Optional[str], Optional[str], Optional[str], list[str]]:
    combined = f"{section_val} {original_sg_val} {lab_batch_val} {batch_val} {raw_text}".strip()
    conflicts: list[str] = []

    # 1. Determine original_subgroup
    original_subgroup = original_sg_val.strip() if original_sg_val else None
    if not original_subgroup:
        sg_named = re.search(
            r"\b(?:batch|subgroup|sub-group)\s*[:#-]?\s*([A-Z0-9-]+)\b|\bgroup\s*[:#-]?\s*([A-Z0-9-]+)\b",
            f"{batch_val} {raw_text}",
            re.IGNORECASE,
        )
        if sg_named:
            original_subgroup = (sg_named.group(1) or sg_named.group(2)).upper()
        else:
            sg_std = SUBGROUP_EXPLICIT_RE.search(f"{batch_val} {raw_text}")
            if sg_std:
                original_subgroup = sg_std.group(0).upper()

    # 2. Determine parent_section
    parent_section = None
    if section_val and section_val.strip():
        sec_raw = section_val.strip()
        sec_clean = re.sub(r"^(section|sec)\s*", "", sec_raw, flags=re.IGNORECASE).strip().upper()
        parent_section = f"Section {sec_clean}" if len(sec_clean) == 1 else sec_raw
    else:
        sec_match = SECTION_EXPLICIT_RE.search(combined)
        if sec_match:
            for g in sec_match.groups():
                if g:
                    parent_section = g.upper()
                    if len(parent_section) == 1:
                        parent_section = f"Section {parent_section}"
                    break
        elif original_subgroup and len(original_subgroup) >= 2 and original_subgroup[0].isalpha() and original_subgroup[1].isdigit():
            # E.g. subgroup 'H1' or 'A2' implies parent section 'Section H' or 'Section A'
            parent_section = f"Section {original_subgroup[0].upper()}"

    # Check for section conflict: Section A vs H1/H2
    if parent_section and original_subgroup:
        sec_m = re.search(r"\b(?:Section\s+)?([A-Z])\b", parent_section, re.IGNORECASE)
        os_m = re.search(r"^([A-Z])[12]$", original_subgroup, re.IGNORECASE)
        if sec_m and os_m:
            sec_letter = sec_m.group(1).upper()
            os_letter = os_m.group(1).upper()
            if sec_letter != os_letter:
                conflicts.append(
                    f"Conflicting section metadata: Section '{sec_letter}' vs subgroup '{original_subgroup}'. Marked for manual review."
                )

    # 3. Determine lab_batch ("1", "2", "both", "unknown")
    lab_batch = None
    if lab_batch_val and lab_batch_val.strip():
        lb_clean = lab_batch_val.strip().lower()
        if lb_clean in ("1", "batch 1", "batch-1", "b1"):
            lab_batch = "1"
        elif lb_clean in ("2", "batch 2", "batch-2", "b2"):
            lab_batch = "2"
        elif lb_clean in ("both", "all", "all batches", "shared"):
            lab_batch = "both"
        elif lb_clean in ("unknown", "unspecified", "tbd"):
            lab_batch = "unknown"

    if not lab_batch:
        # Only explicit "Batch 1", "Batch 2", "B1", "B2" in batch_val or raw_text confirms universal batch
        explicit_batch = re.search(
            r"\b(?:lab\s*)?batch\s*[:#-]?\s*([12])\b|\b[bB]([12])\b",
            f"{batch_val} {raw_text}",
            re.IGNORECASE,
        )
        if explicit_batch:
            lab_batch = explicit_batch.group(1) or explicit_batch.group(2)
        elif re.search(r"\b(both|all|whole class|all batches)\b", combined, re.IGNORECASE):
            lab_batch = "both"

    # Check for batch conflict: e.g. lab_batch_val="1" while original_subgroup="H2"
    if lab_batch_val and original_subgroup:
        lb_num = "1" if lab_batch == "1" else ("2" if lab_batch == "2" else None)
        os_match = re.search(r"([12])\b", original_subgroup)
        os_num = os_match.group(1) if os_match else None
        if lb_num and os_num and lb_num != os_num:
            conflicts.append(
                f"Conflicting lab batch metadata: batch '{lab_batch_val}' contradicts subgroup '{original_subgroup}'. Marked as unknown for manual confirmation."
            )
            lab_batch = "unknown"

    # Default logic based on session_type:
    # Lectures / tutorials / assessments are shared across all batches in the section -> "both"
    # Practicals without confirmed universal batch -> "unknown" (needs review/confirmation)
    if not lab_batch:
        if session_type == SessionType.PRACTICAL:
            lab_batch = "unknown"
        elif session_type in (
            SessionType.LECTURE,
            SessionType.TUTORIAL,
            SessionType.QUIZ,
            SessionType.EXAMINATION,
            SessionType.ASSIGNMENT,
        ):
            lab_batch = "both"

    subgroup = original_subgroup or (f"Batch {lab_batch}" if lab_batch in ("1", "2") else None)
    return parent_section, subgroup, lab_batch, original_subgroup, conflicts


def _split_classes(text: str) -> list[str]:
    chunks = [chunk.strip(" -\t") for chunk in re.split(r"[\n;]+", text) if chunk.strip(" -\t")]
    return chunks or [text.strip()]


def _subject_without_metadata(value: str) -> str:
    result = value
    result = re.sub(r"\b(?:room|rm|venue)\s*[:#-]?\s*[A-Z0-9-]+\b", "", result, flags=re.IGNORECASE)
    result = re.sub(r"\b(?:faculty|teacher|instructor)\s*[:#-]?\s*[A-Z .'-]+", "", result, flags=re.IGNORECASE)
    result = re.sub(r"\b(?:batch|section|group|subgroup)\s*[:#-]?\s*[A-Z0-9-]+\b", "", result, flags=re.IGNORECASE)
    result = TYPE_TAG_RE.sub("", result)
    result = CODE_RE.sub("", result)
    result = re.sub(
        r"\b\d{1,2}(?::|\.\d{2})\d{2}\s*(?:-|–|—|to)\s*\d{1,2}(?::|\.\d{2})\d{2}\b",
        "",
        result,
        flags=re.IGNORECASE,
    )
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
        key = (
            session.subject.casefold(),
            session.day,
            session.date,
            session.start_time,
            session.end_time,
            session.parent_section,
            session.lab_batch,
            session.subgroup,
        )
        if key in seen:
            message = "This entry may duplicate another session with the same subject, day, time, and subgroup."
            session.warnings.append(message)
            session.confidence = "low"
            previous = seen[key]
            if message not in previous.warnings:
                previous.warnings.append(message)
                previous.confidence = "low"
            warnings.append(ExtractionWarning(code="possible_duplicate", message=message, source=session.source))
        else:
            seen[key] = session


def _mark_overlaps(sessions: list[SessionDraft], warnings: list[ExtractionWarning]) -> None:
    """Detect overlapping sessions on the same day for students in the same subgroup."""
    for i in range(len(sessions)):
        s1 = sessions[i]
        if not s1.day or not s1.start_time or not s1.end_time or s1.start_time >= s1.end_time:
            continue
        for j in range(i + 1, len(sessions)):
            s2 = sessions[j]
            if not s2.day or not s2.start_time or not s2.end_time or s2.start_time >= s2.end_time:
                continue
            if s1.day != s2.day:
                continue

            # Time overlap check: start1 < end2 and end1 > start2
            if s1.start_time < s2.end_time and s1.end_time > s2.start_time:
                # If they have distinct subgroups (e.g. H1 vs H2) or distinct batches (Batch 1 vs Batch 2), they do NOT conflict for an individual student!
                distinct_subgroups = bool(s1.subgroup and s2.subgroup and s1.subgroup.casefold() != s2.subgroup.casefold())
                distinct_batches = bool(
                    s1.lab_batch
                    and s2.lab_batch
                    and s1.lab_batch in ("1", "2")
                    and s2.lab_batch in ("1", "2")
                    and s1.lab_batch != s2.lab_batch
                )
                if distinct_subgroups or distinct_batches:
                    # Parallel lab/subgroup sessions - valid timetable pattern
                    continue

                # Conflicting overlap
                msg1 = f"Overlaps with '{s2.subject or 'Class'}' ({s2.start_time[:5]}-{s2.end_time[:5]})."
                msg2 = f"Overlaps with '{s1.subject or 'Class'}' ({s1.start_time[:5]}-{s1.end_time[:5]})."
                if msg1 not in s1.warnings:
                    s1.warnings.append(msg1)
                    s1.confidence = "low"
                if msg2 not in s2.warnings:
                    s2.warnings.append(msg2)
                    s2.confidence = "low"
                warnings.append(
                    ExtractionWarning(
                        code="overlapping_sessions",
                        message=f"Sessions '{s1.subject}' and '{s2.subject}' overlap on {s1.day.value.capitalize()} ({s1.start_time[:5]}-{s1.end_time[:5]} vs {s2.start_time[:5]}-{s2.end_time[:5]}).",
                        source=s1.source,
                    )
                )
