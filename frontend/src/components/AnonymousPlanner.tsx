"use client";

import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  GraduationCap,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import Link from "next/link";
import { AiTimetableHelper } from "@/components/AiTimetableHelper";
import {
  AnonymousOptimizationResult,
  AnonymousRecommendation,
  CentralCalendar,
  extractTimetableStateless,
  fetchCurrentCalendar,
  optimizeAnonymous,
} from "@/lib/anonymous";
import { canVerifyTimetable, SessionDraft, SessionType, Weekday } from "@/lib/extraction";
import { enumerateDates, TripPreferencesInput, validateTripPreferences } from "@/lib/planning";

const weekdays: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const sessionTypes: SessionType[] = ["lecture", "tutorial", "practical", "quiz", "assignment", "examination"];

export function AnonymousPlanner() {
  // Calendar state
  const [calendar, setCalendar] = useState<CentralCalendar | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [calendarError, setCalendarError] = useState("");

  // Workflow steps: 1 = upload, 2 = review, 3 = preferences, 4 = results
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Timetable upload & review state
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [sessions, setSessions] = useState<SessionDraft[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  function loadCalendar() {
    setCalendarLoading(true);
    setCalendarError("");
    fetchCurrentCalendar()
      .then((data) => {
        setCalendar(data);
        setEarliest(data.start_date);
        setLatest(data.end_date);
      })
      .catch((err) => {
        setCalendarError(err instanceof Error ? err.message : "Academic calendar is currently unavailable.");
      })
      .finally(() => setCalendarLoading(false));
  }

  // Load MIT Manipal Academic Calendar on mount
  useEffect(() => {
    loadCalendar();
  }, []);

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
        setUploadError("No class sessions could be found in this timetable. Check the file format or try our AI prompt.");
      } else {
        setSessions(data.sessions);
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

  // Session draft editing
  function updateSession(index: number, field: keyof SessionDraft, value: string) {
    setSessions((curr) =>
      curr.map((item, idx) =>
        idx === index
          ? { ...item, [field]: value || null, warnings: [] }
          : item,
      ),
    );
  }

  function removeSession(index: number) {
    setSessions((curr) => curr.filter((_, idx) => idx !== index));
  }

  function addSession() {
    setSessions((curr) => [
      ...curr,
      {
        id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        subject: "",
        session_type: "lecture",
        day: "monday",
        start_time: "09:00",
        end_time: "10:00",
        warnings: [],
      },
    ]);
  }

  const isTimetableValid = useMemo(() => canVerifyTimetable(sessions), [sessions]);

  // Trip preferences submission & optimization
  async function handleFindDates() {
    if (!calendar) return;
    setPreferenceErrors([]);
    setOptimizeError("");

    const prefs: TripPreferencesInput = {
      duration_days: duration,
      earliest_departure: earliest,
      latest_return: latest,
      excluded_dates: excluded,
      block_on_exams: blockOnExams,
    };

    const errors = validateTripPreferences(prefs);
    if (earliest < calendar.start_date || latest > calendar.end_date) {
      errors.push(`Travel dates must fall within semester dates (${calendar.start_date} to ${calendar.end_date}).`);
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
    setCompareRanks((curr) => (curr.includes(rank) ? curr.filter((r) => r !== rank) : [...curr, rank]));
  }

  return (
    <div id="planner" className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      {/* MIT Manipal Central Academic Calendar Card */}
      <section
        aria-labelledby="calendar-heading"
        className="rounded-3xl border border-forest/15 bg-white p-5 sm:p-7 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest text-lime">
              <GraduationCap size={18} />
            </span>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-forest">
                Official Institution Calendar
              </span>
              <h2 id="calendar-heading" className="text-lg font-semibold text-ink">
                MIT Manipal Academic Calendar
              </h2>
            </div>
          </div>

          {calendar && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef5de] px-3 py-1 text-xs font-semibold text-forest">
              <CheckCircle2 size={13} />
              Active &amp; Verified (v{calendar.version_number})
            </span>
          )}
        </div>

        {calendarLoading && (
          <div className="py-6 text-center text-sm text-ink/70">
            <LoaderCircle size={18} className="mx-auto animate-spin text-forest" />
            <p className="mt-2">Loading official MIT Manipal academic calendar…</p>
          </div>
        )}

        {calendarError && (
          <div role="alert" className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle size={17} />
                Planning is currently unavailable
              </div>
              <button
                type="button"
                onClick={loadCalendar}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
              >
                <RefreshCw size={13} /> Retry
              </button>
            </div>
            <p className="mt-1 leading-6">
              {calendarError}
            </p>
          </div>
        )}

        {calendar && (
          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p className="font-medium text-ink">
                {calendar.name}
              </p>
              <p className="text-xs font-medium text-ink/70">
                Term dates: <strong className="text-ink">{calendar.start_date}</strong> to <strong className="text-ink">{calendar.end_date}</strong>
              </p>
            </div>

            {calendar.events.length > 0 && (
              <div className="mt-3.5 flex flex-wrap gap-2">
                {calendar.events.slice(0, 5).map((ev) => (
                  <span
                    key={ev.id}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                      ev.event_type === "examination"
                        ? "bg-[#fff0ed] text-[#9b2c2c] font-medium"
                        : "bg-paper text-ink/80"
                    }`}
                  >
                    <span>{ev.title}:</span>
                    <span className="opacity-80">{ev.start_date}</span>
                  </span>
                ))}
                {calendar.events.length > 5 && (
                  <span className="inline-flex items-center rounded-lg bg-paper px-2 py-1 text-xs text-ink/80">
                    +{calendar.events.length - 5} more dates
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main Interactive Flow (Enabled when verified calendar is published) */}
      {calendar && (
        <div className="mt-8 space-y-8">
          {/* STEP 1: Upload Timetable CSV */}
          <section
            aria-labelledby="step-upload-heading"
            className={`rounded-3xl border transition bg-white p-5 sm:p-7 shadow-sm ${
              step === 1 ? "border-forest" : "border-ink/10 opacity-95"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-forest text-xs font-bold text-white">
                  1
                </span>
                <div>
                  <h3 id="step-upload-heading" className="text-lg font-semibold text-ink">
                    Upload your timetable CSV
                  </h3>
                  <p className="text-xs text-ink/70">
                    Upload your class schedule in CSV format. No signup or personal data storage is required.
                  </p>
                </div>
              </div>
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs font-semibold text-forest hover:underline"
                >
                  Change timetable
                </button>
              )}
            </div>

            {step === 1 && (
              <div className="mt-6 space-y-5">
                {/* AI Timetable helper integration */}
                <AiTimetableHelper />

                {/* Dropzone */}
                <div
                  onDrop={onDrop}
                  onDragOver={(e) => e.preventDefault()}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click();
                  }}
                  className="flex min-h-48 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ink/15 bg-paper/60 px-5 text-center transition hover:border-forest/50 hover:bg-paper"
                >
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-forest shadow-sm">
                    {parsing ? <LoaderCircle size={22} className="animate-spin" /> : <UploadCloud size={22} />}
                  </span>
                  <p className="mt-3 font-semibold text-ink">
                    {parsing ? "Parsing timetable sessions…" : <>Drop your timetable CSV here, or <span className="text-forest">browse</span></>}
                  </p>
                  <p className="mt-1 text-xs text-ink/70">CSV format · up to 10 MB · processed completely statelessly</p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.xlsx,.pdf"
                    className="hidden"
                    onChange={onFileInputChange}
                  />
                </div>

                {uploadError && (
                  <p role="alert" className="rounded-xl bg-[#fff1ef] px-4 py-3 text-xs font-medium text-[#9e423a]">
                    {uploadError}
                  </p>
                )}
              </div>
            )}

            {step > 1 && file && (
              <div className="mt-4 flex items-center gap-3 rounded-xl border border-ink/10 bg-paper p-3 text-xs">
                <FileSpreadsheet size={16} className="text-forest" />
                <span className="font-medium text-ink">{file.name}</span>
                <span className="text-ink/80">({sessions.length} sessions parsed)</span>
              </div>
            )}
          </section>

          {/* STEP 2: Review and Confirm Extracted Sessions */}
          {step >= 2 && (
            <section
              aria-labelledby="step-review-heading"
              className={`rounded-3xl border transition bg-white p-5 sm:p-7 shadow-sm ${
                step === 2 ? "border-forest" : "border-ink/10 opacity-95"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-forest text-xs font-bold text-white">
                    2
                  </span>
                  <div>
                    <h3 id="step-review-heading" className="text-lg font-semibold text-ink">
                      Review &amp; confirm your classes
                    </h3>
                    <p className="text-xs text-ink/70">
                      Verify your extracted sessions before optimization. You can add, edit, or remove any row.
                    </p>
                  </div>
                </div>

                {step > 2 && (
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="text-xs font-semibold text-forest hover:underline"
                  >
                    Edit sessions
                  </button>
                )}
              </div>

              {step === 2 && (
                <div className="mt-6 space-y-4">
                  <div className="max-h-96 overflow-y-auto rounded-2xl border border-ink/10">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-paper text-ink/70">
                        <tr>
                          <th className="p-3 font-semibold">Subject</th>
                          <th className="p-3 font-semibold">Type</th>
                          <th className="p-3 font-semibold">Day</th>
                          <th className="p-3 font-semibold">Start</th>
                          <th className="p-3 font-semibold">End</th>
                          <th className="p-3 font-semibold">Room / Lab</th>
                          <th className="p-3 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink/8">
                        {sessions.map((session, index) => (
                          <tr key={session.id} className="hover:bg-paper/50">
                            <td className="p-2.5">
                              <input
                                type="text"
                                value={session.subject ?? ""}
                                onChange={(e) => updateSession(index, "subject", e.target.value)}
                                placeholder="Course name"
                                className="w-full rounded-lg border border-ink/15 px-2 py-1 text-xs"
                                aria-label={`Subject for row ${index + 1}`}
                              />
                            </td>
                            <td className="p-2.5">
                              <select
                                value={session.session_type ?? "lecture"}
                                onChange={(e) => updateSession(index, "session_type", e.target.value)}
                                className="rounded-lg border border-ink/15 px-2 py-1 text-xs capitalize"
                                aria-label={`Type for row ${index + 1}`}
                              >
                                {sessionTypes.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="p-2.5">
                              <select
                                value={session.day ?? "monday"}
                                onChange={(e) => updateSession(index, "day", e.target.value)}
                                className="rounded-lg border border-ink/15 px-2 py-1 text-xs capitalize"
                                aria-label={`Day for row ${index + 1}`}
                              >
                                {weekdays.map((w) => (
                                  <option key={w} value={w}>
                                    {w}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="p-2.5">
                              <input
                                type="time"
                                value={session.start_time?.slice(0, 5) ?? "09:00"}
                                onChange={(e) => updateSession(index, "start_time", e.target.value)}
                                className="rounded-lg border border-ink/15 px-1.5 py-1 text-xs"
                                aria-label={`Start time for row ${index + 1}`}
                              />
                            </td>
                            <td className="p-2.5">
                              <input
                                type="time"
                                value={session.end_time?.slice(0, 5) ?? "10:00"}
                                onChange={(e) => updateSession(index, "end_time", e.target.value)}
                                className="rounded-lg border border-ink/15 px-1.5 py-1 text-xs"
                                aria-label={`End time for row ${index + 1}`}
                              />
                            </td>
                            <td className="p-2.5">
                              <input
                                type="text"
                                value={session.room ?? ""}
                                onChange={(e) => updateSession(index, "room", e.target.value)}
                                placeholder="Optional"
                                className="w-24 rounded-lg border border-ink/15 px-2 py-1 text-xs"
                                aria-label={`Room for row ${index + 1}`}
                              />
                            </td>
                            <td className="p-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => removeSession(index)}
                                aria-label={`Remove row ${index + 1}`}
                                className="rounded p-1 text-ink/80 hover:text-red-700"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      onClick={addSession}
                      className="inline-flex items-center gap-1 rounded-xl border border-ink/15 bg-white px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-forest"
                    >
                      <Plus size={14} /> Add another class
                    </button>

                    <button
                      type="button"
                      disabled={!isTimetableValid}
                      onClick={() => setStep(3)}
                      className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#1b3b2e] disabled:opacity-45"
                    >
                      Confirm timetable ({sessions.length} classes) <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* STEP 3: Set Trip Preferences */}
          {step >= 3 && (
            <section
              aria-labelledby="step-pref-heading"
              className={`rounded-3xl border transition bg-white p-5 sm:p-7 shadow-sm ${
                step === 3 ? "border-forest" : "border-ink/10 opacity-95"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-forest text-xs font-bold text-white">
                    3
                  </span>
                  <div>
                    <h3 id="step-pref-heading" className="text-lg font-semibold text-ink">
                      Set your trip preferences
                    </h3>
                    <p className="text-xs text-ink/70">
                      Choose how long you want to visit home and your preferred travel window.
                    </p>
                  </div>
                </div>

                {step > 3 && (
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-xs font-semibold text-forest hover:underline"
                  >
                    Adjust preferences
                  </button>
                )}
              </div>

              {step === 3 && (
                <div className="mt-6 space-y-5">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className="text-xs font-medium text-ink">
                      Trip Duration
                      <select
                        value={duration}
                        onChange={(e) => setDuration(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs font-semibold text-ink"
                      >
                        {Array.from({ length: 20 }, (_, idx) => idx + 2).map((days) => (
                          <option key={days} value={days}>
                            {days} days
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs font-medium text-ink">
                      Earliest Departure
                      <input
                        type="date"
                        min={calendar.start_date}
                        max={calendar.end_date}
                        value={earliest}
                        onChange={(e) => setEarliest(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-ink/15 p-2 text-xs font-semibold text-ink"
                      />
                    </label>

                    <label className="text-xs font-medium text-ink">
                      Latest Return
                      <input
                        type="date"
                        min={calendar.start_date}
                        max={calendar.end_date}
                        value={latest}
                        onChange={(e) => setLatest(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-ink/15 p-2 text-xs font-semibold text-ink"
                      />
                    </label>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-paper/80 p-3.5">
                      <input
                        type="checkbox"
                        checked={blockOnExams}
                        onChange={(e) => setBlockOnExams(e.target.checked)}
                        className="mt-0.5 accent-[#294b3d]"
                      />
                      <span className="text-xs">
                        <strong className="block font-semibold text-ink">Avoid examinations</strong>
                        <span className="text-ink/70">
                          Windows overlapping MIT Manipal Mid-Term or End-Term exams will be excluded.
                        </span>
                      </span>
                    </label>

                    <div>
                      <span className="text-xs font-semibold text-ink">Excluded travel dates (optional)</span>
                      <div className="mt-1.5 flex gap-2">
                        <input
                          type="date"
                          min={calendar.start_date}
                          max={calendar.end_date}
                          value={excludedDraft}
                          onChange={(e) => setExcludedDraft(e.target.value)}
                          aria-label="Add excluded travel date"
                          className="min-w-0 flex-1 rounded-xl border border-ink/15 p-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={addExcludedDate}
                          disabled={!excludedDraft}
                          className="inline-flex items-center gap-1 rounded-xl border border-ink/15 px-3 text-xs font-semibold disabled:opacity-40"
                        >
                          <Plus size={13} /> Add
                        </button>
                      </div>
                      {excluded.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {excluded.map((d) => (
                            <span key={d} className="inline-flex items-center gap-1 rounded-full bg-paper px-2.5 py-1 text-[11px] text-ink">
                              {d}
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

                  {preferenceErrors.length > 0 && (
                    <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
                      <strong>Check these trip details:</strong>
                      <ul className="mt-1 list-inside list-disc space-y-0.5">
                        {preferenceErrors.map((err) => (
                          <li key={err}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {optimizeError && (
                    <p role="alert" className="rounded-xl bg-[#fff1ef] px-4 py-3 text-xs font-medium text-[#9e423a]">
                      {optimizeError}
                    </p>
                  )}

                  <div className="flex flex-col gap-3 border-t border-ink/8 pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-ink/70">
                      Ranked deterministically from MIT Manipal academic calendar. No account required.
                    </p>
                    <button
                      type="button"
                      disabled={optimizing}
                      onClick={handleFindDates}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1b3b2e] disabled:opacity-50"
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

          {/* STEP 4: Top 5 Results Display */}
          {step === 4 && result && (
            <section
              aria-labelledby="results-heading"
              className="rounded-3xl border border-forest bg-white p-5 sm:p-7 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-4">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-forest">
                    {result.calendar_name}
                  </span>
                  <h3 id="results-heading" className="text-2xl font-bold tracking-tight text-ink">
                    Top 5 Travel Windows
                  </h3>
                  <p className="text-xs text-ink/70">
                    Evaluated {result.windows_evaluated} windows ({result.windows_rejected} excluded due to exam or date constraints).
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 px-4 py-2 text-xs font-semibold text-ink hover:border-forest"
                  >
                    <RefreshCw size={12} /> Search another trip
                  </button>
                </div>
              </div>

              {result.recommendations.length === 0 ? (
                <div role="status" className="mt-6 rounded-2xl bg-amber-50 p-6 text-sm text-amber-900">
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
                    const totalClasses = rec.missed_lectures + rec.missed_tutorials;

                    return (
                      <article
                        key={rec.rank}
                        className={`rounded-2xl border p-4 sm:p-5 transition ${
                          isSelected ? "border-forest/60 bg-[#f7f9f5] shadow-sm" : "border-ink/10 bg-white"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <span className="inline-flex items-center rounded-full bg-forest px-2.5 py-0.5 text-xs font-bold text-white">
                              Option {rec.rank}
                            </span>
                            <h4 className="mt-1.5 text-lg font-bold text-ink">
                              {rec.departure_date} → {rec.return_date}
                            </h4>
                            <p className="text-xs text-ink/70">
                              {rec.duration_days} calendar days
                            </p>
                          </div>

                          <div className="text-right">
                            <span className="text-xl font-bold text-forest">{rec.weighted_penalty}</span>
                            <p className="text-[11px] font-medium text-ink/80">weighted penalty</p>
                          </div>
                        </div>

                        {/* Breakdown Metrics */}
                        <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                          <div className="rounded-xl bg-white p-2.5 border border-ink/8">
                            <span className="block text-[10px] uppercase font-semibold text-ink/80">Classes missed</span>
                            <strong className="text-sm text-ink">{totalClasses}</strong>
                          </div>
                          <div className="rounded-xl bg-white p-2.5 border border-ink/8">
                            <span className="block text-[10px] uppercase font-semibold text-ink/80">Labs missed</span>
                            <strong className="text-sm text-ink">{rec.missed_practicals}</strong>
                          </div>
                          <div className="rounded-xl bg-white p-2.5 border border-ink/8">
                            <span className="block text-[10px] uppercase font-semibold text-ink/80">Other events</span>
                            <strong className="text-sm text-ink">{rec.missed_assessments}</strong>
                          </div>
                          <div className="rounded-xl bg-white p-2.5 border border-ink/8">
                            <span className="block text-[10px] uppercase font-semibold text-ink/80">Total sessions</span>
                            <strong className="text-sm text-ink">{rec.missed_sessions.length}</strong>
                          </div>
                        </div>

                        {/* Explanation */}
                        <p className="mt-3 text-xs leading-5 text-ink/80">
                          {rec.explanation}
                        </p>

                        {/* Actions */}
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-ink/8 pt-3 text-xs">
                          <label className="flex items-center gap-1.5 text-ink/70 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isCompared}
                              onChange={() => toggleCompare(rec.rank)}
                              className="accent-[#294b3d]"
                            />
                            Compare
                          </label>

                          <button
                            type="button"
                            onClick={() => setSelectedRank(isSelected ? null : rec.rank)}
                            className="inline-flex items-center gap-1 font-semibold text-forest hover:underline"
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

                        {/* Detailed Sessions Drawer */}
                        {isSelected && (
                          <div className="mt-3.5 rounded-xl border border-ink/10 bg-white p-3 text-xs">
                            <h5 className="font-semibold text-ink mb-2">Missed Classes &amp; Labs</h5>
                            {rec.missed_sessions.length === 0 ? (
                              <p className="text-forest font-medium">
                                No classes or labs fall within this travel window!
                              </p>
                            ) : (
                              <div className="divide-y divide-ink/8">
                                {rec.missed_sessions.map((ms, idx) => (
                                  <div key={`${ms.session_id}-${idx}`} className="py-2 flex justify-between gap-2">
                                    <div>
                                      <strong className="text-ink">{ms.subject}</strong>
                                      <span className="ml-1 text-[11px] text-ink/80 capitalize">
                                        ({ms.session_type})
                                      </span>
                                      <p className="text-[11px] text-ink/80">
                                        Date: {ms.date} · {ms.start_time.slice(0, 5)}–{ms.end_time.slice(0, 5)}
                                      </p>
                                    </div>
                                    <span className="text-[11px] font-medium text-ink/80">
                                      weight {ms.weight}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Side-by-side comparison table */}
              {compareRanks.length >= 2 && (
                <div className="mt-7 overflow-x-auto rounded-2xl border border-ink/10 bg-white p-4">
                  <h4 className="font-semibold text-sm mb-3">Compare Selected Windows</h4>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-paper text-ink/70">
                      <tr>
                        <th className="p-2.5 font-semibold">Window</th>
                        <th className="p-2.5 font-semibold">Days</th>
                        <th className="p-2.5 font-semibold">Classes</th>
                        <th className="p-2.5 font-semibold">Labs</th>
                        <th className="p-2.5 font-semibold">Other</th>
                        <th className="p-2.5 font-semibold">Penalty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/8">
                      {result.recommendations
                        .filter((r) => compareRanks.includes(r.rank))
                        .map((r) => (
                          <tr key={r.rank}>
                            <td className="p-2.5 font-semibold text-ink">
                              Option {r.rank}: {r.departure_date} → {r.return_date}
                            </td>
                            <td className="p-2.5">{r.duration_days}</td>
                            <td className="p-2.5">{r.missed_lectures + r.missed_tutorials}</td>
                            <td className="p-2.5">{r.missed_practicals}</td>
                            <td className="p-2.5">{r.missed_assessments}</td>
                            <td className="p-2.5 font-bold text-forest">{r.weighted_penalty}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Optional account save note */}
              <div className="mt-8 rounded-2xl border border-ink/10 bg-paper p-4 text-xs text-ink/70 flex flex-wrap items-center justify-between gap-3">
                <p>
                  Happy with your dates? Sign in to save this plan to your account, or keep traveling anonymously.
                </p>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-white px-3.5 py-1.5 font-semibold text-forest hover:border-forest"
                >
                  <Bookmark size={13} /> Sign in to save
                </Link>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
