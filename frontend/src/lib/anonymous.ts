import { SessionDraft } from "./extraction";
import { TripPreferencesInput } from "./planning";

export interface CentralCalendarEvent {
  id: string;
  title: string;
  event_type: "holiday" | "quiz" | "assignment" | "examination" | "other";
  start_date: string;
  end_date: string;
  start_time?: string | null;
  end_time?: string | null;
  description?: string | null;
}

export interface CentralCalendar {
  id: string;
  institution: string;
  name: string;
  start_date: string;
  end_date: string;
  version_number: number;
  is_active: boolean;
  published_at: string;
  events: CentralCalendarEvent[];
}

export interface MissedSession {
  date: string;
  session_id: string;
  subject: string;
  subject_code?: string | null;
  session_type: string;
  start_time: string;
  end_time: string;
  weight: number;
}

export interface AnonymousRecommendation {
  rank: number;
  departure_date: string;
  return_date: string;
  duration_days: number;
  missed_sessions: MissedSession[];
  missed_lectures: number;
  missed_tutorials: number;
  missed_practicals: number;
  missed_assessments: number;
  weighted_penalty: number;
  hard_constraint_conflicts: string[];
  eligible: boolean;
  explanation: string;
}

export interface AnonymousOptimizationResult {
  calendar_id: string;
  calendar_name: string;
  calendar_version: number;
  start_date: string;
  end_date: string;
  windows_evaluated: number;
  windows_rejected: number;
  recommendations: AnonymousRecommendation[];
}

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";

async function parseResponseJson<T>(response: Response, defaultError: string): Promise<T> {
  const contentType = response.headers?.get?.("content-type") || "";
  let payload: any = null;
  if (!contentType || contentType.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    if (payload && typeof payload.detail === "string") {
      throw new Error(payload.detail);
    }
    if (response.status === 413) {
      throw new Error("Files must be 10 MB or smaller.");
    }
    if (response.status === 429) {
      throw new Error("Rate limit exceeded. Please wait a moment and try again.");
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error("Homebound server is waking up or temporarily unavailable. Please try again in a moment.");
    }
    throw new Error(defaultError);
  }

  if (payload === null) {
    throw new Error("Received an invalid response from the server.");
  }
  return payload as T;
}

export async function fetchCurrentCalendar(): Promise<CentralCalendar> {
  const response = await fetch(`${apiBase}/api/academic-calendar/current`, {
    headers: { Accept: "application/json" },
  });
  return parseResponseJson<CentralCalendar>(response, "No verified academic calendar is currently available.");
}

export async function extractTimetableStateless(file: File): Promise<{
  sessions: SessionDraft[];
  warnings: Array<{ code: string; message: string }>;
}> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${apiBase}/api/timetable/extract`, {
    method: "POST",
    body: formData,
  });
  return parseResponseJson<{
    sessions: SessionDraft[];
    warnings: Array<{ code: string; message: string }>;
  }>(response, "Could not parse timetable.");
}

export async function optimizeAnonymous(
  sessions: SessionDraft[],
  preferences: TripPreferencesInput,
): Promise<AnonymousOptimizationResult> {
  // Convert verified SessionDrafts to domain format expected by backend
  const payloadSessions = sessions.map((s) => ({
    id: s.id,
    subject: s.subject?.trim() || "Untitled Class",
    subject_code: s.subject_code?.trim() || null,
    session_type: s.session_type || "lecture",
    start_time: s.start_time?.length === 5 ? `${s.start_time}:00` : s.start_time,
    end_time: s.end_time?.length === 5 ? `${s.end_time}:00` : s.end_time,
    day: s.day || null,
    date: s.date || null,
    room: s.room?.trim() || null,
    faculty: s.faculty?.trim() || null,
    batch: s.batch?.trim() || null,
    parent_section: s.parent_section?.trim() || null,
    subgroup: s.subgroup?.trim() || null,
    lab_batch: s.lab_batch || null,
    original_subgroup: s.original_subgroup?.trim() || null,
  }));

  const response = await fetch(`${apiBase}/api/optimize/anonymous`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessions: payloadSessions,
      preferences: {
        duration_days: preferences.duration_days,
        earliest_departure: preferences.earliest_departure,
        latest_return: preferences.latest_return,
        excluded_dates: preferences.excluded_dates,
        block_on_exams: preferences.block_on_exams,
        student_subgroup: preferences.student_subgroup || null,
        student_section: preferences.student_section || null,
        student_lab_batch: preferences.student_lab_batch || null,
        max_results: 5,
      },
      overrides: [],
    }),
  });

  const data = await parseResponseJson<AnonymousOptimizationResult>(response, "Optimization could not be completed.");
  return {
    ...data,
    recommendations: (data.recommendations ?? []).map((rec: Omit<AnonymousRecommendation, "rank">, index: number) => ({
      ...rec,
      rank: index + 1,
    })),
  } as AnonymousOptimizationResult;
}
