from __future__ import annotations

from app.services.extraction.adapters.base import BaseTimetableAdapter
from app.services.extraction.adapters.mit_manipal import MITManipalAdapter
from app.services.extraction.adapters.registry import detect_institution_format, get_adapter
from app.services.extraction.adapters.vit_chennai import VITChennaiAdapter
from app.services.extraction.adapters.vit_vellore import VITVelloreAdapter

__all__ = [
    "BaseTimetableAdapter",
    "MITManipalAdapter",
    "VITVelloreAdapter",
    "VITChennaiAdapter",
    "get_adapter",
    "detect_institution_format",
]
