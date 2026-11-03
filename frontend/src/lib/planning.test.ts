import { describe, expect, it } from "vitest";
import { enumerateDates, validateTripPreferences } from "./planning";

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
