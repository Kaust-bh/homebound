import { describe, expect, it } from "vitest";
import {
  AI_PROVIDERS,
  getTimetableExtractionPrompt,
  SAMPLE_AI_TIMETABLE_CSV,
  TIMETABLE_CSV_HEADER_ROW,
  TIMETABLE_CSV_HEADERS,
} from "./ai-prompt";

describe("AI timetable extraction prompt", () => {
  it("includes all canonical CSV header columns recognized by the timetable parser", () => {
    expect(TIMETABLE_CSV_HEADERS).toEqual([
      "Subject",
      "Code",
      "Day",
      "Start",
      "End",
      "Type",
      "Room",
      "Faculty",
      "Batch",
    ]);
    expect(TIMETABLE_CSV_HEADER_ROW).toBe("Subject,Code,Day,Start,End,Type,Room,Faculty,Batch");
  });

  it("provides active URLs for ChatGPT, Gemini, and Claude", () => {
    const providerNames = AI_PROVIDERS.map((p) => p.name);
    expect(providerNames).toContain("ChatGPT");
    expect(providerNames).toContain("Gemini");
    expect(providerNames).toContain("Claude");

    for (const provider of AI_PROVIDERS) {
      expect(provider.url).toMatch(/^https:\/\//);
      expect(provider.name.trim().length).toBeGreaterThan(0);
      expect(provider.description.trim().length).toBeGreaterThan(0);
    }
  });

  it("generates an extraction prompt satisfying all parser and reliability rules", () => {
    const prompt = getTimetableExtractionPrompt();

    // Contains header row
    expect(prompt).toContain(TIMETABLE_CSV_HEADER_ROW);

    // Individual sessions & recurring sessions
    expect(prompt).toMatch(/individual (academic )?session|individual class or lab/i);
    expect(prompt).toMatch(/separate row/i);

    // Subject names and codes
    expect(prompt).toMatch(/subject and course names/i);
    expect(prompt).toMatch(/course code/i);

    // Weekdays
    expect(prompt).toMatch(/weekday name/i);
    expect(prompt).toMatch(/Monday/);
    expect(prompt).toMatch(/Friday/);

    // 24-hour HH:MM time
    expect(prompt).toMatch(/24-hour/i);
    expect(prompt).toMatch(/HH:MM/);

    // Session types
    expect(prompt).toMatch(/Lecture/i);
    expect(prompt).toMatch(/Tutorial/i);
    expect(prompt).toMatch(/Practical/i);
    expect(prompt).toMatch(/Lab/i);

    // Optional metadata
    expect(prompt).toMatch(/Room/i);
    expect(prompt).toMatch(/Faculty/i);
    expect(prompt).toMatch(/Batch/i);

    // Strict validation - never invent info
    expect(prompt).toMatch(/never invent|do not guess/i);

    // Ambiguities reported separately
    expect(prompt).toMatch(/ambiguous/i);

    // Downloadable CSV code block
    expect(prompt).toMatch(/```csv/);
  });

  it("includes a sample CSV matching the prompt's schema", () => {
    const lines = SAMPLE_AI_TIMETABLE_CSV.trim().split("\n");
    expect(lines[0]).toBe(TIMETABLE_CSV_HEADER_ROW);
    expect(lines.length).toBeGreaterThan(1);

    for (const line of lines.slice(1)) {
      const columns = line.split(",");
      // Must have at least 9 columns (since header has 9)
      expect(columns.length).toBe(9);
      expect(columns[0].trim().length).toBeGreaterThan(0); // Subject
      expect(columns[2].trim().length).toBeGreaterThan(0); // Day
      expect(columns[3].trim()).toMatch(/^\d{2}:\d{2}$/); // Start
      expect(columns[4].trim()).toMatch(/^\d{2}:\d{2}$/); // End
    }
  });
});
