"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  Save,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  canVerifyCalendar,
  canVerifyTimetable,
  EventDraft,
  EventType,
  ExtractionRecord,
  ExtractionVerification,
  SessionDraft,
} from "@/lib/extraction";
import { apiFetch, supabase } from "@/lib/supabase";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";
import { TimetablePreview } from "@/components/TimetablePreview";

export default function ExtractionReviewPage() {
  const params = useParams<{ id: string }>();
  const [record, setRecord] = useState<ExtractionRecord | null>(null);
  const [sessions, setSessions] = useState<SessionDraft[]>([]);
  const [events, setEvents] = useState<EventDraft[]>([]);
  const [studentLabBatch, setStudentLabBatch] = useState<"all" | "1" | "2">("all");
  const [verification, setVerification] = useState<ExtractionVerification | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    // Check optional batch passed from /upload
    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      const b = searchParams.get("batch");
      if (b === "1" || b === "2") {
        setStudentLabBatch(b);
      }
    }

    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) {
        window.location.assign("/login");
        return;
      }
      return apiFetch(`/api/extraction/${params.id}`)
        .then(async (response) => {
          const body = await response.json();
          if (!response.ok) throw new Error(body.detail ?? "This review could not be loaded.");
          const extracted = body as ExtractionRecord;
          setRecord(extracted);
          setSessions(extracted.sessions);
          setEvents(extracted.events);
          if (extracted.status === "verified") {
            setVerification({
              extraction_id: extracted.id,
              status: "verified",
              sessions: extracted.verified_sessions,
              events: extracted.verified_events,
            });
          }
        })
        .catch((cause: unknown) =>
          setError(cause instanceof Error ? cause.message : "The API could not be reached.")
        )
        .finally(() => setLoading(false));
    });
  }, [params.id]);

  async function persistCorrections(): Promise<boolean> {
    if (!record) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const correction = record.kind === "timetable" ? { sessions } : { events };
      const response = await apiFetch(`/api/extraction/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(correction),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.detail || "Could not save your corrections.");
      }
      setRecord(body as ExtractionRecord);
      setDirty(false);
      setNotice("Your corrections are saved.");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your corrections.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function confirmTimetableAndNavigate() {
    if (!record) return;

    // 1. Validation check
    if (sessions.length === 0) {
      setError("Please add at least one class session before confirming.");
      return;
    }

    const invalid = sessions.filter((s) => {
      const hasSubject = Boolean(s.subject?.trim());
      const hasStart = Boolean(s.start_time);
      const hasEnd = Boolean(s.end_time);
      const validTimes = hasStart && hasEnd && s.start_time! < s.end_time!;
      return !hasSubject || !validTimes;
    });

    if (invalid.length > 0) {
      setError(
        `Cannot confirm data: ${invalid.length} session(s) are missing required fields (subject name, valid times). Please edit them before confirming.`
      );
      return;
    }

    setBusy(true);
    setError("");
    setNotice("Saving corrections and confirming timetable...");

    try {
      // 2. Persist any pending edits if dirty
      if (dirty) {
        const patchRes = await apiFetch(`/api/extraction/${record.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessions }),
        });
        const patchBody = await patchRes.json();
        if (!patchRes.ok) {
          throw new Error(patchBody.detail || "Could not save timetable corrections.");
        }
        setRecord(patchBody as ExtractionRecord);
        setDirty(false);
      }

      // 3. Verify on backend
      const verifyRes = await apiFetch(`/api/extraction/${record.id}/verify`, {
        method: "POST",
      });
      const verifyBody = await verifyRes.json();
      if (!verifyRes.ok) {
        throw new Error(verifyBody.detail || "Verification failed. Please review entries.");
      }

      setVerification(verifyBody as ExtractionVerification);
      setRecord((cur) => (cur ? { ...cur, status: "verified" } : cur));
      setNotice("Verified! Timetable confirmed successfully. Taking you to travel planning...");

      // 4. Navigate to next step
      const targetSemesterId = verifyBody.semester_id || record.semester_id;
      const targetUrl = targetSemesterId
        ? `/semesters/${targetSemesterId}/plan`
        : "/dashboard";

      setTimeout(() => {
        window.location.assign(targetUrl);
      }, 500);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Confirmation failed.");
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-dark-bg dark:text-dark-ink">
        <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
          <div className="mx-auto flex max-w-5xl items-center justify-between">
            <Link href="/upload" className="text-xs font-semibold text-forest dark:text-lime">
              ← Uploads
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <div className="flex flex-1 items-center justify-center gap-3 p-10 text-xs text-ink/70 dark:text-dark-muted">
          <LoaderCircle className="animate-spin" size={18} /> Preparing your timetable review…
        </div>
        <SiteFooter />
      </div>
    );
  }

  if (!record) {
    return (
      <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-dark-bg dark:text-dark-ink">
        <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
          <div className="mx-auto flex max-w-5xl items-center justify-between">
            <Link href="/upload" className="text-xs font-semibold text-forest dark:text-lime">
              ← Uploads
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <div className="flex-1 p-10">
          <p role="alert" className="text-xs text-rose-700 dark:text-rose-400">
            {error || "This extraction could not be found."}
          </p>
        </div>
        <SiteFooter />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <Link
            href="/upload"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest transition hover:underline dark:text-lime"
          >
            <ArrowLeft size={14} /> Back to Uploads
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 px-5 py-8 sm:px-8">
        <div className="mx-auto max-w-5xl">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink/8 pb-6 dark:border-white/10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.16em] text-forest dark:text-lime">
                Step 2 · Visual Timetable Review
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink dark:text-dark-ink sm:text-4xl">
                Review your {record.kind === "timetable" ? "weekly timetable" : "calendar"}.
              </h1>
              <p className="mt-2 text-xs text-ink/70 dark:text-dark-muted">
                {record.file_name} · {sessions.length} extracted class
                {sessions.length === 1 ? "" : "es"}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Link
                href="/dashboard"
                className="text-xs font-semibold text-forest hover:underline dark:text-lime"
              >
                My Semesters
              </Link>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  verification
                    ? "bg-forest/10 text-forest dark:bg-forest/30 dark:text-lime"
                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                }`}
              >
                {verification ? "Verified" : "Needs Review"}
              </span>
            </div>
          </div>

          {/* Privacy & Verification Note */}
          <div className="mt-6 flex gap-3 rounded-2xl border border-ink/10 bg-white p-4 text-xs leading-6 text-ink/80 shadow-2xs dark:border-white/10 dark:bg-dark-surface dark:text-dark-muted">
            <ShieldCheck className="mt-0.5 shrink-0 text-forest dark:text-lime" size={18} />
            <p>
              Review your extracted weekly classes below. Click any class block to inspect, edit details, or assign lab batches. Once confirmed, your timetable combines with MIT Manipal&apos;s academic calendar to calculate optimal travel windows.
            </p>
          </div>

          {/* Feedback Alerts */}
          {error && (
            <div
              role="alert"
              className="mt-5 rounded-2xl border border-rose-300/40 bg-rose-500/10 p-4 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-200"
            >
              <p className="font-semibold">{error}</p>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mt-5 rounded-2xl border border-forest/20 bg-forest/5 p-4 text-xs text-forest dark:border-lime/30 dark:bg-forest/20 dark:text-lime"
            >
              <p className="font-semibold">{notice}</p>
            </div>
          )}

          {/* Verified Success Card */}
          {verification && (
            <section
              aria-label="Verification success"
              className="mt-6 flex flex-col gap-4 rounded-2xl border border-forest/20 bg-white p-5 shadow-2xs dark:border-lime/30 dark:bg-dark-surface sm:flex-row sm:items-center sm:justify-between sm:p-6"
            >
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 shrink-0 text-forest dark:text-lime" size={20} />
                <div>
                  <h2 className="text-sm font-bold text-ink dark:text-dark-ink">
                    Verified and ready for planning
                  </h2>
                  <p className="mt-1 text-xs leading-5 text-ink/70 dark:text-dark-muted">
                    Your timetable has been confirmed and verified against Homebound&apos;s data model.
                  </p>
                </div>
              </div>
              <Link
                href={
                  record.semester_id
                    ? `/semesters/${record.semester_id}/plan`
                    : "/dashboard"
                }
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1b3b2e] dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
              >
                Go to Semester Planning <ArrowRight size={14} />
              </Link>
            </section>
          )}

          {/* PRIMARY REVIEW INTERFACE: Visual Weekly Timetable Grid */}
          {record.kind === "timetable" ? (
            <div className="mt-8">
              <TimetablePreview
                sessions={sessions}
                onSessionsChange={(next) => {
                  setSessions(next);
                  setDirty(true);
                  setVerification(null);
                }}
                onConfirm={confirmTimetableAndNavigate}
                confirmLabel="Confirm Data"
                confirming={busy}
                isDirty={dirty}
                onSaveEdits={persistCorrections}
                saving={busy}
                externalWarnings={record.warnings}
                studentLabBatch={studentLabBatch}
                onLabBatchChange={setStudentLabBatch}
              />
            </div>
          ) : (
            /* Legacy Calendar fallback if old record is accessed */
            <div className="mt-8 space-y-4">
              <p className="text-xs text-ink/70 dark:text-dark-muted">
                Legacy academic calendar document. Central MIT Manipal calendar is normally applied automatically.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={persistCorrections}
                  disabled={busy || !dirty}
                  className="rounded-full border border-ink/15 bg-white px-4 py-2 text-xs font-semibold text-ink dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
                >
                  <Save size={13} className="mr-1.5 inline" /> Save Events
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
