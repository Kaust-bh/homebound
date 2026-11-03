from __future__ import annotations

from datetime import date, time, timedelta
from typing import Iterable

from app.domain.models import (
    AcademicEvent,
    AcademicSession,
    EventType,
    MissedSession,
    OptimizationRequest,
    OptimizationResponse,
    OverrideAction,
    Recommendation,
    ScheduleOverride,
    SessionType,
    Semester,
    Weekday,
)


def generate_occurrences(
    semester: Semester, overrides: Iterable[ScheduleOverride] = ()
) -> list[tuple[date, AcademicSession]]:
    """Expand weekly sessions, then apply date-level changes and holidays."""
    by_date: dict[date, dict[str, AcademicSession]] = {}
    total_days = (semester.end_date - semester.start_date).days
    for offset in range(total_days + 1):
        day = semester.start_date + timedelta(days=offset)
        week_index = offset // 7
        weekday = Weekday(day.strftime("%A").lower())
        for session in semester.sessions:
            if session.day is not None and session.day == weekday:
                if session.weeks is not None and week_index not in session.weeks:
                    continue
                if session.week_offset is not None and week_index % 2 != session.week_offset:
                    continue
                by_date.setdefault(day, {})[session.id] = session
            elif session.date == day:
                by_date.setdefault(day, {})[session.id] = session

    for override in overrides:
        if not semester.start_date <= override.date <= semester.end_date:
            continue
        scheduled = by_date.setdefault(override.date, {})
        if override.action in (OverrideAction.CANCEL, OverrideAction.REPLACE):
            scheduled.pop(override.session_id or "", None)
        if override.action in (OverrideAction.ADD, OverrideAction.REPLACE):
            assert override.replacement is not None
            scheduled[override.replacement.id] = override.replacement

    holidays = {
        day
        for event in semester.events
        if event.event_type == EventType.HOLIDAY
        for day in _dates_between(event.start_date, event.end_date)
    }
    occurrences = [
        (day, session)
        for day, sessions in by_date.items()
        if day not in holidays
        for session in sessions.values()
    ]
    return sorted(occurrences, key=lambda item: (item[0], item[1].start_time, item[1].id))


def optimize(request: OptimizationRequest) -> OptimizationResponse:
    """Exhaustively enumerate inclusive travel intervals and rank eligible ones."""
    semester = request.semester
    prefs = request.preferences
    first_start = max(prefs.earliest_departure, semester.start_date)
    last_return = min(prefs.latest_return, semester.end_date)
    occurrences = generate_occurrences(semester, request.overrides)
    candidate_events = [event for event in semester.events if event.event_type != EventType.HOLIDAY]
    ranked: list[Recommendation] = []
    evaluated = rejected = 0

    last_departure = last_return - timedelta(days=prefs.duration_days - 1)
    if last_departure < first_start:
        return OptimizationResponse(recommendations=[], windows_evaluated=0, windows_rejected=0)

    for departure in _dates_between(first_start, last_departure):
        return_date = departure + timedelta(days=prefs.duration_days - 1)
        interval_dates = set(_dates_between(departure, return_date))
        if interval_dates.intersection(prefs.excluded_dates):
            continue
        evaluated += 1

        missed = [
            _missed_session(day, session, request)
            for day, session in occurrences
            if day in interval_dates
        ]
        event_conflicts: list[str] = [
            f"{item.subject} ({item.date.isoformat()})"
            for item in missed
            if item.session_type == SessionType.EXAMINATION and prefs.block_on_exams
        ]
        for event in candidate_events:
            event_days = set(_dates_between(
                max(event.start_date, departure), min(event.end_date, return_date)
            )) if event.start_date <= return_date and event.end_date >= departure else set()
            if not event_days:
                continue
            # An event may link to its timetable occurrence so it is scored once.
            if event.session_id and any(
                item.session_id == event.session_id and item.date in event_days
                for item in missed
            ):
                continue
            session_type = _event_session_type(event.event_type)
            if event.event_type == EventType.EXAMINATION and prefs.block_on_exams:
                event_conflicts.append(event.title)
                continue
            # One event record represents one assessment, even when it spans multiple days.
            event_day = min(event_days)
            missed.append(MissedSession(
                date=event_day,
                session_id=f"event:{event.id}",
                subject=event.title,
                session_type=session_type,
                start_time=event.start_time or time.min,
                end_time=event.end_time or time.max,
                weight=request.weights.get(session_type, 0.0),
            ))

        eligible = not event_conflicts
        if not eligible:
            rejected += 1
        missed.sort(key=lambda item: (item.date, item.start_time, item.session_id))
        counts = _counts(missed)
        score = sum(item.weight for item in missed)
        explanation = _explanation(missed, score, event_conflicts)
        ranked.append(Recommendation(
            departure_date=departure,
            return_date=return_date,
            duration_days=prefs.duration_days,
            missed_sessions=missed,
            missed_lectures=counts[SessionType.LECTURE],
            missed_tutorials=counts[SessionType.TUTORIAL],
            missed_practicals=counts[SessionType.PRACTICAL],
            missed_assessments=counts[SessionType.QUIZ] + counts[SessionType.ASSIGNMENT] + counts[SessionType.EXAMINATION],
            weighted_penalty=score,
            hard_constraint_conflicts=event_conflicts,
            eligible=eligible,
            explanation=explanation,
        ))

    eligible_windows = [window for window in ranked if window.eligible]
    eligible_windows.sort(key=lambda item: (
        item.weighted_penalty,
        item.missed_practicals,
        len(item.missed_sessions),
        item.missed_assessments,
        item.departure_date,
        item.return_date,
    ))
    return OptimizationResponse(
        recommendations=eligible_windows[: prefs.max_results],
        windows_evaluated=evaluated,
        windows_rejected=rejected,
    )


def _missed_session(day: date, session: AcademicSession, request: OptimizationRequest) -> MissedSession:
    return MissedSession(
        date=day,
        session_id=session.id,
        subject=session.subject,
        subject_code=session.subject_code,
        session_type=session.session_type,
        start_time=session.start_time,
        end_time=session.end_time,
        weight=request.weights.get(session.session_type, 0.0),
    )


def _event_session_type(event_type: EventType) -> SessionType:
    return {
        EventType.QUIZ: SessionType.QUIZ,
        EventType.ASSIGNMENT: SessionType.ASSIGNMENT,
        EventType.EXAMINATION: SessionType.EXAMINATION,
        EventType.OTHER: SessionType.ASSIGNMENT,
        EventType.HOLIDAY: SessionType.LECTURE,
    }[event_type]


def _counts(sessions: list[MissedSession]) -> dict[SessionType, int]:
    return {kind: sum(item.session_type == kind for item in sessions) for kind in SessionType}


def _explanation(missed: list[MissedSession], score: float, conflicts: list[str]) -> str:
    if conflicts:
        return "Conflicts with hard-constraint examination(s): " + ", ".join(sorted(conflicts)) + "."
    if not missed:
        return "No scheduled academic commitments fall within this window (weighted penalty 0)."
    labels = f"{len(missed)} scheduled commitment(s)" \
        f" including {sum(item.session_type == SessionType.PRACTICAL for item in missed)} practical(s)"
    return f"Misses {labels}; weighted academic penalty is {score:g}. Lower is better."


def _dates_between(start: date, end: date) -> list[date]:
    if end < start:
        return []
    return [start + timedelta(days=offset) for offset in range((end - start).days + 1)]
