import { describe, expect, it } from "vitest";
import {
  countInclusiveDays,
  DEFAULT_EVEN_SEMESTER_LATEST_RETURN,
  detectSemester,
  enumerateDates,
  formatIndianDate,
  formatIndianDateRange,
  formatIndianDateWithWeekday,
  formatSubjectMissBreakdown,
  getDefaultTripDateRange,
  summarizeMissedBySubject,
  validateConstrainedTrip,
  validateTripPreferences,
} from "./planning";

describe("travel planning inputs", () => {
  it("validates duration and inclusive date range", () => {
    expect(validateTripPreferences({ duration_days: 3, earliest_departure: "2027-01-01", latest_return: "2027-01-03", excluded_dates: [], block_on_exams: true })).toEqual([]);
    expect(validateTripPreferences({ duration_days: 22, earliest_departure: "2027-01-01", latest_return: "2027-01-03", excluded_dates: [], block_on_exams: true })).toHaveLength(2);
  });

  it("reports reversed or too-short ranges and duplicate restrictions", () => {
    expect(validateTripPreferences({ duration_days: 2, earliest_departure: "2027-01-04", latest_return: "2027-01-03", excluded_dates: ["2027-01-03", "2027-01-03"], block_on_exams: true })).toEqual([
      "Latest return must be on or after earliest departure.",
      "The date range is shorter than the selected trip duration.",
      "Remove duplicate excluded dates.",
    ]);
  });

  it("enumerates inclusive calendar dates", () => {
    expect(enumerateDates("2027-02-27", "2027-03-01")).toEqual(["2027-02-27", "2027-02-28", "2027-03-01"]);
  });
});

describe("Indian date formatting (DD/MM/YY)", () => {
  it("formats ISO strings to DD/MM/YY without timezone drift", () => {
    expect(formatIndianDate("2026-09-14")).toBe("14/09/26");
    expect(formatIndianDate("2027-01-04")).toBe("04/01/27");
    expect(formatIndianDate("2026-12-21")).toBe("21/12/26");
    expect(formatIndianDate("")).toBe("");
    expect(formatIndianDate(null)).toBe("");
  });

  it("formats date ranges consistently", () => {
    expect(formatIndianDateRange("2026-09-14", "2026-09-20")).toBe("14/09/26 – 20/09/26");
    expect(formatIndianDateRange("2027-01-15", "2027-01-19")).toBe("15/01/27 – 19/01/27");
  });

  it("formats dates with deterministic weekday", () => {
    // 2026-09-14 is a Monday
    expect(formatIndianDateWithWeekday("2026-09-14")).toBe("Mon, 14/09/26");
    // 2027-01-04 is a Monday
    expect(formatIndianDateWithWeekday("2027-01-04")).toBe("Mon, 04/01/27");
  });
});

describe("MIT Manipal semester detection", () => {
  it("detects odd semester (Jul-Dec) accurately from date", () => {
    const res = detectSemester(null, "2026-09-15");
    expect(res.current.semester).toBe("odd");
    expect(res.current.academicYear).toBe("2026-27");
    expect(res.current.startDate).toBe("2026-07-13");
    expect(res.current.endDate).toBe("2026-12-21");
    expect(res.available.odd.label).toContain("Odd Semester 2026-27");
    expect(res.available.even.label).toContain("Even Semester 2026-27");
  });

  it("detects even semester (Jan-Jun) accurately from date", () => {
    const res = detectSemester(null, "2027-02-10");
    expect(res.current.semester).toBe("even");
    expect(res.current.academicYear).toBe("2026-27");
    expect(res.current.startDate).toBe("2027-01-04");
    expect(res.current.endDate).toBe("2027-06-26");

    const defaultTripRange = getDefaultTripDateRange(res.current);
    expect(defaultTripRange.startDate).toBe("2027-01-04");
    expect(defaultTripRange.endDate).toBe(DEFAULT_EVEN_SEMESTER_LATEST_RETURN);
    expect(defaultTripRange.endDate).toBe("2027-05-01");
  });

  it("infers semester from timetable session dates over current date", () => {
    // Reference date is in Odd semester, but timetable has sessions in February 2027 (Even semester)
    const timetableSessions = [
      { date: "2027-02-01" },
      { date: "2027-02-08" },
      { date: "2027-03-05" },
    ];
    const res = detectSemester(null, timetableSessions, "2026-09-15");
    expect(res.current.semester).toBe("even");
    expect(res.current.startDate).toBe("2027-01-04");
  });

  it("refines boundaries using central academic calendar events taking multi-day event end dates into account", () => {
    const mockCalendar = {
      start_date: "2026-07-13",
      end_date: "2027-06-26",
      events: [
        { start_date: "2026-09-14", end_date: "2026-09-19", title: "Mid-Term Exams" },
        { start_date: "2026-12-14", end_date: "2026-12-21", title: "Odd semester Makeup Exams" },
        { start_date: "2027-01-04", end_date: "2027-01-04", title: "Even semester Reopening" },
        { start_date: "2027-05-10", end_date: "2027-05-23", title: "Even semester End-semester Exams" },
        { start_date: "2027-06-14", end_date: "2027-06-26", title: "Even semester Makeup Exams" },
      ],
    };

    const res = detectSemester(mockCalendar, "2026-10-01");
    expect(res.current.semester).toBe("odd");
    expect(res.current.startDate).toBe("2026-07-13");
    expect(res.current.endDate).toBe("2026-12-21");
    expect(res.available.even.startDate).toBe("2027-01-04");
    expect(res.available.even.endDate).toBe("2027-06-26");
  });
});

describe("summarizeMissedBySubject", () => {
  it("returns an empty array when no sessions are missed", () => {
    expect(summarizeMissedBySubject([])).toEqual([]);
  });

  it("groups sessions case-insensitively by subject, counts types, and sorts by total descending", () => {
    const summary = summarizeMissedBySubject([
      { subject: "Operating Systems", subject_code: "CSE 2201", session_type: "lecture", weight: 1 },
      { subject: "Probability and Optimization", subject_code: "MAT 2201", session_type: "lecture", weight: 1 },
      { subject: "  probability and optimization ", subject_code: null, session_type: "tutorial", weight: 1 },
      { subject: "Probability and Optimization", subject_code: "MAT 2201", session_type: "lecture", weight: 1 },
      { subject: "Database Systems Lab", subject_code: "CSE 2262", session_type: "practical", weight: 4 },
      { subject: "Operating Systems", subject_code: "CSE 2201", session_type: "practical", weight: 4 },
    ]);

    expect(summary).toEqual([
      {
        subject: "Probability and Optimization",
        subjectCode: "MAT 2201",
        total: 3,
        lectures: 2,
        tutorials: 1,
        practicals: 0,
        assessments: 0,
        weightedPenalty: 3,
      },
      {
        subject: "Operating Systems",
        subjectCode: "CSE 2201",
        total: 2,
        lectures: 1,
        tutorials: 0,
        practicals: 1,
        assessments: 0,
        weightedPenalty: 5,
      },
      {
        subject: "Database Systems Lab",
        subjectCode: "CSE 2262",
        total: 1,
        lectures: 0,
        tutorials: 0,
        practicals: 1,
        assessments: 0,
        weightedPenalty: 4,
      },
    ]);

    expect(formatSubjectMissBreakdown(summary[0])).toBe("2 lectures, 1 tutorial");
    expect(formatSubjectMissBreakdown(summary[1])).toBe("1 lecture, 1 lab");
    expect(formatSubjectMissBreakdown(summary[2])).toBe("1 lab");
  });

  it("breaks ties on total count by weightedPenalty descending then subject name ascending", () => {
    const summary = summarizeMissedBySubject([
      { subject: "Web Tech", session_type: "lecture", weight: 1 },
      { subject: "Algorithms", session_type: "lecture", weight: 1 },
      { subject: "Networks Lab", session_type: "practical", weight: 4 },
    ]);

    expect(summary.map((s) => s.subject)).toEqual(["Networks Lab", "Algorithms", "Web Tech"]);
  });
});

describe("Plan Around My Dates validation", () => {
  it("counts inclusive calendar days accurately", () => {
    expect(countInclusiveDays("2027-02-03", "2027-02-04")).toBe(2);
    expect(countInclusiveDays("2027-02-02", "2027-02-06")).toBe(5);
    expect(countInclusiveDays("2027-02-03", "2027-02-03")).toBe(1);
    expect(countInclusiveDays("2027-02-05", "2027-02-03")).toBe(0);
  });

  it("accepts valid constrained trip inputs inside calendar bounds", () => {
    expect(
      validateConstrainedTrip(
        {
          required_home_start: "2027-02-03",
          required_home_end: "2027-02-04",
          trip_duration_days: 5,
          excluded_dates: [],
          block_on_exams: true,
        },
        { startDate: "2026-07-18", endDate: "2027-06-26" },
      ),
    ).toEqual([]);
  });

  it("rejects duration shorter than required home stay, reversed dates, and out-of-calendar dates", () => {
    const shortErrors = validateConstrainedTrip({
      required_home_start: "2027-02-03",
      required_home_end: "2027-02-07",
      trip_duration_days: 3,
      excluded_dates: [],
      block_on_exams: true,
    });
    expect(shortErrors).toEqual([
      "Trip duration (3 days) cannot be shorter than your required home stay (5 days).",
    ]);

    const boundsErrors = validateConstrainedTrip(
      {
        required_home_start: "2028-01-05",
        required_home_end: "2028-01-04",
        trip_duration_days: 0,
        excluded_dates: ["2028-01-05", "2028-01-05"],
        block_on_exams: true,
      },
      { startDate: "2026-07-18", endDate: "2027-06-26" },
    );
    expect(boundsErrors).toHaveLength(4);
  });
});
