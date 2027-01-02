from __future__ import annotations

import re
from datetime import date, time, timedelta
from typing import Iterable

from app.domain.models import (
    AcademicEvent,
    AcademicSession,
    DEFAULT_SESSION_WEIGHTS,
    EventType,
    MissedSession,
    OptimizationRequest,
    OptimizationResponse,
    OverrideAction,
    Recommendation,
    ScheduleOverride,
    SessionType,
    Semester,
    StudentImpact,
    Weekday,
)


def _sections_match(student_sec: Optional[str], session_sec: Optional[str]) -> bool:
    if not student_sec or not session_sec:
        return True
    s_stud = re.sub(r"^(section|sec)\s*", "", student_sec.strip(), flags=re.IGNORECASE).strip().upper()
    s_sess = re.sub(r"^(section|sec)\s*", "", session_sec.strip(), flags=re.IGNORECASE).strip().upper()
    if s_stud == s_sess:
        return True
    # If student provided "H" and session is "CSE H" (or vice versa):
    if len(s_stud) == 1 and re.search(r"\b" + re.escape(s_stud) + r"\b", s_sess):
        return True
    if len(s_sess) == 1 and re.search(r"\b" + re.escape(s_sess) + r"\b", s_stud):
        return True
    return False


def generate_occurrences(
    semester: Semester,
    overrides: Iterable[ScheduleOverride] = (),
    student_subgroup: Optional[str] = None,
    student_section: Optional[str] = None,
    student_lab_batch: Optional[str] = None,
) -> list[tuple[date, AcademicSession]]:
    """Expand weekly sessions, then apply date-level changes, timetable overrides, cutoffs, holidays, and lab batch/subgroup filtering."""
    # Build date-level timetable overrides and cutoff cancellations from semester events
    date_overrides: dict[date, Weekday] = {}
    cutoff_cancellations: dict[date, time] = {}

    for event in semester.events:
        for ev_day in _dates_between(event.start_date, event.end_date):
            if event.timetable_override is not None:
                override_val = event.timetable_override
                if isinstance(override_val, str):
                    override_val = Weekday(override_val.lower())
                date_overrides[ev_day] = override_val
            elif event.student_impact == StudentImpact.SPECIAL_TIMETABLE and event.notes:
                for wd in Weekday:
                    if wd.value in event.notes.lower():
                        date_overrides[ev_day] = wd
                        break

            if event.student_impact == StudentImpact.CANCEL_AFTER_CUTOFF and event.session_cutoff_time is not None:
                cutoff_cancellations[ev_day] = event.session_cutoff_time

    by_date: dict[date, dict[str, AcademicSession]] = {}
    total_days = (semester.end_date - semester.start_date).days
    for offset in range(total_days + 1):
        day = semester.start_date + timedelta(days=offset)
        week_index = offset // 7
        weekday = date_overrides.get(day, Weekday(day.strftime("%A").lower()))
        for session in semester.sessions:
            # 1. Parent section filtering: if student specified a section and session has a parent section
            if student_section and session.parent_section:
                if not _sections_match(student_section, session.parent_section):
                    continue

            # 2. Lab Batch & Subgroup filtering
            effective_subgroup = session.original_subgroup or session.subgroup
            if not effective_subgroup and session.batch:
                m = re.search(r"\b([A-Z][0-9]+)\b|\bbatch\s*[:#-]?\s*([A-Z0-9]+)\b", session.batch, re.IGNORECASE)
                if m:
                    effective_subgroup = m.group(1) or m.group(2)

            # Determine student lab batch (explicit or derived from student_subgroup)
            effective_student_batch = student_lab_batch
            if not effective_student_batch and student_subgroup:
                sg_m = re.search(r"\b[A-Z]?([12])\b|\bbatch\s*[:#-]?\s*([12])\b", student_subgroup, re.IGNORECASE)
                if sg_m:
                    effective_student_batch = sg_m.group(1) or sg_m.group(2)

            # For practical sessions:
            # - If lab_batch is "both", it applies to all students in the parent section.
            # - If lab_batch is "1", it applies only to Batch 1 students.
            # - If lab_batch is "2", it applies only to Batch 2 students.
            # - If lab_batch is "unknown", it applies to all until confirmed.
            if session.session_type == SessionType.PRACTICAL:
                if effective_student_batch:
                    if session.lab_batch == "1" and effective_student_batch == "2":
                        continue
                    if session.lab_batch == "2" and effective_student_batch == "1":
                        continue

            # Legacy exact subgroup comparison (e.g. H1 vs H2)
            if student_subgroup and effective_subgroup:
                if effective_subgroup.casefold() != student_subgroup.casefold():
                    continue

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

    # Apply afternoon / cutoff cancellations (e.g. Tech Tatva & Revels cancel sessions >= 13:00)
    for cancel_day, cutoff in cutoff_cancellations.items():
        if cancel_day in by_date:
            to_remove = [
                s_id for s_id, s in by_date[cancel_day].items()
                if s.start_time >= cutoff
            ]
            for s_id in to_remove:
                del by_date[cancel_day][s_id]

    # Full-day holidays cancel all scheduled sessions
    holidays = {
        day
        for event in semester.events
        if event.event_type == EventType.HOLIDAY
        or event.student_impact == StudentImpact.NO_CLASSES_ALL_DAY
        for day in _dates_between(event.start_date, event.end_date)
    }
    occurrences = [
        (day, session)
        for day, sessions in by_date.items()
        if day not in holidays
        for session in sessions.values()
    ]
    return sorted(occurrences, key=lambda item: (item[0], item[1].start_time, item[1].id))


def filter_candidate_events(events: Iterable[AcademicEvent]) -> list[AcademicEvent]:
    """Filter semester events that represent actual assessments or exam constraints."""
    candidate_events: list[AcademicEvent] = []
    for event in events:
        if event.event_type in (
            EventType.HOLIDAY,
            EventType.TIMETABLE_OVERRIDE,
            EventType.FESTIVAL,
            EventType.INSTRUCTIONAL_MILESTONE,
            EventType.ACADEMIC_DEADLINE,
            EventType.ACADEMIC_MILESTONE,
        ):
            continue
        if event.student_impact in (
            StudentImpact.NO_CLASSES_ALL_DAY,
            StudentImpact.SPECIAL_TIMETABLE,
            StudentImpact.CANCEL_AFTER_CUTOFF,
            StudentImpact.NORMAL_TIMETABLE,
            StudentImpact.INFORMATIONAL,
            StudentImpact.TENTATIVE_EXAM_CONSTRAINT,
        ):
            continue
        candidate_events.append(event)
    return candidate_events


def evaluate_interval(
    departure: date,
    return_date: date,
    occurrences: list[tuple[date, AcademicSession]],
    candidate_events: list[AcademicEvent],
    weights: dict[SessionType, float],
    block_on_exams: bool = True,
) -> Recommendation:
    """Evaluate missed sessions, exam conflicts, and penalties for a specific date interval."""
    interval_dates = set(_dates_between(departure, return_date))
    duration_days = (return_date - departure).days + 1

    missed = [
        MissedSession(
            date=day,
            session_id=session.id,
            subject=session.subject,
            subject_code=session.subject_code,
            session_type=session.session_type,
            start_time=session.start_time,
            end_time=session.end_time,
            weight=weights.get(session.session_type, 0.0),
        )
        for day, session in occurrences
        if day in interval_dates
    ]
    event_conflicts: list[str] = [
        f"{item.subject} ({item.date.isoformat()})"
        for item in missed
        if item.session_type == SessionType.EXAMINATION and block_on_exams
    ]
    for event in candidate_events:
        event_days = (
            set(_dates_between(max(event.start_date, departure), min(event.end_date, return_date)))
            if event.start_date <= return_date and event.end_date >= departure
            else set()
        )
        if not event_days:
            continue
        # An event may link to its timetable occurrence so it is scored once.
        if event.session_id and any(
            item.session_id == event.session_id and item.date in event_days
            for item in missed
        ):
            continue

        is_exam = (
            event.event_type in (EventType.EXAMINATION, EventType.EXAM_PERIOD)
            or event.student_impact == StudentImpact.EXAM_CONSTRAINT
        )
        if is_exam and block_on_exams:
            event_conflicts.append(event.title)
            continue

        session_type = _event_session_type(event.event_type)
        event_day = min(event_days)
        missed.append(
            MissedSession(
                date=event_day,
                session_id=f"event:{event.id}",
                subject=event.title,
                session_type=session_type,
                start_time=event.start_time or time.min,
                end_time=event.end_time or time.max,
                weight=weights.get(session_type, 0.0),
            )
        )

    eligible = not event_conflicts
    missed.sort(key=lambda item: (item.date, item.start_time, item.session_id))
    counts = _counts(missed)
    score = sum(item.weight for item in missed)
    explanation = _explanation(missed, score, event_conflicts)
    return Recommendation(
        departure_date=departure,
        return_date=return_date,
        duration_days=duration_days,
        missed_sessions=missed,
        missed_lectures=counts[SessionType.LECTURE],
        missed_tutorials=counts[SessionType.TUTORIAL],
        missed_practicals=counts[SessionType.PRACTICAL],
        missed_assessments=counts[SessionType.QUIZ] + counts[SessionType.ASSIGNMENT] + counts[SessionType.EXAMINATION],
        weighted_penalty=score,
        hard_constraint_conflicts=event_conflicts,
        eligible=eligible,
        explanation=explanation,
    )


def optimize(request: OptimizationRequest) -> OptimizationResponse:
    """Exhaustively enumerate inclusive travel intervals and rank eligible ones."""
    semester = request.semester
    prefs = request.preferences
    first_start = max(prefs.earliest_departure, semester.start_date)
    last_return = min(prefs.latest_return, semester.end_date)
    occurrences = generate_occurrences(
        semester,
        request.overrides,
        student_subgroup=prefs.student_subgroup,
        student_section=prefs.student_section,
        student_lab_batch=prefs.student_lab_batch,
    )

    candidate_events = filter_candidate_events(semester.events)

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

        rec = evaluate_interval(
            departure=departure,
            return_date=return_date,
            occurrences=occurrences,
            candidate_events=candidate_events,
            weights=request.weights,
            block_on_exams=prefs.block_on_exams,
        )
        if not rec.eligible:
            rejected += 1
        ranked.append(rec)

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


def optimize_constrained_trip(
    semester: Semester,
    required_home_start: date,
    required_home_end: date,
    trip_duration_days: int,
    overrides: Iterable[ScheduleOverride] = (),
    excluded_dates: Iterable[date] = (),
    block_on_exams: bool = True,
    max_results: int = 5,
    student_subgroup: Optional[str] = None,
    student_section: Optional[str] = None,
    student_lab_batch: Optional[str] = None,
    weights: Optional[dict[SessionType, float]] = None,
) -> tuple[OptimizationResponse, list[str], Optional[str]]:
    """Find top travel windows of fixed duration that fully contain [required_home_start, required_home_end].

    Reuses generate_occurrences(), filter_candidate_events(), evaluate_interval(), and DEFAULT_SESSION_WEIGHTS
    so scoring is 100% consistent with automatic optimization.
    """
    required_days = (required_home_end - required_home_start).days + 1
    if required_home_end < required_home_start:
        raise ValueError("required_home_end must be on or after required_home_start")
    if trip_duration_days < required_days:
        raise ValueError(
            f"trip_duration_days ({trip_duration_days}) must be at least the required home stay length ({required_days} days)"
        )

    effective_weights = dict(DEFAULT_SESSION_WEIGHTS)
    if weights is not None:
        effective_weights.update(weights)

    # Window [departure, departure + (D - 1)] must contain [required_home_start, required_home_end]
    # and stay within [semester.start_date, semester.end_date].
    earliest_dep = max(semester.start_date, required_home_end - timedelta(days=trip_duration_days - 1))
    latest_dep = min(required_home_start, semester.end_date - timedelta(days=trip_duration_days - 1))

    if latest_dep < earliest_dep:
        guidance = (
            f"No {trip_duration_days}-day travel window containing {required_home_start.isoformat()} to "
            f"{required_home_end.isoformat()} fits inside the academic calendar "
            f"({semester.start_date.isoformat()} to {semester.end_date.isoformat()}). "
            "Try shortening your trip duration or adjusting your required home dates."
        )
        return (
            OptimizationResponse(recommendations=[], windows_evaluated=0, windows_rejected=0),
            [],
            guidance,
        )

    occurrences = generate_occurrences(
        semester,
        overrides,
        student_subgroup=student_subgroup,
        student_section=student_section,
        student_lab_batch=student_lab_batch,
    )
    candidate_events = filter_candidate_events(semester.events)
    excluded_set = set(excluded_dates)

    ranked: list[Recommendation] = []
    evaluated = rejected = excluded_skipped = 0
    conflict_titles: set[str] = set()

    for departure in _dates_between(earliest_dep, latest_dep):
        return_date = departure + timedelta(days=trip_duration_days - 1)
        interval_dates = set(_dates_between(departure, return_date))
        if interval_dates.intersection(excluded_set):
            excluded_skipped += 1
            continue

        evaluated += 1
        rec = evaluate_interval(
            departure=departure,
            return_date=return_date,
            occurrences=occurrences,
            candidate_events=candidate_events,
            weights=effective_weights,
            block_on_exams=block_on_exams,
        )
        for conflict in rec.hard_constraint_conflicts:
            conflict_titles.add(conflict)
        if not block_on_exams:
            for ms in rec.missed_sessions:
                if ms.session_type == SessionType.EXAMINATION:
                    conflict_titles.add(ms.subject)
        if not rec.eligible:
            rejected += 1
        ranked.append(rec)

    eligible_windows = [window for window in ranked if window.eligible]
    # Primary: lowest weighted penalty.
    # Tie-breakers: fewer practicals -> fewer quizzes/assessments -> fewer total missed classes -> earliest dates.
    eligible_windows.sort(
        key=lambda item: (
            item.weighted_penalty,
            item.missed_practicals,
            item.missed_assessments,
            len(item.missed_sessions),
            item.departure_date,
            item.return_date,
        )
    )

    sorted_conflicts = sorted(conflict_titles)
    guidance: Optional[str] = None
    if not eligible_windows:
        if evaluated == 0 and excluded_skipped > 0:
            guidance = (
                f"All {excluded_skipped} possible {trip_duration_days}-day window(s) covering "
                f"{required_home_start.isoformat()} to {required_home_end.isoformat()} overlap your excluded dates. "
                "Remove conflicting excluded dates or adjust your trip duration."
            )
        elif rejected > 0 and sorted_conflicts:
            guidance = (
                f"Every {trip_duration_days}-day travel window containing {required_home_start.isoformat()} to "
                f"{required_home_end.isoformat()} overlaps an examination ({', '.join(sorted_conflicts)}). "
                "Turn off 'Avoid Examinations' to inspect the exact academic impact, or adjust your required home dates."
            )
        else:
            guidance = (
                f"No eligible {trip_duration_days}-day travel window could be found covering "
                f"{required_home_start.isoformat()} to {required_home_end.isoformat()}. "
                "Try adjusting your required home dates or trip duration."
            )

    return (
        OptimizationResponse(
            recommendations=eligible_windows[:max_results],
            windows_evaluated=evaluated,
            windows_rejected=rejected,
        ),
        sorted_conflicts,
        guidance,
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
    if event_type in (EventType.EXAMINATION, EventType.EXAM_PERIOD):
        return SessionType.EXAMINATION
    if event_type == EventType.QUIZ:
        return SessionType.QUIZ
    if event_type == EventType.ASSIGNMENT:
        return SessionType.ASSIGNMENT
    return SessionType.ASSIGNMENT


def _counts(sessions: list[MissedSession]) -> dict[SessionType, int]:
    return {kind: sum(item.session_type == kind for item in sessions) for kind in SessionType}


def _explanation(missed: list[MissedSession], score: float, conflicts: list[str]) -> str:
    if conflicts:
        return "Conflicts with hard-constraint examination(s): " + ", ".join(sorted(conflicts)) + "."
    if not missed:
        return "No scheduled academic commitments fall within this window (weighted penalty 0)."
    counts = _counts(missed)
    parts = []
    if counts[SessionType.LECTURE]:
        parts.append(f"{counts[SessionType.LECTURE]} lecture(s)")
    if counts[SessionType.PRACTICAL]:
        parts.append(f"{counts[SessionType.PRACTICAL]} practical(s)")
    if counts[SessionType.TUTORIAL]:
        parts.append(f"{counts[SessionType.TUTORIAL]} tutorial(s)")
    assessments = counts[SessionType.QUIZ] + counts[SessionType.ASSIGNMENT] + counts[SessionType.EXAMINATION]
    if assessments:
        parts.append(f"{assessments} assessment(s)")
    labels = ", ".join(parts) if parts else f"{len(missed)} scheduled commitment(s)"
    return f"Misses {labels}; weighted academic penalty is {score:g}. Lower is better."


def _dates_between(start: date, end: date) -> list[date]:
    if end < start:
        return []
    return [start + timedelta(days=offset) for offset in range((end - start).days + 1)]
