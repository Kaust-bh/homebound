import { describe, expect, it } from "vitest";
import { canVerifyCalendar, canVerifyTimetable, EventDraft, SessionDraft } from "./extraction";

const validSession: SessionDraft = {
  id: "s-1",
  subject: "Synthetic course",
  subject_code: "SYN101",
  session_type: "lecture",
  day: "monday",
  start_time: "09:00:00",
  end_time: "10:00:00",
  warnings: [],
};

describe("verification readiness", () => {
  it("accepts complete recurring sessions", () => {
    expect(canVerifyTimetable([validSession])).toBe(true);
    expect(canVerifyTimetable([])).toBe(false);
  });

  it("requires corrections for missing times and classifications", () => {
    expect(canVerifyTimetable([{ ...validSession, end_time: null }])).toBe(false);
    expect(canVerifyTimetable([{ ...validSession, session_type: null }])).toBe(false);
  });

  it("requires a specific session to have exactly one schedule mode", () => {
    expect(canVerifyTimetable([{ ...validSession, date: "2027-01-05" }])).toBe(false);
    expect(canVerifyTimetable([{ ...validSession, day: null, date: "2027-01-05" }])).toBe(true);
  });

  it("accepts an event with a full date range and rejects reversed dates", () => {
    const event: EventDraft = {
      id: "e-1", title: "Synthetic break", event_type: "holiday",
      start_date: "2027-03-10", end_date: "2027-03-14", warnings: [],
    };
    expect(canVerifyCalendar([event])).toBe(true);
    expect(canVerifyCalendar([])).toBe(false);
    expect(canVerifyCalendar([{ ...event, end_date: "2027-03-09" }])).toBe(false);
  });

  it("requires both dates and a recognized category for calendar entries", () => {
    const event: EventDraft = { id: "e-2", title: "Exam", warnings: [] };
    expect(canVerifyCalendar([event])).toBe(false);
  });

  it("validates timetable sessions with lab batch assignments", () => {
    const labSession: SessionDraft = {
      ...validSession,
      id: "lab-1",
      session_type: "practical",
      lab_batch: "1",
      original_subgroup: "H1",
      parent_section: "Section H",
    };
    expect(canVerifyTimetable([labSession])).toBe(true);

    const labSession2: SessionDraft = {
      ...validSession,
      id: "lab-2",
      session_type: "practical",
      lab_batch: "2",
      original_subgroup: "H2",
    };
    expect(canVerifyTimetable([labSession2])).toBe(true);
  });

  it("rejects sessions where end time is before or equal to start time", () => {
    expect(canVerifyTimetable([{ ...validSession, start_time: "10:00", end_time: "09:00" }])).toBe(false);
    expect(canVerifyTimetable([{ ...validSession, start_time: "10:00", end_time: "10:00" }])).toBe(false);
  });

  it("rejects sessions with whitespace-only or empty subjects", () => {
    expect(canVerifyTimetable([{ ...validSession, subject: "" }])).toBe(false);
    expect(canVerifyTimetable([{ ...validSession, subject: "   " }])).toBe(false);
  });
});
