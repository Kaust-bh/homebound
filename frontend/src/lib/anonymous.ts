import { SessionDraft } from "./extraction";
import { ConstrainedTripInput, TripPreferencesInput } from "./planning";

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

export interface ConstrainedTripResult extends AnonymousOptimizationResult {
  required_home_start: string;
  required_home_end: string;
  trip_duration_days: number;
  conflict_warnings: string[];
  guidance?: string | null;
}

export interface CalendarStatusResponse {
  institution_id: string;
  name: string;
  campus: string;
  calendar_status: "verified" | "pending_verification";
  message: string;
  is_verified: boolean;
  event_count: number;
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
    if (payload && Array.isArray(payload.detail) && payload.detail.length > 0) {
      const firstMsg = payload.detail[0]?.msg;
      if (typeof firstMsg === "string" && firstMsg.trim()) {
        throw new Error(firstMsg.replace(/^Value error,\s*/i, ""));
      }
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

export async function fetchCurrentCalendar(institutionId: string = "mit_manipal"): Promise<CentralCalendar> {
  const response = await fetch(`${apiBase}/api/academic-calendar/current?institution=${encodeURIComponent(institutionId)}`, {
    headers: { Accept: "application/json" },
  });
  return parseResponseJson<CentralCalendar>(response, `No verified academic calendar is currently available for ${institutionId}.`);
}

export async function fetchCalendarStatus(institutionId: string): Promise<CalendarStatusResponse> {
  const response = await fetch(`${apiBase}/api/academic-calendar/${encodeURIComponent(institutionId)}/status`, {
    headers: { Accept: "application/json" },
  });
  return parseResponseJson<CalendarStatusResponse>(response, `Could not retrieve status for institution ${institutionId}.`);
}

export async function extractTimetableStateless(
  file: File,
  institutionId: string = "mit_manipal"
): Promise<{
  institution_id?: string;
  sessions: SessionDraft[];
  warnings: Array<{ code: string; message: string }>;
}> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("institution", institutionId);

  const response = await fetch(`${apiBase}/api/timetable/extract?institution=${encodeURIComponent(institutionId)}`, {
    method: "POST",
    body: formData,
  });
  return parseResponseJson<{
    institution_id?: string;
    sessions: SessionDraft[];
    warnings: Array<{ code: string; message: string }>;
  }>(response, "Could not parse timetable.");
}

function serializeSessions(sessions: SessionDraft[], institutionId: string) {
  return sessions.map((s) => ({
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
    raw_slot: s.raw_slot || null,
    course_type: s.course_type || null,
    institution_id: s.institution_id || institutionId,
  }));
}

export async function optimizeAnonymous(
  sessions: SessionDraft[],
  preferences: TripPreferencesInput,
  institutionId: string = "mit_manipal",
): Promise<AnonymousOptimizationResult> {
  // Convert verified SessionDrafts to domain format expected by backend
  const payloadSessions = serializeSessions(sessions, institutionId);

  const response = await fetch(`${apiBase}/api/optimize/anonymous`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      institution: institutionId,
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

export async function planConstrainedTrip(
  sessions: SessionDraft[],
  input: ConstrainedTripInput,
  institutionId: string = "mit_manipal",
): Promise<ConstrainedTripResult> {
  const payloadSessions = serializeSessions(sessions, institutionId);

  const response = await fetch(`${apiBase}/api/plan-constrained-trip`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      institution: institutionId,
      sessions: payloadSessions,
      required_home_start: input.required_home_start,
      required_home_end: input.required_home_end,
      trip_duration_days: input.trip_duration_days,
      excluded_dates: input.excluded_dates,
      block_on_exams: input.block_on_exams,
      student_subgroup: input.student_subgroup || null,
      student_section: input.student_section || null,
      student_lab_batch: input.student_lab_batch || null,
      max_results: 5,
      overrides: [],
    }),
  });

  const data = await parseResponseJson<ConstrainedTripResult>(
    response,
    "Could not calculate optimal travel dates around your required home stay.",
  );
  return {
    ...data,
    conflict_warnings: data.conflict_warnings ?? [],
    recommendations: (data.recommendations ?? []).map((rec: Omit<AnonymousRecommendation, "rank">, index: number) => ({
      ...rec,
      rank: index + 1,
    })),
  } as ConstrainedTripResult;
}

export async function evaluateDatesAnonymous(
  sessions: SessionDraft[],
  departureDate: string,
  returnDate: string,
  preferences?: Partial<TripPreferencesInput>,
  institutionId: string = "mit_manipal",
): Promise<AnonymousRecommendation> {
  const payloadSessions = serializeSessions(sessions, institutionId);

  const response = await fetch(`${apiBase}/api/optimize/evaluate-dates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      institution: institutionId,
      sessions: payloadSessions,
      departure_date: departureDate,
      return_date: returnDate,
      student_subgroup: preferences?.student_subgroup || null,
      student_section: preferences?.student_section || null,
      student_lab_batch: preferences?.student_lab_batch || null,
      block_on_exams: preferences?.block_on_exams ?? true,
      overrides: [],
    }),
  });

  const data = await parseResponseJson<AnonymousRecommendation>(
    response,
    "Could not evaluate academic impact for these dates."
  );
  return {
    ...data,
    rank: 0,
  };
}
