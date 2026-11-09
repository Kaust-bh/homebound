from __future__ import annotations

import re
from typing import Optional

from app.domain.institutions import InstitutionId
from app.services.extraction.adapters.base import BaseTimetableAdapter
from app.services.extraction.adapters.mit_manipal import MITManipalAdapter
from app.services.extraction.adapters.vit_chennai import VITChennaiAdapter
from app.services.extraction.adapters.vit_vellore import VITVelloreAdapter
from app.services.extraction.files import ParsedDocument


_ADAPTERS: dict[str, BaseTimetableAdapter] = {
    InstitutionId.MIT_MANIPAL.value: MITManipalAdapter(),
    InstitutionId.VIT_VELLORE.value: VITVelloreAdapter(),
    InstitutionId.VIT_CHENNAI.value: VITChennaiAdapter(),
}


def get_adapter(institution_id: Optional[str] = None) -> BaseTimetableAdapter:
    """Retrieve the timetable extraction adapter for an institution. Defaults to MIT Manipal."""
    if not institution_id:
        return _ADAPTERS[InstitutionId.MIT_MANIPAL.value]

    normalized_id = institution_id.lower().strip()
    return _ADAPTERS.get(normalized_id, _ADAPTERS[InstitutionId.MIT_MANIPAL.value])


def detect_institution_format(document: ParsedDocument) -> str:
    """Detect institution format based on document text, metadata, and structural headers."""
    full_text_parts = []
    for row in document.rows:
        full_text_parts.extend(row.cells)
    full_text = " ".join(full_text_parts).lower()

    if "chennai" in full_text and ("vit" in full_text or "vtop" in full_text):
        return InstitutionId.VIT_CHENNAI.value

    if "vellore" in full_text or "vtop" in full_text:
        return InstitutionId.VIT_VELLORE.value

    # Check for VIT FFCS slot header pattern
    for row in document.rows:
        cells_lower = [c.strip().lower() for c in row.cells]
        if any("slot" in c for c in cells_lower) and any("course" in c or "code" in c for c in cells_lower):
            if any("chennai" in c for c in cells_lower):
                return InstitutionId.VIT_CHENNAI.value
            return InstitutionId.VIT_VELLORE.value

    if "manipal" in full_text or "mit" in full_text:
        return InstitutionId.MIT_MANIPAL.value

    return InstitutionId.MIT_MANIPAL.value
