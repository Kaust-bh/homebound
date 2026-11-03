import { describe, expect, it, vi } from "vitest";
import {
  AnonymousRecommendation,
  extractTimetableStateless,
  fetchCurrentCalendar,
  optimizeAnonymous,
} from "./anonymous";

describe("anonymous travel planning client", () => {
  it("fetches the current active MIT Manipal academic calendar", async () => {
    const mockCalendar = {
      id: "mit-manipal-2027-even",
      institution: "mit_manipal",
      name: "MIT Manipal Academic Calendar 2026–2027 (Even Semester)",
      start_date: "2027-01-04",
      end_date: "2027-05-28",
      version_number: 1,
      is_active: true,
      published_at: "2026-11-04T00:00:00Z",
      events: [
        {
          id: "ev-1",
          title: "Republic Day",
          event_type: "holiday",
          start_date: "2027-01-26",
          end_date: "2027-01-26",
        },
      ],
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => mockCalendar,
    } as Response);

    const data = await fetchCurrentCalendar();
    expect(data.institution).toBe("mit_manipal");
    expect(data.name).toContain("MIT Manipal");
    expect(data.events.length).toBe(1);
    fetchSpy.mockRestore();
  });

  it("throws clear error when no academic calendar is published", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        detail: "No verified academic calendar is currently published for mit_manipal. Planning is unavailable until one is published.",
      }),
    } as Response);

    await expect(fetchCurrentCalendar()).rejects.toThrow("Planning is unavailable");
    fetchSpy.mockRestore();
  });

  it("parses timetable CSV statelessly and returns drafts", async () => {
    const mockDrafts = {
      sessions: [
        {
          id: "session-1",
          subject: "Operating Systems",
          session_type: "lecture",
          day: "monday",
          start_time: "09:00:00",
          end_time: "10:00:00",
          warnings: [],
        },
      ],
      warnings: [],
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => mockDrafts,
    } as Response);

    const dummyFile = new File(["dummy"], "timetable.csv", { type: "text/csv" });
    const result = await extractTimetableStateless(dummyFile);
    expect(result.sessions.length).toBe(1);
    expect(result.sessions[0].subject).toBe("Operating Systems");
    fetchSpy.mockRestore();
  });

  it("submits anonymous optimization request and returns top recommendations with rank assigned", async () => {
    const mockOptResponse = {
      calendar_id: "mit-manipal-2027-even",
      calendar_name: "MIT Manipal Academic Calendar 2026–2027 (Even Semester)",
      calendar_version: 1,
      start_date: "2027-01-04",
      end_date: "2027-05-28",
      windows_evaluated: 10,
      windows_rejected: 2,
      recommendations: [
        {
          departure_date: "2027-01-22",
          return_date: "2027-01-25",
          duration_days: 4,
          missed_sessions: [],
          missed_lectures: 0,
          missed_tutorials: 0,
          missed_practicals: 0,
          missed_assessments: 0,
          weighted_penalty: 0.0,
          hard_constraint_conflicts: [],
          eligible: true,
          explanation: "Best travel window with zero missed classes.",
        },
      ],
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => mockOptResponse,
    } as Response);

    const result = await optimizeAnonymous(
      [
        {
          id: "s-1",
          subject: "Computer Networks",
          session_type: "lecture",
          day: "monday",
          start_time: "09:00",
          end_time: "10:00",
          warnings: [],
        },
      ],
      {
        duration_days: 4,
        earliest_departure: "2027-01-20",
        latest_return: "2027-01-30",
        excluded_dates: [],
        block_on_exams: true,
      },
    );

    expect(result.recommendations.length).toBe(1);
    expect(result.recommendations[0].rank).toBe(1);
    expect(result.recommendations[0].duration_days).toBe(4);
    expect(result.recommendations[0].weighted_penalty).toBe(0.0);
    fetchSpy.mockRestore();
  });

  it("handles 413, 429, and 502 responses gracefully without crashing on non-JSON bodies", async () => {
    // 413 File too large
    const fetch413 = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 413,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ detail: "Files must be 10 MB or smaller." }),
    } as unknown as Response);
    const dummyFile = new File(["dummy"], "large.csv", { type: "text/csv" });
    await expect(extractTimetableStateless(dummyFile)).rejects.toThrow("Files must be 10 MB or smaller.");
    fetch413.mockRestore();

    // 429 Rate limit exceeded
    const fetch429 = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers({ "content-type": "text/plain" }),
      json: async () => { throw new Error("not json"); },
    } as unknown as Response);
    await expect(fetchCurrentCalendar()).rejects.toThrow("Rate limit exceeded");
    fetch429.mockRestore();

    // 502 Bad Gateway / cold start HTML page
    const fetch502 = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 502,
      headers: new Headers({ "content-type": "text/html" }),
      json: async () => { throw new Error("not json"); },
    } as unknown as Response);
    await expect(fetchCurrentCalendar()).rejects.toThrow("Homebound server is waking up or temporarily unavailable");
    fetch502.mockRestore();
  });
});
