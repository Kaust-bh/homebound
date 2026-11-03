from __future__ import annotations

import re
from datetime import datetime, time
from typing import Optional

from app.domain.models import SessionType, Weekday


def normalize_label(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", value.casefold()).strip()


def parse_weekday(value: str) -> Optional[Weekday]:
    normalized = normalize_label(value)
    mapping = {
        "mon": Weekday.MONDAY, "monday": Weekday.MONDAY,
        "tue": Weekday.TUESDAY, "tues": Weekday.TUESDAY, "tuesday": Weekday.TUESDAY,
        "wed": Weekday.WEDNESDAY, "wednesday": Weekday.WEDNESDAY,
        "thu": Weekday.THURSDAY, "thur": Weekday.THURSDAY, "thurs": Weekday.THURSDAY, "thursday": Weekday.THURSDAY,
        "fri": Weekday.FRIDAY, "friday": Weekday.FRIDAY,
        "sat": Weekday.SATURDAY, "saturday": Weekday.SATURDAY,
        "sun": Weekday.SUNDAY, "sunday": Weekday.SUNDAY,
    }
    return mapping.get(normalized)


def parse_time(value: str) -> Optional[time]:
    value = value.strip().replace(".", ":")
    for pattern in ("%H:%M", "%H:%M:%S", "%I:%M %p", "%I:%M%p", "%I %p", "%I%p"):
        try:
            parsed = datetime.strptime(value.upper(), pattern).time()
            return time(parsed.hour, parsed.minute, parsed.second)
        except ValueError:
            continue
    return None


def parse_time_range(value: str) -> tuple[Optional[time], Optional[time]]:
    matches = list(re.finditer(
        r"(?<!\d)(\d{1,2}(?::\d{2}|\.\d{2})?(?:\s*[ap]\.?m\.?)?)\s*(?:-|–|—|to|until)\s*(\d{1,2}(?::\d{2}|\.\d{2})?(?:\s*[ap]\.?m\.?)?)(?!\d)",
        value,
        flags=re.IGNORECASE,
    ))
    if not matches:
        # Support compact 09:00–10:00 while keeping the separator required.
        return None, None
    first, second = matches[0].groups()
    start = parse_time(first)
    end = parse_time(second)
    if start is None or end is None or start >= end:
        return None, None
    return start, end


def parse_time_ranges(value: str) -> list[tuple[time, time]]:
    ranges: list[tuple[time, time]] = []
    for line in re.split(r"[\n;]+", value):
        start, end = parse_time_range(line)
        if start is not None and end is not None:
            ranges.append((start, end))
    if not ranges:
        start, end = parse_time_range(value)
        if start is not None and end is not None:
            ranges.append((start, end))
    return ranges


def classify_session_type(value: str) -> Optional[SessionType]:
    text = normalize_label(value)
    if text in {"p", "pr"}:
        return SessionType.PRACTICAL
    if text == "t":
        return SessionType.TUTORIAL
    if text == "l":
        return SessionType.LECTURE
    if any(word in text.split() for word in ("lab", "practical", "prac")):
        return SessionType.PRACTICAL
    if any(word in text.split() for word in ("tutorial", "tut")):
        return SessionType.TUTORIAL
    if "quiz" in text.split() or "quizzes" in text.split():
        return SessionType.QUIZ
    if any(word in text.split() for word in ("exam", "examination", "midterm")):
        return SessionType.EXAMINATION
    if "assignment" in text.split() or "deadline" in text.split():
        return SessionType.ASSIGNMENT
    if "lecture" in text.split() or "lec" in text.split():
        return SessionType.LECTURE
    return None


def infer_session_type(value: str) -> Optional[SessionType]:
    """Infer only when an explicit type label occurs in source text."""
    return classify_session_type(value)
