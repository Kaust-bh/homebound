import {
  getDatabase,
  HomeboundDatabase,
  InstitutionRecord,
  OptimizationHistoryRecord,
  PreferencesRecord,
  SemesterRecord,
  SessionRecord,
  TimetableRecord,
} from "./schema";
import { SessionDraft } from "../extraction";
import { detectSemester, getDefaultTripDateRange } from "../planning";

export class ConcurrencyError extends Error {
  constructor(message: string = "The timetable was modified by another operation.") {
    super(message);
    this.name = "ConcurrencyError";
  }
}

export class StorageUnavailableError extends Error {
  constructor(message: string = "Browser local storage is not available or disabled.") {
    super(message);
    this.name = "StorageUnavailableError";
  }
}

// In-memory fallback cache when IndexedDB is blocked or quota exceeded
interface InMemoryFallback {
  institutions: Map<string, InstitutionRecord>;
  semesters: Map<string, SemesterRecord>;
  timetables: Map<string, TimetableRecord>;
  sessions: Map<string, SessionRecord>;
  preferences: Map<string, PreferencesRecord>;
  optimization_history: Map<string, OptimizationHistoryRecord>;
}

const memoryStore: InMemoryFallback = {
  institutions: new Map(),
  semesters: new Map(),
  timetables: new Map(),
  sessions: new Map(),
  preferences: new Map(),
  optimization_history: new Map(),
};

let _storageAvailableCached: boolean | null = null;

export async function isStorageAvailable(): Promise<boolean> {
  if (_storageAvailableCached !== null) return _storageAvailableCached;

  try {
    const idb =
      typeof window !== "undefined"
        ? window.indexedDB
        : typeof globalThis !== "undefined"
        ? globalThis.indexedDB
        : null;

    if (!idb) {
      _storageAvailableCached = false;
      return false;
    }
    const db = getDatabase();
    await db.open();
    // Test a lightweight read
    await db.institutions.count();
    _storageAvailableCached = true;
    return true;
  } catch {
    _storageAvailableCached = false;
    return false;
  }
}

export function resetStorageAvailabilityCache(): void {
  _storageAvailableCached = null;
}

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "id-" + Math.random().toString(36).substring(2, 11) + "-" + Date.now().toString(36);
}

export const DEFAULT_INSTITUTION_ID = "mit_manipal";

export const SEEDED_INSTITUTIONS: InstitutionRecord[] = [
  {
    id: "mit_manipal",
    code: "mit_manipal",
    name: "Manipal Institute of Technology",
    short_name: "MIT Manipal",
    campus: "Manipal",
    state: "Karnataka",
    calendar_status: "verified",
    calendar_message: "Verified central academic calendar (45 events).",
    is_active: true,
    updated_at: new Date().toISOString(),
  },
];

// ============================================================================
// Institution Operations
// ============================================================================

export async function listInstitutions(): Promise<InstitutionRecord[]> {
  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    if (memoryStore.institutions.size === 0) {
      SEEDED_INSTITUTIONS.forEach((inst) => {
        memoryStore.institutions.set(inst.id, { ...inst });
      });
    }
    return [memoryStore.institutions.get(DEFAULT_INSTITUTION_ID) || SEEDED_INSTITUTIONS[0]];
  }

  const db = getDatabase();
  const count = await db.institutions.count();
  if (count === 0) {
    await db.institutions.bulkPut(SEEDED_INSTITUTIONS);
    return [...SEEDED_INSTITUTIONS];
  }

  const mit = await db.institutions.get(DEFAULT_INSTITUTION_ID);
  if (!mit) await db.institutions.put(SEEDED_INSTITUTIONS[0]);
  return [mit || SEEDED_INSTITUTIONS[0]];
}

export async function getActiveInstitution(): Promise<InstitutionRecord> {
  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    if (memoryStore.institutions.size === 0) {
      SEEDED_INSTITUTIONS.forEach((inst) => {
        memoryStore.institutions.set(inst.id, { ...inst });
      });
    }
    const mit = memoryStore.institutions.get(DEFAULT_INSTITUTION_ID) || SEEDED_INSTITUTIONS[0];
    mit.is_active = true;
    memoryStore.institutions.set(DEFAULT_INSTITUTION_ID, mit);
    return mit;
  }

  const db = getDatabase();
  const institutions = await db.institutions.toArray();
  if (institutions.length === 0) {
    await db.institutions.bulkPut(SEEDED_INSTITUTIONS);
    return SEEDED_INSTITUTIONS[0];
  }

  const mit = institutions.find((i) => i.id === DEFAULT_INSTITUTION_ID) || SEEDED_INSTITUTIONS[0];
  await db.institutions.put({ ...mit, is_active: true, updated_at: new Date().toISOString() });
  return { ...mit, is_active: true };
}

export async function setActiveInstitution(institutionId: string): Promise<void> {
  const normalizedId = DEFAULT_INSTITUTION_ID;
  const isAvailable = await isStorageAvailable();
  const now = new Date().toISOString();

  if (!isAvailable) {
    if (memoryStore.institutions.size === 0) {
      SEEDED_INSTITUTIONS.forEach((inst) => {
        memoryStore.institutions.set(inst.id, { ...inst });
      });
    }
    for (const inst of memoryStore.institutions.values()) {
      inst.is_active = inst.id === normalizedId;
      inst.updated_at = now;
    }
    await createOrGetActiveSemester({ institutionId: normalizedId });
    return;
  }

  const db = getDatabase();
  const institutions = await db.institutions.toArray();
  if (institutions.length === 0) {
    await db.institutions.bulkPut(SEEDED_INSTITUTIONS);
  }

  await db.transaction("rw", db.institutions, async () => {
    const all = await db.institutions.toArray();
    for (const inst of all) {
      const shouldBeActive = inst.id === normalizedId;
      if (inst.is_active !== shouldBeActive) {
        await db.institutions.update(inst.id, { is_active: shouldBeActive, updated_at: now });
      }
    }
  });

  // Ensure active semester exists for the newly active institution
  await createOrGetActiveSemester({ institutionId: normalizedId });
}

export async function ensureDefaultInstitution(): Promise<InstitutionRecord> {
  return await getActiveInstitution();
}

// ============================================================================
// Semester Operations
// ============================================================================

/**
 * Automatically upgrade the legacy auto-seeded "Odd Semester 2026-27" (18/07/26 - 28/11/26)
 * record in-place to "Even Semester 2026-27" once the Even Semester is active,
 * preserving the semester ID so uploaded timetables and history stay intact.
 */
function isLegacyAutoSeededOddSemester(sem: SemesterRecord): boolean {
  return (
    sem.name === "Odd Semester 2026-27" &&
    sem.start_date === "2026-07-18" &&
    sem.end_date === "2026-11-28"
  );
}

async function upgradeLegacySemesterIfNeeded(institutionId: string): Promise<void> {
  const detected = detectSemester().current;
  if (detected.semester !== "even" || detected.academicYear !== "2026-27") return;

  const defaultRange = getDefaultTripDateRange(detected);
  const now = new Date().toISOString();
  const isAvailable = await isStorageAvailable();

  if (!isAvailable) {
    const list = Array.from(memoryStore.semesters.values()).filter(
      (s) => s.institution_id === institutionId,
    );
    if (list.length === 1 && isLegacyAutoSeededOddSemester(list[0])) {
      const legacy = list[0];
      memoryStore.semesters.set(legacy.id, {
        ...legacy,
        name: `Even Semester ${detected.academicYear}`,
        academic_year: detected.academicYear,
        semester_type: "even",
        start_date: defaultRange.startDate,
        end_date: defaultRange.endDate,
        updated_at: now,
      });
    }
    return;
  }

  const db = getDatabase();
  const list = await db.semesters
    .where("institution_id")
    .equals(institutionId)
    .toArray();
  if (list.length === 1 && isLegacyAutoSeededOddSemester(list[0])) {
    await db.semesters.update(list[0].id, {
      name: `Even Semester ${detected.academicYear}`,
      academic_year: detected.academicYear,
      semester_type: "even",
      start_date: defaultRange.startDate,
      end_date: defaultRange.endDate,
      updated_at: now,
    });
  }
}

export async function getActiveSemester(
  institutionId?: string,
): Promise<SemesterRecord | null> {
  let targetInstitutionId = institutionId;
  if (!targetInstitutionId) {
    const activeInst = await getActiveInstitution();
    targetInstitutionId = activeInst.id;
  }

  await upgradeLegacySemesterIfNeeded(targetInstitutionId);

  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    for (const sem of memoryStore.semesters.values()) {
      if (sem.institution_id === targetInstitutionId && sem.is_active) return sem;
    }
    return null;
  }

  const db = getDatabase();
  const semester = await db.semesters
    .where("institution_id")
    .equals(targetInstitutionId)
    .filter((s) => s.is_active)
    .first();

  return semester || null;
}

export async function listSemesters(
  institutionId?: string,
): Promise<SemesterRecord[]> {
  let targetInstitutionId = institutionId;
  if (!targetInstitutionId) {
    const activeInst = await getActiveInstitution();
    targetInstitutionId = activeInst.id;
  }

  await upgradeLegacySemesterIfNeeded(targetInstitutionId);

  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    return Array.from(memoryStore.semesters.values()).filter(
      (s) => s.institution_id === targetInstitutionId,
    );
  }

  const db = getDatabase();
  const list = await db.semesters
    .where("institution_id")
    .equals(targetInstitutionId)
    .toArray();
  return list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function createOrGetActiveSemester(params: {
  institutionId?: string;
  name?: string;
  academicYear?: string;
  semesterType?: "odd" | "even" | "summer";
  startDate?: string;
  endDate?: string;
} = {}): Promise<SemesterRecord> {
  let targetInstitutionId = params.institutionId;
  if (!targetInstitutionId) {
    const activeInst = await getActiveInstitution();
    targetInstitutionId = activeInst.id;
  }

  const existing = await getActiveSemester(targetInstitutionId);
  if (existing) return existing;

  const now = new Date().toISOString();
  const detected = detectSemester().current;
  const defaultRange = getDefaultTripDateRange(detected);

  const defaultName =
    detected.semester === "even"
      ? `Even Semester ${detected.academicYear}`
      : `Odd Semester ${detected.academicYear}`;
  const defaultStartDate = defaultRange.startDate;
  const defaultEndDate = defaultRange.endDate;

  const newSemester: SemesterRecord = {
    id: generateId(),
    institution_id: targetInstitutionId,
    name: params.name || defaultName,
    academic_year: params.academicYear || detected.academicYear,
    semester_type: params.semesterType || detected.semester,
    start_date: params.startDate || defaultStartDate,
    end_date: params.endDate || defaultEndDate,
    is_active: true,
    created_at: now,
    updated_at: now,
  };

  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    memoryStore.semesters.set(newSemester.id, newSemester);
    return newSemester;
  }

  const db = getDatabase();
  await db.transaction("rw", db.semesters, async () => {
    // Deactivate previous active semesters for this institution
    await db.semesters
      .where("institution_id")
      .equals(targetInstitutionId)
      .modify({ is_active: false, updated_at: now });
    await db.semesters.put(newSemester);
  });

  return newSemester;
}

export async function setActiveSemester(semesterId: string): Promise<void> {
  const isAvailable = await isStorageAvailable();
  const now = new Date().toISOString();

  if (!isAvailable) {
    const sem = memoryStore.semesters.get(semesterId);
    if (sem) {
      for (const s of memoryStore.semesters.values()) {
        if (s.institution_id === sem.institution_id) s.is_active = false;
      }
      sem.is_active = true;
      sem.updated_at = now;
    }
    return;
  }

  const db = getDatabase();
  const target = await db.semesters.get(semesterId);
  if (!target) return;

  await db.transaction("rw", db.semesters, async () => {
    await db.semesters
      .where("institution_id")
      .equals(target.institution_id)
      .modify({ is_active: false, updated_at: now });
    await db.semesters.update(semesterId, { is_active: true, updated_at: now });
  });
}

export async function createSemester(params: {
  name: string;
  startDate: string;
  endDate: string;
  institutionId?: string;
  academicYear?: string;
  semesterType?: "odd" | "even" | "summer";
}): Promise<SemesterRecord> {
  const institutionId = params.institutionId || DEFAULT_INSTITUTION_ID;
  const now = new Date().toISOString();
  const id = generateId();

  const detected = detectSemester().current;
  const newSemester: SemesterRecord = {
    id,
    institution_id: institutionId,
    name: params.name,
    academic_year: params.academicYear || detected.academicYear,
    semester_type: params.semesterType || detected.semester,
    start_date: params.startDate,
    end_date: params.endDate,
    is_active: true,
    created_at: now,
    updated_at: now,
  };

  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    for (const s of memoryStore.semesters.values()) {
      if (s.institution_id === institutionId) s.is_active = false;
    }
    memoryStore.semesters.set(id, newSemester);
    return newSemester;
  }

  const db = getDatabase();
  await db.transaction("rw", db.semesters, async () => {
    await db.semesters
      .where("institution_id")
      .equals(institutionId)
      .modify({ is_active: false, updated_at: now });
    await db.semesters.put(newSemester);
  });

  return newSemester;
}

export async function deleteSemester(semesterId: string): Promise<void> {
  const isAvailable = await isStorageAvailable();
  const now = new Date().toISOString();

  if (!isAvailable) {
    const sem = memoryStore.semesters.get(semesterId);
    if (!sem) return;
    const institutionId = sem.institution_id;
    const wasActive = sem.is_active;
    memoryStore.semesters.delete(semesterId);

    // Cascading delete
    for (const [ttId, tt] of memoryStore.timetables.entries()) {
      if (tt.semester_id === semesterId) {
        memoryStore.timetables.delete(ttId);
        for (const [sId, s] of memoryStore.sessions.entries()) {
          if (s.timetable_id === ttId) memoryStore.sessions.delete(sId);
        }
      }
    }
    for (const [pId, p] of memoryStore.preferences.entries()) {
      if (p.semester_id === semesterId) memoryStore.preferences.delete(pId);
    }
    for (const [hId, h] of memoryStore.optimization_history.entries()) {
      if (h.semester_id === semesterId) memoryStore.optimization_history.delete(hId);
    }

    if (wasActive) {
      const remaining = Array.from(memoryStore.semesters.values()).filter(
        (s) => s.institution_id === institutionId,
      );
      if (remaining.length > 0) {
        remaining[0].is_active = true;
        remaining[0].updated_at = now;
      }
    }
    return;
  }

  const db = getDatabase();
  const sem = await db.semesters.get(semesterId);
  if (!sem) return;
  const institutionId = sem.institution_id;
  const wasActive = sem.is_active;

  await db.transaction(
    "rw",
    [db.semesters, db.timetables, db.sessions, db.preferences, db.optimization_history],
    async () => {
      await db.sessions.where("semester_id").equals(semesterId).delete();
      await db.timetables.where("semester_id").equals(semesterId).delete();
      await db.preferences.where("semester_id").equals(semesterId).delete();
      await db.optimization_history.where("semester_id").equals(semesterId).delete();
      await db.semesters.delete(semesterId);

      if (wasActive) {
        const remaining = await db.semesters
          .where("institution_id")
          .equals(institutionId)
          .first();
        if (remaining) {
          await db.semesters.update(remaining.id, { is_active: true, updated_at: now });
        }
      }
    },
  );
}

// ============================================================================
// Timetable & Session Operations
// ============================================================================

export async function getActiveTimetable(
  semesterId?: string,
): Promise<{ timetable: TimetableRecord; sessions: SessionRecord[] } | null> {
  const isAvailable = await isStorageAvailable();

  let targetSemesterId = semesterId;
  if (!targetSemesterId) {
    const activeSem = await getActiveSemester();
    if (!activeSem) return null;
    targetSemesterId = activeSem.id;
  }

  if (!isAvailable) {
    let activeTt: TimetableRecord | null = null;
    for (const tt of memoryStore.timetables.values()) {
      if (tt.semester_id === targetSemesterId && tt.is_active) {
        activeTt = tt;
        break;
      }
    }
    if (!activeTt) return null;
    const sessions = Array.from(memoryStore.sessions.values()).filter(
      (s) => s.timetable_id === activeTt.id,
    );
    return { timetable: activeTt, sessions };
  }

  const db = getDatabase();
  const timetable = await db.timetables
    .where("semester_id")
    .equals(targetSemesterId)
    .filter((t) => t.is_active)
    .first();

  if (!timetable) return null;

  const sessions = await db.sessions
    .where("timetable_id")
    .equals(timetable.id)
    .toArray();

  return { timetable, sessions };
}

export async function listTimetables(
  semesterId?: string,
): Promise<TimetableRecord[]> {
  const isAvailable = await isStorageAvailable();

  let targetSemesterId = semesterId;
  if (!targetSemesterId) {
    const activeSem = await getActiveSemester();
    if (!activeSem) return [];
    targetSemesterId = activeSem.id;
  }

  if (!isAvailable) {
    const list = Array.from(memoryStore.timetables.values()).filter(
      (t) => t.semester_id === targetSemesterId,
    );
    return list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  const db = getDatabase();
  const list = await db.timetables
    .where("semester_id")
    .equals(targetSemesterId)
    .toArray();
  return list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function setActiveTimetable(timetableId: string): Promise<void> {
  const isAvailable = await isStorageAvailable();
  const now = new Date().toISOString();

  if (!isAvailable) {
    const tt = memoryStore.timetables.get(timetableId);
    if (tt) {
      for (const t of memoryStore.timetables.values()) {
        if (t.semester_id === tt.semester_id) t.is_active = false;
      }
      tt.is_active = true;
      tt.updated_at = now;
    }
    return;
  }

  const db = getDatabase();
  const target = await db.timetables.get(timetableId);
  if (!target) return;

  await db.transaction("rw", db.timetables, async () => {
    await db.timetables
      .where("semester_id")
      .equals(target.semester_id)
      .modify({ is_active: false, updated_at: now });
    await db.timetables.update(timetableId, { is_active: true, updated_at: now });
  });
}

export async function deleteTimetable(timetableId: string): Promise<void> {
  const isAvailable = await isStorageAvailable();
  const now = new Date().toISOString();

  if (!isAvailable) {
    const tt = memoryStore.timetables.get(timetableId);
    if (!tt) return;
    const semesterId = tt.semester_id;
    const wasActive = tt.is_active;

    memoryStore.timetables.delete(timetableId);
    for (const [sId, s] of memoryStore.sessions.entries()) {
      if (s.timetable_id === timetableId) memoryStore.sessions.delete(sId);
    }

    if (wasActive) {
      const remaining = Array.from(memoryStore.timetables.values()).filter(
        (t) => t.semester_id === semesterId,
      );
      if (remaining.length > 0) {
        remaining[0].is_active = true;
        remaining[0].updated_at = now;
      }
    }
    return;
  }

  const db = getDatabase();
  const tt = await db.timetables.get(timetableId);
  if (!tt) return;
  const semesterId = tt.semester_id;
  const wasActive = tt.is_active;

  await db.transaction("rw", [db.timetables, db.sessions], async () => {
    await db.sessions.where("timetable_id").equals(timetableId).delete();
    await db.timetables.delete(timetableId);

    if (wasActive) {
      const remaining = await db.timetables
        .where("semester_id")
        .equals(semesterId)
        .first();
      if (remaining) {
        await db.timetables.update(remaining.id, { is_active: true, updated_at: now });
      }
    }
  });
}

export async function getTimetableById(
  timetableId: string,
): Promise<{ timetable: TimetableRecord; sessions: SessionRecord[] } | null> {
  const isAvailable = await isStorageAvailable();

  if (!isAvailable) {
    const tt = memoryStore.timetables.get(timetableId);
    if (!tt) return null;
    const sessions = Array.from(memoryStore.sessions.values()).filter(
      (s) => s.timetable_id === timetableId,
    );
    return { timetable: tt, sessions };
  }

  const db = getDatabase();
  const timetable = await db.timetables.get(timetableId);
  if (!timetable) return null;

  const sessions = await db.sessions
    .where("timetable_id")
    .equals(timetable.id)
    .toArray();

  return { timetable, sessions };
}

export async function saveExtractedTimetable(params: {
  institutionId?: string;
  semesterId?: string;
  sessions: SessionDraft[];
  labBatch?: "1" | "2" | "all" | null;
  section?: string | null;
  subgroup?: string | null;
  name?: string;
}): Promise<{ timetable: TimetableRecord; sessions: SessionRecord[] }> {
  const institutionId = params.institutionId || DEFAULT_INSTITUTION_ID;
  const semester = params.semesterId
    ? (await getActiveSemester(institutionId)) || (await createOrGetActiveSemester({ institutionId }))
    : await createOrGetActiveSemester({ institutionId });

  const now = new Date().toISOString();
  const isAvailable = await isStorageAvailable();

  const timetableId = generateId();
  const timetable: TimetableRecord = {
    id: timetableId,
    semester_id: semester.id,
    institution_id: institutionId,
    name: params.name || "Default Timetable",
    lab_batch: params.labBatch || null,
    section: params.section || null,
    subgroup: params.subgroup || null,
    revision: 1,
    is_active: true,
    created_at: now,
    updated_at: now,
  };

  const sessionRecords: SessionRecord[] = params.sessions.map((s, index) => ({
    ...s,
    id: s.id || `session-${String(index + 1).padStart(4, "0")}`,
    timetable_id: timetableId,
    semester_id: semester.id,
    institution_id: institutionId,
    is_custom: false,
    created_at: now,
    updated_at: now,
  }));

  if (!isAvailable) {
    // Inactivate existing timetables for this semester
    for (const tt of memoryStore.timetables.values()) {
      if (tt.semester_id === semester.id) tt.is_active = false;
    }
    memoryStore.timetables.set(timetableId, timetable);
    for (const s of sessionRecords) {
      memoryStore.sessions.set(s.id, s);
    }
    return { timetable, sessions: sessionRecords };
  }

  const db = getDatabase();
  await db.transaction("rw", [db.timetables, db.sessions], async () => {
    // Set existing timetables for this semester to inactive
    await db.timetables
      .where("semester_id")
      .equals(semester.id)
      .modify({ is_active: false, updated_at: now });

    await db.timetables.put(timetable);
    await db.sessions.bulkPut(sessionRecords);
  });

  return { timetable, sessions: sessionRecords };
}

export async function updateSession(
  timetableId: string,
  session: SessionRecord,
  expectedRevision?: number,
): Promise<SessionRecord> {
  const now = new Date().toISOString();
  const isAvailable = await isStorageAvailable();

  if (!isAvailable) {
    const tt = memoryStore.timetables.get(timetableId);
    if (tt) {
      if (expectedRevision !== undefined && tt.revision !== expectedRevision) {
        throw new ConcurrencyError();
      }
      tt.revision += 1;
      tt.updated_at = now;
    }
    const updated = { ...session, updated_at: now };
    memoryStore.sessions.set(session.id, updated);
    return updated;
  }

  const db = getDatabase();
  return await db.transaction("rw", [db.timetables, db.sessions], async () => {
    const tt = await db.timetables.get(timetableId);
    if (!tt) throw new Error("Timetable not found");
    if (expectedRevision !== undefined && tt.revision !== expectedRevision) {
      throw new ConcurrencyError();
    }

    const nextRevision = tt.revision + 1;
    await db.timetables.update(timetableId, { revision: nextRevision, updated_at: now });

    const updatedSession: SessionRecord = { ...session, updated_at: now };
    await db.sessions.put(updatedSession);
    return updatedSession;
  });
}

export async function addSession(
  timetableId: string,
  sessionData: Omit<SessionRecord, "id" | "timetable_id" | "created_at" | "updated_at">,
  expectedRevision?: number,
): Promise<SessionRecord> {
  const now = new Date().toISOString();
  const sessionId = generateId();
  const isAvailable = await isStorageAvailable();

  if (!isAvailable) {
    const tt = memoryStore.timetables.get(timetableId);
    if (tt) {
      if (expectedRevision !== undefined && tt.revision !== expectedRevision) {
        throw new ConcurrencyError();
      }
      tt.revision += 1;
      tt.updated_at = now;
    }
    const newSession: SessionRecord = {
      ...sessionData,
      id: sessionId,
      timetable_id: timetableId,
      is_custom: true,
      created_at: now,
      updated_at: now,
    };
    memoryStore.sessions.set(sessionId, newSession);
    return newSession;
  }

  const db = getDatabase();
  return await db.transaction("rw", [db.timetables, db.sessions], async () => {
    const tt = await db.timetables.get(timetableId);
    if (!tt) throw new Error("Timetable not found");
    if (expectedRevision !== undefined && tt.revision !== expectedRevision) {
      throw new ConcurrencyError();
    }

    const nextRevision = tt.revision + 1;
    await db.timetables.update(timetableId, { revision: nextRevision, updated_at: now });

    const newSession: SessionRecord = {
      ...sessionData,
      id: sessionId,
      timetable_id: timetableId,
      is_custom: true,
      created_at: now,
      updated_at: now,
    };
    await db.sessions.put(newSession);
    return newSession;
  });
}

export async function deleteSession(
  timetableId: string,
  sessionId: string,
  expectedRevision?: number,
): Promise<void> {
  const now = new Date().toISOString();
  const isAvailable = await isStorageAvailable();

  if (!isAvailable) {
    const tt = memoryStore.timetables.get(timetableId);
    if (tt) {
      if (expectedRevision !== undefined && tt.revision !== expectedRevision) {
        throw new ConcurrencyError();
      }
      tt.revision += 1;
      tt.updated_at = now;
    }
    memoryStore.sessions.delete(sessionId);
    return;
  }

  const db = getDatabase();
  await db.transaction("rw", [db.timetables, db.sessions], async () => {
    const tt = await db.timetables.get(timetableId);
    if (!tt) throw new Error("Timetable not found");
    if (expectedRevision !== undefined && tt.revision !== expectedRevision) {
      throw new ConcurrencyError();
    }

    const nextRevision = tt.revision + 1;
    await db.timetables.update(timetableId, { revision: nextRevision, updated_at: now });
    await db.sessions.delete(sessionId);
  });
}

export async function replaceSessions(
  timetableId: string,
  sessions: SessionDraft[],
  expectedRevision?: number,
): Promise<{ timetable: TimetableRecord; sessions: SessionRecord[] }> {
  const now = new Date().toISOString();
  const isAvailable = await isStorageAvailable();

  if (!isAvailable) {
    const tt = memoryStore.timetables.get(timetableId);
    if (!tt) throw new Error("Timetable not found");
    if (expectedRevision !== undefined && tt.revision !== expectedRevision) {
      throw new ConcurrencyError();
    }
    tt.revision += 1;
    tt.updated_at = now;

    // Delete existing sessions for this timetable
    for (const [id, s] of memoryStore.sessions.entries()) {
      if (s.timetable_id === timetableId) memoryStore.sessions.delete(id);
    }
    const newRecords: SessionRecord[] = sessions.map((s, index) => ({
      ...s,
      id: s.id || `session-${String(index + 1).padStart(4, "0")}`,
      timetable_id: timetableId,
      semester_id: tt.semester_id,
      institution_id: tt.institution_id,
      created_at: now,
      updated_at: now,
    }));
    for (const r of newRecords) memoryStore.sessions.set(r.id, r);
    return { timetable: tt, sessions: newRecords };
  }

  const db = getDatabase();
  return await db.transaction("rw", [db.timetables, db.sessions], async () => {
    const tt = await db.timetables.get(timetableId);
    if (!tt) throw new Error("Timetable not found");
    if (expectedRevision !== undefined && tt.revision !== expectedRevision) {
      throw new ConcurrencyError();
    }

    const nextRevision = tt.revision + 1;
    await db.timetables.update(timetableId, { revision: nextRevision, updated_at: now });

    // Delete existing sessions
    await db.sessions.where("timetable_id").equals(timetableId).delete();

    const newRecords: SessionRecord[] = sessions.map((s, index) => ({
      ...s,
      id: s.id || `session-${String(index + 1).padStart(4, "0")}`,
      timetable_id: timetableId,
      semester_id: tt.semester_id,
      institution_id: tt.institution_id,
      created_at: now,
      updated_at: now,
    }));

    await db.sessions.bulkPut(newRecords);
    const updatedTt = { ...tt, revision: nextRevision, updated_at: now };
    return { timetable: updatedTt, sessions: newRecords };
  });
}

// ============================================================================
// Preferences Operations
// ============================================================================

export async function getPreferences(
  semesterId: string,
): Promise<PreferencesRecord | null> {
  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    return memoryStore.preferences.get(`pref-${semesterId}`) || null;
  }
  const db = getDatabase();
  return (await db.preferences.get(`pref-${semesterId}`)) || null;
}

export async function savePreferences(
  prefs: Omit<PreferencesRecord, "id" | "updated_at"> & { id?: string },
): Promise<PreferencesRecord> {
  const now = new Date().toISOString();
  const prefId = prefs.id || `pref-${prefs.semester_id}`;
  const record: PreferencesRecord = {
    ...prefs,
    id: prefId,
    updated_at: now,
  };

  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    memoryStore.preferences.set(prefId, record);
    return record;
  }

  const db = getDatabase();
  await db.preferences.put(record);
  return record;
}

export async function saveFlightPreferences(
  semesterId: string,
  institutionId: string,
  flightPrefs: {
    originAirport?: string | null;
    destinationAirport?: string | null;
    cabinClass?: string | null;
    lastSelectedDeparture?: string | null;
    lastSelectedReturn?: string | null;
  },
): Promise<PreferencesRecord> {
  const existing = await getPreferences(semesterId);
  if (existing) {
    const updated: PreferencesRecord = {
      ...existing,
      origin_airport:
        flightPrefs.originAirport !== undefined
          ? flightPrefs.originAirport
          : existing.origin_airport,
      destination_airport:
        flightPrefs.destinationAirport !== undefined
          ? flightPrefs.destinationAirport
          : existing.destination_airport,
      cabin_class:
        flightPrefs.cabinClass !== undefined
          ? flightPrefs.cabinClass
          : existing.cabin_class,
      last_selected_departure:
        flightPrefs.lastSelectedDeparture !== undefined
          ? flightPrefs.lastSelectedDeparture
          : existing.last_selected_departure,
      last_selected_return:
        flightPrefs.lastSelectedReturn !== undefined
          ? flightPrefs.lastSelectedReturn
          : existing.last_selected_return,
      updated_at: new Date().toISOString(),
    };
    return await savePreferences(updated);
  }

  return await savePreferences({
    semester_id: semesterId,
    institution_id: institutionId,
    duration_days: 4,
    earliest_departure: flightPrefs.lastSelectedDeparture || "2026-10-18",
    latest_return: flightPrefs.lastSelectedReturn || "2026-10-22",
    excluded_dates: [],
    block_on_exams: true,
    origin_airport: flightPrefs.originAirport || null,
    destination_airport: flightPrefs.destinationAirport || null,
    cabin_class: flightPrefs.cabinClass || "economy",
    last_selected_departure: flightPrefs.lastSelectedDeparture || null,
    last_selected_return: flightPrefs.lastSelectedReturn || null,
  });
}

// ============================================================================
// Optimization History Operations
// ============================================================================

export async function saveOptimizationRun(
  runData: Omit<OptimizationHistoryRecord, "id" | "created_at">,
): Promise<OptimizationHistoryRecord> {
  const now = new Date().toISOString();
  const runId = generateId();
  const record: OptimizationHistoryRecord = {
    ...runData,
    id: runId,
    created_at: now,
  };

  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    memoryStore.optimization_history.set(runId, record);
    return record;
  }

  const db = getDatabase();
  await db.optimization_history.put(record);
  return record;
}

export async function getLatestOptimizationRun(
  semesterId: string,
): Promise<OptimizationHistoryRecord | null> {
  const isAvailable = await isStorageAvailable();
  if (!isAvailable) {
    const runs = Array.from(memoryStore.optimization_history.values()).filter(
      (r) => r.semester_id === semesterId,
    );
    if (!runs.length) return null;
    runs.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return runs[0];
  }

  const db = getDatabase();
  const run = await db.optimization_history
    .where("semester_id")
    .equals(semesterId)
    .reverse()
    .sortBy("created_at");

  return run[0] || null;
}

export async function listOptimizationHistory(
  semesterId?: string,
): Promise<OptimizationHistoryRecord[]> {
  const isAvailable = await isStorageAvailable();

  let targetSemesterId = semesterId;
  if (!targetSemesterId) {
    const activeSem = await getActiveSemester();
    if (!activeSem) return [];
    targetSemesterId = activeSem.id;
  }

  if (!isAvailable) {
    const runs = Array.from(memoryStore.optimization_history.values()).filter(
      (r) => r.semester_id === targetSemesterId,
    );
    return runs.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  const db = getDatabase();
  const runs = await db.optimization_history
    .where("semester_id")
    .equals(targetSemesterId)
    .toArray();
  return runs.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// ============================================================================
// Clear All Local Data (Privacy & Reset)
// ============================================================================

export async function clearAllLocalData(): Promise<void> {
  // Clear in-memory fallback
  memoryStore.semesters.clear();
  memoryStore.timetables.clear();
  memoryStore.sessions.clear();
  memoryStore.preferences.clear();
  memoryStore.optimization_history.clear();

  try {
    const db = getDatabase();
    if (db.isOpen()) {
      await Promise.all([
        db.institutions.clear(),
        db.semesters.clear(),
        db.timetables.clear(),
        db.sessions.clear(),
        db.preferences.clear(),
        db.optimization_history.clear(),
      ]);
    } else {
      await db.open();
      await Promise.all([
        db.institutions.clear(),
        db.semesters.clear(),
        db.timetables.clear(),
        db.sessions.clear(),
        db.preferences.clear(),
        db.optimization_history.clear(),
      ]);
    }
  } catch {
    try {
      const db = getDatabase();
      await db.delete();
      await db.open();
    } catch {
      // Ignore database drop errors
    }
  }

  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    // Clear localStorage homebound items
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith("homebound_") || key.startsWith("hb_"))) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore localStorage errors
    }
  }

  resetStorageAvailabilityCache();
}
