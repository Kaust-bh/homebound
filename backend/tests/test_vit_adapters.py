from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.domain.institutions import INSTITUTION_REGISTRY, CalendarVerificationStatus, get_institution
from app.domain.models import SessionType, Weekday
from app.main import app
from app.services.extraction.adapters import detect_institution_format, get_adapter
from app.services.extraction.adapters.mit_manipal import MITManipalAdapter
from app.services.extraction.adapters.vit_chennai import VITChennaiAdapter
from app.services.extraction.adapters.vit_vellore import VITVelloreAdapter
from app.services.extraction.files import ParsedDocument, SourceRow


def test_institution_registry() -> None:
    assert "mit_manipal" in INSTITUTION_REGISTRY
    assert "vit_vellore" in INSTITUTION_REGISTRY
    assert "vit_chennai" in INSTITUTION_REGISTRY

    mit = get_institution("mit_manipal")
    assert mit is not None
    assert mit.calendar_status == CalendarVerificationStatus.VERIFIED

    vellore = get_institution("vit_vellore")
    assert vellore is not None
    assert vellore.calendar_status == CalendarVerificationStatus.PENDING_VERIFICATION
    assert "Academic calendar verification pending" in vellore.calendar_message

    chennai = get_institution("vit_chennai")
    assert chennai is not None
    assert chennai.calendar_status == CalendarVerificationStatus.PENDING_VERIFICATION


def test_get_adapter() -> None:
    assert isinstance(get_adapter("mit_manipal"), MITManipalAdapter)
    assert isinstance(get_adapter("vit_vellore"), VITVelloreAdapter)
    assert isinstance(get_adapter("vit_chennai"), VITChennaiAdapter)
    assert isinstance(get_adapter(None), MITManipalAdapter)
    assert isinstance(get_adapter("unknown_inst"), MITManipalAdapter)


def test_vit_vellore_slot_expansion() -> None:
    adapter = VITVelloreAdapter()
    assert adapter.institution_id == "vit_vellore"

    # Compound slot: A1+TA1 (Theory Monday/Wednesday + Tutorial Friday)
    sessions = adapter.expand_vtop_slots(
        slot_string="A1+TA1",
        subject="Computer Networks",
        code="CSE2005",
        room="SJT 401",
        faculty="Dr. Sharma",
        course_type="ETH",
    )
    assert len(sessions) == 3
    # A1 generates Mon and Wed
    assert any(s.day == Weekday.MONDAY and s.start_time == "08:00" and s.end_time == "08:50" for s in sessions)
    assert any(s.day == Weekday.WEDNESDAY and s.start_time == "09:00" and s.end_time == "09:50" for s in sessions)
    # TA1 generates Fri tutorial
    assert any(s.day == Weekday.FRIDAY and s.session_type == SessionType.TUTORIAL for s in sessions)
    assert all(s.institution_id == "vit_vellore" for s in sessions)
    assert all(s.subject_code == "CSE2005" for s in sessions)
    assert all(s.room == "SJT 401" for s in sessions)

    # Lab pair: L31+L32 (Monday afternoon 14:00-15:40)
    lab_sessions = adapter.expand_vtop_slots(
        slot_string="L31+L32",
        subject="Computer Networks Lab",
        code="CSE2005",
        room="SJT 112",
        faculty="Dr. Sharma",
        course_type="ELA",
    )
    assert len(lab_sessions) == 1
    assert lab_sessions[0].day == Weekday.MONDAY
    assert lab_sessions[0].start_time == "14:00"
    assert lab_sessions[0].end_time == "15:40"
    assert lab_sessions[0].session_type == SessionType.PRACTICAL
    assert lab_sessions[0].institution_id == "vit_vellore"


def test_vit_vellore_document_extraction() -> None:
    adapter = VITVelloreAdapter()
    doc = ParsedDocument(
        warnings=[],
        rows=[
            SourceRow(cells=["Slot", "Course Code", "Course Title", "Course Type", "Venue", "Faculty Name"]),
            SourceRow(cells=["B1+TB1", "MAT2001", "Calculus and ODE", "ETH", "TT 312", "Prof. Raman"]),
            SourceRow(cells=["L1+L2", "PHY1001", "Physics Lab", "ELA", "TT 102", "Prof. Bose"]),
        ],
    )

    sessions, warnings = adapter.extract(doc)
    assert len(sessions) == 4  # B1 (2 sessions) + TB1 (1 session) + L1+L2 (1 session)
    assert all(s.institution_id == "vit_vellore" for s in sessions)
    assert sessions[0].id == "session-0001"


def test_vit_chennai_slot_expansion() -> None:
    adapter = VITChennaiAdapter()
    assert adapter.institution_id == "vit_chennai"

    sessions = adapter.expand_vtop_slots(
        slot_string="C2+TC2",
        subject="Operating Systems",
        code="CSE3001",
        room="AB3 204",
        faculty="Dr. Anand",
        course_type="ETH",
    )
    assert len(sessions) == 3
    assert all(s.institution_id == "vit_chennai" for s in sessions)


def test_detect_institution_format() -> None:
    doc_vellore = ParsedDocument(
        warnings=[],
        rows=[SourceRow(cells=["Vellore Institute of Technology Student Timetable"])],
    )
    assert detect_institution_format(doc_vellore) == "vit_vellore"

    doc_chennai = ParsedDocument(
        warnings=[],
        rows=[SourceRow(cells=["VIT Chennai Campus Timetable"])],
    )
    assert detect_institution_format(doc_chennai) == "vit_chennai"

    doc_manipal = ParsedDocument(
        warnings=[],
        rows=[SourceRow(cells=["Manipal Institute of Technology Timetable"])],
    )
    assert detect_institution_format(doc_manipal) == "mit_manipal"


def test_calendar_status_endpoints(client: TestClient) -> None:
    res = client.get("/api/academic-calendar/institutions")
    assert res.status_code == 200
    institutions = res.json()
    assert len(institutions) == 3

    mit = next(i for i in institutions if i["institution_id"] == "mit_manipal")
    assert mit["is_verified"] is True
    assert mit["event_count"] == 45

    vellore = next(i for i in institutions if i["institution_id"] == "vit_vellore")
    assert vellore["is_verified"] is False
    assert vellore["calendar_status"] == "pending_verification"

    # Individual status endpoint
    res_vellore = client.get("/api/academic-calendar/vit_vellore/status")
    assert res_vellore.status_code == 200
    assert res_vellore.json()["calendar_status"] == "pending_verification"


def test_anonymous_optimization_rejects_unverified_institutions(client: TestClient) -> None:
    payload = {
        "institution": "vit_vellore",
        "sessions": [
            {
                "id": "s1",
                "subject": "Calculus",
                "session_type": "lecture",
                "day": "monday",
                "start_time": "08:00",
                "end_time": "08:50",
            }
        ],
        "preferences": {
            "duration_days": 4,
            "earliest_departure": "2026-08-01",
            "latest_return": "2026-08-10",
        },
        "overrides": [],
    }

    res = client.post("/api/optimize/anonymous", json=payload)
    assert res.status_code == 422
    assert "Academic calendar verification pending" in res.json()["detail"]
