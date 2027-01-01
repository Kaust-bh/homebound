export interface AiProvider {
  id: string;
  name: string;
  url: string;
  description: string;
}

export const AI_PROVIDERS: readonly AiProvider[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    url: "https://chatgpt.com/",
    description: "OpenAI ChatGPT with document and image upload",
  },
  {
    id: "gemini",
    name: "Gemini",
    url: "https://gemini.google.com/",
    description: "Google Gemini with multimodal document analysis",
  },
  {
    id: "claude",
    name: "Claude",
    url: "https://claude.ai/",
    description: "Anthropic Claude with file attachment analysis",
  },
] as const;

export const TIMETABLE_CSV_HEADERS = [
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
] as const;

export const TIMETABLE_CSV_HEADER_ROW = TIMETABLE_CSV_HEADERS.join(",");

export function getTimetableExtractionPrompt(): string {
  return `You are an academic timetable extraction and verification assistant for MIT Manipal timetables. Extract EVERY individual class, tutorial, and lab session from the attached timetable document or image into plain, copy-pasteable CSV text matching the exact column schema below.

GOAL — COMPLETE, CLEAN CSV WITH ALL LABS LABELED BY BATCH:
- Extract ALL classes and ALL labs for BOTH Batch 1 AND Batch 2 into one complete CSV — do NOT ask which batch I am in and do NOT drop either batch's labs (Homebound lets me select Batch 1 or Batch 2 on the website).
- Every lab row in the final CSV must have a clearly resolved Lab_Batch ("1", "2", or "both") — avoid leaving "unknown" so I never have to fix lab batches after uploading.
- Only ask a brief clarifying question in this chat if a specific lab on the timetable is genuinely unlabeled, illegible, or ambiguous, so you can resolve it before outputting the final CSV.

Required CSV Header:
${TIMETABLE_CSV_HEADER_ROW}

Extraction Rules:
1. Individual Sessions: Extract every individual class, tutorial, or lab occurrence. If a course meets multiple times per week (for example, Monday and Wednesday), create a separate row for each occurrence.
2. Subject & Code: Preserve complete subject and course names (e.g., "Data Structures and Algorithms"). Check any course legend or footer table below the timetable grid to expand abbreviations (e.g., "OSL" -> "Operating Systems Lab") and capture course codes (e.g., "CS201", "CSL2101") in the "Code" column. Leave "Code" empty if not listed. Keep the Subject name clean without batch tags like "(B1)" or "H1:" once extracted into Lab_Batch and Original_Subgroup.
3. Weekday: Use the full weekday name in English: Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, or Sunday.
4. 24-Hour Time (HH:MM) & Multi-Column Lab Spans: Extract Start and End in 24-hour "HH:MM" format (e.g., 09:00, 14:00, 16:30). Convert all 12-hour AM/PM times to 24-hour format. For merged lab cells spanning multiple consecutive time columns (e.g., 2 to 3 hours like 09:00-11:30, 09:00-12:00, 14:00-16:30, or 13:30-16:30), always use the FULL start time of the first spanned column to the end time of the last spanned column.
5. Session Type: Classify each session strictly as one of: Lecture, Tutorial, Practical (or Lab), Quiz, Examination, or Assignment. Any course marked Lab, Practical, Workshop, or with a lab course code/room must be classified as "Practical".
6. Lab Batches & Split Cells (Section, Lab_Batch, Original_Subgroup) — FOLLOW STRICTLY:
   - Include Both Batches & Never Merge Two Batches Into One Row:
     * MIT Manipal timetables frequently show two parallel batch labs inside the same day and time slot — either separated by "/" or "|" in one cell (e.g., "OS Lab (B1) / DBMS Lab (B2)", "H1: OS Lab / H2: CN Lab"), or stacked vertically in two sub-rows (top half = Batch 1, bottom half = Batch 2).
     * ALWAYS extract BOTH Batch 1 and Batch 2 labs as TWO separate CSV rows sharing the same Day, Start, and End: one row with Lab_Batch="1" and one row with Lab_Batch="2". NEVER combine two batches' labs into a single row and NEVER filter out one batch.
     * If a lab slot only lists one batch (the other batch has a free slot), emit that single batch's row with its exact Lab_Batch ("1" or "2"), NOT "both".
   - Direct Batch Mapping:
     * Lab_Batch must be strictly one of: "1", "2", "both", or "unknown".
     * Map to "1": B1, Batch 1, Batch-1, Batch I, Lab Batch 1, 1st Batch, Group 1, G1, Subgroup 1, (1), or any section-prefixed label ending in 1 (e.g., H1, A1, C1, D1, CSE-H1).
     * Map to "2": B2, Batch 2, Batch-2, Batch II, Lab Batch 2, 2nd Batch, Group 2, G2, Subgroup 2, (2), or any section-prefixed label ending in 2 (e.g., H2, A2, C2, D2, CSE-H2).
     * Stacked sub-row rule: If a weekday row is visually split into upper and lower sub-rows for labs, read the batch label in each sub-row or the timetable's legend/roll-number key (typically top = Batch 1, bottom = Batch 2).
     * Map to "both": ALL lectures, tutorials, quizzes, and exams, plus any practical explicitly marked All, Both, Whole Section, B1 & B2, B1+B2, or H1/H2 together for the same single lab.
   - When to Clarify in Chat (Only for Genuinely Unclear Labs):
     * Do NOT ask which batch I belong to — include ALL Batch 1 and Batch 2 labs so I can switch between "All Classes", "Batch 1", and "Batch 2" on Homebound.
     * If ANY specific lab slot is genuinely unlabeled, illegible, or ambiguous on the timetable (e.g., an unlabeled split cell or missing batch tag), ask me to clarify only those unclear slots in chat BEFORE generating the final CSV so there are no "unknown" entries left to fix on the website. Only output "unknown" if I explicitly tell you to skip clarification.
   - Section: Record the parent section from the timetable header (e.g., "Section H", "Section A"). Do not confuse "B1"/"B2" (Batch 1/Batch 2) with "Section B".
   - Original_Subgroup: Preserve the exact raw batch/subgroup label from the timetable (e.g., "B1", "B2", "H1", "H2", "Batch 1", "Group 2") whenever present. Leave empty for shared lectures/tutorials.
7. Cross-Check Timetable Legend & Footer: Before finalizing, check any table or footnote below the grid for batch-specific room numbers, faculty names, roll-number batch definitions, and subject abbreviations, and populate Room, Faculty, Code, and Lab_Batch accordingly.
8. Independent Self-Verification Pass: Re-examine every weekday row and time column of the original document or image from Monday through Saturday. Verify that:
   - No dual-batch lab cell was collapsed into a single row or dropped.
   - Every lab's Start and End match the full merged column span.
   - Every lab row has a resolved Lab_Batch ("1", "2", or "both") and accurate Day, Time, and Room.
   - No sessions were skipped, duplicated, or shifted to the wrong weekday.
9. Never Invent Information & CSV Formatting: Do not fabricate subjects, rooms, or times. Never guess when a lab is genuinely unlabeled or unreadable — clarify with me first in chat. Avoid unquoted commas inside field values (wrap any field containing a comma in double quotes).
10. Output Format (Plain Copyable CSV Text): ALWAYS print the ENTIRE CSV as plain copy-pasteable text directly inside a single raw \`\`\`csv code block in your reply so I can click Copy and paste the text straight into Homebound. Do NOT hide the CSV behind a file download link without printing the full raw CSV text in the code block (you may optionally offer a .csv download in addition to the code block).

Example CSV (showing shared lectures, parallel Batch 1 & Batch 2 labs in the same time slot, and staggered single-batch labs):
Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup
Computer Systems,CS201,Monday,09:00,10:00,Lecture,AB5 204,Dr. Ada Lovelace,Section H,both,
Operating Systems Lab,CSL202,Tuesday,14:00,16:30,Practical,Lab 3,Prof. Alan Turing,Section H,1,H1
Database Systems Lab,CSL203,Tuesday,14:00,16:30,Practical,Lab 4,Dr. Claude Shannon,Section H,2,H2
Linear Algebra,MATH205,Wednesday,11:00,12:00,Tutorial,AB5 102,Dr. Carl Gauss,Section H,both,
Database Systems Lab,CSL203,Thursday,14:00,16:30,Practical,Lab 4,Dr. Claude Shannon,Section H,1,B1
Operating Systems Lab,CSL202,Friday,14:00,16:30,Practical,Lab 3,Prof. Alan Turing,Section H,2,B2`;
}

export const SAMPLE_AI_TIMETABLE_CSV = `${TIMETABLE_CSV_HEADER_ROW}
Computer Systems,CS201,Monday,09:00,10:00,Lecture,AB5 204,Dr. Ada Lovelace,Section H,both,
Operating Systems Lab,CSL202,Tuesday,14:00,16:30,Practical,Lab 3,Prof. Alan Turing,Section H,1,H1
Database Systems Lab,CSL203,Tuesday,14:00,16:30,Practical,Lab 4,Dr. Claude Shannon,Section H,2,H2
Linear Algebra,MATH205,Wednesday,11:00,12:00,Tutorial,AB5 102,Dr. Carl Gauss,Section H,both,
Database Systems Lab,CSL203,Thursday,14:00,16:30,Practical,Lab 4,Dr. Claude Shannon,Section H,1,B1
Operating Systems Lab,CSL202,Friday,14:00,16:30,Practical,Lab 3,Prof. Alan Turing,Section H,2,B2`;

export type PastedCsvResult =
  | { ok: true; csv: string; rowCount: number }
  | { ok: false; error: string };

const MAX_CSV_TEXT_BYTES = 10 * 1024 * 1024;

/**
 * Clean and validate CSV text copied from ChatGPT, Gemini, Claude, or a spreadsheet.
 * Automatically extracts fenced ```csv blocks and strips stray surrounding prose.
 */
export function normalizePastedCsv(raw: string): PastedCsvResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Paste your CSV text above before continuing." };
  }
  if (new Blob([trimmed]).size > MAX_CSV_TEXT_BYTES) {
    return { ok: false, error: "Pasted CSV must be 10 MB or smaller." };
  }

  let body = trimmed;

  // Extract content inside ```csv ... ``` or ``` ... ``` if the user copied markdown code fences
  const fenceMatch = trimmed.match(/```(?:csv|text|plaintext)?\s*\r?\n([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1].trim()) {
    body = fenceMatch[1].trim();
  } else {
    // Strip stray leading/trailing fence markers if partially copied
    body = body.replace(/^```(?:csv|text|plaintext)?\s*\r?\n/i, "").replace(/\r?\n```\s*$/i, "").trim();
  }

  const lines = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { ok: false, error: "No CSV rows were found in the pasted text." };
  }

  // If the user accidentally copied intro prose before the header, start from the CSV header row
  const headerIdx = lines.findIndex((line) => {
    if ((line.match(/,/g) || []).length < 2) return false;
    const lower = line.toLowerCase();
    return (
      (lower.includes("subject") || lower.includes("course")) &&
      (lower.includes("day") || lower.includes("date")) &&
      (lower.includes("start") || lower.includes("time"))
    );
  });

  const csvLines = headerIdx > 0 ? lines.slice(headerIdx) : lines;

  // Drop trailing non-CSV prose lines (lines without commas after CSV data)
  const cleanLines: string[] = [];
  for (const line of csvLines) {
    if (line.includes(",")) {
      cleanLines.push(line);
    } else if (cleanLines.length >= 2) {
      break;
    }
  }

  if (cleanLines.length < 2) {
    return {
      ok: false,
      error: "Paste at least the CSV header row and one class session row (comma-separated).",
    };
  }

  return {
    ok: true,
    csv: `${cleanLines.join("\n")}\n`,
    rowCount: cleanLines.length - 1,
  };
}
