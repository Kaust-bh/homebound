"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  FileUp,
  FolderOpen,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { TimetablePreview } from "@/components/TimetablePreview";
import { SessionDraft } from "@/lib/extraction";
import {
  deleteTimetable,
  getActiveSemester,
  getActiveTimetable,
  getTimetableById,
  listSemesters,
  listTimetables,
  replaceSessions,
  saveExtractedTimetable,
  SemesterRecord,
  setActiveSemester,
  setActiveTimetable,
  TimetableRecord,
} from "@/lib/db";

const sampleSchedule: SessionDraft[] = [
  {
    id: "sample-dl-01",
    subject: "Deep Learning",
    subject_code: "CS3101",
    day: "monday",
    start_time: "09:00",
    end_time: "10:00",
    session_type: "lecture",
    room: "AB5 204",
    faculty: "Dr. Rao",
    parent_section: "Section H",
    lab_batch: "both",
    original_subgroup: "Section H",
    warnings: [],
  },
  {
    id: "sample-dl-02",
    subject: "Deep Learning",
    subject_code: "CS3101",
    day: "tuesday",
    start_time: "10:00",
    end_time: "11:00",
    session_type: "lecture",
    room: "AB5 204",
    faculty: "Dr. Rao",
    parent_section: "Section H",
    lab_batch: "both",
    original_subgroup: "Section H",
    warnings: [],
  },
  {
    id: "sample-cn-01",
    subject: "Computer Networks",
    subject_code: "CS3102",
    day: "wednesday",
    start_time: "11:00",
    end_time: "12:00",
    session_type: "lecture",
    room: "AB5 301",
    faculty: "Prof. Sharma",
    parent_section: "Section H",
    lab_batch: "both",
    original_subgroup: "Section H",
    warnings: [],
  },
  {
    id: "sample-cn-lab",
    subject: "Computer Networks Lab",
    subject_code: "CS3103",
    day: "thursday",
    start_time: "14:00",
    end_time: "17:00",
    session_type: "practical",
    room: "Lab 3",
    faculty: "Prof. Sharma",
    parent_section: "Section H",
    lab_batch: "1",
    original_subgroup: "H1",
    warnings: [],
  },
  {
    id: "sample-se-01",
    subject: "Software Engineering",
    subject_code: "CS3104",
    day: "friday",
    start_time: "09:00",
    end_time: "10:00",
    session_type: "lecture",
    room: "AB5 204",
    faculty: "Dr. Nayak",
    parent_section: "Section H",
    lab_batch: "both",
    original_subgroup: "Section H",
    warnings: [],
  },
];

export default function TimetablePage() {
  const router = useRouter();
  const [activeSemester, setActiveSemesterState] = useState<SemesterRecord | null>(null);
  const [activeTimetable, setActiveTimetableState] = useState<TimetableRecord | null>(null);
  const [timetables, setTimetables] = useState<TimetableRecord[]>([]);
  const [sessions, setSessions] = useState<SessionDraft[]>([]);
  const [studentLabBatch, setStudentLabBatch] = useState<"all" | "1" | "2">("all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "unsaved">("saved");
  const [isDirty, setIsDirty] = useState(false);
  const [error, setError] = useState("");

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const semester = await getActiveSemester();
      setActiveSemesterState(semester);

      if (semester) {
        const allTimetables = await listTimetables(semester.id);
        setTimetables(allTimetables);

        const activeTt = await getActiveTimetable(semester.id);
        if (activeTt) {
          setActiveTimetableState(activeTt.timetable);
          setSessions(activeTt.sessions);
          if (activeTt.timetable.lab_batch === "1" || activeTt.timetable.lab_batch === "2") {
            setStudentLabBatch(activeTt.timetable.lab_batch);
          } else {
            setStudentLabBatch("all");
          }
        } else {
          setActiveTimetableState(null);
          setSessions([]);
        }
      } else {
        setActiveTimetableState(null);
        setSessions([]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load timetable data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleSwitchTimetable(timetableId: string) {
    if (activeTimetable?.id === timetableId) return;
    setSaving(true);
    try {
      await setActiveTimetable(timetableId);
      const target = await getTimetableById(timetableId);
      if (target) {
        setActiveTimetableState(target.timetable);
        setSessions(target.sessions);
        if (target.timetable.lab_batch === "1" || target.timetable.lab_batch === "2") {
          setStudentLabBatch(target.timetable.lab_batch);
        } else {
          setStudentLabBatch("all");
        }
        setIsDirty(false);
        setSaveStatus("saved");
      }
      const all = await listTimetables(activeSemester?.id);
      setTimetables(all);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to switch timetable.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteActiveTimetable() {
    if (!activeTimetable) return;
    const confirmed = window.confirm(`Delete "${activeTimetable.name}" and its classes from this device?`);
    if (!confirmed) return;

    setSaving(true);
    try {
      await deleteTimetable(activeTimetable.id);
      await loadData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to delete timetable.");
      setSaving(false);
    }
  }

  async function handleLoadSample() {
    setSaving(true);
    try {
      const res = await saveExtractedTimetable({
        institutionId: activeSemester?.institution_id || "mit_manipal",
        semesterId: activeSemester?.id,
        name: "Sample 5th Sem Timetable",
        labBatch: "1",
        sessions: sampleSchedule,
      });
      setActiveTimetableState(res.timetable);
      setSessions(res.sessions);
      setStudentLabBatch("1");
      const all = await listTimetables(res.timetable.semester_id);
      setTimetables(all);
      setIsDirty(false);
      setSaveStatus("saved");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load sample schedule.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdits() {
    if (!activeTimetable) return;
    setSaving(true);
    setSaveStatus("saving");
    try {
      const updated = await replaceSessions(activeTimetable.id, sessions, activeTimetable.revision);
      setActiveTimetableState(updated.timetable);
      setSessions(updated.sessions);
      setIsDirty(false);
      setSaveStatus("saved");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to save timetable changes.");
      setSaveStatus("unsaved");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmAndPlan() {
    if (isDirty && activeTimetable) {
      await handleSaveEdits();
    }
    router.push("/planning");
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <SiteHeader />

      <main className="flex-1 px-5 py-8 sm:px-8">
        <div className="mx-auto max-w-6xl">
          {/* Header with Title & Quick Actions */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink/8 pb-6 dark:border-white/10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.16em] text-forest dark:text-lime">
                Device Storage · Local Timetable Library
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink dark:text-dark-ink sm:text-4xl">
                Weekly Timetable Review
              </h1>
              <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                {activeSemester?.name || "Even Semester 2026-27"} · MIT Manipal
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  saveStatus === "saved"
                    ? "bg-forest/10 text-forest dark:bg-lime/20 dark:text-lime"
                    : saveStatus === "saving"
                    ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                    : "bg-rose-500/15 text-rose-800 dark:text-rose-300"
                }`}
              >
                {saveStatus === "saved" && <CheckCircle2 size={13} />}
                {saveStatus === "saving" && <LoaderCircle size={13} className="animate-spin" />}
                {saveStatus === "saved"
                  ? "Saved on device"
                  : saveStatus === "saving"
                  ? "Saving changes…"
                  : "Unsaved changes"}
              </span>

              <Link
                href="/upload"
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white px-4 py-2 text-xs font-semibold text-ink shadow-2xs transition hover:border-forest dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink dark:hover:border-lime"
              >
                <Plus size={14} /> New Timetable
              </Link>

              {sessions.length > 0 && (
                <button
                  type="button"
                  onClick={handleConfirmAndPlan}
                  className="inline-flex items-center gap-1.5 rounded-full bg-forest px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
                >
                  <Sparkles size={14} /> Plan Travel <ArrowRight size={14} />
                </button>
              )}
            </div>
          </div>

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
              <LoaderCircle size={20} className="animate-spin text-forest dark:text-lime" /> Loading your timetable…
            </div>
          ) : sessions.length === 0 ? (
            /* Empty State: No timetable saved yet */
            <div className="mt-10 rounded-3xl border border-dashed border-ink/20 bg-white p-8 text-center shadow-xs dark:border-white/15 dark:bg-dark-surface sm:p-14">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-forest/10 text-forest dark:bg-lime/20 dark:text-lime">
                <Calendar size={28} />
              </span>
              <h2 className="mt-5 text-2xl font-bold tracking-tight text-ink dark:text-dark-ink">
                No timetable saved on this device
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-ink/75 dark:text-dark-muted">
                Upload your weekly class schedule to review your sessions in a weekly grid and find optimal dates to visit home.
              </p>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
                <Link
                  href="/upload"
                  className="inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
                >
                  <FileUp size={16} /> Upload your timetable
                </Link>
                <button
                  type="button"
                  onClick={handleLoadSample}
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-full border border-ink/15 bg-paper px-5 py-3 text-sm font-semibold text-ink transition hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
                >
                  <Sparkles size={16} /> Try sample schedule
                </button>
              </div>
            </div>
          ) : (
            /* Timetable Visual Grid & Management */
            <div className="mt-8 space-y-6">
              {/* Timetable Switcher Bar if multiple exist */}
              {timetables.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-white p-4 shadow-2xs dark:border-white/10 dark:bg-dark-surface">
                  <div className="flex items-center gap-2">
                    <FolderOpen size={16} className="text-forest dark:text-lime" />
                    <span className="text-xs font-bold text-ink dark:text-dark-ink">Saved Timetables:</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {timetables.map((tt) => {
                      const isCurrent = tt.id === activeTimetable?.id;
                      return (
                        <button
                          key={tt.id}
                          type="button"
                          onClick={() => handleSwitchTimetable(tt.id)}
                          className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                            isCurrent
                              ? "bg-forest text-lime shadow-2xs"
                              : "border border-ink/15 bg-paper text-ink/75 hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-muted dark:hover:border-lime"
                          }`}
                        >
                          {tt.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Active Timetable Details & Delete Button */}
              <div className="flex items-center justify-between px-1 text-xs text-ink/70 dark:text-dark-muted">
                <span>
                  Showing <strong>{activeTimetable?.name || "Current Schedule"}</strong> · {sessions.length} class
                  {sessions.length === 1 ? "" : "es"}
                </span>
                <button
                  type="button"
                  onClick={handleDeleteActiveTimetable}
                  className="inline-flex items-center gap-1 text-rose-700 hover:underline dark:text-rose-400"
                >
                  <Trash2 size={13} /> Delete this timetable
                </button>
              </div>

              {/* Primary Visual Timetable Review Grid */}
              <TimetablePreview
                sessions={sessions}
                onSessionsChange={(next) => {
                  setSessions(next);
                  setIsDirty(true);
                  setSaveStatus("unsaved");
                }}
                onConfirm={handleConfirmAndPlan}
                confirmLabel="Confirm & Plan Travel"
                confirming={saving}
                isDirty={isDirty}
                onSaveEdits={handleSaveEdits}
                saving={saving}
                studentLabBatch={studentLabBatch}
                onLabBatchChange={setStudentLabBatch}
              />
            </div>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
