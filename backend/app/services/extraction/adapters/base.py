from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Optional

from app.services.extraction.files import ParsedDocument
from app.services.extraction.schemas import ExtractionWarning, SessionDraft


class BaseTimetableAdapter(ABC):
    """Abstract base class for institution-specific timetable extraction and normalization."""

    institution_id: str
    institution_name: str

    @abstractmethod
    def extract(self, document: ParsedDocument) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
        """Parse raw document into normalized SessionDraft objects."""
        raise NotImplementedError

    @abstractmethod
    def normalize_session(self, session: SessionDraft) -> SessionDraft:
        """Apply institution-specific normalization rules to a single session."""
        raise NotImplementedError
