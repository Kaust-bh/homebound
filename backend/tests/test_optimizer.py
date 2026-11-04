from datetime import date, time, timedelta

import pytest
from pydantic import ValidationError

from app.domain.models import (
    AcademicEvent,
    AcademicSession,
    EventType,
    OptimizationRequest,
    OverrideAction,
    ScheduleOverride,
    Semester,
    SessionType,
    TripPreferences,
    Weekday,
)
from app.domain.optimizer import generate_occurrences, optimize


def session(session_id: str, weekday: Weekday, kind: SessionType = SessionType.LECTURE) -> AcademicSession:
    return AcademicSession(
        id=session_id,
        subject=f"Subject {session_id}",
        session_type=kind,
        day=weekday,
        start_time=time(9),
        end_time=time(10),
    )


def request(
    sessions: list[AcademicSession] | None = None,
    events: list[AcademicEvent] | None = None,
    overrides: list[ScheduleOverride] | None = None,
    start: date = date(2025, 1, 6),  # Monday; synthetic test calendar only.
    end: date = date(2025, 1, 19),
    duration: int = 2,
    excluded: list[date] | None = None,
    block_on_exams: bool = True,
) -> OptimizationRequest:
    return OptimizationRequest(
        semester=Semester(
            id="synthetic-semester",
            name="Synthetic test semester",
            start_date=start,
            end_date=end,
            sessions=sessions or [],
            events=events or [],
        ),
        preferences=TripPreferences(
            duration_days=duration,
            earliest_departure=start,
            latest_return=end,
            excluded_dates=excluded or [],
            block_on_exams=block_on_exams,
        ),
        overrides=overrides or [],
    )


def isolate_window(value: OptimizationRequest, departure: date) -> OptimizationRequest:
    """Constrain ranking so an expected high-cost window is retained in the result."""
    return value.model_copy(update={
        "preferences": value.preferences.model_copy(update={
            "earliest_departure": departure,
            "latest_return": departure + timedelta(days=value.preferences.duration_days - 1),
        }),
        "semester": value.semester.model_copy(update={
            "start_date": departure,
            "end_date": departure + timedelta(days=value.preferences.duration_days - 1),
        }),
    })


def test_trip_within_holiday_has_no_missed_sessions() -> None:
    value = request(
        [session("mon", Weekday.MONDAY)],
        [AcademicEvent(id="break", title="Break", event_type=EventType.HOLIDAY,
                       start_date=date(2025, 1, 6), end_date=date(2025, 1, 7))],
        duration=2,
    )
    result = optimize(value)
    best = result.recommendations[0]
    assert best.departure_date == date(2025, 1, 6)
    assert best.missed_sessions == []
    assert best.weighted_penalty == 0


def test_overlapping_lecture_is_counted_once() -> None:
    value = request([session("mon", Weekday.MONDAY)], duration=2)
    result = optimize(value)
    assert result.recommendations[0].missed_lectures == 0
    overlap = optimize(isolate_window(value, date(2025, 1, 6))).recommendations[0]
    assert overlap.missed_lectures == 1
    assert overlap.weighted_penalty == 1


def test_multiple_recurring_occurrences_and_sessions_in_one_day() -> None:
    sessions = [
        session("mon-a", Weekday.MONDAY),
        session("mon-b", Weekday.MONDAY, SessionType.PRACTICAL),
    ]
    value = request(sessions, start=date(2025, 1, 6), end=date(2025, 1, 6), duration=2)
    # No complete travel window fits the semester bounds.
    assert optimize(value).recommendations == []
    semester = value.semester.model_copy(update={"end_date": date(2025, 1, 12)})
    occurrences = generate_occurrences(semester)
    assert len([item for item in occurrences if item[0] == date(2025, 1, 6)]) == 2


def test_practical_weight_and_count_are_higher_than_lecture() -> None:
    value = request([
        session("mon", Weekday.MONDAY),
        session("tue-lab", Weekday.TUESDAY, SessionType.PRACTICAL),
    ])
    result = optimize(value)
    option = optimize(isolate_window(value, date(2025, 1, 6))).recommendations[0]
    assert option.missed_practicals == 1
    assert option.weighted_penalty == 5  # 1 (lecture) + 4 (practical) = 5


def test_exam_event_is_hard_constraint_by_default() -> None:
    exam = AcademicEvent(id="exam", title="Synthetic exam", event_type=EventType.EXAMINATION,
                         start_date=date(2025, 1, 6), end_date=date(2025, 1, 6))
    result = optimize(request(events=[exam]))
    assert result.windows_rejected > 0
    assert all("Synthetic exam" not in item.explanation for item in result.recommendations)
    assert all(item.eligible for item in result.recommendations)


def test_examination_session_is_also_a_hard_constraint() -> None:
    exam_session = AcademicSession(
        id="final", subject="Synthetic final", session_type=SessionType.EXAMINATION,
        date=date(2025, 1, 6), start_time=time(9), end_time=time(12),
    )
    value = request([exam_session])
    result = optimize(value)
    assert result.windows_rejected > 0
    assert all(item.eligible for item in result.recommendations)


def test_exam_can_be_soft_constraint_when_user_disables_block() -> None:
    exam = AcademicEvent(id="exam", title="Synthetic exam", event_type=EventType.EXAMINATION,
                         start_date=date(2025, 1, 6), end_date=date(2025, 1, 6))
    result = optimize(request(events=[exam], block_on_exams=False))
    overlap = optimize(isolate_window(request(events=[exam], block_on_exams=False), date(2025, 1, 6))).recommendations[0]
    assert overlap.missed_assessments == 1
    assert overlap.weighted_penalty == 15


def test_linked_calendar_event_does_not_double_count_session() -> None:
    quiz = AcademicSession(
        id="quiz-session", subject="Quiz A", session_type=SessionType.QUIZ,
        date=date(2025, 1, 6), start_time=time(9), end_time=time(10),
    )
    event = AcademicEvent(
        id="quiz-event", title="Quiz A", event_type=EventType.QUIZ,
        start_date=date(2025, 1, 6), end_date=date(2025, 1, 6), session_id="quiz-session",
    )
    value = isolate_window(request([quiz], [event]), date(2025, 1, 6))
    result = optimize(value).recommendations[0]
    assert len(result.missed_sessions) == 1
    assert result.missed_assessments == 1
    assert result.weighted_penalty == 15


def test_weekend_only_trip_has_zero_cost_when_schedule_is_weekdays() -> None:
    result = optimize(request([session("mon", Weekday.MONDAY)], duration=2))
    weekend = next(item for item in result.recommendations if item.departure_date == date(2025, 1, 11))
    assert weekend.weighted_penalty == 0


def test_date_override_cancels_recurring_occurrence() -> None:
    override = ScheduleOverride(date=date(2025, 1, 6), action=OverrideAction.CANCEL, session_id="mon")
    occ = generate_occurrences(request([session("mon", Weekday.MONDAY)]).semester, [override])
    assert not any(day == date(2025, 1, 6) for day, _ in occ)


def test_date_override_replaces_recurring_occurrence() -> None:
    replacement = AcademicSession(
        id="replacement", subject="Moved class", session_type=SessionType.TUTORIAL,
        date=date(2025, 1, 6), start_time=time(11), end_time=time(12),
    )
    override = ScheduleOverride(date=date(2025, 1, 6), action=OverrideAction.REPLACE,
                               session_id="mon", replacement=replacement)
    occ = generate_occurrences(request([session("mon", Weekday.MONDAY)]).semester, [override])
    monday = [item for day, item in occ if day == date(2025, 1, 6)]
    assert [item.id for item in monday] == ["replacement"]


def test_cancelled_session_and_added_date_specific_session() -> None:
    replacement = AcademicSession(
        id="extra", subject="Extra", session_type=SessionType.PRACTICAL,
        date=date(2025, 1, 7), start_time=time(13), end_time=time(15),
    )
    overrides = [
        ScheduleOverride(date=date(2025, 1, 6), action=OverrideAction.CANCEL, session_id="mon"),
        ScheduleOverride(date=date(2025, 1, 7), action=OverrideAction.ADD, replacement=replacement),
    ]
    occ = generate_occurrences(request([session("mon", Weekday.MONDAY)]).semester, overrides)
    assert not any(day == date(2025, 1, 6) and item.id == "mon" for day, item in occ)
    assert any(day == date(2025, 1, 7) and item.id == "extra" for day, item in occ)


def test_semester_boundaries_and_excluded_dates_are_respected() -> None:
    value = request(duration=2, excluded=[date(2025, 1, 6)])
    result = optimize(value)
    assert result.recommendations
    assert all(item.departure_date >= value.semester.start_date for item in result.recommendations)
    assert all(item.return_date <= value.semester.end_date for item in result.recommendations)
    assert all(date(2025, 1, 6) not in [item.departure_date + timedelta(days=i)
                                        for i in range(item.duration_days)] for item in result.recommendations)


def test_alternating_schedule_uses_semester_week_parity() -> None:
    alternating = session("week-a", Weekday.MONDAY).model_copy(update={"week_offset": 0})
    value = request([alternating], end=date(2025, 1, 26))
    occurrences = generate_occurrences(value.semester)
    mondays = [day for day, item in occurrences if item.id == "week-a"]
    assert mondays == [date(2025, 1, 6), date(2025, 1, 20)]


def test_alternating_schedule_has_no_week_one_occurrence() -> None:
    alternating = session("week-a", Weekday.MONDAY).model_copy(update={"week_offset": 0})
    value = request([alternating], start=date(2025, 1, 6), end=date(2025, 1, 12))
    mondays = [day for day, item in generate_occurrences(value.semester) if item.id == "week-a"]
    assert mondays == [date(2025, 1, 6)]


def test_deterministic_tie_break_and_top_five() -> None:
    value = request(duration=2, start=date(2025, 1, 6), end=date(2025, 2, 5))
    first, second = optimize(value), optimize(value)
    assert len(first.recommendations) == 5
    assert first == second
    assert first.recommendations == sorted(first.recommendations, key=lambda item: (item.weighted_penalty, item.missed_practicals,
                                                                                    len(item.missed_sessions), item.missed_assessments,
                                                                                    item.departure_date, item.return_date))


@pytest.mark.parametrize("payload", [
    {"id": "bad", "subject": "X", "session_type": "lecture", "day": "monday",
     "start_time": "12:00", "end_time": "09:00"},
    {"id": "bad", "subject": "X", "session_type": "lecture", "start_time": "09:00", "end_time": "10:00"},
    {"id": "bad", "subject": "X", "session_type": "unknown", "day": "monday",
     "start_time": "09:00", "end_time": "10:00"},
])
def test_invalid_or_incomplete_sessions_rejected(payload: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        AcademicSession(**payload)


def test_invalid_trip_duration_and_semester_dates_rejected() -> None:
    with pytest.raises(ValidationError):
        TripPreferences(duration_days=22, earliest_departure=date(2025, 1, 1), latest_return=date(2025, 2, 1))
    with pytest.raises(ValidationError):
        Semester(id="bad", name="Bad", start_date=date(2025, 2, 1), end_date=date(2025, 1, 1))


@pytest.mark.parametrize("duration", [2, 21])
def test_supported_duration_bounds(duration: int) -> None:
    preferences = TripPreferences(
        duration_days=duration,
        earliest_departure=date(2025, 1, 1),
        latest_return=date(2025, 3, 1),
    )
    assert preferences.duration_days == duration


def test_negative_custom_weight_is_rejected() -> None:
    with pytest.raises(ValidationError):
        OptimizationRequest(
            semester=request().semester,
            preferences=request().preferences,
            weights={SessionType.LECTURE: -1},
        )


def test_custom_weights_override_defaults_without_zeroing_other_types() -> None:
    value = OptimizationRequest(
        semester=request([session("mon", Weekday.MONDAY)]).semester,
        preferences=request().preferences,
        weights={SessionType.LECTURE: 2},
    )
    assert value.weights[SessionType.LECTURE] == 2
    assert value.weights[SessionType.PRACTICAL] == 4


def test_excluded_windows_do_not_increment_evaluated_count() -> None:
    result = optimize(request(excluded=[date(2025, 1, 6)], start=date(2025, 1, 6), end=date(2025, 1, 7)))
    assert result.windows_evaluated == 0
