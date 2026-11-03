from app.services.extraction.calendar import extract_calendar
from app.services.extraction.files import ParsedDocument, parse_document
from app.services.extraction.schemas import (
    EventDraft,
    ExtractionKind,
    ExtractionRecord,
    ExtractionWarning,
    SessionDraft,
)
from app.services.extraction.timetable import extract_timetable


def extract_file(file_name: str, content: bytes, kind: ExtractionKind) -> ExtractionRecord:
    """Validate and extract a document without invoking the optimizer."""
    document = parse_document(file_name, content)
    if kind == ExtractionKind.TIMETABLE:
        sessions, warnings = extract_timetable(document)
        return ExtractionRecord(
            kind=kind,
            file_name=file_name,
            sessions=sessions,
            events=[],
            warnings=warnings,
        )
    events, warnings = extract_calendar(document)
    return ExtractionRecord(
        kind=kind,
        file_name=file_name,
        sessions=[],
        events=events,
        warnings=warnings,
    )
