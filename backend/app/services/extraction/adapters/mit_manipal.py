from __future__ import annotations

from app.services.extraction.adapters.base import BaseTimetableAdapter
from app.services.extraction.files import ParsedDocument
from app.services.extraction.schemas import ExtractionWarning, SessionDraft
from app.services.extraction.timetable import extract_timetable


class MITManipalAdapter(BaseTimetableAdapter):
    """Adapter for Manipal Institute of Technology (MIT Manipal)."""

    institution_id = "mit_manipal"
    institution_name = "Manipal Institute of Technology"

    def extract(self, document: ParsedDocument) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
        """Run MIT Manipal multi-pass timetable extraction."""
        sessions, warnings = extract_timetable(document)
        normalized = [self.normalize_session(s) for s in sessions]
        return normalized, warnings

    def normalize_session(self, session: SessionDraft) -> SessionDraft:
        """Tag session with mit_manipal institution metadata."""
        return session.model_copy(
            update={
                "institution_id": self.institution_id,
            }
        )
