from __future__ import annotations

from enum import Enum
from typing import Optional
from pydantic import BaseModel, ConfigDict


class InstitutionId(str, Enum):
    MIT_MANIPAL = "mit_manipal"
    VIT_VELLORE = "vit_vellore"
    VIT_CHENNAI = "vit_chennai"


class CalendarVerificationStatus(str, Enum):
    VERIFIED = "verified"
    PENDING_VERIFICATION = "pending_verification"


class AirportSuggestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    name: str
    city: str
    distance: Optional[str] = None


class InstitutionMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: InstitutionId
    code: str
    name: str
    short_name: str
    campus: str
    state: str
    calendar_status: CalendarVerificationStatus
    calendar_message: str
    academic_system: str  # "semester" or "ffcs_slots"
    default_academic_year: str = "2026-27"
    is_supported: bool = True
    nearby_airports: list[AirportSuggestion] = []


INSTITUTION_REGISTRY: dict[str, InstitutionMetadata] = {
    InstitutionId.MIT_MANIPAL.value: InstitutionMetadata(
        id=InstitutionId.MIT_MANIPAL,
        code=InstitutionId.MIT_MANIPAL.value,
        name="Manipal Institute of Technology",
        short_name="MIT Manipal",
        campus="Manipal",
        state="Karnataka",
        calendar_status=CalendarVerificationStatus.VERIFIED,
        calendar_message="Verified central academic calendar (45 events).",
        academic_system="semester",
        default_academic_year="2026-27",
        is_supported=True,
        nearby_airports=[
            AirportSuggestion(
                code="IXE",
                name="Mangaluru International Airport",
                city="Mangaluru",
                distance="~65 km from Manipal",
            ),
            AirportSuggestion(
                code="BLR",
                name="Kempegowda International Airport",
                city="Bengaluru",
                distance="~390 km / Rail connection",
            ),
            AirportSuggestion(
                code="GOI",
                name="Dabolim Airport",
                city="Goa",
                distance="~280 km from Manipal",
            ),
        ],
    ),
    InstitutionId.VIT_VELLORE.value: InstitutionMetadata(
        id=InstitutionId.VIT_VELLORE,
        code=InstitutionId.VIT_VELLORE.value,
        name="Vellore Institute of Technology, Vellore",
        short_name="VIT Vellore",
        campus="Vellore",
        state="Tamil Nadu",
        calendar_status=CalendarVerificationStatus.PENDING_VERIFICATION,
        calendar_message="Academic calendar verification pending.",
        academic_system="ffcs_slots",
        default_academic_year="2026-27",
        is_supported=True,
        nearby_airports=[
            AirportSuggestion(
                code="MAA",
                name="Chennai International Airport",
                city="Chennai",
                distance="~130 km from Vellore",
            ),
            AirportSuggestion(
                code="BLR",
                name="Kempegowda International Airport",
                city="Bengaluru",
                distance="~200 km from Vellore",
            ),
            AirportSuggestion(
                code="TIR",
                name="Tirupati Airport",
                city="Tirupati",
                distance="~110 km from Vellore",
            ),
        ],
    ),
    InstitutionId.VIT_CHENNAI.value: InstitutionMetadata(
        id=InstitutionId.VIT_CHENNAI,
        code=InstitutionId.VIT_CHENNAI.value,
        name="Vellore Institute of Technology, Chennai",
        short_name="VIT Chennai",
        campus="Chennai",
        state="Tamil Nadu",
        calendar_status=CalendarVerificationStatus.PENDING_VERIFICATION,
        calendar_message="Academic calendar verification pending.",
        academic_system="ffcs_slots",
        default_academic_year="2026-27",
        is_supported=True,
        nearby_airports=[
            AirportSuggestion(
                code="MAA",
                name="Chennai International Airport",
                city="Chennai",
                distance="~28 km from Kelambakkam",
            ),
            AirportSuggestion(
                code="BLR",
                name="Kempegowda International Airport",
                city="Bengaluru",
                distance="~330 km from Chennai",
            ),
        ],
    ),
}


def get_institution(institution_id: str) -> Optional[InstitutionMetadata]:
    """Retrieve metadata for an institution by ID."""
    return INSTITUTION_REGISTRY.get(institution_id.lower().strip())


def list_institutions() -> list[InstitutionMetadata]:
    """Return all registered institutions."""
    return list(INSTITUTION_REGISTRY.values())
