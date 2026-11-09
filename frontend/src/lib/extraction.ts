export type ExtractionKind = "timetable" | "calendar";
export type SessionType = "lecture" | "tutorial" | "practical" | "quiz" | "assignment" | "examination";
export type EventType = "holiday" | "quiz" | "assignment" | "examination" | "other";
export type Weekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";

export interface SourceReference {
  page?: number | null;
  sheet?: string | null;
  row?: number | null;
  raw_text?: string | null;
}

export interface ExtractionWarning {
  code: string;
  message: string;
  source?: SourceReference | null;
}

export type LabBatch = "1" | "2" | "both" | "unknown";

export interface SessionDraft {
  id: string;
  subject?: string | null;
  subject_code?: string | null;
  session_type?: SessionType | null;
  day?: Weekday | null;
  date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  room?: string | null;
  faculty?: string | null;
  batch?: string | null;
  parent_section?: string | null;
  subgroup?: string | null;
  lab_batch?: LabBatch | null;
  original_subgroup?: string | null;
  institution_id?: string | null;
  raw_slot?: string | null;
  course_type?: string | null;
  confidence?: "high" | "medium" | "low" | null;
  notes?: string | null;
  source?: SourceReference | null;
  warnings: string[];
}

export interface EventDraft {
  id: string;
  title?: string | null;
  event_type?: EventType | null;
  start_date?: string | null;
  end_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  description?: string | null;
  session_id?: string | null;
  source?: SourceReference | null;
  warnings: string[];
}

export interface ExtractionRecord {
  id: string;
  kind: ExtractionKind;
  status: "needs_review" | "verified";
  file_name: string;
  semester_id?: string | null;
  sessions: SessionDraft[];
  events: EventDraft[];
  warnings: ExtractionWarning[];
  verified_sessions?: Array<Record<string, unknown>> | null;
  verified_events?: Array<Record<string, unknown>> | null;
}

export interface ExtractionVerification {
  extraction_id: string;
  status: "verified";
  sessions?: Array<Record<string, unknown>> | null;
  events?: Array<Record<string, unknown>> | null;
}

export function canVerifyTimetable(sessions: SessionDraft[]): boolean {
  return sessions.length > 0 && sessions.every((session) => {
    const recurring = Boolean(session.day) && !session.date;
    const dateSpecific = Boolean(session.date) && !session.day && isIsoDate(session.date);
    return Boolean(session.subject?.trim())
      && Boolean(session.session_type)
      && (recurring || dateSpecific)
      && isTime(session.start_time)
      && isTime(session.end_time)
      && session.start_time! < session.end_time!;
  });
}

export function canVerifyCalendar(events: EventDraft[]): boolean {
  return events.length > 0 && events.every((event) => Boolean(event.title?.trim())
    && Boolean(event.event_type)
    && isIsoDate(event.start_date)
    && isIsoDate(event.end_date)
    && event.end_date! >= event.start_date!
    && (Boolean(event.start_time) === Boolean(event.end_time))
    && (!event.start_time || (isTime(event.start_time) && isTime(event.end_time) && event.start_time < event.end_time!)));
}

function isTime(value?: string | null): boolean {
  return Boolean(value && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value));
}

function isIsoDate(value?: string | null): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}
