import { beforeEach, describe, expect, it } from "vitest";
import "fake-indexeddb/auto";
import {
  addSession,
  clearAllLocalData,
  ConcurrencyError,
  createOrGetActiveSemester,
  createSemester,
  deleteSemester,
  deleteSession,
  deleteTimetable,
  ensureDefaultInstitution,
  exportDatabaseToJson,
  getActiveSemester,
  getActiveTimetable,
  getActiveInstitution,
  getDatabase,
  getLatestOptimizationRun,
  getPreferences,
  getTimetableById,
  importDatabaseFromJson,
  isStorageAvailable,
  listInstitutions,
  listOptimizationHistory,
  listSemesters,
  listTimetables,
  previewBackup,
  replaceSessions,
  resetStorageAvailabilityCache,
  saveExtractedTimetable,
  saveOptimizationRun,
  savePreferences,
  setActiveInstitution,
  setActiveSemester,
  setActiveTimetable,
  setDatabaseInstance,
  updateSession,
  validateBackup,
} from "./index";
import { HomeboundDatabase } from "./schema";
import { SessionDraft } from "@/lib/extraction";

describe("Homebound V3.0 Phase 1: Local-First IndexedDB Persistence", () => {
  let db: HomeboundDatabase;

  const mockSessions: SessionDraft[] = [
    {
      id: "session-0001",
      subject: "Computational Intelligence",
      subject_code: "CSE 3101",
      session_type: "lecture",
      day: "monday",
      start_time: "08:00",
      end_time: "09:00",
      room: "AB5-302",
      faculty: "Dr. Sharma",
      lab_batch: null,
      subgroup: "H1",
      warnings: [],
    },
    {
      id: "session-0002",
      subject: "Operating Systems Lab",
      subject_code: "CSE 3102",
      session_type: "practical",
      day: "tuesday",
      start_time: "14:00",
      end_time: "17:00",
      room: "Lab-3",
      faculty: "Prof. Rao",
      lab_batch: "1",
      subgroup: "H1",
      warnings: [],
    },
  ];

  beforeEach(async () => {
    resetStorageAvailabilityCache();
    // Create an isolated fresh database instance per test
    const testDbName = `test_db_${Math.random().toString(36).substring(2, 9)}`;
    db = new HomeboundDatabase(testDbName);
    setDatabaseInstance(db);
    await db.open();
  });

  describe("Storage Availability & Institution Initialization", () => {
    it("reports storage is available in indexedDB environment", async () => {
      const available = await isStorageAvailable();
      expect(available).toBe(true);
    });

    it("ensures default MIT Manipal institution record is created", async () => {
      const inst = await ensureDefaultInstitution();
      expect(inst.id).toBe("mit_manipal");
      expect(inst.short_name).toBe("MIT Manipal");
      expect(inst.is_active).toBe(true);
    });

    it("seeds all 3 institutions and manages active institution switching", async () => {
      const institutions = await listInstitutions();
      expect(institutions.length).toBe(3);
      expect(institutions.map((i) => i.id).sort()).toEqual(["mit_manipal", "vit_chennai", "vit_vellore"]);

      const mit = institutions.find((i) => i.id === "mit_manipal");
      expect(mit?.calendar_status).toBe("verified");

      const vellore = institutions.find((i) => i.id === "vit_vellore");
      expect(vellore?.calendar_status).toBe("pending_verification");
      expect(vellore?.academic_system).toBe("ffcs_slots");

      // Default active institution is MIT Manipal
      let active = await getActiveInstitution();
      expect(active.id).toBe("mit_manipal");

      // Switch to VIT Vellore
      await setActiveInstitution("vit_vellore");
      active = await getActiveInstitution();
      expect(active.id).toBe("vit_vellore");

      // Verify MIT Manipal is no longer active
      const updatedList = await listInstitutions();
      const updatedMit = updatedList.find((i) => i.id === "mit_manipal");
      expect(updatedMit?.is_active).toBe(false);
    });

    it("isolates semester and timetable data per institution", async () => {
      // 1. In MIT Manipal: create active semester and timetable
      await setActiveInstitution("mit_manipal");
      const mitSem = await createOrGetActiveSemester({ institutionId: "mit_manipal" });
      const mitTt = await saveExtractedTimetable({
        institutionId: "mit_manipal",
        semesterId: mitSem.id,
        name: "MIT Schedule",
        sessions: [mockSessions[0]],
      });

      // 2. Switch to VIT Chennai
      await setActiveInstitution("vit_chennai");
      const chennaiActiveTt = await getActiveTimetable();
      // Chennai should have no timetables yet
      expect(chennaiActiveTt).toBeNull();

      const chennaiSem = await createOrGetActiveSemester({ institutionId: "vit_chennai" });
      expect(chennaiSem.id).not.toBe(mitSem.id);
      expect(chennaiSem.institution_id).toBe("vit_chennai");

      // Save a timetable in Chennai
      await saveExtractedTimetable({
        institutionId: "vit_chennai",
        semesterId: chennaiSem.id,
        name: "Chennai Schedule",
        sessions: [mockSessions[1]],
      });

      // 3. Switch back to MIT Manipal
      await setActiveInstitution("mit_manipal");
      const mitRestoredTt = await getActiveTimetable();
      expect(mitRestoredTt).not.toBeNull();
      expect(mitRestoredTt?.timetable.id).toBe(mitTt.timetable.id);
      expect(mitRestoredTt?.timetable.name).toBe("MIT Schedule");
    });
  });

  describe("Semester Management & Isolation", () => {
    it("creates and activates a default semester", async () => {
      const sem = await createOrGetActiveSemester({ institutionId: "mit_manipal" });
      expect(sem.id).toBeDefined();
      expect(sem.institution_id).toBe("mit_manipal");
      expect(sem.is_active).toBe(true);
      expect(sem.academic_year).toBe("2026-27");

      const active = await getActiveSemester("mit_manipal");
      expect(active?.id).toBe(sem.id);
    });

    it("isolates multiple semesters and allows switching active semester", async () => {
      const sem1 = await createOrGetActiveSemester({
        institutionId: "mit_manipal",
        name: "Odd Semester 2026-27",
      });

      // Manually create another semester for Even semester
      const sem2 = await db.semesters.add({
        id: "sem-even-2026",
        institution_id: "mit_manipal",
        name: "Even Semester 2026-27",
        academic_year: "2026-27",
        semester_type: "even",
        start_date: "2027-01-05",
        end_date: "2027-05-15",
        is_active: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

      const list = await listSemesters("mit_manipal");
      expect(list.length).toBe(2);

      // Switch active to Even semester
      await setActiveSemester("sem-even-2026");
      const currentActive = await getActiveSemester("mit_manipal");
      expect(currentActive?.id).toBe("sem-even-2026");
      expect(currentActive?.name).toBe("Even Semester 2026-27");

      // Verify old semester was marked inactive
      const oldSem = await db.semesters.get(sem1.id);
      expect(oldSem?.is_active).toBe(false);
    });
  });

  describe("Timetable & Session Persistence", () => {
    it("automatically saves extracted timetable and assigns initial revision", async () => {
      const result = await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
        labBatch: "1",
        section: "H",
        subgroup: "H1",
      });

      expect(result.timetable.id).toBeDefined();
      expect(result.timetable.revision).toBe(1);
      expect(result.timetable.lab_batch).toBe("1");
      expect(result.sessions.length).toBe(2);
      expect(result.sessions[0].subject).toBe("Computational Intelligence");

      const fetched = await getActiveTimetable();
      expect(fetched).not.toBeNull();
      expect(fetched?.timetable.id).toBe(result.timetable.id);
      expect(fetched?.sessions.length).toBe(2);
    });

    it("updates an existing session and increments timetable revision", async () => {
      const initial = await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
      });

      const sessionToUpdate = initial.sessions[0];
      const updatedSession = {
        ...sessionToUpdate,
        room: "AB5-501", // Modified room
      };

      const res = await updateSession(initial.timetable.id, updatedSession, 1);
      expect(res.room).toBe("AB5-501");

      const fetched = await getActiveTimetable();
      expect(fetched?.timetable.revision).toBe(2);
      const sessionInDb = fetched?.sessions.find((s) => s.id === sessionToUpdate.id);
      expect(sessionInDb?.room).toBe("AB5-501");
    });

    it("adds a custom session and increments revision", async () => {
      const initial = await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
      });

      const newSession = await addSession(
        initial.timetable.id,
        {
          semester_id: initial.timetable.semester_id,
          institution_id: "mit_manipal",
          subject: "Extra Seminar",
          subject_code: "SEM 301",
          session_type: "lecture",
          day: "friday",
          start_time: "10:00",
          end_time: "11:00",
          room: "NLH-201",
          faculty: "Guest Speaker",
          warnings: [],
        },
        1,
      );

      expect(newSession.id).toBeDefined();
      expect(newSession.is_custom).toBe(true);

      const fetched = await getActiveTimetable();
      expect(fetched?.timetable.revision).toBe(2);
      expect(fetched?.sessions.length).toBe(3);
    });

    it("deletes a session and increments revision", async () => {
      const initial = await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
      });

      await deleteSession(initial.timetable.id, initial.sessions[0].id, 1);

      const fetched = await getActiveTimetable();
      expect(fetched?.timetable.revision).toBe(2);
      expect(fetched?.sessions.length).toBe(1);
      expect(fetched?.sessions[0].id).toBe(initial.sessions[1].id);
    });

    it("atomically replaces sessions", async () => {
      const initial = await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
      });

      const newSessionList: SessionDraft[] = [
        {
          id: "session-new-001",
          subject: "Database Systems",
          subject_code: "CSE 3103",
          session_type: "lecture",
          day: "wednesday",
          start_time: "09:00",
          end_time: "10:00",
          warnings: [],
        },
      ];

      const replaced = await replaceSessions(initial.timetable.id, newSessionList, 1);
      expect(replaced.timetable.revision).toBe(2);
      expect(replaced.sessions.length).toBe(1);
      expect(replaced.sessions[0].subject).toBe("Database Systems");

      const fetched = await getActiveTimetable();
      expect(fetched?.sessions.length).toBe(1);
      expect(fetched?.sessions[0].subject).toBe("Database Systems");
    });
  });

  describe("Concurrency & Stale-Write Protection", () => {
    it("throws ConcurrencyError when expectedRevision does not match current revision", async () => {
      const initial = await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
      });

      // First update increments revision to 2
      await updateSession(initial.timetable.id, initial.sessions[0], 1);

      // Second stale update attempts with old revision 1
      await expect(
        updateSession(initial.timetable.id, initial.sessions[0], 1),
      ).rejects.toThrow(ConcurrencyError);

      await expect(
        replaceSessions(initial.timetable.id, mockSessions, 1),
      ).rejects.toThrow(ConcurrencyError);

      await expect(
        deleteSession(initial.timetable.id, initial.sessions[1].id, 1),
      ).rejects.toThrow(ConcurrencyError);
    });
  });

  describe("Preferences & Optimization History", () => {
    it("saves and retrieves student trip preferences", async () => {
      const sem = await createOrGetActiveSemester({ institutionId: "mit_manipal" });

      await savePreferences({
        semester_id: sem.id,
        institution_id: "mit_manipal",
        duration_days: 5,
        earliest_departure: "2026-10-15",
        latest_return: "2026-10-25",
        excluded_dates: ["2026-10-20"],
        block_on_exams: true,
        student_lab_batch: "1",
        origin_airport: "IXE",
        destination_airport: "DEL",
      });

      const prefs = await getPreferences(sem.id);
      expect(prefs).not.toBeNull();
      expect(prefs?.duration_days).toBe(5);
      expect(prefs?.origin_airport).toBe("IXE");
      expect(prefs?.destination_airport).toBe("DEL");
    });

    it("records and retrieves optimization runs", async () => {
      const initial = await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
      });

      const run = await saveOptimizationRun({
        semester_id: initial.timetable.semester_id,
        timetable_id: initial.timetable.id,
        institution_id: "mit_manipal",
        duration_days: 4,
        earliest_departure: "2026-10-10",
        latest_return: "2026-10-20",
        windows_evaluated: 10,
        windows_rejected: 2,
        recommendations: [{ rank: 1, departure_date: "2026-10-12", return_date: "2026-10-16" }],
      });

      expect(run.id).toBeDefined();

      const latest = await getLatestOptimizationRun(initial.timetable.semester_id);
      expect(latest?.id).toBe(run.id);
      expect(latest?.windows_evaluated).toBe(10);
      expect(latest?.recommendations.length).toBe(1);
    });
  });

  describe("Backup: Export, Validation, Preview & Import", () => {
    it("exports complete database to versioned JSON", async () => {
      await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
      });

      const backup = await exportDatabaseToJson();
      expect(backup.format).toBe("homebound_backup");
      expect(backup.version).toBe(1);
      expect(backup.data.semesters.length).toBe(1);
      expect(backup.data.timetables.length).toBe(1);
      expect(backup.data.sessions.length).toBe(2);
    });

    it("validates valid and corrupt backup payloads correctly", () => {
      const validPayload = {
        format: "homebound_backup",
        version: 1,
        exported_at: new Date().toISOString(),
        data: {
          semesters: [{ id: "sem-1", name: "Semester 1" }],
          timetables: [{ id: "tt-1", semester_id: "sem-1" }],
          sessions: [{ id: "s-1", subject: "Maths" }],
        },
      };
      const validRes = validateBackup(validPayload);
      expect(validRes.valid).toBe(true);

      // Corrupt payload: missing format
      const invalidFormat = validateBackup({ version: 1, data: {} });
      expect(invalidFormat.valid).toBe(false);

      // Corrupt payload: unsupported future version
      const futureVersion = validateBackup({
        format: "homebound_backup",
        version: 999,
        data: { semesters: [], timetables: [], sessions: [] },
      });
      expect(futureVersion.valid).toBe(false);

      // Corrupt payload: malformed session
      const corruptSession = validateBackup({
        format: "homebound_backup",
        version: 1,
        data: {
          semesters: [],
          timetables: [],
          sessions: [null],
        },
      });
      expect(corruptSession.valid).toBe(false);
    });

    it("generates preview summary and detects duplicate semester names", async () => {
      await createOrGetActiveSemester({
        institutionId: "mit_manipal",
        name: "Odd Semester 2026-27",
      });

      const incomingPayload: any = {
        format: "homebound_backup",
        version: 1,
        exported_at: "2026-11-01T12:00:00Z",
        data: {
          semesters: [{ id: "incoming-sem-1", name: "Odd Semester 2026-27" }],
          timetables: [{ id: "incoming-tt-1", semester_id: "incoming-sem-1" }],
          sessions: [{ id: "incoming-s-1", subject: "Networks" }],
          preferences: [],
          optimization_history: [],
        },
      };

      const preview = await previewBackup(incomingPayload);
      expect(preview.semesterCount).toBe(1);
      expect(preview.sessionCount).toBe(1);
      expect(preview.duplicateSemesterNames).toContain("Odd Semester 2026-27");
    });

    it("imports data in merge mode without overwriting existing semester", async () => {
      const existing = await createOrGetActiveSemester({
        institutionId: "mit_manipal",
        name: "Odd Semester 2026-27",
      });

      const incomingPayload: any = {
        format: "homebound_backup",
        version: 1,
        exported_at: "2026-11-01T12:00:00Z",
        data: {
          institutions: [],
          semesters: [{
            id: existing.id, // Same ID collision
            institution_id: "mit_manipal",
            name: "Odd Semester 2026-27", // Same name collision
            academic_year: "2026-27",
            semester_type: "odd",
            start_date: "2026-07-15",
            end_date: "2026-11-28",
            is_active: true,
          }],
          timetables: [{
            id: "incoming-tt-1",
            semester_id: existing.id,
            institution_id: "mit_manipal",
            name: "Incoming Timetable",
            revision: 1,
            is_active: true,
          }],
          sessions: [{
            id: "incoming-s-1",
            timetable_id: "incoming-tt-1",
            semester_id: existing.id,
            institution_id: "mit_manipal",
            subject: "Cloud Computing",
            session_type: "lecture",
            day: "monday",
            start_time: "11:00",
            end_time: "12:00",
          }],
          preferences: [],
          optimization_history: [],
        },
      };

      const result = await importDatabaseFromJson(incomingPayload, "merge");
      expect(result.success).toBe(true);

      const allSemesters = await db.semesters.toArray();
      expect(allSemesters.length).toBe(2);

      // Verify original semester remains active and unchanged
      const activeSem = await getActiveSemester("mit_manipal");
      expect(activeSem?.id).toBe(existing.id);
      expect(activeSem?.name).toBe("Odd Semester 2026-27");

      // Verify imported semester was renamed to prevent conflict
      const importedSem = allSemesters.find((s) => s.id !== existing.id);
      expect(importedSem?.name).toBe("[Imported] Odd Semester 2026-27");
      expect(importedSem?.is_active).toBe(false);
    });

    it("imports data in replace mode and restores exact state", async () => {
      // Seed initial data
      await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
      });

      const replacementPayload: any = {
        format: "homebound_backup",
        version: 1,
        exported_at: "2026-11-01T12:00:00Z",
        data: {
          institutions: [{ id: "mit_manipal", code: "mit_manipal", name: "MIT", short_name: "MIT", campus: "Manipal", state: "KA", is_active: true, updated_at: "" }],
          semesters: [{
            id: "replacement-sem",
            institution_id: "mit_manipal",
            name: "Replaced Semester",
            academic_year: "2026-27",
            semester_type: "odd",
            start_date: "2026-07-15",
            end_date: "2026-11-28",
            is_active: true,
            created_at: "",
            updated_at: "",
          }],
          timetables: [{
            id: "replacement-tt",
            semester_id: "replacement-sem",
            institution_id: "mit_manipal",
            name: "Replaced Timetable",
            revision: 1,
            is_active: true,
            created_at: "",
            updated_at: "",
          }],
          sessions: [{
            id: "replacement-s1",
            timetable_id: "replacement-tt",
            semester_id: "replacement-sem",
            institution_id: "mit_manipal",
            subject: "Machine Learning",
            session_type: "lecture",
            day: "thursday",
            start_time: "08:00",
            end_time: "09:00",
            created_at: "",
            updated_at: "",
          }],
          preferences: [],
          optimization_history: [],
        },
      };

      const result = await importDatabaseFromJson(replacementPayload, "replace");
      expect(result.success).toBe(true);

      const allSessions = await db.sessions.toArray();
      expect(allSessions.length).toBe(1);
      expect(allSessions[0].subject).toBe("Machine Learning");
    });
  });

  describe("Clear All Local Data", () => {
    it("permanently purges all database tables", async () => {
      await saveExtractedTimetable({
        institutionId: "mit_manipal",
        sessions: mockSessions,
      });

      let fetched = await getActiveTimetable();
      expect(fetched?.sessions.length).toBe(2);

      await clearAllLocalData();

      fetched = await getActiveTimetable();
      expect(fetched).toBeNull();
    });
  });

  describe("Phase 2 Semester & Timetable Management", () => {
    it("creates a new semester and sets it as active", async () => {
      const sem1 = await createSemester({
        name: "Even Semester 2026-27",
        startDate: "2027-01-05",
        endDate: "2027-05-15",
        semesterType: "even",
      });

      expect(sem1.is_active).toBe(true);
      expect(sem1.name).toBe("Even Semester 2026-27");

      const active = await getActiveSemester();
      expect(active?.id).toBe(sem1.id);
    });

    it("deletes a semester and cascades to timetables, sessions, and preferences", async () => {
      const sem = await createSemester({
        name: "Summer Term 2027",
        startDate: "2027-06-01",
        endDate: "2027-07-15",
      });

      await saveExtractedTimetable({
        semesterId: sem.id,
        sessions: mockSessions,
      });

      await savePreferences({
        semester_id: sem.id,
        institution_id: "mit_manipal",
        duration_days: 3,
        earliest_departure: "2027-06-05",
        latest_return: "2027-06-15",
        excluded_dates: [],
        block_on_exams: true,
      });

      await deleteSemester(sem.id);

      const allSemesters = await listSemesters();
      expect(allSemesters.some((s) => s.id === sem.id)).toBe(false);

      const prefs = await getPreferences(sem.id);
      expect(prefs).toBeNull();
    });

    it("manages multiple timetables and switches active timetable", async () => {
      const sem = await createOrGetActiveSemester({});

      const tt1 = await saveExtractedTimetable({
        semesterId: sem.id,
        name: "Batch 1 Schedule",
        sessions: [mockSessions[0]],
      });

      const tt2 = await saveExtractedTimetable({
        semesterId: sem.id,
        name: "Batch 2 Schedule",
        sessions: [mockSessions[1]],
      });

      // Saving tt2 should have made tt2 active
      let active = await getActiveTimetable(sem.id);
      expect(active?.timetable.id).toBe(tt2.timetable.id);

      // List timetables
      const timetables = await listTimetables(sem.id);
      expect(timetables.length).toBe(2);

      // Switch active to tt1
      await setActiveTimetable(tt1.timetable.id);
      active = await getActiveTimetable(sem.id);
      expect(active?.timetable.id).toBe(tt1.timetable.id);

      // Fetch by ID
      const byId = await getTimetableById(tt2.timetable.id);
      expect(byId?.timetable.name).toBe("Batch 2 Schedule");
      expect(byId?.sessions.length).toBe(1);

      // Delete tt1
      await deleteTimetable(tt1.timetable.id);
      const remaining = await listTimetables(sem.id);
      expect(remaining.length).toBe(1);
      expect(remaining[0].id).toBe(tt2.timetable.id);
    });

    it("lists optimization history for a semester", async () => {
      const sem = await createOrGetActiveSemester({});
      const tt = await saveExtractedTimetable({
        semesterId: sem.id,
        sessions: mockSessions,
      });

      await saveOptimizationRun({
        semester_id: sem.id,
        timetable_id: tt.timetable.id,
        institution_id: "mit_manipal",
        duration_days: 4,
        earliest_departure: "2026-08-01",
        latest_return: "2026-08-30",
        windows_evaluated: 25,
        windows_rejected: 5,
        recommendations: [],
      });

      const history = await listOptimizationHistory(sem.id);
      expect(history.length).toBe(1);
      expect(history[0].duration_days).toBe(4);
    });
  });
});
