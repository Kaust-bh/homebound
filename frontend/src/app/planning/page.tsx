"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Calendar,
  CalendarCheck2,
  CalendarDays,
  Check,
  CircleAlert,
  Clock3,
  FileUp,
  Home,
  Info,
  LoaderCircle,
  Minus,
  Plus,
  Sliders,
  Sparkles,
  X,
} from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { FlightDiscovery } from "@/components/FlightDiscovery";
import { MissedSessionsCalendar } from "@/components/MissedSessionsCalendar";
import {
  AnonymousOptimizationResult,
  AnonymousRecommendation,
  CentralCalendar,
  ConstrainedTripResult,
  fetchCurrentCalendar,
  MissedSession,
  optimizeAnonymous,
  planConstrainedTrip,
} from "@/lib/anonymous";
import {
  ConstrainedTripInput,
  countInclusiveDays,
  detectSemester,
  enumerateDates,
  formatIndianDate,
  formatIndianDateRange,
  formatSubjectMissBreakdown,
  getDefaultTripDateRange,
  summarizeMissedBySubject,
  TripPreferencesInput,
  validateConstrainedTrip,
  validateTripPreferences,
} from "@/lib/planning";
import {
  getActiveInstitution,
  getActiveSemester,
  getActiveTimetable,
  getPreferences,
  InstitutionRecord,
  listOptimizationHistory,
  OptimizationHistoryRecord,
  saveOptimizationRun,
  savePreferences,
  SemesterRecord,
  SessionRecord,
  TimetableRecord,
} from "@/lib/db";

export default function PlanningPage() {
  const [activeInstitution, setActiveInstitution] = useState<InstitutionRecord | null>(null);
  const [activeSemester, setActiveSemesterState] = useState<SemesterRecord | null>(null);
  const [activeTimetable, setActiveTimetableState] = useState<TimetableRecord | null>(null);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [calendar, setCalendar] = useState<CentralCalendar | null>(null);
  const [loading, setLoading] = useState(true);

  // Planning mode: automatic best windows vs "Plan Around My Dates"
  const [planningMode, setPlanningMode] = useState<"auto" | "constrained">("auto");

  // Preference state (default to current detected semester; Even Semester defaults Latest Return to 2027-05-01)
  const initialDetectedSemester = useMemo(() => detectSemester().current, []);
  const initialDefaultRange = useMemo(
    () => getDefaultTripDateRange(initialDetectedSemester),
    [initialDetectedSemester],
  );
  const [duration, setDuration] = useState(4);
  const [earliest, setEarliest] = useState(initialDefaultRange.startDate);
  const [latest, setLatest] = useState(initialDefaultRange.endDate);
  const [requiredHomeStart, setRequiredHomeStart] = useState("2027-02-03");
  const [requiredHomeEnd, setRequiredHomeEnd] = useState("2027-02-04");
  const [constrainedDuration, setConstrainedDuration] = useState(5);
  const [blockOnExams, setBlockOnExams] = useState(true);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [excludedDraft, setExcludedDraft] = useState("");
  const [studentLabBatch, setStudentLabBatch] = useState<"1" | "2" | "all">("all");

  // Optimization state
  const [optimizing, setOptimizing] = useState(false);
  const [result, setResult] = useState<AnonymousOptimizationResult | null>(null);
  const [constrainedMeta, setConstrainedMeta] = useState<Pick<
    ConstrainedTripResult,
    "required_home_start" | "required_home_end" | "trip_duration_days" | "conflict_warnings" | "guidance"
  > | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const resultsSectionRef = useRef<HTMLElement>(null);
  const detailsSectionRef = useRef<HTMLDivElement>(null);

  function handleViewDetails(rank: number) {
    setSelectedId(rank);
    requestAnimationFrame(() => {
      detailsSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  function handleLoadHistoryRun(run: OptimizationHistoryRecord) {
    const restoredRecommendations: AnonymousRecommendation[] = (run.recommendations || []).map(
      (rec: Partial<AnonymousRecommendation>, index: number) => ({
        rank: typeof rec.rank === "number" && rec.rank > 0 ? rec.rank : index + 1,
        departure_date: rec.departure_date || run.earliest_departure,
        return_date: rec.return_date || run.latest_return,
        duration_days: rec.duration_days ?? run.duration_days,
        missed_sessions: Array.isArray(rec.missed_sessions) ? rec.missed_sessions : [],
        missed_lectures: rec.missed_lectures ?? 0,
        missed_tutorials: rec.missed_tutorials ?? 0,
        missed_practicals: rec.missed_practicals ?? 0,
        missed_assessments: rec.missed_assessments ?? 0,
        weighted_penalty: rec.weighted_penalty ?? 0,
        hard_constraint_conflicts: Array.isArray(rec.hard_constraint_conflicts)
          ? rec.hard_constraint_conflicts
          : [],
        eligible: rec.eligible ?? true,
        explanation: rec.explanation || "",
      }),
    );

    setResult({
      calendar_id: calendar?.id || "saved-local-run",
      calendar_name: calendar?.name || `${activeInstitution?.short_name || "MIT Manipal"} Academic Calendar`,
      calendar_version: calendar?.version_number || 1,
      start_date: run.earliest_departure,
      end_date: run.latest_return,
      windows_evaluated: run.windows_evaluated,
      windows_rejected: run.windows_rejected,
      recommendations: restoredRecommendations,
    });

    if (run.mode === "constrained") {
      setConstrainedMeta({
        required_home_start: run.earliest_departure,
        required_home_end: run.latest_return,
        trip_duration_days: run.duration_days,
        conflict_warnings: run.conflict_warnings ?? [],
        guidance: run.guidance ?? null,
      });
    } else {
      setConstrainedMeta(null);
    }

    setSelectedId(restoredRecommendations[0]?.rank ?? null);
    setCompareRanks([]);
    setSavedRanks([]);
    setActiveHistoryId(run.id);
    setError("");
    setFieldErrors([]);

    requestAnimationFrame(() => {
      resultsSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }
  const [compareRanks, setCompareRanks] = useState<number[]>([]);
  const [savedRanks, setSavedRanks] = useState<number[]>([]);
  const [history, setHistory] = useState<OptimizationHistoryRecord[]>([]);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);

  useEffect(() => {
    async function init() {
      setLoading(true);
      setError("");
      try {
        const inst = await getActiveInstitution();
        setActiveInstitution(inst);

        const sem = await getActiveSemester(inst.id);
        setActiveSemesterState(sem);

        let cal: CentralCalendar | null = null;
        if (inst.calendar_status === "verified") {
          cal = await fetchCurrentCalendar(inst.id).catch(() => null);
          setCalendar(cal);
        } else {
          setCalendar(null);
        }

        const detected = detectSemester(cal).current;
        const defaultRange = getDefaultTripDateRange(detected);
        const calStart = cal?.start_date || "2026-07-18";
        const calEnd = cal?.end_date || "2027-06-26";
        const defaultStart = defaultRange.startDate >= calStart ? defaultRange.startDate : calStart;
        const defaultEnd = defaultRange.endDate <= calEnd ? defaultRange.endDate : calEnd;
        setEarliest(defaultStart);
        setLatest(defaultEnd);

        if (sem) {
          const activeTt = await getActiveTimetable(sem.id);
          if (activeTt) {
            setActiveTimetableState(activeTt.timetable);
            setSessions(activeTt.sessions);
            if (activeTt.timetable.lab_batch === "1" || activeTt.timetable.lab_batch === "2") {
              setStudentLabBatch(activeTt.timetable.lab_batch);
            }
          }

          // Load saved preferences if they fall in the current/upcoming term (skip stale past-semester dates)
          const savedPrefs = await getPreferences(sem.id);
          if (savedPrefs) {
            if (savedPrefs.duration_days) setDuration(savedPrefs.duration_days);
            if (
              savedPrefs.earliest_departure &&
              savedPrefs.latest_return &&
              savedPrefs.latest_return >= detected.startDate &&
              savedPrefs.earliest_departure >= calStart &&
              savedPrefs.latest_return <= calEnd
            ) {
              setEarliest(savedPrefs.earliest_departure);
              setLatest(savedPrefs.latest_return);
            }
            if (savedPrefs.excluded_dates) setExcluded(savedPrefs.excluded_dates);
            if (savedPrefs.block_on_exams !== undefined) setBlockOnExams(savedPrefs.block_on_exams);
          }

          // Load optimization history
          const runs = await listOptimizationHistory(sem.id);
          setHistory(runs);
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to initialize planning.");
      } finally {
        setLoading(false);
      }
    }

    init();
  }, []);

  function addExcludedDate() {
    if (!excludedDraft || excluded.includes(excludedDraft)) return;
    setExcluded((cur) => [...cur, excludedDraft].sort());
    setExcludedDraft("");
  }

  function removeExcludedDate(date: string) {
    setExcluded((cur) => cur.filter((d) => d !== date));
  }

  async function runOptimization(overrideBlockOnExams?: boolean) {
    if (sessions.length === 0) {
      setError("Please add or upload your weekly timetable before generating travel windows.");
      return;
    }

    const instId = activeInstitution?.id || "mit_manipal";
    if (activeInstitution && activeInstitution.calendar_status !== "verified") {
      setError(`Academic calendar verification pending for ${activeInstitution.short_name}. Travel window optimization will be enabled once authoritative academic dates are verified.`);
      return;
    }

    const effectiveBlockOnExams = overrideBlockOnExams ?? blockOnExams;
    const calStart = calendar?.start_date || "2026-07-18";
    const calEnd = calendar?.end_date || "2027-06-26";

    if (planningMode === "constrained") {
      const constrainedInput: ConstrainedTripInput = {
        required_home_start: requiredHomeStart,
        required_home_end: requiredHomeEnd,
        trip_duration_days: constrainedDuration,
        excluded_dates: excluded,
        block_on_exams: effectiveBlockOnExams,
        student_lab_batch: studentLabBatch === "all" ? null : studentLabBatch,
      };
      const errors = validateConstrainedTrip(constrainedInput, {
        startDate: calStart,
        endDate: calEnd,
      });
      setFieldErrors(errors);
      setError("");
      if (errors.length > 0) return;

      setOptimizing(true);
      try {
        const res = await planConstrainedTrip(sessions, constrainedInput, instId);
        setResult(res);
        setConstrainedMeta({
          required_home_start: res.required_home_start,
          required_home_end: res.required_home_end,
          trip_duration_days: res.trip_duration_days,
          conflict_warnings: res.conflict_warnings ?? [],
          guidance: res.guidance ?? null,
        });
        setCompareRanks([]);
        if (res.recommendations.length > 0) {
          setSelectedId(res.recommendations[0].rank);
        } else {
          setSelectedId(null);
        }

        if (activeSemester && activeTimetable) {
          const runRecord = await saveOptimizationRun({
            semester_id: activeSemester.id,
            timetable_id: activeTimetable.id,
            institution_id: activeSemester.institution_id,
            duration_days: constrainedDuration,
            earliest_departure: requiredHomeStart,
            latest_return: requiredHomeEnd,
            windows_evaluated: res.windows_evaluated,
            windows_rejected: res.windows_rejected,
            recommendations: res.recommendations,
            mode: "constrained",
            conflict_warnings: res.conflict_warnings ?? [],
            guidance: res.guidance ?? null,
          });
          setHistory((cur) => [runRecord, ...cur]);
          setActiveHistoryId(runRecord.id);
        } else {
          setActiveHistoryId(null);
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "The optimization engine could not be reached.");
      } finally {
        setOptimizing(false);
      }
      return;
    }

    const prefs: TripPreferencesInput = {
      duration_days: duration,
      earliest_departure: earliest,
      latest_return: latest,
      excluded_dates: excluded,
      block_on_exams: effectiveBlockOnExams,
      student_lab_batch: studentLabBatch === "all" ? null : studentLabBatch,
    };

    const errors = validateTripPreferences(prefs);
    if (earliest < calStart || latest > calEnd) {
      errors.push(`Select dates inside the academic calendar (${formatIndianDateRange(calStart, calEnd)}).`);
    }

    setFieldErrors(errors);
    setError("");
    if (errors.length > 0) return;

    setOptimizing(true);
    try {
      // 1. Run anonymous optimization
      const res = await optimizeAnonymous(sessions, prefs, instId);
      setResult(res);
      setConstrainedMeta(null);
      setCompareRanks([]);
      if (res.recommendations.length > 0) {
        setSelectedId(res.recommendations[0].rank);
      } else {
        setSelectedId(null);
      }

      // 2. Persist preferences to local database
      if (activeSemester) {
        await savePreferences({
          semester_id: activeSemester.id,
          institution_id: activeSemester.institution_id,
          duration_days: duration,
          earliest_departure: earliest,
          latest_return: latest,
          excluded_dates: excluded,
          block_on_exams: effectiveBlockOnExams,
          student_lab_batch: studentLabBatch === "all" ? null : studentLabBatch,
        });

        // 3. Persist run to optimization history
        if (activeTimetable) {
          const runRecord = await saveOptimizationRun({
            semester_id: activeSemester.id,
            timetable_id: activeTimetable.id,
            institution_id: activeSemester.institution_id,
            duration_days: duration,
            earliest_departure: earliest,
            latest_return: latest,
            windows_evaluated: res.windows_evaluated,
            windows_rejected: res.windows_rejected,
            recommendations: res.recommendations,
            mode: "auto",
          });
          setHistory((cur) => [runRecord, ...cur]);
          setActiveHistoryId(runRecord.id);
        } else {
          setActiveHistoryId(null);
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The optimization engine could not be reached.");
    } finally {
      setOptimizing(false);
    }
  }

  async function handleFindTravelWindows(e?: React.FormEvent) {
    if (e) e.preventDefault();
    await runOptimization();
  }

  const requiredHomeDays = useMemo(
    () => countInclusiveDays(requiredHomeStart, requiredHomeEnd),
    [requiredHomeStart, requiredHomeEnd],
  );

  const selectedRecommendation = useMemo(() => {
    if (!result || selectedId === null) return null;
    return result.recommendations.find((r) => r.rank === selectedId) || null;
  }, [result, selectedId]);

  const comparedRecommendations = useMemo(() => {
    if (!result) return [];
    return result.recommendations.filter((r) => compareRanks.includes(r.rank));
  }, [result, compareRanks]);

  function toggleCompare(rank: number) {
    setCompareRanks((cur) =>
      cur.includes(rank) ? cur.filter((r) => r !== rank) : [...cur, rank]
    );
  }

  function toggleSave(rank: number) {
    setSavedRanks((cur) =>
      cur.includes(rank) ? cur.filter((r) => r !== rank) : [...cur, rank]
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <SiteHeader />

      <main className="flex-1 px-5 py-8 sm:px-8">
        <div className="mx-auto max-w-6xl">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink/8 pb-6 dark:border-white/10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.16em] text-forest dark:text-lime">
                Academic Travel Engine · {activeInstitution?.short_name || "MIT Manipal"}
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink dark:text-dark-ink sm:text-4xl">
                Travel Recommendations
              </h1>
              <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                {(activeSemester?.end_date && activeSemester.end_date >= initialDetectedSemester.startDate
                  ? activeSemester.name
                  : initialDetectedSemester.label)} ·{" "}
                {activeTimetable ? `${activeTimetable.name} (${sessions.length} classes)` : "No active timetable"}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Link
                href="/timetable"
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white px-4 py-2 text-xs font-semibold text-ink shadow-2xs transition hover:border-forest dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink dark:hover:border-lime"
              >
                <Calendar size={14} /> View Timetable Grid
              </Link>
            </div>
          </div>

          {activeInstitution?.calendar_status === "pending_verification" && (
            <div
              role="status"
              className="mt-6 flex items-start gap-3 rounded-2xl border border-amber-300/40 bg-amber-500/10 p-5 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/20 dark:text-amber-200"
            >
              <Info className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" size={20} />
              <div>
                <h3 className="text-sm font-bold">Academic calendar verification pending</h3>
                <p className="mt-1 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
                  Academic calendar verification pending for {activeInstitution.name} ({activeInstitution.campus}). Timetable extraction and visual weekly timetable reviews are fully enabled. Travel window optimization will activate once authoritative academic dates are verified.
                </p>
                <div className="mt-3">
                  <Link
                    href="/settings"
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-600/30 bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 transition hover:bg-amber-200 dark:border-amber-400/30 dark:bg-amber-900/40 dark:text-amber-100"
                  >
                    Switch Institution in Settings &rarr;
                  </Link>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-6 rounded-2xl border border-rose-300/40 bg-rose-500/10 p-4 text-xs font-semibold text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="mt-16 flex items-center justify-center gap-3 text-sm text-ink/70 dark:text-dark-muted">
              <LoaderCircle size={20} className="animate-spin text-forest dark:text-lime" /> Preparing travel planner…
            </div>
          ) : sessions.length === 0 ? (
            /* Warning if no timetable sessions saved */
            <div className="mt-10 rounded-3xl border border-dashed border-ink/20 bg-white p-8 text-center shadow-xs dark:border-white/15 dark:bg-dark-surface sm:p-14">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                <CircleAlert size={28} />
              </span>
              <h2 className="mt-5 text-2xl font-bold tracking-tight text-ink dark:text-dark-ink">
                No timetable found to optimize
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-ink/75 dark:text-dark-muted">
                Homebound requires your weekly schedule to calculate missed lectures, labs, and tutorials.
              </p>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
                <Link
                  href="/upload"
                  className="inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
                >
                  <FileUp size={16} /> Upload your timetable
                </Link>
                <Link
                  href="/timetable"
                  className="inline-flex items-center gap-2 rounded-full border border-ink/15 bg-paper px-5 py-3 text-sm font-semibold text-ink transition hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
                >
                  Try sample schedule in Timetable
                </Link>
              </div>
            </div>
          ) : (
            <div className="mt-8 space-y-8">
              {/* Trip Constraints Form */}
              <form
                onSubmit={handleFindTravelWindows}
                className="rounded-3xl border border-ink/10 bg-white p-6 shadow-xs dark:border-white/10 dark:bg-dark-surface sm:p-8"
              >
                {/* Mode Switcher: Automatic Best Windows vs Plan Around My Dates */}
                <div className="flex flex-col gap-4 border-b border-ink/8 pb-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest/10 text-forest dark:bg-lime/20 dark:text-lime">
                      {planningMode === "constrained" ? <Home size={20} /> : <Sliders size={20} />}
                    </span>
                    <div>
                      <h2 className="text-lg font-bold text-ink dark:text-dark-ink">
                        {planningMode === "constrained" ? "Plan Around My Dates" : "Your Trip Preferences"}
                      </h2>
                      <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
                        {planningMode === "constrained"
                          ? "Specify the exact dates you must be home and your total trip length. Homebound finds the lowest-impact window covering them."
                          : "Select how long you wish to stay home and any date restrictions."}
                      </p>
                    </div>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Planning mode"
                    className="inline-flex shrink-0 rounded-xl border border-ink/10 bg-paper p-1 dark:border-white/10 dark:bg-dark-subtle"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={planningMode === "auto"}
                      onClick={() => {
                        setPlanningMode("auto");
                        setFieldErrors([]);
                        setError("");
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                        planningMode === "auto"
                          ? "bg-forest text-lime shadow-2xs"
                          : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
                      }`}
                    >
                      <Sparkles size={13} /> Find Best Travel Windows
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={planningMode === "constrained"}
                      onClick={() => {
                        setPlanningMode("constrained");
                        setFieldErrors([]);
                        setError("");
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                        planningMode === "constrained"
                          ? "bg-forest text-lime shadow-2xs"
                          : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
                      }`}
                    >
                      <CalendarCheck2 size={13} /> Plan Around My Dates
                    </button>
                  </div>
                </div>

                {planningMode === "auto" ? (
                  <div className="mt-6 grid gap-5 sm:grid-cols-3">
                    {/* Duration Slider / Select */}
                    <div>
                      <div className="flex items-center justify-between">
                        <label htmlFor="pref-duration" className="text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                          Trip Duration
                        </label>
                        <span className="text-xs font-bold text-forest dark:text-lime">
                          {duration} days ({duration - 1} nights)
                        </span>
                      </div>
                      <input
                        id="pref-duration"
                        type="range"
                        min={2}
                        max={21}
                        value={duration}
                        onChange={(e) => setDuration(Number(e.target.value))}
                        className="mt-3 w-full accent-forest dark:accent-lime"
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-ink/60 dark:text-dark-muted">
                        <span>2 days</span>
                        <span>7 days</span>
                        <span>14 days</span>
                        <span>21 days</span>
                      </div>
                    </div>

                    {/* Earliest Departure */}
                    <div>
                      <label htmlFor="pref-earliest" className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                        Earliest Departure
                      </label>
                      <input
                        id="pref-earliest"
                        required
                        type="date"
                        value={earliest}
                        onChange={(e) => setEarliest(e.target.value)}
                        className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                      />
                    </div>

                    {/* Latest Return */}
                    <div>
                      <label htmlFor="pref-latest" className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                        Latest Return
                      </label>
                      <input
                        id="pref-latest"
                        required
                        type="date"
                        value={latest}
                        onChange={(e) => setLatest(e.target.value)}
                        className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="mt-6 space-y-4">
                    <div className="grid gap-5 sm:grid-cols-3">
                      {/* Required Home Start Date */}
                      <div>
                        <label htmlFor="constrained-home-start" className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                          Required Home Start Date
                        </label>
                        <input
                          id="constrained-home-start"
                          required
                          type="date"
                          value={requiredHomeStart}
                          onChange={(e) => {
                            const nextStart = e.target.value;
                            setRequiredHomeStart(nextStart);
                            if (nextStart && requiredHomeEnd && nextStart > requiredHomeEnd) {
                              setRequiredHomeEnd(nextStart);
                            }
                          }}
                          className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        />
                        <p className="mt-1 text-[11px] text-ink/60 dark:text-dark-muted">
                          First date you must be home.
                        </p>
                      </div>

                      {/* Required Home End Date */}
                      <div>
                        <label htmlFor="constrained-home-end" className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                          Required Home End Date
                        </label>
                        <input
                          id="constrained-home-end"
                          required
                          type="date"
                          min={requiredHomeStart}
                          value={requiredHomeEnd}
                          onChange={(e) => setRequiredHomeEnd(e.target.value)}
                          className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        />
                        <p className="mt-1 text-[11px] text-ink/60 dark:text-dark-muted">
                          Last date you must be home (inclusive).
                        </p>
                      </div>

                      {/* Total Trip Duration (inclusive calendar days) */}
                      <div>
                        <div className="flex items-center justify-between">
                          <label htmlFor="constrained-duration" className="text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                            Total Trip Duration
                          </label>
                          <span className="text-xs font-bold text-forest dark:text-lime">
                            {constrainedDuration} {constrainedDuration === 1 ? "day" : "days"}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            aria-label="Decrease trip duration"
                            onClick={() => setConstrainedDuration((d) => Math.max(1, d - 1))}
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-ink/15 bg-paper text-ink transition hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
                          >
                            <Minus size={14} />
                          </button>
                          <input
                            id="constrained-duration"
                            type="number"
                            min={1}
                            max={21}
                            value={constrainedDuration}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              if (Number.isFinite(parsed)) {
                                setConstrainedDuration(Math.max(1, Math.min(21, Math.trunc(parsed))));
                              }
                            }}
                            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2.5 text-center text-xs font-bold text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                          />
                          <button
                            type="button"
                            aria-label="Increase trip duration"
                            onClick={() => setConstrainedDuration((d) => Math.min(21, d + 1))}
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-ink/15 bg-paper text-ink transition hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                        <p className="mt-1 text-[11px] text-ink/60 dark:text-dark-muted">
                          Calendar days including departure &amp; return dates.
                        </p>
                      </div>
                    </div>

                    {/* Live summary pill for required stay vs flexible days */}
                    {requiredHomeDays > 0 && (
                      <div
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                          constrainedDuration < requiredHomeDays
                            ? "border-amber-300/60 bg-amber-500/10 text-amber-900 dark:border-amber-500/40 dark:text-amber-200"
                            : "border-forest/20 bg-forest/5 text-forest dark:border-lime/25 dark:bg-lime/10 dark:text-lime"
                        }`}
                      >
                        <span className="font-semibold">
                          Must be home: {formatIndianDateRange(requiredHomeStart, requiredHomeEnd)} ({requiredHomeDays}{" "}
                          {requiredHomeDays === 1 ? "day" : "days"})
                        </span>
                        <span className="text-[11px] opacity-90">
                          {constrainedDuration < requiredHomeDays
                            ? `Increase trip duration to at least ${requiredHomeDays} days.`
                            : constrainedDuration === requiredHomeDays
                            ? "Exact dates: 1 fixed window will be evaluated."
                            : `${constrainedDuration - requiredHomeDays} flexible ${constrainedDuration - requiredHomeDays === 1 ? "day" : "days"} · up to ${constrainedDuration - requiredHomeDays + 1} candidate windows`}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-6 grid gap-6 md:grid-cols-2">
                  {/* Excluded Dates */}
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                      Dates you cannot travel
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-ink/70 dark:text-dark-muted">
                      Any travel window overlapping an excluded date is omitted.
                    </p>
                    <div className="mt-3 flex gap-2">
                      <input
                        type="date"
                        value={excludedDraft}
                        onChange={(e) => setExcludedDraft(e.target.value)}
                        className="min-w-0 flex-1 rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                      />
                      <button
                        type="button"
                        onClick={addExcludedDate}
                        disabled={!excludedDraft}
                        className="inline-flex items-center gap-1 rounded-xl border border-ink/15 bg-paper px-3 py-2 text-xs font-semibold text-ink transition hover:border-forest disabled:opacity-40 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
                      >
                        <Plus size={14} /> Add
                      </button>
                    </div>

                    {excluded.length > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-2">
                        {excluded.map((d) => (
                          <li
                            key={d}
                            className="flex items-center gap-1.5 rounded-full border border-ink/10 bg-paper px-3 py-1 text-xs font-medium text-ink dark:border-white/10 dark:bg-dark-subtle dark:text-dark-ink"
                          >
                            {formatIndianDate(d)}
                            <button
                              type="button"
                              onClick={() => removeExcludedDate(d)}
                              className="text-ink/60 hover:text-rose-600 dark:text-dark-muted"
                            >
                              <X size={13} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Toggles */}
                  <div className="space-y-4">
                    <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-ink/8 bg-paper/60 p-4 dark:border-white/8 dark:bg-dark-subtle/50">
                      <input
                        type="checkbox"
                        checked={blockOnExams}
                        onChange={(e) => setBlockOnExams(e.target.checked)}
                        className="mt-1 accent-forest"
                      />
                      <span>
                        <span className="block text-xs font-bold text-ink dark:text-dark-ink">
                          Avoid Examinations (15× Protection)
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-ink/70 dark:text-dark-muted">
                          Windows overlapping mid-terms or end-semester exams are completely excluded.
                        </span>
                      </span>
                    </label>

                    <div className="flex items-center justify-between rounded-2xl border border-ink/8 bg-paper/60 p-4 dark:border-white/8 dark:bg-dark-subtle/50">
                      <div>
                        <span className="block text-xs font-bold text-ink dark:text-dark-ink">
                          Lab Batch Filter
                        </span>
                        <span className="mt-0.5 block text-xs text-ink/70 dark:text-dark-muted">
                          Filter out practicals of other batches
                        </span>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setStudentLabBatch("1")}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                            studentLabBatch === "1"
                              ? "bg-forest text-lime shadow-2xs"
                              : "bg-white text-ink/70 border border-ink/10 dark:bg-dark-surface dark:text-dark-muted"
                          }`}
                        >
                          Batch 1
                        </button>
                        <button
                          type="button"
                          onClick={() => setStudentLabBatch("2")}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                            studentLabBatch === "2"
                              ? "bg-forest text-lime shadow-2xs"
                              : "bg-white text-ink/70 border border-ink/10 dark:bg-dark-surface dark:text-dark-muted"
                          }`}
                        >
                          Batch 2
                        </button>
                        <button
                          type="button"
                          onClick={() => setStudentLabBatch("all")}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                            studentLabBatch === "all"
                              ? "bg-forest text-lime shadow-2xs"
                              : "bg-white text-ink/70 border border-ink/10 dark:bg-dark-surface dark:text-dark-muted"
                          }`}
                        >
                          All
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {fieldErrors.length > 0 && (
                  <div
                    role="alert"
                    className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
                  >
                    <div className="flex items-center gap-2 font-bold">
                      <CircleAlert size={16} /> Check these trip details
                    </div>
                    <ul className="mt-2 list-inside list-disc space-y-1">
                      {fieldErrors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-8 flex flex-col gap-3 border-t border-ink/8 pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
                  <p className="text-xs text-ink/70 dark:text-dark-muted">
                    Deterministic penalty weighting: Lectures 1× · Tutorials 1× · Practicals 4× · Quizzes &amp; Exams 15×.
                  </p>
                  <button
                    disabled={optimizing}
                    type="submit"
                    className="inline-flex items-center justify-center rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] disabled:opacity-50 dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
                  >
                    {optimizing ? (
                      <>
                        <LoaderCircle className="mr-2 animate-spin" size={16} /> Finding Best Dates…
                      </>
                    ) : planningMode === "constrained" ? (
                      <>
                        <CalendarCheck2 className="mr-2" size={16} /> Find optimal travel dates
                      </>
                    ) : (
                      <>
                        <Sparkles className="mr-2" size={16} /> Find Travel Windows
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Optimization Results */}
              {result && (
                <section ref={resultsSectionRef} className="scroll-mt-24 space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink/8 pb-3 dark:border-white/10">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-bold text-ink dark:text-dark-ink">
                          Top Travel Windows
                        </h2>
                        {constrainedMeta && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-forest/10 px-2.5 py-0.5 text-[11px] font-semibold text-forest dark:bg-lime/20 dark:text-lime">
                            <Home size={11} /> Includes {formatIndianDateRange(constrainedMeta.required_home_start, constrainedMeta.required_home_end)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                        Evaluated {result.windows_evaluated} potential {result.windows_evaluated === 1 ? "window" : "windows"}
                        {result.windows_rejected > 0 ? ` (${result.windows_rejected} excluded due to exam conflicts)` : ""} ·{" "}
                        {result.recommendations.length} ranked {result.recommendations.length === 1 ? "option" : "options"}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-forest dark:text-lime">
                      MIT Manipal Calendar Applied
                    </span>
                  </div>

                  {/* Surface any exam / academic conflict warnings explicitly */}
                  {constrainedMeta && constrainedMeta.conflict_warnings.length > 0 && result.recommendations.length > 0 && (
                    <div
                      role="status"
                      className="flex items-start gap-3 rounded-2xl border border-amber-300/50 bg-amber-500/10 p-4 text-xs text-amber-950 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-100"
                    >
                      <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" />
                      <div>
                        <p className="font-bold">Academic conflict notice</p>
                        <p className="mt-1 leading-5">
                          {result.windows_rejected > 0
                            ? `${result.windows_rejected} candidate ${result.windows_rejected === 1 ? "window was" : "windows were"} excluded due to overlap with: ${constrainedMeta.conflict_warnings.join(", ")}.`
                            : `Examination period detected in your selected range: ${constrainedMeta.conflict_warnings.join(", ")}. Affected windows are flagged below.`}
                        </p>
                      </div>
                    </div>
                  )}

                  {result.recommendations.length === 0 ? (
                    <div className="rounded-2xl border border-amber-300/40 bg-amber-500/10 p-6 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
                      <h3 className="flex items-center gap-2 font-bold text-amber-950 dark:text-amber-100">
                        <CircleAlert size={17} /> No Eligible Travel Windows Found
                      </h3>
                      <p className="mt-2 leading-6">
                        {constrainedMeta?.guidance ||
                          `Every possible ${constrainedMeta ? constrainedMeta.trip_duration_days : duration}-day window within your date range overlaps an exam or an excluded date. Try adjusting your dates or turning off "Avoid Examinations".`}
                      </p>
                      {constrainedMeta && constrainedMeta.conflict_warnings.length > 0 && (
                        <ul className="mt-3 list-inside list-disc space-y-1 font-semibold text-rose-800 dark:text-rose-200">
                          {constrainedMeta.conflict_warnings.map((conflict) => (
                            <li key={conflict}>{conflict}</li>
                          ))}
                        </ul>
                      )}
                      {result.windows_rejected > 0 && blockOnExams && (
                        <div className="mt-4">
                          <button
                            type="button"
                            disabled={optimizing}
                            onClick={() => {
                              setBlockOnExams(false);
                              void runOptimization(false);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border border-amber-700/30 bg-white px-4 py-2 text-xs font-semibold text-amber-950 shadow-2xs transition hover:border-amber-700 dark:border-amber-400/30 dark:bg-dark-surface dark:text-amber-100"
                          >
                            <AlertTriangle size={13} /> Show windows including exam conflicts
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Recommendations Grid */}
                      <div className="grid gap-4 lg:grid-cols-2">
                        {result.recommendations.map((rec) => {
                          const isSelected = selectedId === rec.rank;
                          const isBest = rec.rank === 1;
                          const isSaved = savedRanks.includes(rec.rank);
                          const isCompared = compareRanks.includes(rec.rank);
                          const subjectCounts = summarizeMissedBySubject(rec.missed_sessions);
                          const assessmentItems = rec.missed_sessions.filter((ms) =>
                            ["examination", "quiz", "assignment"].includes(ms.session_type.toLowerCase()),
                          );
                          const hasConflicts =
                            rec.hard_constraint_conflicts.length > 0 || assessmentItems.length > 0;

                          return (
                            <article
                              key={rec.rank}
                              className={`rounded-2xl border bg-white p-5 shadow-2xs transition dark:bg-dark-surface ${
                                isSelected
                                  ? "border-forest/60 ring-1 ring-forest/20 dark:border-lime/60 dark:ring-lime/20"
                                  : isBest
                                  ? "border-forest/35 dark:border-lime/35"
                                  : "border-ink/10 dark:border-white/10"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-xs font-bold uppercase tracking-[.13em] text-forest dark:text-lime">
                                      Option {rec.rank}
                                    </p>
                                    {isBest && (
                                      <span className="rounded-full bg-forest px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-lime">
                                        Lowest Penalty
                                      </span>
                                    )}
                                  </div>
                                  <h3 className="mt-1 text-xl font-bold tracking-tight text-ink dark:text-dark-ink">
                                    {formatIndianDateRange(rec.departure_date, rec.return_date)}
                                  </h3>
                                  <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
                                    {rec.duration_days} calendar {rec.duration_days === 1 ? "day" : "days"} ·{" "}
                                    {Math.max(0, rec.duration_days - 1)} {rec.duration_days - 1 === 1 ? "night" : "nights"} at home
                                  </p>
                                </div>
                                <div className="text-right">
                                  <p className="text-2xl font-bold text-ink dark:text-dark-ink">
                                    {rec.weighted_penalty}
                                  </p>
                                  <p className="text-[10px] font-medium uppercase tracking-wider text-ink/70 dark:text-dark-muted">
                                    Weighted Penalty
                                  </p>
                                </div>
                              </div>

                              <div className="mt-4 grid grid-cols-3 gap-2 text-xs sm:grid-cols-5">
                                <StatCard label="Missed" value={rec.missed_sessions.length} />
                                <StatCard label="Lectures" value={rec.missed_lectures} />
                                <StatCard label="Tutorials" value={rec.missed_tutorials} />
                                <StatCard label="Labs" value={rec.missed_practicals} />
                                <StatCard label="Quizzes/Exams" value={rec.missed_assessments} />
                              </div>

                              {/* Explicit Conflict & Important Assessment Warning */}
                              {hasConflicts && (
                                <div className="mt-3 rounded-xl border border-rose-400/40 bg-rose-500/10 p-3 text-xs text-rose-900 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-100">
                                  <p className="flex items-center gap-1.5 font-bold">
                                    <AlertTriangle size={13} className="shrink-0 text-rose-600 dark:text-rose-400" />
                                    Examination / Assessment Conflict
                                  </p>
                                  <ul className="mt-1 list-inside list-disc space-y-0.5 text-[11px]">
                                    {rec.hard_constraint_conflicts.map((conflict) => (
                                      <li key={`hc-${conflict}`}>{conflict}</li>
                                    ))}
                                    {assessmentItems.map((ms, idx) => (
                                      <li key={`as-${ms.session_id}-${ms.date}-${idx}`}>
                                        {ms.subject} ({ms.session_type}) · {formatIndianDate(ms.date)}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {/* Per-subject missed class counts */}
                              <div className="mt-3.5 rounded-xl border border-ink/8 bg-paper/60 p-3 dark:border-white/10 dark:bg-dark-subtle/50">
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
                                  <p className="mt-1.5 text-xs font-medium text-forest dark:text-lime">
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
                                          <span className="max-w-[190px] truncate">{item.subject}</span>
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

                              <p className="mt-3 text-xs leading-5 text-ink/80 dark:text-dark-muted">
                                {rec.explanation}
                              </p>

                              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink/8 pt-4 dark:border-white/10">
                                <label className="flex cursor-pointer items-center gap-2 text-xs text-ink/80 dark:text-dark-muted">
                                  <input
                                    type="checkbox"
                                    checked={isCompared}
                                    onChange={() => toggleCompare(rec.rank)}
                                    className="accent-forest"
                                  />
                                  Compare
                                </label>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => toggleSave(rec.rank)}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
                                  >
                                    <Bookmark
                                      size={13}
                                      className={isSaved ? "fill-forest text-forest dark:fill-lime dark:text-lime" : ""}
                                    />
                                    {isSaved ? "Saved" : "Save"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleViewDetails(rec.rank)}
                                    className="rounded-full bg-forest px-4 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
                                  >
                                    Details
                                  </button>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>

                      {/* Side-by-Side Comparison Table if multiple selected */}
                      {comparedRecommendations.length >= 2 && (
                        <div className="overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-2xs dark:border-white/10 dark:bg-dark-surface">
                          <div className="border-b border-ink/8 p-5 dark:border-white/10">
                            <h3 className="text-base font-bold text-ink dark:text-dark-ink">
                              Compare Selected Windows
                            </h3>
                            <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                              Side-by-side trade-off matrix
                            </p>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[600px] text-left text-xs">
                              <thead className="bg-paper text-ink/70 dark:bg-dark-subtle dark:text-dark-muted">
                                <tr>
                                  <th className="p-3 font-semibold">Window</th>
                                  <th className="p-3 font-semibold">Missed Total</th>
                                  <th className="p-3 font-semibold">Lectures</th>
                                  <th className="p-3 font-semibold">Tutorials</th>
                                  <th className="p-3 font-semibold">Labs</th>
                                  <th className="p-3 font-semibold">Assessments</th>
                                  <th className="p-3 font-semibold">Missed by Subject</th>
                                  <th className="p-3 font-semibold">Penalty</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-ink/8 dark:divide-white/8">
                                {comparedRecommendations.map((r) => {
                                  const bySubject = summarizeMissedBySubject(r.missed_sessions);
                                  return (
                                    <tr key={r.rank}>
                                      <td className="p-3 font-bold text-ink dark:text-dark-ink">
                                        Option {r.rank}: {formatIndianDateRange(r.departure_date, r.return_date)}
                                      </td>
                                      <td className="p-3">{r.missed_sessions.length}</td>
                                      <td className="p-3">{r.missed_lectures}</td>
                                      <td className="p-3">{r.missed_tutorials}</td>
                                      <td className="p-3">{r.missed_practicals}</td>
                                      <td className="p-3">{r.missed_assessments}</td>
                                      <td className="p-3 text-[11px] text-ink/80 dark:text-dark-muted">
                                        {bySubject.length === 0
                                          ? "None"
                                          : bySubject.map((s) => `${s.subject} (${s.total})`).join(", ")}
                                      </td>
                                      <td className="p-3 font-bold text-forest dark:text-lime">
                                        {r.weighted_penalty}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Selected Window Breakdown & Calendar View */}
                      {selectedRecommendation && (
                        <div ref={detailsSectionRef} className="scroll-mt-24 space-y-6">
                          <div className="rounded-2xl border border-ink/10 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-6">
                            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-4 dark:border-white/10">
                              <div>
                                <p className="text-xs font-bold uppercase tracking-wider text-forest dark:text-lime">
                                  Option {selectedRecommendation.rank} Details
                                </p>
                                <h3 className="mt-1 text-lg font-bold text-ink dark:text-dark-ink">
                                  Missed Class Sessions
                                </h3>
                              </div>
                              <span className="rounded-full bg-paper px-3 py-1 text-xs font-semibold text-ink/80 dark:bg-dark-subtle dark:text-dark-ink">
                                {selectedRecommendation.missed_sessions.length} total classes missed
                              </span>
                            </div>

                            <MissedSessionsCalendar
                              departureDate={selectedRecommendation.departure_date}
                              returnDate={selectedRecommendation.return_date}
                              missedSessions={selectedRecommendation.missed_sessions}
                              title="Missed Classes & Labs"
                            />
                          </div>

                          <div className="grid items-stretch gap-6 xl:grid-cols-2">
                            {/* Academic Calendar Grid Visualization */}
                            <div className="flex h-full flex-col rounded-2xl border border-ink/10 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-6">
                              <div className="flex items-start gap-3 border-b border-ink/8 pb-4 dark:border-white/10">
                                <CalendarDays className="mt-0.5 text-forest dark:text-lime" size={20} />
                                <div>
                                  <h3 className="text-base font-bold text-ink dark:text-dark-ink">
                                    Semester Calendar Preview
                                  </h3>
                                  <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
                                    {formatIndianDateRange(
                                      selectedRecommendation.departure_date,
                                      selectedRecommendation.return_date
                                    )}
                                  </p>
                                </div>
                              </div>

                              <div className="mt-4 flex flex-wrap gap-4 text-xs text-ink/80 dark:text-dark-muted">
                                <span className="flex items-center gap-1.5">
                                  <i className="h-3 w-3 rounded-xs bg-forest dark:bg-lime" /> Trip Window
                                </span>
                                {constrainedMeta && (
                                  <span className="flex items-center gap-1.5">
                                    <i className="h-3 w-3 rounded-xs bg-forest ring-2 ring-lime dark:bg-lime dark:ring-white" /> Required Home Dates
                                  </span>
                                )}
                                <span className="flex items-center gap-1.5">
                                  <i className="h-3 w-3 rounded-xs bg-amber-400 dark:bg-amber-500" /> Holiday / Exam
                                </span>
                              </div>

                              <CalendarPreviewMonth
                                startDate={earliest}
                                endDate={latest}
                                departureDate={selectedRecommendation.departure_date}
                                returnDate={selectedRecommendation.return_date}
                                requiredHomeStart={constrainedMeta?.required_home_start}
                                requiredHomeEnd={constrainedMeta?.required_home_end}
                                events={calendar?.events || []}
                              />
                            </div>

                            {/* Flight Discovery Section powered by Skyscanner */}
                            <FlightDiscovery
                              recommendation={selectedRecommendation}
                              recommendations={result.recommendations}
                              onSelectRecommendation={(rank) => setSelectedId(rank)}
                              sessions={sessions}
                              institutionId={activeInstitution?.id || "mit_manipal"}
                              semesterId={activeSemester?.id}
                              preferences={{
                                duration_days: duration,
                                earliest_departure: earliest,
                                latest_return: latest,
                                excluded_dates: excluded,
                                block_on_exams: blockOnExams,
                                student_lab_batch: studentLabBatch === "all" ? null : studentLabBatch,
                              }}
                              isCalendarVerified={activeInstitution?.calendar_status === "verified"}
                            />
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {/* Previous Planning History from Local Device */}
              {history.length > 0 && (
                <section className="mt-12">
                  <div className="flex items-end justify-between border-b border-ink/8 pb-3 dark:border-white/10">
                    <div>
                      <h2 className="text-lg font-bold text-ink dark:text-dark-ink">
                        Previous Planning Searches
                      </h2>
                      <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
                        Saved locally on your device. Click any search to load its saved results.
                      </p>
                    </div>
                    <span className="text-xs text-ink/70 dark:text-dark-muted">
                      {history.length} search{history.length === 1 ? "" : "es"}
                    </span>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {history.slice(0, 6).map((h) => {
                      const isActiveRun = activeHistoryId === h.id;
                      const topRec = h.recommendations?.[0];
                      return (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => handleLoadHistoryRun(h)}
                          className={`group rounded-2xl border bg-white p-4 text-left shadow-2xs transition hover:border-forest dark:bg-dark-surface dark:hover:border-lime ${
                            isActiveRun
                              ? "border-forest/60 ring-1 ring-forest/20 dark:border-lime/60 dark:ring-lime/20"
                              : "border-ink/10 dark:border-white/10"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-ink dark:text-dark-ink">
                              {new Date(h.created_at).toLocaleDateString()}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {isActiveRun && (
                                <span className="rounded-full bg-forest px-2 py-0.5 text-[10px] font-bold text-lime">
                                  Viewing
                                </span>
                              )}
                              {h.mode === "constrained" && (
                                <span className="rounded-full border border-forest/20 bg-forest/5 px-2 py-0.5 text-[10px] font-semibold text-forest dark:border-lime/25 dark:bg-lime/10 dark:text-lime">
                                  Around Dates
                                </span>
                              )}
                              <span className="rounded-full bg-forest/10 px-2 py-0.5 text-[10px] font-bold text-forest dark:bg-lime/20 dark:text-lime">
                                {h.duration_days} {h.duration_days === 1 ? "day" : "days"}
                              </span>
                            </div>
                          </div>
                          <p className="mt-1.5 text-xs text-ink/70 dark:text-dark-muted">
                            {h.mode === "constrained" ? "Required home: " : ""}
                            {formatIndianDateRange(h.earliest_departure, h.latest_return)}
                          </p>
                          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-forest dark:text-lime">
                              {h.recommendations.length} recommended window{h.recommendations.length === 1 ? "" : "s"}
                              {topRec?.departure_date && topRec?.return_date
                                ? ` · Best: ${formatIndianDate(topRec.departure_date)} – ${formatIndianDate(topRec.return_date)}`
                                : ""}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-ink/60 transition group-hover:text-forest dark:text-dark-muted dark:group-hover:text-lime">
                              View <ArrowRight size={12} />
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-ink/8 bg-paper/60 p-2 text-center dark:border-white/8 dark:bg-dark-subtle/50">
      <p className="text-[10px] font-bold uppercase tracking-wider text-ink/70 dark:text-dark-muted">
        {label}
      </p>
      <p className="mt-1 font-bold text-ink dark:text-dark-ink">{value}</p>
    </div>
  );
}

function CalendarPreviewMonth({
  startDate,
  endDate,
  departureDate,
  returnDate,
  requiredHomeStart,
  requiredHomeEnd,
  events,
}: {
  startDate: string;
  endDate: string;
  departureDate: string;
  returnDate: string;
  requiredHomeStart?: string;
  requiredHomeEnd?: string;
  events: Array<{ start_date: string; end_date: string; title: string }>;
}) {
  const tripSet = useMemo(
    () => new Set(enumerateDates(departureDate, returnDate)),
    [departureDate, returnDate]
  );
  const requiredSet = useMemo(
    () =>
      requiredHomeStart && requiredHomeEnd
        ? new Set(enumerateDates(requiredHomeStart, requiredHomeEnd))
        : new Set<string>(),
    [requiredHomeStart, requiredHomeEnd]
  );

  // Show the month of the trip
  const tripMonth = (requiredHomeStart || departureDate).slice(0, 7);
  const [yearStr, monthStr] = tripMonth.split("-");
  const year = Number(yearStr) || 2026;
  const monthNum = Number(monthStr) || 10;

  const firstDay = new Date(Date.UTC(year, monthNum - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array(firstDay.getUTCDay()).fill(null),
    ...Array.from(
      { length: daysInMonth },
      (_, index) => `${tripMonth}-${String(index + 1).padStart(2, "0")}`
    ),
  ];
  while (cells.length % 7) cells.push(null);

  return (
    <div className="mt-4 rounded-xl border border-ink/8 bg-paper/40 p-3 dark:border-white/8 dark:bg-dark-subtle/30">
      <h4 className="mb-2 text-center text-xs font-bold text-ink dark:text-dark-ink">
        {firstDay.toLocaleDateString(undefined, {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        })}
      </h4>
      <div className="grid grid-cols-7 gap-1 text-center">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <span key={`${d}-${i}`} className="pb-1 text-[10px] font-bold text-ink/70 dark:text-dark-muted">
            {d}
          </span>
        ))}
        {cells.map((val, idx) => {
          const isTrip = Boolean(val && tripSet.has(val));
          const isRequired = Boolean(val && requiredSet.has(val));
          const hasEvent = Boolean(
            val && events.some((ev) => ev.start_date <= val && val <= ev.end_date)
          );

          let bgClass = "bg-paper text-ink/65 dark:bg-dark-subtle dark:text-dark-muted";
          if (!val) {
            bgClass = "opacity-0";
          } else if (isRequired && isTrip) {
            bgClass = "bg-forest font-bold text-white ring-2 ring-lime dark:bg-lime dark:text-dark-bg dark:ring-white";
          } else if (isTrip) {
            bgClass = "bg-forest font-bold text-white dark:bg-lime dark:text-dark-bg";
          } else if (hasEvent) {
            bgClass = "bg-amber-400 font-semibold text-amber-950 dark:bg-amber-500";
          }

          return (
            <span
              key={`${val ?? "empty"}-${idx}`}
              className={`grid aspect-square place-items-center rounded-md text-[10px] ${bgClass}`}
            >
              {val ? Number(val.slice(-2)) : ""}
            </span>
          );
        })}
      </div>
    </div>
  );
}
