import { describe, expect, it } from "vitest";
import {
  AI_PROVIDERS,
  getTimetableExtractionPrompt,
  normalizePastedCsv,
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
      "Section",
      "Lab_Batch",
      "Original_Subgroup",
    ]);
    expect(TIMETABLE_CSV_HEADER_ROW).toBe(
      "Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup"
    );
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

  it("generates an extraction prompt satisfying all parser, lab batch, and reliability rules", () => {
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

    // Universal Batch 1 & Batch 2 terminology
    expect(prompt).toMatch(/Batch 1/i);
    expect(prompt).toMatch(/Batch 2/i);
    expect(prompt).toMatch(/Section/i);
    expect(prompt).toMatch(/Lab_Batch/i);
    expect(prompt).toMatch(/Original_Subgroup/i);

    // Extracts all labs for both batches with resolved labels; only clarifies genuinely unclear labs
    expect(prompt).toMatch(/ALL labs for BOTH Batch 1 AND Batch 2/i);
    expect(prompt).toMatch(/do NOT ask which batch I am in/i);
    expect(prompt).not.toMatch(/Are you in Batch 1 or Batch 2\?/i);
    expect(prompt).toMatch(/clarif/i);
    expect(prompt).toMatch(/avoid leaving "unknown"/i);
    expect(prompt).toMatch(/Never Merge Two Batches/i);
    expect(prompt).toMatch(/B1/i);
    expect(prompt).toMatch(/H1/i);
    expect(prompt).toMatch(/sub-rows/i);
    expect(prompt).toMatch(/legend/i);

    // Strict validation - never invent info
    expect(prompt).toMatch(/never invent|do not fabricate/i);

    // Ambiguities resolved before final CSV
    expect(prompt).toMatch(/ambiguous|unlabeled/i);

    // Plain copy-pasteable CSV code block
    expect(prompt).toMatch(/```csv/);
    expect(prompt).toMatch(/copy-pasteable/i);
  });

  it("includes a sample CSV matching the prompt's schema", () => {
    const lines = SAMPLE_AI_TIMETABLE_CSV.trim().split("\n");
    expect(lines[0]).toBe(TIMETABLE_CSV_HEADER_ROW);
    expect(lines.length).toBeGreaterThan(1);

    for (const line of lines.slice(1)) {
      const columns = line.split(",");
      // Must have at least 11 columns (since header has 11)
      expect(columns.length).toBe(11);
      expect(columns[0].trim().length).toBeGreaterThan(0); // Subject
      expect(columns[2].trim().length).toBeGreaterThan(0); // Day
      expect(columns[3].trim()).toMatch(/^\d{2}:\d{2}$/); // Start
      expect(columns[4].trim()).toMatch(/^\d{2}:\d{2}$/); // End
      expect(["1", "2", "both", "unknown"]).toContain(columns[9].trim()); // Lab_Batch
    }
  });

  describe("normalizePastedCsv", () => {
    it("accepts clean CSV text and reports row count", () => {
      const res = normalizePastedCsv(SAMPLE_AI_TIMETABLE_CSV);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.rowCount).toBe(6);
        expect(res.csv.startsWith(TIMETABLE_CSV_HEADER_ROW)).toBe(true);
      }
    });

    it("extracts CSV cleanly from markdown ```csv code blocks with surrounding prose", () => {
      const raw = `Here is your extracted MIT Manipal timetable:

\`\`\`csv
${TIMETABLE_CSV_HEADER_ROW}
Algorithms,CS2101,Monday,09:00,10:00,Lecture,AB5 204,Dr. Rao,Section H,both,
OS Lab,CSL202,Tuesday,14:00,16:30,Practical,Lab 3,Prof. Turing,Section H,1,H1
\`\`\`

Let me know if you need any edits!`;
      const res = normalizePastedCsv(raw);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.rowCount).toBe(2);
        expect(res.csv).not.toContain("```");
        expect(res.csv).not.toContain("Here is your extracted");
        expect(res.csv).toContain("OS Lab,CSL202");
      }
    });

    it("strips intro and trailing prose when pasted without code fences", () => {
      const raw = `Sure! Here are your classes:
${TIMETABLE_CSV_HEADER_ROW}
DBMS Lab,CSL203,Wednesday,14:00,16:30,Practical,Lab 4,Dr. Shannon,Section H,2,H2
Notes: All labs verified.`;
      const res = normalizePastedCsv(raw);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.rowCount).toBe(1);
        expect(res.csv).toBe(
          `${TIMETABLE_CSV_HEADER_ROW}\nDBMS Lab,CSL203,Wednesday,14:00,16:30,Practical,Lab 4,Dr. Shannon,Section H,2,H2\n`,
        );
      }
    });

    it("rejects empty text or header-only CSV", () => {
      expect(normalizePastedCsv("   ").ok).toBe(false);
      expect(normalizePastedCsv(TIMETABLE_CSV_HEADER_ROW).ok).toBe(false);
    });
  });
});
