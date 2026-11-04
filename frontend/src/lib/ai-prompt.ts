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
  return `You are an academic timetable extraction and verification assistant. Please extract every individual academic session from my attached timetable document or image into a downloadable CSV matching the exact column schema below.

Required CSV Header:
${TIMETABLE_CSV_HEADER_ROW}

Extraction Rules:
1. Individual Sessions: Extract every individual class, tutorial, or lab occurrence. If a course meets multiple times per week (for example, every Monday and Wednesday), create a separate row for each session.
2. Subject & Code: Preserve complete subject and course names (e.g., "Data Structures and Algorithms"). Extract the course code (e.g., "CS201", "MATH102") into the "Code" column. If no separate code is listed, leave the Code column empty.
3. Weekday: Use the full weekday name in English: Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, or Sunday.
4. 24-Hour Time (HH:MM): Extract start and end times in 24-hour "HH:MM" format (e.g., 09:00, 14:30). Convert all 12-hour AM/PM times to 24-hour format. Both Start and End are required for every row.
5. Session Type: Classify each session strictly as one of: Lecture, Tutorial, Practical (or Lab), Quiz, Examination, or Assignment.
6. Parent Section & Lab Batches (Section, Lab_Batch, Original_Subgroup):
   - Universal Terminology: Use "Batch 1" and "Batch 2" as universal terminology.
   - Section: Record parent section (e.g. "Section H", "Section A", "Section 1").
   - Lab_Batch: Must be strictly one of: "1", "2", "both", or "unknown".
     * Set to "1" for Batch 1 practical sessions.
     * Set to "2" for Batch 2 practical sessions.
     * Set to "both" for shared lectures, tutorials, or whole-class sessions that apply to all students.
     * Set to "unknown" for practical sessions where batch applicability is ambiguous or not stated. Never assign a practical to both batches unless explicitly stated.
   - Original_Subgroup: Preserve the exact original timetable label (e.g. "H1", "H2", "A1", "A2", "Batch 1", "Group 2") whenever available. Do not discard original labels.
   - Student Interaction: Inspect the timetable for practical/lab sessions. If batch selection matters, ask the student: "Are you in Batch 1 or Batch 2?" Ask only when relevant (do not ask if no batch-specific practicals exist). If the timetable uses section-specific labels such as H1/H2 or A1/A2, explain that these correspond to Batch 1 or Batch 2 and ask the student to confirm if unclear. Never infer a student's batch from their section, name, or unrelated information. Preserve uncertainty instead of inventing mappings.
7. Independent Self-Verification Pass: Before generating the final output, re-examine the original document or image to independently verify every weekday, time slot, course, section, and lab batch. Compare your initial extraction against this check. Ensure no sessions were skipped, duplicated, or shifted into an incorrect day.
8. Never Invent Information: Do not guess, fabricate, or extrapolate missing subjects, rooms, or times. Only extract information explicitly stated in the source timetable.
9. Discrepancies & Ambiguous Entries: If any timetable entries are ambiguous, unclear, or conflicting, do not guess. Include the verified sessions in the CSV (using "unknown" for uncertain batches), and report any discrepancies, ambiguous subgroup assignments, or uncertain items in a separate "Ambiguous Entries" section outside the CSV block.
10. Output Format: Provide the CSV inside a single raw \`\`\`csv code block and offer a direct file download if your interface supports it.

Example CSV:
Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup
Computer Systems,CS201,Monday,09:00,10:30,Lecture,Hall A,Dr. Ada Lovelace,Section H,both,
Operating Systems Lab,CS202,Tuesday,14:00,16:00,Practical,Lab 3,Prof. Alan Turing,Section H,1,H1
Operating Systems Lab,CS202,Tuesday,14:00,16:00,Practical,Lab 4,Dr. Claude Shannon,Section H,2,H2
Linear Algebra,MATH205,Wednesday,11:00,12:00,Tutorial,Room 102,Dr. Carl Gauss,Section H,both,
Computer Networks,CS203,Thursday,10:00,11:30,Lecture,Hall B,Dr. Claude Shannon,Section H,both,
Software Engineering Workshop,CS204,Friday,13:30,15:30,Lab,Lab 1,Dr. Grace Hopper,Section A,1,Group A1`;
}

export const SAMPLE_AI_TIMETABLE_CSV = `${TIMETABLE_CSV_HEADER_ROW}
Computer Systems,CS201,Monday,09:00,10:30,Lecture,Hall A,Dr. Ada Lovelace,Section H,both,
Operating Systems Lab,CS202,Tuesday,14:00,16:00,Practical,Lab 3,Prof. Alan Turing,Section H,1,H1
Operating Systems Lab,CS202,Tuesday,14:00,16:00,Practical,Lab 4,Dr. Claude Shannon,Section H,2,H2
Linear Algebra,MATH205,Wednesday,11:00,12:00,Tutorial,Room 102,Dr. Carl Gauss,Section H,both,
Computer Networks,CS203,Thursday,10:00,11:30,Lecture,Hall B,Dr. Claude Shannon,Section H,both,
Software Engineering Workshop,CS204,Friday,13:30,15:30,Lab,Lab 1,Dr. Grace Hopper,Section A,1,Group A1`;
