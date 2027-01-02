"use client";

import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Database,
  FileSpreadsheet,
  GraduationCap,
  Info,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sparkles,
  UploadCloud,
  Users,
  X,
} from "lucide-react";
import { AiTimetableHelper } from "@/components/AiTimetableHelper";
import { DataManagementModal } from "@/components/DataManagementModal";
import { MissedSessionsCalendar } from "@/components/MissedSessionsCalendar";
import { TimetablePreview } from "@/components/TimetablePreview";
import { normalizePastedCsv, TIMETABLE_CSV_HEADER_ROW } from "@/lib/ai-prompt";
import {
  AnonymousOptimizationResult,
  CentralCalendar,
  extractTimetableStateless,
  fetchCurrentCalendar,
  optimizeAnonymous,
} from "@/lib/anonymous";
import {
  getActiveTimetable,
  getLatestOptimizationRun,
  getPreferences,
  isStorageAvailable,
  replaceSessions,
  saveExtractedTimetable,
  saveOptimizationRun,
  savePreferences,
} from "@/lib/db";
import { SessionDraft } from "@/lib/extraction";
import {
  detectSemester,
  formatIndianDate,
  formatIndianDateRange,
  formatIndianDateWithWeekday,
  formatSubjectMissBreakdown,
  getDefaultTripDateRange,
  SemesterType,
  summarizeMissedBySubject,
  TripPreferencesInput,
  validateTripPreferences,
} from "@/lib/planning";

export function AnonymousPlanner() {
  // Calendar state
  const [calendar, setCalendar] = useState<CentralCalendar | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [calendarError, setCalendarError] = useState("");

  // Semester detection & selection (Phase 5)
  const [selectedSemester, setSelectedSemester] = useState<SemesterType>(
    () => detectSemester().current.semester,
  );

  // Workflow steps: 1 = upload, 2 = review, 3 = preferences, 4 = results
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Timetable upload & review state (default to pasting CSV text)
  const [uploadMode, setUploadMode] = useState<"file" | "text">("text");
  const [csvText, setCsvText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [sessions, setSessions] = useState<SessionDraft[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Student Section & Subgroup state (Phase 3)
  const [studentLabBatch, setStudentLabBatch] = useState<"all" | "1" | "2">("all");
  const [studentSubgroup, setStudentSubgroup] = useState<string>("all");
  const [studentSection, setStudentSection] = useState<string>("");
  const preUploadBatchSelectedRef = useRef(false);

  // Preferences state
  const [duration, setDuration] = useState(4);
  const [earliest, setEarliest] = useState("");
  const [latest, setLatest] = useState("");
  const [blockOnExams, setBlockOnExams] = useState(true);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [excludedDraft, setExcludedDraft] = useState("");
  const [preferenceErrors, setPreferenceErrors] = useState<string[]>([]);

  // Optimization state
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState("");
  const [result, setResult] = useState<AnonymousOptimizationResult | null>(null);
  const [selectedRank, setSelectedRank] = useState<number | null>(1);
  const [compareRanks, setCompareRanks] = useState<number[]>([]);

  // Local-First IndexedDB Persistence state (V3.0 Phase 1)
  const [activeTimetableId, setActiveTimetableId] = useState<string | null>(null);
  const [activeSemesterId, setActiveSemesterId] = useState<string | null>(null);
  const [currentRevision, setCurrentRevision] = useState<number>(1);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [isDataModalOpen, setIsDataModalOpen] = useState(false);

  // Compute semester detection info based on calendar and timetable sessions
  const semesterInfo = useMemo(() => {
    return detectSemester(calendar, sessions);
  }, [calendar, sessions]);

  // Restore saved timetable, preferences, and optimization runs from IndexedDB on mount
  async function loadSavedDataFromDb() {
    try {
      const isAvail = await isStorageAvailable();
      if (!isAvail) return;

      const saved = await getActiveTimetable();
      if (saved && saved.sessions.length > 0) {
        setSessions(saved.sessions);
        setActiveTimetableId(saved.timetable.id);
        setActiveSemesterId(saved.timetable.semester_id);
        setCurrentRevision(saved.timetable.revision);

        if (saved.timetable.lab_batch === "1" || saved.timetable.lab_batch === "2") {
          setStudentLabBatch(saved.timetable.lab_batch);
        }
        if (saved.timetable.section) {
          setStudentSection(saved.timetable.section);
        }
        if (saved.timetable.subgroup) {
          setStudentSubgroup(saved.timetable.subgroup);
        }

        // Restore saved preferences (skip stale dates from a previous semester)
        const savedPrefs = await getPreferences(saved.timetable.semester_id);
        if (savedPrefs) {
          const currentSemStart = detectSemester().current.startDate;
          if (savedPrefs.duration_days) setDuration(savedPrefs.duration_days);
          if (
            savedPrefs.earliest_departure &&
            savedPrefs.latest_return &&
            savedPrefs.latest_return >= currentSemStart
          ) {
            setEarliest(savedPrefs.earliest_departure);
            setLatest(savedPrefs.latest_return);
          }
          if (savedPrefs.excluded_dates) setExcluded(savedPrefs.excluded_dates);
          if (typeof savedPrefs.block_on_exams === "boolean") setBlockOnExams(savedPrefs.block_on_exams);
        }

        // Restore saved optimization run
        const latestRun = await getLatestOptimizationRun(saved.timetable.semester_id);
        if (latestRun && latestRun.recommendations?.length > 0) {
          setResult({
            calendar_id: latestRun.semester_id,
            calendar_name: "MIT Manipal Academic Calendar",
            calendar_version: 1,
            start_date: latestRun.earliest_departure,
            end_date: latestRun.latest_return,
            windows_evaluated: latestRun.windows_evaluated,
            windows_rejected: latestRun.windows_rejected,
            recommendations: latestRun.recommendations,
          });
          setSelectedRank(latestRun.selected_rank || 1);
        }
        setSaveStatus("saved");
      }
    } catch (err) {
      console.warn("Could not restore data from IndexedDB:", err);
    }
  }

  function loadCalendar() {
    setCalendarLoading(true);
    setCalendarError("");
    fetchCurrentCalendar()
      .then((data) => {
        setCalendar(data);
        const info = detectSemester(data);
        const defaultRange = getDefaultTripDateRange(info.current);
        setSelectedSemester(info.current.semester);
        setEarliest(defaultRange.startDate);
        setLatest(defaultRange.endDate);
      })
      .catch((err) => {
        setCalendarError(
          err instanceof Error ? err.message : "Academic calendar is currently unavailable.",
        );
      })
      .finally(() => setCalendarLoading(false));
  }

  // Load MIT Manipal Academic Calendar and restore saved IndexedDB schedule on mount
  useEffect(() => {
    loadCalendar();
    loadSavedDataFromDb();
  }, []);

  // When user switches semester toggle, update dates to match that semester's default range
  function handleSemesterToggle(sem: SemesterType) {
    setSelectedSemester(sem);
    const target = semesterInfo.available[sem];
    const defaultRange = getDefaultTripDateRange(target);
    setEarliest(defaultRange.startDate);
    setLatest(defaultRange.endDate);
  }

  // Handle CSV file selection and immediate in-memory parsing
  async function handleFile(selectedFile?: File) {
    setUploadError("");
    if (!selectedFile) return;

    if (!/\.(csv|xlsx|pdf)$/i.test(selectedFile.name)) {
      setUploadError("Choose a CSV, XLSX, or PDF timetable file.");
      return;
    }
    if (selectedFile.size > 10 * 1024 * 1024) {
      setUploadError("Files must be 10 MB or smaller.");
      return;
    }

    setFile(selectedFile);
    setParsing(true);
    try {
      const data = await extractTimetableStateless(selectedFile);
      if (data.sessions.length === 0) {
        setUploadError(
          "No class sessions could be found in this timetable. Check the file format or try our AI prompt.",
        );
      } else {
        setSessions(data.sessions);

        // Detect semester based on timetable session dates if available
        const detectedSem = detectSemester(calendar, data.sessions);
        const defaultRange = getDefaultTripDateRange(detectedSem.current);
        setSelectedSemester(detectedSem.current.semester);
        setEarliest(defaultRange.startDate);
        setLatest(defaultRange.endDate);

        // Keep "Your Lab Batch" defaulted to "All Classes" on CSV upload unless the user explicitly picked Batch 1/2 right before uploading
        const finalLabBatch: "all" | "1" | "2" = preUploadBatchSelectedRef.current ? studentLabBatch : "all";
        setStudentLabBatch(finalLabBatch);
        setStudentSubgroup("all");
        preUploadBatchSelectedRef.current = false;

        const detectedSections = Array.from(
          new Set(data.sessions.map((s) => s.parent_section).filter(Boolean)),
        );
        let finalSection = studentSection;
        if (detectedSections.length > 0 && !studentSection) {
          finalSection = detectedSections[0]!;
          setStudentSection(finalSection);
        }

        // Automatically persist extracted timetable to IndexedDB (V3.0 Phase 1)
        try {
          setSaveStatus("saving");
          const saved = await saveExtractedTimetable({
            institutionId: "mit_manipal",
            sessions: data.sessions,
            labBatch: finalLabBatch !== "all" ? finalLabBatch : null,
            section: finalSection || null,
            subgroup: null,
          });
          setActiveTimetableId(saved.timetable.id);
          setActiveSemesterId(saved.timetable.semester_id);
          setCurrentRevision(saved.timetable.revision);
          setSaveStatus("saved");
        } catch (saveErr) {
          console.warn("Could not save timetable to IndexedDB:", saveErr);
          setSaveStatus("error");
        }

        setStep(2); // Move to review step
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "The timetable could not be processed.");
    } finally {
      setParsing(false);
    }
  }

  function onFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    handleFile(event.target.files?.[0]);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    handleFile(event.dataTransfer.files?.[0]);
  }

  async function handlePasteCsvFromClipboard() {
    setUploadError("");
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          setCsvText(text);
          return;
        }
      }
      setUploadError("Clipboard is empty or blocked. Press Ctrl+V / Cmd+V inside the box instead.");
    } catch {
      setUploadError("Browser blocked automatic clipboard read. Press Ctrl+V / Cmd+V inside the box instead.");
    }
  }

  function handleSubmitPastedCsv() {
    setUploadError("");
    const normalized = normalizePastedCsv(csvText);
    if (!normalized.ok) {
      setUploadError(normalized.error);
      return;
    }
    const csvFile = new File([normalized.csv], "pasted-timetable.csv", { type: "text/csv" });
    void handleFile(csvFile);
  }

  // Handle session updates with automatic IndexedDB persistence & revision tracking
  async function handleSessionsChange(updatedSessions: SessionDraft[]) {
    setSessions(updatedSessions);
    if (!activeTimetableId) {
      try {
        setSaveStatus("saving");
        const saved = await saveExtractedTimetable({
          institutionId: "mit_manipal",
          sessions: updatedSessions,
          labBatch: studentLabBatch !== "all" ? studentLabBatch : null,
          section: studentSection || null,
          subgroup: studentSubgroup !== "all" ? studentSubgroup : null,
        });
        setActiveTimetableId(saved.timetable.id);
        setActiveSemesterId(saved.timetable.semester_id);
        setCurrentRevision(saved.timetable.revision);
        setSaveStatus("saved");
      } catch {
        setSaveStatus("error");
      }
      return;
    }

    setSaveStatus("saving");
    try {
      const updated = await replaceSessions(activeTimetableId, updatedSessions, currentRevision);
      setCurrentRevision(updated.timetable.revision);
      setSaveStatus("saved");
    } catch (err) {
      console.error("Failed to persist session updates:", err);
      setSaveStatus("error");
    }
  }

  // Trip preferences submission & optimization
  async function handleFindDates() {
    if (!calendar) return;
    setPreferenceErrors([]);
    setOptimizeError("");

    const activeSemBounds = semesterInfo.available[selectedSemester];

    const prefs: TripPreferencesInput = {
      duration_days: duration,
      earliest_departure: earliest,
      latest_return: latest,
      excluded_dates: excluded,
      block_on_exams: blockOnExams,
      student_lab_batch: studentLabBatch !== "all" ? studentLabBatch : null,
      student_subgroup: studentSubgroup !== "all" ? studentSubgroup : null,
      student_section: studentSection || null,
    };

    const errors = validateTripPreferences(prefs);
    if (earliest < activeSemBounds.startDate || latest > activeSemBounds.endDate) {
      errors.push(
        `Travel dates must fall within ${activeSemBounds.shortLabel} dates (${formatIndianDate(
          activeSemBounds.startDate,
        )} to ${formatIndianDate(activeSemBounds.endDate)}).`,
      );
    }

    if (errors.length > 0) {
      setPreferenceErrors(errors);
      return;
    }

    setOptimizing(true);
    try {
      const optResult = await optimizeAnonymous(sessions, prefs);
      setResult(optResult);
      setSelectedRank(optResult.recommendations[0]?.rank ?? null);
      setStep(4); // Move to results step

      // Automatically persist preferences and optimization run to IndexedDB (V3.0 Phase 1)
      if (activeSemesterId && activeTimetableId) {
        try {
          await savePreferences({
            semester_id: activeSemesterId,
            institution_id: "mit_manipal",
            duration_days: duration,
            earliest_departure: earliest,
            latest_return: latest,
            excluded_dates: excluded,
            block_on_exams: blockOnExams,
            student_lab_batch: studentLabBatch !== "all" ? studentLabBatch : null,
            student_section: studentSection || null,
            student_subgroup: studentSubgroup !== "all" ? studentSubgroup : null,
          });
          await saveOptimizationRun({
            semester_id: activeSemesterId,
            timetable_id: activeTimetableId,
            institution_id: "mit_manipal",
            duration_days: duration,
            earliest_departure: earliest,
            latest_return: latest,
            windows_evaluated: optResult.windows_evaluated,
            windows_rejected: optResult.windows_rejected,
            recommendations: optResult.recommendations,
            selected_rank: optResult.recommendations[0]?.rank ?? null,
          });
        } catch (saveOptErr) {
          console.warn("Could not persist optimization run to IndexedDB:", saveOptErr);
        }
      }
    } catch (err) {
      setOptimizeError(err instanceof Error ? err.message : "Could not find travel windows.");
    } finally {
      setOptimizing(false);
    }
  }

  function addExcludedDate() {
    if (!excludedDraft || excluded.includes(excludedDraft)) return;
    setExcluded((curr) => [...curr, excludedDraft].sort());
    setExcludedDraft("");
  }

  function toggleCompare(rank: number) {
    setCompareRanks((curr) =>
      curr.includes(rank) ? curr.filter((r) => r !== rank) : [...curr, rank],
    );
  }

  return (
    <div id="planner" className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      {/* MIT Manipal Central Academic Calendar Card with Semester Toggle */}
      <section
        aria-labelledby="calendar-heading"
        className="rounded-3xl border border-forest/15 bg-white p-5 sm:p-7 shadow-xs dark:border-white/10 dark:bg-dark-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest text-lime shadow-xs">
              <GraduationCap size={18} />
            </span>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-forest dark:text-lime">
                Official Institution Calendar
              </span>
              <h2 id="calendar-heading" className="text-lg font-semibold text-ink dark:text-dark-ink">
                MIT Manipal Academic Calendar
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Save Status Badge (V3.0 Phase 1) */}
            {saveStatus === "saving" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-paper px-3 py-1 text-xs font-medium text-ink/70 dark:bg-dark-subtle dark:text-dark-muted">
                <LoaderCircle size={12} className="animate-spin text-forest dark:text-lime" /> Saving…
              </span>
            )}
            {saveStatus === "saved" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-forest/10 px-3 py-1 text-xs font-semibold text-forest dark:bg-lime/20 dark:text-lime">
                <Check size={12} strokeWidth={2.5} /> Saved on device
              </span>
            )}
            {saveStatus === "error" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-700 dark:bg-rose-500/20 dark:text-rose-200">
                <AlertCircle size={12} /> Local save error
              </span>
            )}

            {/* Manage Local Data Modal Trigger */}
            <button
              type="button"
              onClick={() => setIsDataModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 py-1 text-xs font-semibold text-ink transition hover:border-forest hover:text-forest dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink dark:hover:border-lime dark:hover:text-lime"
            >
              <Database size={13} /> Data &amp; Backup
            </button>

            {calendar && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef5de] px-3 py-1 text-xs font-semibold text-forest dark:bg-forest/50 dark:text-lime">
                <CheckCircle2 size={13} /> Active &amp; Verified (v{calendar.version_number})
              </span>
            )}
          </div>
        </div>

        {calendarLoading && (
          <div className="py-6 text-center text-sm text-ink/70 dark:text-dark-muted">
            <LoaderCircle size={18} className="mx-auto animate-spin text-forest dark:text-lime" />
            <p className="mt-2">Loading official MIT Manipal academic calendar…</p>
          </div>
        )}

        {calendarError && (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle size={17} /> Planning is currently unavailable
              </div>
              <button
                type="button"
                onClick={loadCalendar}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 dark:border-amber-500/50 dark:bg-dark-surface dark:text-amber-200"
              >
                <RefreshCw size={13} /> Retry
              </button>
            </div>
            <p className="mt-1 leading-6">{calendarError}</p>
          </div>
        )}

        {calendar && (
          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm mb-3">
              <p className="font-semibold text-ink dark:text-dark-ink">
                {calendar.name}
              </p>
              <p className="text-xs font-medium text-ink/70 dark:text-dark-muted">
                Term dates: <strong className="text-forest dark:text-lime">{formatIndianDate(calendar.start_date)}</strong> to <strong className="text-forest dark:text-lime">{formatIndianDate(calendar.end_date)}</strong>
              </p>
            </div>

            {/* Semester Switcher (Phase 5) */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink/8 bg-paper p-3.5 dark:border-white/10 dark:bg-dark-subtle">
              <div>
                <span className="text-xs font-bold text-ink dark:text-dark-ink">
                  Select Semester Period:
                </span>
                <p className="text-[11px] text-ink/70 dark:text-dark-muted">
                  Full Year: {formatIndianDate(calendar.start_date)} to {formatIndianDate(calendar.end_date)}
                </p>
              </div>

              <div
                role="radiogroup"
                aria-label="Semester Selection"
                className="inline-flex rounded-xl border border-ink/10 bg-white p-1 shadow-2xs dark:border-white/10 dark:bg-dark-surface"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedSemester === "odd"}
                  onClick={() => handleSemesterToggle("odd")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    selectedSemester === "odd"
                      ? "bg-forest text-lime shadow-2xs"
                      : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
                  }`}
                >
                  {semesterInfo.available.odd.shortLabel}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedSemester === "even"}
                  onClick={() => handleSemesterToggle("even")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    selectedSemester === "even"
                      ? "bg-forest text-lime shadow-2xs"
                      : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
                  }`}
                >
                  {semesterInfo.available.even.shortLabel}
                </button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="font-semibold text-ink dark:text-dark-ink">
                Active: {semesterInfo.available[selectedSemester].label}
              </p>
              <p className="font-medium text-ink/70 dark:text-dark-muted">
                Semester dates:{" "}
                <strong className="text-forest dark:text-lime">
                  {formatIndianDate(semesterInfo.available[selectedSemester].startDate)}
                </strong>{" "}
                to{" "}
                <strong className="text-forest dark:text-lime">
                  {formatIndianDate(semesterInfo.available[selectedSemester].endDate)}
                </strong>
              </p>
            </div>

            {/* Notable Events */}
            {calendar.events.length > 0 && (
              <div className="mt-3.5 flex flex-wrap gap-2">
                {calendar.events.slice(0, 5).map((ev) => (
                  <span
                    key={ev.id}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                      ev.event_type === "examination"
                        ? "bg-[#fff0ed] text-[#9b2c2c] font-medium dark:bg-rose-500/20 dark:text-rose-200"
                        : "bg-paper text-ink/80 dark:bg-dark-subtle dark:text-dark-muted"
                    }`}
                  >
                    <span>{ev.title}:</span>
                    <span className="font-semibold">{formatIndianDate(ev.start_date)}</span>
                  </span>
                ))}
                {calendar.events.length > 5 && (
                  <span className="inline-flex items-center rounded-lg bg-paper px-2 py-1 text-xs text-ink/70 dark:bg-dark-subtle dark:text-dark-muted">
                    +{calendar.events.length - 5} more dates
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main Interactive Flow */}
      {calendar && (
        <div className="mt-8 space-y-8">
          {/* STEP 1: Upload Timetable CSV */}
          <section
            aria-labelledby="step-upload-heading"
            className={`rounded-3xl border transition bg-white p-5 sm:p-7 shadow-xs dark:bg-dark-surface ${
              step === 1 ? "border-forest dark:border-forest/50" : "border-ink/10 opacity-95 dark:border-white/10"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-forest text-xs font-bold text-white dark:bg-lime dark:text-forest">
                  1
                </span>
                <div>
                  <h3 id="step-upload-heading" className="text-lg font-semibold text-ink dark:text-dark-ink">
                    Upload your timetable CSV
                  </h3>
                  <p className="text-xs text-ink/70 dark:text-dark-muted">
                    Upload your class schedule in CSV format. No signup or personal data storage is required.
                  </p>
                </div>
              </div>
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs font-semibold text-forest hover:underline dark:text-lime"
                >
                  Change timetable
                </button>
              )}
            </div>

            {step === 1 && (
              <div className="mt-6 space-y-5">
                {/* Resume Saved Schedule Banner (V3.0 Phase 1) */}
                {sessions.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-forest/20 bg-forest/5 p-4 text-xs dark:border-lime/20 dark:bg-lime/5">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 size={18} className="text-forest dark:text-lime" />
                      <div>
                        <strong className="text-forest dark:text-lime">Saved Schedule Available</strong>
                        <p className="mt-0.5 text-ink/75 dark:text-dark-muted">
                          You have {sessions.length} class sessions saved on this device for MIT Manipal.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(result ? 4 : 2)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-forest px-4 py-2 font-semibold text-white shadow-xs transition hover:bg-[#1b3b2e] dark:bg-lime dark:text-forest dark:hover:bg-[#d4eca4]"
                    >
                      {result ? "View Saved Results" : "Open Weekly Grid"} <ArrowRight size={13} />
                    </button>
                  </div>
                )}

                {/* Optional Lab Batch Selector Before Upload */}
                <div
                  aria-label="Pre-upload lab batch selection"
                  className="rounded-2xl border border-ink/10 bg-paper/60 p-4 sm:p-5 dark:border-white/10 dark:bg-dark-subtle/50"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-forest dark:text-lime">
                          <Users size={14} /> Lab Batch
                        </span>
                        <span className="rounded-full bg-forest/10 px-2 py-0.5 text-[10px] font-semibold text-forest dark:bg-lime/20 dark:text-lime">
                          Optional
                        </span>
                      </div>
                      <h4 className="mt-1 text-sm font-bold text-ink dark:text-dark-ink">
                        Which lab batch are you in?
                      </h4>
                      <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
                        Know your lab batch? This helps us calculate missed classes more accurately. You can skip this and confirm later.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          preUploadBatchSelectedRef.current = true;
                          setStudentLabBatch("1");
                          setStudentSubgroup("all");
                        }}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                          studentLabBatch === "1"
                            ? "bg-forest text-lime shadow-2xs"
                            : "border border-ink/15 bg-white text-ink hover:border-forest dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
                        }`}
                      >
                        Batch 1
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          preUploadBatchSelectedRef.current = true;
                          setStudentLabBatch("2");
                          setStudentSubgroup("all");
                        }}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                          studentLabBatch === "2"
                            ? "bg-forest text-lime shadow-2xs"
                            : "border border-ink/15 bg-white text-ink hover:border-forest dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
                        }`}
                      >
                        Batch 2
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          preUploadBatchSelectedRef.current = false;
                          setStudentLabBatch("all");
                          setStudentSubgroup("all");
                        }}
                        className={`rounded-xl px-3.5 py-1.5 text-xs transition ${
                          studentLabBatch === "all"
                            ? "border-2 border-forest bg-forest/5 font-semibold text-forest dark:border-lime dark:text-lime"
                            : "border border-ink/10 text-ink/60 hover:text-ink dark:border-white/10 dark:text-dark-muted"
                        }`}
                      >
                        Not sure / Skip
                      </button>
                    </div>
                  </div>
                </div>

                {/* AI Timetable helper integration */}
                <AiTimetableHelper />

                {/* Input Mode Toggle: Paste CSV Text (default) vs Upload File */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="tablist"
                    aria-label="Timetable input method"
                    className="inline-flex rounded-xl border border-ink/10 bg-paper p-1 dark:border-white/10 dark:bg-dark-subtle"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={uploadMode === "text"}
                      onClick={() => {
                        setUploadMode("text");
                        setUploadError("");
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                        uploadMode === "text"
                          ? "bg-forest text-lime shadow-2xs"
                          : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
                      }`}
                    >
                      <ClipboardPaste size={14} /> Paste CSV Text
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={uploadMode === "file"}
                      onClick={() => {
                        setUploadMode("file");
                        setUploadError("");
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                        uploadMode === "file"
                          ? "bg-forest text-lime shadow-2xs"
                          : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
                      }`}
                    >
                      <UploadCloud size={14} /> Upload File
                    </button>
                  </div>

                  {uploadMode === "text" && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handlePasteCsvFromClipboard}
                        className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-paper px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-forest hover:text-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime dark:hover:text-lime"
                      >
                        <ClipboardPaste size={13} /> Paste from clipboard
                      </button>
                      {csvText.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setCsvText("");
                            setUploadError("");
                          }}
                          className="text-xs font-semibold text-rose-700 hover:underline dark:text-rose-400"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.pdf"
                  className="hidden"
                  onChange={onFileInputChange}
                />

                {uploadMode === "file" ? (
                  /* Dropzone */
                  <div
                    onDrop={onDrop}
                    onDragOver={(e) => e.preventDefault()}
                    onClick={() => fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click();
                    }}
                    className="flex min-h-48 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ink/15 bg-paper/60 px-5 text-center transition hover:border-forest/50 hover:bg-paper dark:border-white/15 dark:bg-dark-subtle/50 dark:hover:border-lime/50 dark:hover:bg-dark-subtle"
                  >
                    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-forest shadow-xs dark:bg-dark-surface dark:text-lime">
                      {parsing ? <LoaderCircle size={22} className="animate-spin" /> : <UploadCloud size={22} />}
                    </span>
                    <p className="mt-3 font-semibold text-ink dark:text-dark-ink">
                      {parsing ? (
                        "Running multi-pass extraction…"
                      ) : (
                        <>
                          Drop your timetable CSV here, or <span className="text-forest dark:text-lime">browse</span>
                        </>
                      )}
                    </p>
                    <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                      CSV format · up to 10 MB · processed completely statelessly
                    </p>
                  </div>
                ) : (
                  /* Paste CSV Text Area */
                  <div className="rounded-2xl border border-ink/10 bg-paper/60 p-4 dark:border-white/10 dark:bg-dark-subtle/50">
                    <label htmlFor="planner-csv-text-input" className="sr-only">
                      Paste CSV timetable text
                    </label>
                    <textarea
                      id="planner-csv-text-input"
                      rows={8}
                      value={csvText}
                      onChange={(e) => {
                        setCsvText(e.target.value);
                        setUploadError("");
                      }}
                      placeholder={`${TIMETABLE_CSV_HEADER_ROW}\nComputer Systems,CS201,Monday,09:00,10:00,Lecture,AB5 204,Dr. Ada Lovelace,Section H,both,\nOperating Systems Lab,CSL202,Tuesday,14:00,16:30,Practical,Lab 3,Prof. Alan Turing,Section H,1,H1`}
                      className="w-full rounded-xl border border-ink/15 bg-white p-3 font-mono text-xs leading-5 text-ink placeholder:text-ink/40 focus:border-forest focus:outline-none dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink dark:placeholder:text-dark-muted/50 dark:focus:border-lime"
                    />
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-ink/70 dark:text-dark-muted">
                        Code fences (```csv) from ChatGPT, Gemini, or Claude are handled automatically.
                      </span>
                      <button
                        type="button"
                        disabled={!csvText.trim() || parsing}
                        onClick={handleSubmitPastedCsv}
                        className="inline-flex items-center gap-1.5 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1b3b2e] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-lime dark:text-forest dark:hover:bg-[#d4eca4]"
                      >
                        {parsing ? (
                          <>
                            <LoaderCircle size={14} className="animate-spin" /> Extracting…
                          </>
                        ) : (
                          <>
                            Extract timetable <ArrowRight size={14} />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {uploadError && (
                  <p
                    role="alert"
                    className="rounded-xl bg-[#fff1ef] px-4 py-3 text-xs font-medium text-[#9e423a] dark:bg-rose-500/20 dark:text-rose-200"
                  >
                    {uploadError}
                  </p>
                )}
              </div>
            )}

            {step > 1 && file && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-forest/20 bg-forest/5 p-3.5 text-xs dark:border-lime/25 dark:bg-lime/10">
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet size={16} className="text-forest dark:text-lime" />
                  <span className="font-semibold text-ink dark:text-dark-ink">{file.name}</span>
                  <span className="text-ink/75 dark:text-dark-muted">
                    ({sessions.length} sessions parsed &amp; saved on device)
                  </span>
                </div>
                <Link
                  href="/planning"
                  className="inline-flex items-center gap-1.5 rounded-full bg-forest px-4 py-1.5 font-semibold text-white shadow-2xs transition hover:bg-[#1b3b2e] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#d4eca4]"
                >
                  <Sparkles size={13} /> Open Planning Tab <ArrowRight size={13} />
                </Link>
              </div>
            )}
          </section>

          {/* STEP 2: Interactive Timetable Preview & Verification (Phases 1, 2, 3) */}
          {step >= 2 && (
            <section
              aria-labelledby="step-review-heading"
              className={`rounded-3xl border transition bg-white p-5 sm:p-7 shadow-xs dark:bg-dark-surface ${
                step === 2 ? "border-forest dark:border-forest/50" : "border-ink/10 opacity-95 dark:border-white/10"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
                <div className="flex items-center gap-3">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-forest text-xs font-bold text-white dark:bg-lime dark:text-forest">
                    2
                  </span>
                  <div>
                    <h3 id="step-review-heading" className="text-lg font-semibold text-ink dark:text-dark-ink">
                      Review &amp; confirm your classes
                    </h3>
                    <p className="text-xs text-ink/70 dark:text-dark-muted">
                      Verify your extracted sessions below, or jump straight to the full Planning tab for calendar views and Flight Discovery.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <Link
                    href="/planning"
                    className="inline-flex items-center gap-1.5 rounded-full border border-forest/30 bg-forest/5 px-3.5 py-1.5 text-xs font-semibold text-forest transition hover:bg-forest hover:text-white dark:border-lime/35 dark:bg-lime/10 dark:text-lime dark:hover:bg-lime dark:hover:text-dark-bg"
                  >
                    <Sparkles size={13} /> Go to Planning Tab <ArrowRight size={13} />
                  </Link>
                  {step > 2 && (
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="text-xs font-semibold text-forest hover:underline dark:text-lime"
                    >
                      Edit sessions
                    </button>
                  )}
                </div>
              </div>

              {step === 2 && (
                <TimetablePreview
                  sessions={sessions}
                  onSessionsChange={handleSessionsChange}
                  onConfirm={() => setStep(3)}
                  studentLabBatch={studentLabBatch}
                  onLabBatchChange={(batch) => {
                    setStudentLabBatch(batch);
                    if (activeSemesterId) {
                      savePreferences({
                        semester_id: activeSemesterId,
                        institution_id: "mit_manipal",
                        duration_days: duration,
                        earliest_departure: earliest,
                        latest_return: latest,
                        excluded_dates: excluded,
                        block_on_exams: blockOnExams,
                        student_lab_batch: batch !== "all" ? batch : null,
                        student_section: studentSection || null,
                        student_subgroup: studentSubgroup !== "all" ? studentSubgroup : null,
                      }).catch(() => {});
                    }
                  }}
                  studentSubgroup={studentSubgroup}
                  onSubgroupChange={(subgroup) => {
                    setStudentSubgroup(subgroup);
                    if (activeSemesterId) {
                      savePreferences({
                        semester_id: activeSemesterId,
                        institution_id: "mit_manipal",
                        duration_days: duration,
                        earliest_departure: earliest,
                        latest_return: latest,
                        excluded_dates: excluded,
                        block_on_exams: blockOnExams,
                        student_lab_batch: studentLabBatch !== "all" ? studentLabBatch : null,
                        student_section: studentSection || null,
                        student_subgroup: subgroup !== "all" ? subgroup : null,
                      }).catch(() => {});
                    }
                  }}
                  studentSection={studentSection}
                  onSectionChange={(section) => {
                    setStudentSection(section);
                    if (activeSemesterId) {
                      savePreferences({
                        semester_id: activeSemesterId,
                        institution_id: "mit_manipal",
                        duration_days: duration,
                        earliest_departure: earliest,
                        latest_return: latest,
                        excluded_dates: excluded,
                        block_on_exams: blockOnExams,
                        student_lab_batch: studentLabBatch !== "all" ? studentLabBatch : null,
                        student_section: section || null,
                        student_subgroup: studentSubgroup !== "all" ? studentSubgroup : null,
                      }).catch(() => {});
                    }
                  }}
                />
              )}
            </section>
          )}

          {/* STEP 3: Set Trip Preferences */}
          {step >= 3 && (
            <section
              aria-labelledby="step-pref-heading"
              className={`rounded-3xl border transition bg-white p-5 sm:p-7 shadow-xs dark:bg-dark-surface ${
                step === 3 ? "border-forest dark:border-forest/50" : "border-ink/10 opacity-95 dark:border-white/10"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-forest text-xs font-bold text-white dark:bg-lime dark:text-forest">
                    3
                  </span>
                  <div>
                    <h3 id="step-pref-heading" className="text-lg font-semibold text-ink dark:text-dark-ink">
                      Set your trip preferences
                    </h3>
                    <p className="text-xs text-ink/70 dark:text-dark-muted">
                      Choose how long you want to visit home and your preferred travel window.
                    </p>
                  </div>
                </div>

                {step > 3 && (
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-xs font-semibold text-forest hover:underline dark:text-lime"
                  >
                    Adjust preferences
                  </button>
                )}
              </div>

              {step === 3 && (
                <div className="mt-6 space-y-5">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className="text-xs font-semibold text-ink dark:text-dark-ink">
                      Trip Duration
                      <select
                        value={duration}
                        onChange={(e) => setDuration(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs font-semibold text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                      >
                        {Array.from({ length: 20 }, (_, idx) => idx + 2).map((days) => (
                          <option key={days} value={days}>
                            {days} days
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs font-semibold text-ink dark:text-dark-ink">
                      Earliest Departure
                      <input
                        type="date"
                        min={semesterInfo.available[selectedSemester].startDate}
                        max={semesterInfo.available[selectedSemester].endDate}
                        value={earliest}
                        onChange={(e) => setEarliest(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-ink/15 p-2 text-xs font-semibold text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                      />
                    </label>

                    <label className="text-xs font-semibold text-ink dark:text-dark-ink">
                      Latest Return
                      <input
                        type="date"
                        min={semesterInfo.available[selectedSemester].startDate}
                        max={semesterInfo.available[selectedSemester].endDate}
                        value={latest}
                        onChange={(e) => setLatest(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-ink/15 p-2 text-xs font-semibold text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                      />
                    </label>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-paper/80 p-3.5 dark:bg-dark-subtle/80">
                      <input
                        type="checkbox"
                        checked={blockOnExams}
                        onChange={(e) => setBlockOnExams(e.target.checked)}
                        className="mt-0.5 accent-forest dark:accent-lime"
                      />
                      <span className="text-xs">
                        <strong className="block font-semibold text-ink dark:text-dark-ink">
                          Avoid examinations (15x weight)
                        </strong>
                        <span className="text-ink/70 dark:text-dark-muted">
                          Windows overlapping MIT Manipal Mid-Term or End-Term exams will be excluded.
                        </span>
                      </span>
                    </label>

                    <div>
                      <span className="text-xs font-semibold text-ink dark:text-dark-ink">
                        Excluded travel dates (optional)
                      </span>
                      <div className="mt-1.5 flex gap-2">
                        <input
                          type="date"
                          min={semesterInfo.available[selectedSemester].startDate}
                          max={semesterInfo.available[selectedSemester].endDate}
                          value={excludedDraft}
                          onChange={(e) => setExcludedDraft(e.target.value)}
                          aria-label="Add excluded travel date"
                          className="min-w-0 flex-1 rounded-xl border border-ink/15 p-2 text-xs dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        />
                        <button
                          type="button"
                          onClick={addExcludedDate}
                          disabled={!excludedDraft}
                          className="inline-flex items-center gap-1 rounded-xl border border-ink/15 px-3 text-xs font-semibold disabled:opacity-40 dark:border-white/15 dark:text-dark-ink"
                        >
                          <Plus size={13} /> Add
                        </button>
                      </div>
                      {excluded.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {excluded.map((d) => (
                            <span
                              key={d}
                              className="inline-flex items-center gap-1 rounded-full bg-paper px-2.5 py-1 text-[11px] text-ink dark:bg-dark-subtle dark:text-dark-ink"
                            >
                              {formatIndianDate(d)}
                              <button
                                type="button"
                                onClick={() => setExcluded((curr) => curr.filter((x) => x !== d))}
                                aria-label={`Remove ${d}`}
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Lab Batch / Subgroup indicator in step 3 */}
                  {(studentLabBatch !== "all" || studentSubgroup !== "all") && (
                    <div className="rounded-xl border border-ink/10 bg-paper p-3 text-xs dark:border-white/10 dark:bg-dark-subtle">
                      <span className="font-semibold text-forest dark:text-lime">
                        Optimization Filter:
                      </span>{" "}
                      Evaluating your schedule specifically for{" "}
                      <strong>
                        {studentLabBatch !== "all" ? `Batch ${studentLabBatch}` : `Subgroup ${studentSubgroup}`}
                      </strong>{" "}
                      {studentSection ? `in ${studentSection} ` : ""}(other practical batches are ignored).
                    </div>
                  )}

                  {preferenceErrors.length > 0 && (
                    <div
                      role="alert"
                      className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
                    >
                      <strong>Check these trip details:</strong>
                      <ul className="mt-1 list-inside list-disc space-y-0.5">
                        {preferenceErrors.map((err) => (
                          <li key={err}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {optimizeError && (
                    <p
                      role="alert"
                      className="rounded-xl bg-[#fff1ef] px-4 py-3 text-xs font-medium text-[#9e423a] dark:bg-rose-500/20 dark:text-rose-200"
                    >
                      {optimizeError}
                    </p>
                  )}

                  <div className="flex flex-col gap-3 border-t border-ink/8 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
                    <p className="text-xs text-ink/70 dark:text-dark-muted">
                      Ranked deterministically from MIT Manipal academic calendar. No account required.
                    </p>
                    <button
                      type="button"
                      disabled={optimizing}
                      onClick={handleFindDates}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3b2e] disabled:opacity-50"
                    >
                      {optimizing ? (
                        <>
                          <LoaderCircle size={16} className="animate-spin" /> Evaluating windows…
                        </>
                      ) : (
                        <>
                          <Sparkles size={16} /> Find my best dates
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* STEP 4: Top 5 Results Display with Dual Metrics and Indian Date Formatting */}
          {step === 4 && result && (
            <section
              aria-labelledby="results-heading"
              className="rounded-3xl border border-forest bg-white p-5 sm:p-7 shadow-xs dark:border-forest/50 dark:bg-dark-surface"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-4 dark:border-white/10">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-forest dark:text-lime">
                      {result.calendar_name}
                    </span>
                    {studentLabBatch !== "all" && (
                      <span className="rounded-full bg-forest/10 px-2 py-0.5 text-[10px] font-bold text-forest dark:bg-forest/30 dark:text-lime">
                        Batch {studentLabBatch}
                      </span>
                    )}
                    {studentLabBatch === "all" && studentSubgroup !== "all" && (
                      <span className="rounded-full bg-forest/10 px-2 py-0.5 text-[10px] font-bold text-forest dark:bg-forest/30 dark:text-lime">
                        Subgroup {studentSubgroup}
                      </span>
                    )}
                  </div>
                  <h3 id="results-heading" className="text-2xl font-bold tracking-tight text-ink dark:text-dark-ink">
                    Top 5 Travel Windows
                  </h3>
                  <p className="text-xs text-ink/70 dark:text-dark-muted">
                    Evaluated {result.windows_evaluated} windows ({result.windows_rejected} excluded due to exam or date constraints).
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 px-4 py-2 text-xs font-semibold text-ink hover:border-forest dark:border-white/15 dark:text-dark-ink dark:hover:border-lime"
                  >
                    <RefreshCw size={12} /> Search another trip
                  </button>
                </div>
              </div>

              {/* Weighting Legend Banner */}
              <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-ink/8 bg-paper p-3 text-xs dark:border-white/10 dark:bg-dark-subtle">
                <span className="font-semibold text-ink dark:text-dark-ink">Weighting Matrix:</span>
                <span className="inline-flex items-center gap-1 text-ink/80 dark:text-dark-muted">
                  <span className="h-2 w-2 rounded-full bg-forest dark:bg-lime" /> Lecture: 1.0 pt
                </span>
                <span className="inline-flex items-center gap-1 text-ink/80 dark:text-dark-muted">
                  <span className="h-2 w-2 rounded-full bg-amber-500" /> Practical/Lab: 4.0 pts
                </span>
                <span className="inline-flex items-center gap-1 text-ink/80 dark:text-dark-muted">
                  <span className="h-2 w-2 rounded-full bg-rose-500" /> Exam/Quiz: 15.0 pts
                </span>
              </div>

              {result.recommendations.length === 0 ? (
                <div
                  role="status"
                  className="mt-6 rounded-2xl bg-amber-50 p-6 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
                >
                  <h4 className="font-semibold">No eligible travel windows found</h4>
                  <p className="mt-1">
                    All windows in the selected range overlap exam periods or excluded dates. Try turning off exam restrictions or extending your travel range.
                  </p>
                </div>
              ) : (
                <div className="mt-6 space-y-4">
                  {result.recommendations.map((rec) => {
                    const isSelected = selectedRank === rec.rank;
                    const isCompared = compareRanks.includes(rec.rank);
                    const totalLectures = rec.missed_lectures + rec.missed_tutorials;
                    const totalLabs = rec.missed_practicals;
                    const totalExams = rec.missed_assessments;
                    const subjectCounts = summarizeMissedBySubject(rec.missed_sessions);

                    return (
                      <article
                        key={rec.rank}
                        className={`rounded-2xl border p-4 sm:p-5 transition ${
                          isSelected
                            ? "border-forest/60 bg-[#f7f9f5] shadow-xs dark:border-forest/60 dark:bg-dark-subtle/70"
                            : "border-ink/10 bg-white dark:border-white/10 dark:bg-dark-surface"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <span className="inline-flex items-center rounded-full bg-forest px-2.5 py-0.5 text-xs font-bold text-white dark:bg-lime dark:text-forest">
                              Option {rec.rank}
                            </span>
                            <h4 className="mt-1.5 text-lg font-bold text-ink dark:text-dark-ink">
                              {formatIndianDate(rec.departure_date)} → {formatIndianDate(rec.return_date)}
                            </h4>
                            <p className="text-xs text-ink/70 dark:text-dark-muted">
                              {rec.duration_days} calendar days ({formatIndianDateRange(rec.departure_date, rec.return_date)})
                            </p>
                          </div>

                          <div className="text-right">
                            <span className="text-2xl font-bold text-forest dark:text-lime">
                              {rec.weighted_penalty}
                            </span>
                            <p className="text-[11px] font-medium text-ink/80 dark:text-dark-muted">
                              impact penalty score
                            </p>
                          </div>
                        </div>

                        {/* Dual Display: Actual Missed Counts */}
                        <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                          <div className="rounded-xl border border-ink/8 bg-white p-2.5 shadow-2xs dark:border-white/10 dark:bg-dark-surface">
                            <span className="block text-[10px] font-semibold uppercase text-ink/70 dark:text-dark-muted">
                              Classes missed
                            </span>
                            <strong className="text-sm text-ink dark:text-dark-ink">
                              {totalLectures}
                            </strong>
                          </div>

                          <div className="rounded-xl border border-amber-300/30 bg-amber-50/50 p-2.5 shadow-2xs dark:border-amber-500/20 dark:bg-amber-500/10">
                            <span className="block text-[10px] font-semibold uppercase text-amber-800 dark:text-amber-300">
                              Labs missed (4x)
                            </span>
                            <strong className="text-sm text-amber-950 dark:text-amber-200">
                              {totalLabs}
                            </strong>
                          </div>

                          <div className="rounded-xl border border-rose-300/30 bg-rose-50/50 p-2.5 shadow-2xs dark:border-rose-500/20 dark:bg-rose-500/10">
                            <span className="block text-[10px] font-semibold uppercase text-rose-800 dark:text-rose-300">
                              Exams missed (15x)
                            </span>
                            <strong className="text-sm text-rose-950 dark:text-rose-200">
                              {totalExams}
                            </strong>
                          </div>

                          <div className="rounded-xl border border-ink/8 bg-white p-2.5 shadow-2xs dark:border-white/10 dark:bg-dark-surface">
                            <span className="block text-[10px] font-semibold uppercase text-ink/70 dark:text-dark-muted">
                              Total sessions
                            </span>
                            <strong className="text-sm text-ink dark:text-dark-ink">
                              {rec.missed_sessions.length}
                            </strong>
                          </div>
                        </div>

                        {/* Per-subject missed class counts */}
                        <div className="mt-3 rounded-xl border border-ink/8 bg-paper/60 p-3 dark:border-white/8 dark:bg-dark-subtle/50">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-ink/65 dark:text-dark-muted">
                              Classes Missed per Subject
                            </span>
                            {subjectCounts.length > 0 && (
                              <span className="text-[10px] font-semibold text-ink/60 dark:text-dark-muted">
                                {subjectCounts.length}{" "}
                                {subjectCounts.length === 1 ? "subject" : "subjects"}
                              </span>
                            )}
                          </div>
                          {subjectCounts.length === 0 ? (
                            <p className="mt-1 text-xs font-medium text-forest dark:text-lime">
                              Zero classes missed in this window.
                            </p>
                          ) : (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {subjectCounts.map((item) => {
                                const breakdown = formatSubjectMissBreakdown(item);
                                const pillTone =
                                  item.assessments > 0
                                    ? "border-rose-500/30 bg-rose-500/10 text-rose-900 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-200"
                                    : item.practicals > 0
                                    ? "border-amber-500/30 bg-amber-500/10 text-amber-950 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200"
                                    : "border-ink/10 bg-white text-ink dark:border-white/10 dark:bg-dark-surface dark:text-dark-ink";
                                const countTone =
                                  item.assessments > 0
                                    ? "bg-rose-500/20 text-rose-950 dark:bg-rose-400/25 dark:text-rose-100"
                                    : item.practicals > 0
                                    ? "bg-amber-500/20 text-amber-950 dark:bg-amber-400/25 dark:text-amber-100"
                                    : "bg-forest/12 text-forest dark:bg-lime/20 dark:text-lime";
                                return (
                                  <span
                                    key={item.subject}
                                    title={`${item.subject}${item.subjectCode ? ` (${item.subjectCode})` : ""}: ${breakdown} · penalty ${item.weightedPenalty}`}
                                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-medium ${pillTone}`}
                                  >
                                    <span>{item.subject}</span>
                                    <span
                                      className={`rounded px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${countTone}`}
                                    >
                                      {item.total}
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Mathematical Explanation */}
                        <div className="mt-3 rounded-lg border border-ink/8 bg-paper/60 px-3 py-2 text-xs text-ink/80 dark:border-white/8 dark:bg-dark-subtle/50 dark:text-dark-muted">
                          <p className="leading-5">
                            <strong>Breakdown:</strong> {rec.explanation}
                          </p>
                        </div>

                        {/* Actions */}
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-ink/8 pt-3 text-xs dark:border-white/10">
                          <label className="flex cursor-pointer items-center gap-1.5 text-ink/70 dark:text-dark-muted">
                            <input
                              type="checkbox"
                              checked={isCompared}
                              onChange={() => toggleCompare(rec.rank)}
                              className="accent-forest dark:accent-lime"
                            />
                            Compare
                          </label>

                          <button
                            type="button"
                            onClick={() => setSelectedRank(isSelected ? null : rec.rank)}
                            className="inline-flex items-center gap-1 font-semibold text-forest hover:underline dark:text-lime"
                          >
                            {isSelected ? (
                              <>
                                Hide details <ChevronUp size={13} />
                              </>
                            ) : (
                              <>
                                View missed classes ({rec.missed_sessions.length}) <ChevronDown size={13} />
                              </>
                            )}
                          </button>
                        </div>

                        {/* Detailed Sessions Drawer with Google Calendar-style Weekly View */}
                        {isSelected && (
                          <div className="mt-3.5 rounded-xl border border-ink/10 bg-paper/50 p-3.5 text-xs dark:border-white/10 dark:bg-dark-surface">
                            <MissedSessionsCalendar
                              departureDate={rec.departure_date}
                              returnDate={rec.return_date}
                              missedSessions={rec.missed_sessions}
                              title="Missed Classes & Labs"
                            />
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Side-by-side comparison table */}
              {compareRanks.length >= 2 && (
                <div className="mt-7 overflow-x-auto rounded-2xl border border-ink/10 bg-white p-4 dark:border-white/10 dark:bg-dark-surface">
                  <h4 className="mb-3 text-sm font-semibold text-ink dark:text-dark-ink">
                    Compare Selected Windows
                  </h4>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-ink/10 bg-paper text-ink/70 dark:border-white/10 dark:bg-dark-subtle dark:text-dark-muted">
                      <tr>
                        <th className="p-2.5 font-semibold">Window</th>
                        <th className="p-2.5 font-semibold">Days</th>
                        <th className="p-2.5 font-semibold">Classes (1x)</th>
                        <th className="p-2.5 font-semibold">Labs (4x)</th>
                        <th className="p-2.5 font-semibold">Exams (15x)</th>
                        <th className="p-2.5 font-semibold">Total Penalty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/8 dark:divide-white/8">
                      {result.recommendations
                        .filter((r) => compareRanks.includes(r.rank))
                        .map((r) => (
                          <tr key={r.rank}>
                            <td className="p-2.5 font-semibold text-ink dark:text-dark-ink">
                              Option {r.rank}: {formatIndianDate(r.departure_date)} →{" "}
                              {formatIndianDate(r.return_date)}
                            </td>
                            <td className="p-2.5">{r.duration_days}</td>
                            <td className="p-2.5">{r.missed_lectures + r.missed_tutorials}</td>
                            <td className="p-2.5 font-medium text-amber-700 dark:text-amber-400">
                              {r.missed_practicals}
                            </td>
                            <td className="p-2.5 font-medium text-rose-700 dark:text-rose-400">
                              {r.missed_assessments}
                            </td>
                            <td className="p-2.5 font-bold text-forest dark:text-lime">
                              {r.weighted_penalty}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}

            </section>
          )}
        </div>
      )}

      {/* Local-First Data Management Modal (V3.0 Phase 1) */}
      <DataManagementModal
        isOpen={isDataModalOpen}
        onClose={() => setIsDataModalOpen(false)}
        onDataChanged={async () => {
          await loadSavedDataFromDb();
          const active = await getActiveTimetable();
          if (!active || !active.sessions.length) {
            setSessions([]);
            setActiveTimetableId(null);
            setActiveSemesterId(null);
            setStep(1);
            setResult(null);
            setSaveStatus("idle");
          }
        }}
      />
    </div>
  );
}
