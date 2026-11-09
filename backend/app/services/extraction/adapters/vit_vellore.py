from __future__ import annotations

import re
from typing import Optional

from app.domain.models import SessionType, Weekday
from app.services.extraction.adapters.base import BaseTimetableAdapter
from app.services.extraction.files import ParsedDocument
from app.services.extraction.normalize import classify_session_type
from app.services.extraction.schemas import ExtractionWarning, SessionDraft
from app.services.extraction.timetable import extract_timetable


# VIT Vellore FFCS Master Slot Matrix mappings: (day, start_time, end_time, session_type)
VELLORE_THEORY_SLOTS: dict[str, list[tuple[Weekday, str, str, SessionType]]] = {
    # Morning Theory (1-Series)
    "A1": [(Weekday.MONDAY, "08:00", "08:50", SessionType.LECTURE), (Weekday.WEDNESDAY, "09:00", "09:50", SessionType.LECTURE)],
    "B1": [(Weekday.TUESDAY, "08:00", "08:50", SessionType.LECTURE), (Weekday.THURSDAY, "09:00", "09:50", SessionType.LECTURE)],
    "C1": [(Weekday.WEDNESDAY, "08:00", "08:50", SessionType.LECTURE), (Weekday.FRIDAY, "09:00", "09:50", SessionType.LECTURE)],
    "D1": [(Weekday.THURSDAY, "08:00", "08:50", SessionType.LECTURE), (Weekday.MONDAY, "10:00", "10:50", SessionType.LECTURE)],
    "E1": [(Weekday.FRIDAY, "08:00", "08:50", SessionType.LECTURE), (Weekday.TUESDAY, "10:00", "10:50", SessionType.LECTURE)],
    "F1": [(Weekday.MONDAY, "09:00", "09:50", SessionType.LECTURE), (Weekday.WEDNESDAY, "10:00", "10:50", SessionType.LECTURE)],
    "G1": [(Weekday.TUESDAY, "09:00", "09:50", SessionType.LECTURE), (Weekday.THURSDAY, "10:00", "10:50", SessionType.LECTURE)],

    # Morning Tutorials
    "TA1": [(Weekday.FRIDAY, "10:00", "10:50", SessionType.TUTORIAL)],
    "TB1": [(Weekday.MONDAY, "11:00", "11:50", SessionType.TUTORIAL)],
    "TC1": [(Weekday.TUESDAY, "11:00", "11:50", SessionType.TUTORIAL)],
    "TD1": [(Weekday.FRIDAY, "12:00", "12:50", SessionType.TUTORIAL)],
    "TE1": [(Weekday.THURSDAY, "11:00", "11:50", SessionType.TUTORIAL)],
    "TF1": [(Weekday.FRIDAY, "11:00", "11:50", SessionType.TUTORIAL)],
    "TG1": [(Weekday.MONDAY, "12:00", "12:50", SessionType.TUTORIAL)],
    "TAA1": [(Weekday.TUESDAY, "12:00", "12:50", SessionType.TUTORIAL)],
    "TCC1": [(Weekday.THURSDAY, "12:00", "12:50", SessionType.TUTORIAL)],
    "V1": [(Weekday.WEDNESDAY, "11:00", "11:50", SessionType.LECTURE)],
    "V2": [(Weekday.WEDNESDAY, "12:00", "12:50", SessionType.LECTURE)],

    # Afternoon / Evening Theory (2-Series)
    "A2": [(Weekday.MONDAY, "14:00", "14:50", SessionType.LECTURE), (Weekday.WEDNESDAY, "15:00", "15:50", SessionType.LECTURE)],
    "B2": [(Weekday.TUESDAY, "14:00", "14:50", SessionType.LECTURE), (Weekday.THURSDAY, "15:00", "15:50", SessionType.LECTURE)],
    "C2": [(Weekday.WEDNESDAY, "14:00", "14:50", SessionType.LECTURE), (Weekday.FRIDAY, "15:00", "15:50", SessionType.LECTURE)],
    "D2": [(Weekday.THURSDAY, "14:00", "14:50", SessionType.LECTURE), (Weekday.MONDAY, "16:00", "16:50", SessionType.LECTURE)],
    "E2": [(Weekday.FRIDAY, "14:00", "14:50", SessionType.LECTURE), (Weekday.TUESDAY, "16:00", "16:50", SessionType.LECTURE)],
    "F2": [(Weekday.MONDAY, "15:00", "15:50", SessionType.LECTURE), (Weekday.WEDNESDAY, "16:00", "16:50", SessionType.LECTURE)],
    "G2": [(Weekday.TUESDAY, "15:00", "15:50", SessionType.LECTURE), (Weekday.THURSDAY, "16:00", "16:50", SessionType.LECTURE)],

    # Afternoon Tutorials
    "TA2": [(Weekday.FRIDAY, "16:00", "16:50", SessionType.TUTORIAL)],
    "TB2": [(Weekday.MONDAY, "17:00", "17:50", SessionType.TUTORIAL)],
    "TC2": [(Weekday.TUESDAY, "17:00", "17:50", SessionType.TUTORIAL)],
    "TD2": [(Weekday.WEDNESDAY, "17:00", "17:50", SessionType.TUTORIAL)],
    "TE2": [(Weekday.THURSDAY, "17:00", "17:50", SessionType.TUTORIAL)],
    "TF2": [(Weekday.FRIDAY, "17:00", "17:50", SessionType.TUTORIAL)],
    "TG2": [(Weekday.MONDAY, "18:00", "18:50", SessionType.TUTORIAL)],
    "TAA2": [(Weekday.TUESDAY, "18:00", "18:50", SessionType.TUTORIAL)],
    "TBB2": [(Weekday.WEDNESDAY, "18:00", "18:50", SessionType.TUTORIAL)],
    "TCC2": [(Weekday.THURSDAY, "18:00", "18:50", SessionType.TUTORIAL)],
    "TDD2": [(Weekday.FRIDAY, "18:00", "18:50", SessionType.TUTORIAL)],
}

# VIT Vellore Lab Slots (100-minute blocks)
VELLORE_LAB_SLOTS: dict[str, tuple[Weekday, str, str]] = {
    # Monday
    "L1+L2": (Weekday.MONDAY, "08:00", "09:40"),
    "L1": (Weekday.MONDAY, "08:00", "09:40"),
    "L3+L4": (Weekday.MONDAY, "10:00", "11:40"),
    "L3": (Weekday.MONDAY, "10:00", "11:40"),
    "L5+L6": (Weekday.MONDAY, "11:50", "13:30"),
    "L5": (Weekday.MONDAY, "11:50", "13:30"),
    "L31+L32": (Weekday.MONDAY, "14:00", "15:40"),
    "L31": (Weekday.MONDAY, "14:00", "15:40"),
    "L33+L34": (Weekday.MONDAY, "15:50", "17:30"),
    "L33": (Weekday.MONDAY, "15:50", "17:30"),
    "L35+L36": (Weekday.MONDAY, "17:40", "19:20"),
    "L35": (Weekday.MONDAY, "17:40", "19:20"),

    # Tuesday
    "L7+L8": (Weekday.TUESDAY, "08:00", "09:40"),
    "L7": (Weekday.TUESDAY, "08:00", "09:40"),
    "L9+L10": (Weekday.TUESDAY, "10:00", "11:40"),
    "L9": (Weekday.TUESDAY, "10:00", "11:40"),
    "L11+L12": (Weekday.TUESDAY, "11:50", "13:30"),
    "L11": (Weekday.TUESDAY, "11:50", "13:30"),
    "L37+L38": (Weekday.TUESDAY, "14:00", "15:40"),
    "L37": (Weekday.TUESDAY, "14:00", "15:40"),
    "L39+L40": (Weekday.TUESDAY, "15:50", "17:30"),
    "L39": (Weekday.TUESDAY, "15:50", "17:30"),
    "L41+L42": (Weekday.TUESDAY, "17:40", "19:20"),
    "L41": (Weekday.TUESDAY, "17:40", "19:20"),

    # Wednesday
    "L13+L14": (Weekday.WEDNESDAY, "08:00", "09:40"),
    "L13": (Weekday.WEDNESDAY, "08:00", "09:40"),
    "L15+L16": (Weekday.WEDNESDAY, "10:00", "11:40"),
    "L15": (Weekday.WEDNESDAY, "10:00", "11:40"),
    "L17+L18": (Weekday.WEDNESDAY, "11:50", "13:30"),
    "L17": (Weekday.WEDNESDAY, "11:50", "13:30"),
    "L43+L44": (Weekday.WEDNESDAY, "14:00", "15:40"),
    "L43": (Weekday.WEDNESDAY, "14:00", "15:40"),
    "L45+L46": (Weekday.WEDNESDAY, "15:50", "17:30"),
    "L45": (Weekday.WEDNESDAY, "15:50", "17:30"),
    "L47+L48": (Weekday.WEDNESDAY, "17:40", "19:20"),
    "L47": (Weekday.WEDNESDAY, "17:40", "19:20"),

    # Thursday
    "L19+L20": (Weekday.THURSDAY, "08:00", "09:40"),
    "L19": (Weekday.THURSDAY, "08:00", "09:40"),
    "L21+L22": (Weekday.THURSDAY, "10:00", "11:40"),
    "L21": (Weekday.THURSDAY, "10:00", "11:40"),
    "L23+L24": (Weekday.THURSDAY, "11:50", "13:30"),
    "L23": (Weekday.THURSDAY, "11:50", "13:30"),
    "L49+L50": (Weekday.THURSDAY, "14:00", "15:40"),
    "L49": (Weekday.THURSDAY, "14:00", "15:40"),
    "L51+L52": (Weekday.THURSDAY, "15:50", "17:30"),
    "L51": (Weekday.THURSDAY, "15:50", "17:30"),
    "L53+L54": (Weekday.THURSDAY, "17:40", "19:20"),
    "L53": (Weekday.THURSDAY, "17:40", "19:20"),

    # Friday
    "L25+L26": (Weekday.FRIDAY, "08:00", "09:40"),
    "L25": (Weekday.FRIDAY, "08:00", "09:40"),
    "L27+L28": (Weekday.FRIDAY, "10:00", "11:40"),
    "L27": (Weekday.FRIDAY, "10:00", "11:40"),
    "L29+L30": (Weekday.FRIDAY, "11:50", "13:30"),
    "L29": (Weekday.FRIDAY, "11:50", "13:30"),
    "L55+L56": (Weekday.FRIDAY, "14:00", "15:40"),
    "L55": (Weekday.FRIDAY, "14:00", "15:40"),
    "L57+L58": (Weekday.FRIDAY, "15:50", "17:30"),
    "L57": (Weekday.FRIDAY, "15:50", "17:30"),
    "L59+L60": (Weekday.FRIDAY, "17:40", "19:20"),
    "L59": (Weekday.FRIDAY, "17:40", "19:20"),
}


class VITVelloreAdapter(BaseTimetableAdapter):
    """Adapter for Vellore Institute of Technology (VIT Vellore) supporting VTOP FFCS timetable formats."""

    institution_id = "vit_vellore"
    institution_name = "Vellore Institute of Technology, Vellore"

    def extract(self, document: ParsedDocument) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
        """Extract sessions from document using VTOP slot expansion and tabular fallback."""
        # Check if document has VTOP course list format (columns: Slot, Course Code, Course Title, Venue, etc.)
        vtop_sessions, vtop_warnings = self._extract_vtop_course_list(document)
        if vtop_sessions:
            return vtop_sessions, vtop_warnings

        # Fallback to standard structured extraction, normalized for VIT
        sessions, warnings = extract_timetable(document)
        normalized = [self.normalize_session(s) for s in sessions]
        return normalized, warnings

    def _extract_vtop_course_list(
        self, document: ParsedDocument
    ) -> tuple[list[SessionDraft], list[ExtractionWarning]]:
        """Parse VTOP student course registration / timetable format."""
        sessions: list[SessionDraft] = []
        warnings: list[ExtractionWarning] = []

        # Find header row
        header_row_idx = -1
        col_map: dict[str, int] = {}

        for r_idx, row in enumerate(document.rows):
            cells_lower = [c.strip().lower() for c in row.cells]
            has_slot = any("slot" in c for c in cells_lower)
            has_code_or_title = any("course" in c or "code" in c or "title" in c or "subject" in c for c in cells_lower)
            if has_slot and has_code_or_title:
                header_row_idx = r_idx
                for c_idx, cell in enumerate(cells_lower):
                    if "slot" in cell:
                        col_map["slot"] = c_idx
                    elif "course code" in cell or "code" in cell:
                        col_map["code"] = c_idx
                    elif "course title" in cell or "title" in cell or "subject" in cell or "course name" in cell:
                        col_map["subject"] = c_idx
                    elif "venue" in cell or "room" in cell:
                        col_map["room"] = c_idx
                    elif "faculty" in cell or "instructor" in cell:
                        col_map["faculty"] = c_idx
                    elif "course type" in cell or "type" in cell:
                        col_map["type"] = c_idx
                break

        if header_row_idx == -1 or "slot" not in col_map:
            return [], []

        for r_idx in range(header_row_idx + 1, len(document.rows)):
            row = document.rows[r_idx]
            if not row.cells or all(not c.strip() for c in row.cells):
                continue

            slot_str = row.cells[col_map["slot"]].strip() if col_map.get("slot") is not None and col_map["slot"] < len(row.cells) else ""
            if not slot_str:
                continue

            code = row.cells[col_map["code"]].strip() if col_map.get("code") is not None and col_map["code"] < len(row.cells) else None
            subject = row.cells[col_map["subject"]].strip() if col_map.get("subject") is not None and col_map["subject"] < len(row.cells) else (code or "Untitled Course")
            room = row.cells[col_map["room"]].strip() if col_map.get("room") is not None and col_map["room"] < len(row.cells) else None
            faculty = row.cells[col_map["faculty"]].strip() if col_map.get("faculty") is not None and col_map["faculty"] < len(row.cells) else None
            course_type = row.cells[col_map["type"]].strip() if col_map.get("type") is not None and col_map["type"] < len(row.cells) else None

            # Split compound slots e.g. "A1+TA1" or "L1+L2+L3+L4"
            expanded_sessions = self.expand_vtop_slots(
                slot_string=slot_str,
                subject=subject,
                code=code,
                room=room,
                faculty=faculty,
                course_type=course_type,
            )
            sessions.extend(expanded_sessions)

        if sessions:
            # Re-index session IDs
            for idx, s in enumerate(sessions, 1):
                s.id = f"session-{idx:04d}"

        return sessions, warnings

    def expand_vtop_slots(
        self,
        slot_string: str,
        subject: str,
        code: Optional[str] = None,
        room: Optional[str] = None,
        faculty: Optional[str] = None,
        course_type: Optional[str] = None,
    ) -> list[SessionDraft]:
        """Expand compound VTOP slots (e.g. 'A1+TA1', 'L31+L32') into individual weekly SessionDraft objects."""
        results: list[SessionDraft] = []
        raw_tokens = [tok.strip().upper() for tok in re.split(r"[+,/&]+", slot_string) if tok.strip()]

        i = 0
        while i < len(raw_tokens):
            tok = raw_tokens[i]

            # 1. Check for lab pairs like L1+L2
            if i + 1 < len(raw_tokens):
                pair = f"{tok}+{raw_tokens[i+1]}"
                if pair in VELLORE_LAB_SLOTS:
                    day, start, end = VELLORE_LAB_SLOTS[pair]
                    results.append(
                        SessionDraft(
                            subject=subject,
                            subject_code=code,
                            session_type=SessionType.PRACTICAL,
                            day=day,
                            start_time=start,
                            end_time=end,
                            room=room,
                            faculty=faculty,
                            institution_id=self.institution_id,
                            raw_slot=pair,
                            course_type=course_type,
                            lab_batch="both",
                            confidence="high",
                        )
                    )
                    i += 2
                    continue

            # 2. Check individual lab slot
            if tok in VELLORE_LAB_SLOTS:
                day, start, end = VELLORE_LAB_SLOTS[tok]
                results.append(
                    SessionDraft(
                        subject=subject,
                        subject_code=code,
                        session_type=SessionType.PRACTICAL,
                        day=day,
                        start_time=start,
                        end_time=end,
                        room=room,
                        faculty=faculty,
                        institution_id=self.institution_id,
                        raw_slot=tok,
                        course_type=course_type,
                        lab_batch="both",
                        confidence="high",
                    )
                )
                i += 1
                continue

            # 3. Check theory slot
            if tok in VELLORE_THEORY_SLOTS:
                for day, start, end, s_type in VELLORE_THEORY_SLOTS[tok]:
                    results.append(
                        SessionDraft(
                            subject=subject,
                            subject_code=code,
                            session_type=s_type,
                            day=day,
                            start_time=start,
                            end_time=end,
                            room=room,
                            faculty=faculty,
                            institution_id=self.institution_id,
                            raw_slot=tok,
                            course_type=course_type,
                            lab_batch="both",
                            confidence="high",
                        )
                    )
                i += 1
                continue

            # 4. Unknown slot token: advance
            i += 1

        return results

    def normalize_session(self, session: SessionDraft) -> SessionDraft:
        """Tag session with vit_vellore institution metadata."""
        return session.model_copy(
            update={
                "institution_id": self.institution_id,
            }
        )
