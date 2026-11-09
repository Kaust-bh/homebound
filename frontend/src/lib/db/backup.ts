import {
  getDatabase,
  InstitutionRecord,
  OptimizationHistoryRecord,
  PreferencesRecord,
  SemesterRecord,
  SessionRecord,
  TimetableRecord,
} from "./schema";
import { isStorageAvailable } from "./repository";

export interface BackupData {
  institutions: InstitutionRecord[];
  semesters: SemesterRecord[];
  timetables: TimetableRecord[];
  sessions: SessionRecord[];
  preferences: PreferencesRecord[];
  optimization_history: OptimizationHistoryRecord[];
}

export interface BackupPayload {
  format: "homebound_backup";
  version: number;
  exported_at: string;
  metadata?: {
    app: "Homebound";
    schema_version: number;
  };
  data: BackupData;
}

export interface BackupValidationSuccess {
  valid: true;
  payload: BackupPayload;
}

export interface BackupValidationFailure {
  valid: false;
  error: string;
}

export type BackupValidationResult = BackupValidationSuccess | BackupValidationFailure;

export interface BackupPreviewSummary {
  exportedAt: string;
  version: number;
  semesterCount: number;
  timetableCount: number;
  sessionCount: number;
  preferencesCount: number;
  optimizationCount: number;
  semesterNames: string[];
  duplicateSemesterNames: string[];
}

export interface ImportResult {
  success: boolean;
  importedSemesters: number;
  importedSessions: number;
  mode: "merge" | "replace";
  error?: string;
}

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "id-" + Math.random().toString(36).substring(2, 11) + "-" + Date.now().toString(36);
}

// ============================================================================
// Export Database to Versioned JSON
// ============================================================================

export async function exportDatabaseToJson(): Promise<BackupPayload> {
  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    throw new Error("Local storage is unavailable; cannot export database.");
  }

  const db = getDatabase();
  const [institutions, semesters, timetables, sessions, preferences, optimization_history] =
    await Promise.all([
      db.institutions.toArray(),
      db.semesters.toArray(),
      db.timetables.toArray(),
      db.sessions.toArray(),
      db.preferences.toArray(),
      db.optimization_history.toArray(),
    ]);

  const payload: BackupPayload = {
    format: "homebound_backup",
    version: 1,
    exported_at: new Date().toISOString(),
    metadata: {
      app: "Homebound",
      schema_version: 1,
    },
    data: {
      institutions,
      semesters,
      timetables,
      sessions,
      preferences,
      optimization_history,
    },
  };

  return payload;
}

// Browser helper to trigger JSON file download
export function downloadBackupFile(payload: BackupPayload): void {
  if (typeof window === "undefined") return;
  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const dateStr = payload.exported_at.slice(0, 10);
  const a = document.createElement("a");
  a.href = url;
  a.download = `homebound-backup-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ============================================================================
// Validate Backup Payload
// ============================================================================

export function validateBackup(json: unknown): BackupValidationResult {
  if (!json || typeof json !== "object") {
    return { valid: false, error: "Invalid backup format: root must be a JSON object." };
  }

  const raw = json as Record<string, any>;
  if (raw.format !== "homebound_backup") {
    return {
      valid: false,
      error: "Unrecognized file format. Expected a Homebound backup file ('homebound_backup').",
    };
  }

  if (typeof raw.version !== "number" || raw.version < 1) {
    return {
      valid: false,
      error: "Invalid or unsupported backup version number.",
    };
  }

  // Future migration guard: currently supporting version 1
  if (raw.version > 1) {
    return {
      valid: false,
      error: `Backup version ${raw.version} is newer than supported version 1. Please update Homebound.`,
    };
  }

  if (!raw.data || typeof raw.data !== "object") {
    return {
      valid: false,
      error: "Backup is missing or contains invalid 'data' property.",
    };
  }

  const data = raw.data as Record<string, any>;
  if (!Array.isArray(data.semesters)) {
    return { valid: false, error: "Backup 'data.semesters' must be an array." };
  }
  if (!Array.isArray(data.timetables)) {
    return { valid: false, error: "Backup 'data.timetables' must be an array." };
  }
  if (!Array.isArray(data.sessions)) {
    return { valid: false, error: "Backup 'data.sessions' must be an array." };
  }

  // Validate session structure basic integrity
  for (const session of data.sessions) {
    if (!session || typeof session !== "object" || typeof session.subject !== "string") {
      return { valid: false, error: "Corrupted session record detected in backup data." };
    }
  }

  return {
    valid: true,
    payload: {
      format: "homebound_backup",
      version: raw.version,
      exported_at: raw.exported_at || new Date().toISOString(),
      metadata: raw.metadata,
      data: {
        institutions: Array.isArray(data.institutions) ? data.institutions : [],
        semesters: data.semesters,
        timetables: data.timetables,
        sessions: data.sessions,
        preferences: Array.isArray(data.preferences) ? data.preferences : [],
        optimization_history: Array.isArray(data.optimization_history) ? data.optimization_history : [],
      },
    },
  };
}

// ============================================================================
// Preview Backup with Duplicate Detection
// ============================================================================

export async function previewBackup(payload: BackupPayload): Promise<BackupPreviewSummary> {
  const db = getDatabase();
  const existingSemesters = await db.semesters.toArray();
  const existingNames = new Set(existingSemesters.map((s) => s.name.trim().toLowerCase()));

  const importedSemesterNames = payload.data.semesters.map((s) => s.name);
  const duplicates = importedSemesterNames.filter((name) =>
    existingNames.has(name.trim().toLowerCase()),
  );

  return {
    exportedAt: payload.exported_at,
    version: payload.version,
    semesterCount: payload.data.semesters.length,
    timetableCount: payload.data.timetables.length,
    sessionCount: payload.data.sessions.length,
    preferencesCount: payload.data.preferences.length,
    optimizationCount: payload.data.optimization_history.length,
    semesterNames: importedSemesterNames,
    duplicateSemesterNames: duplicates,
  };
}

// ============================================================================
// Import Backup (Merge or Replace)
// ============================================================================

export async function importDatabaseFromJson(
  payload: BackupPayload,
  mode: "merge" | "replace",
): Promise<ImportResult> {
  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    return {
      success: false,
      importedSemesters: 0,
      importedSessions: 0,
      mode,
      error: "Local storage is unavailable; cannot import data.",
    };
  }

  const db = getDatabase();
  const now = new Date().toISOString();

  if (mode === "replace") {
    await db.transaction(
      "rw",
      [
        db.institutions,
        db.semesters,
        db.timetables,
        db.sessions,
        db.preferences,
        db.optimization_history,
      ],
      async () => {
        await Promise.all([
          db.institutions.clear(),
          db.semesters.clear(),
          db.timetables.clear(),
          db.sessions.clear(),
          db.preferences.clear(),
          db.optimization_history.clear(),
        ]);

        if (payload.data.institutions.length) await db.institutions.bulkPut(payload.data.institutions);
        if (payload.data.semesters.length) await db.semesters.bulkPut(payload.data.semesters);
        if (payload.data.timetables.length) await db.timetables.bulkPut(payload.data.timetables);
        if (payload.data.sessions.length) await db.sessions.bulkPut(payload.data.sessions);
        if (payload.data.preferences.length) await db.preferences.bulkPut(payload.data.preferences);
        if (payload.data.optimization_history.length) {
          await db.optimization_history.bulkPut(payload.data.optimization_history);
        }
      },
    );

    return {
      success: true,
      importedSemesters: payload.data.semesters.length,
      importedSessions: payload.data.sessions.length,
      mode,
    };
  }

  // MODE: "merge"
  // Re-key duplicates to ensure existing data is NEVER overwritten or corrupted
  const existingSemesters = await db.semesters.toArray();
  const existingIds = new Set(existingSemesters.map((s) => s.id));
  const existingNames = new Set(existingSemesters.map((s) => s.name.trim().toLowerCase()));

  const semesterIdMap = new Map<string, string>(); // oldId -> newId
  const timetableIdMap = new Map<string, string>(); // oldId -> newId

  const mergedSemesters: SemesterRecord[] = payload.data.semesters.map((sem) => {
    let targetId = sem.id;
    let targetName = sem.name;

    if (existingIds.has(sem.id) || existingNames.has(sem.name.trim().toLowerCase())) {
      targetId = generateId();
      targetName = `[Imported] ${sem.name}`;
    }
    semesterIdMap.set(sem.id, targetId);

    return {
      ...sem,
      id: targetId,
      name: targetName,
      is_active: false, // Don't disrupt active semester on merge
      updated_at: now,
    };
  });

  const mergedTimetables: TimetableRecord[] = payload.data.timetables.map((tt) => {
    const newSemesterId = semesterIdMap.get(tt.semester_id) || tt.semester_id;
    const newTtId = generateId();
    timetableIdMap.set(tt.id, newTtId);

    return {
      ...tt,
      id: newTtId,
      semester_id: newSemesterId,
      is_active: false,
      updated_at: now,
    };
  });

  const mergedSessions: SessionRecord[] = payload.data.sessions.map((sess) => {
    const newTtId = timetableIdMap.get(sess.timetable_id) || sess.timetable_id;
    const newSemId = semesterIdMap.get(sess.semester_id) || sess.semester_id;
    return {
      ...sess,
      id: generateId(),
      timetable_id: newTtId,
      semester_id: newSemId,
      updated_at: now,
    };
  });

  const mergedPreferences: PreferencesRecord[] = payload.data.preferences.map((pref) => {
    const newSemId = semesterIdMap.get(pref.semester_id) || pref.semester_id;
    return {
      ...pref,
      id: `pref-${newSemId}`,
      semester_id: newSemId,
      updated_at: now,
    };
  });

  await db.transaction(
    "rw",
    [db.semesters, db.timetables, db.sessions, db.preferences],
    async () => {
      await db.semesters.bulkPut(mergedSemesters);
      await db.timetables.bulkPut(mergedTimetables);
      await db.sessions.bulkPut(mergedSessions);
      await db.preferences.bulkPut(mergedPreferences);
    },
  );

  return {
    success: true,
    importedSemesters: mergedSemesters.length,
    importedSessions: mergedSessions.length,
    mode,
  };
}
