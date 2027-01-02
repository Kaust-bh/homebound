import Dexie, { type EntityTable } from "dexie";
import { SessionDraft } from "@/lib/extraction";

export interface InstitutionRecord {
  id: string; // e.g. "mit_manipal"
  code: string;
  name: string;
  short_name: string;
  campus: string;
  state: string;
  calendar_status?: "verified" | "pending_verification";
  calendar_message?: string;
  is_active: boolean;
  updated_at: string;
}

export interface SemesterRecord {
  id: string; // UUID
  institution_id: string;
  name: string; // e.g., "Odd Semester 2026-27"
  academic_year: string; // "2026-27"
  semester_type: "odd" | "even" | "summer";
  start_date: string; // ISO Date YYYY-MM-DD
  end_date: string; // ISO Date YYYY-MM-DD
  is_active: boolean;
  created_at: string; // ISO 8601
  updated_at: string;
}

export interface TimetableRecord {
  id: string; // UUID
  semester_id: string;
  institution_id: string;
  name: string;
  lab_batch?: "1" | "2" | "all" | null;
  section?: string | null;
  subgroup?: string | null;
  revision: number; // Incrementing counter for concurrency protection
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SessionRecord extends SessionDraft {
  timetable_id: string;
  semester_id: string;
  institution_id: string;
  is_custom?: boolean;
  created_at: string;
  updated_at: string;
}

export interface PreferencesRecord {
  id: string; // e.g. "pref-{semester_id}"
  semester_id: string;
  institution_id: string;
  duration_days: number;
  earliest_departure: string;
  latest_return: string;
  excluded_dates: string[];
  block_on_exams: boolean;
  student_lab_batch?: "1" | "2" | "all" | null;
  student_section?: string | null;
  student_subgroup?: string | null;
  origin_airport?: string | null;
  destination_airport?: string | null;
  cabin_class?: string | null;
  last_selected_departure?: string | null;
  last_selected_return?: string | null;
  updated_at: string;
}

export interface OptimizationHistoryRecord {
  id: string; // UUID
  semester_id: string;
  timetable_id: string;
  institution_id: string;
  duration_days: number;
  earliest_departure: string;
  latest_return: string;
  windows_evaluated: number;
  windows_rejected: number;
  recommendations: any[];
  selected_rank?: number | null;
  mode?: "auto" | "constrained";
  conflict_warnings?: string[];
  guidance?: string | null;
  created_at: string;
}

export class HomeboundDatabase extends Dexie {
  institutions!: EntityTable<InstitutionRecord, "id">;
  semesters!: EntityTable<SemesterRecord, "id">;
  timetables!: EntityTable<TimetableRecord, "id">;
  sessions!: EntityTable<SessionRecord, "id">;
  preferences!: EntityTable<PreferencesRecord, "id">;
  optimization_history!: EntityTable<OptimizationHistoryRecord, "id">;

  constructor(dbName: string = "homebound_db") {
    super(dbName);
    this.version(1).stores({
      institutions: "id, code, is_active",
      semesters: "id, institution_id, academic_year, semester_type, is_active, updated_at",
      timetables: "id, semester_id, institution_id, is_active, revision, updated_at",
      sessions: "id, timetable_id, semester_id, institution_id, day, start_time, session_type, lab_batch",
      preferences: "id, semester_id, institution_id, updated_at",
      optimization_history: "id, semester_id, timetable_id, institution_id, created_at",
    });
  }
}

// Lazy singleton initialization to handle SSR and browser environments cleanly
let _dbInstance: HomeboundDatabase | null = null;

export function getDatabase(): HomeboundDatabase {
  if (typeof window === "undefined") {
    // Return instance without opening connection on server side
    if (!_dbInstance) _dbInstance = new HomeboundDatabase();
    return _dbInstance;
  }
  if (!_dbInstance) {
    _dbInstance = new HomeboundDatabase();
  }
  return _dbInstance;
}

// Reset singleton instance (useful for unit tests and data reset)
export function setDatabaseInstance(db: HomeboundDatabase | null): void {
  _dbInstance = db;
}
