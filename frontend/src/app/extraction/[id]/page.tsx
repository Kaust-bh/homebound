"use client";

import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, CircleAlert, LoaderCircle, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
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
  SessionType,
  Weekday,
} from "@/lib/extraction";
import { apiFetch, supabase } from "@/lib/supabase";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";

const weekdays: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const sessionTypes: SessionType[] = ["lecture", "tutorial", "practical", "quiz", "assignment", "examination"];
const eventTypes: EventType[] = ["holiday", "quiz", "assignment", "examination", "other"];

export default function ExtractionReviewPage() {
  const params = useParams<{ id: string }>();
  const [record, setRecord] = useState<ExtractionRecord | null>(null);
  const [sessions, setSessions] = useState<SessionDraft[]>([]);
  const [events, setEvents] = useState<EventDraft[]>([]);
  const [verification, setVerification] = useState<ExtractionVerification | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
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

  const ready = useMemo(
    () =>
      record?.kind === "timetable"
        ? canVerifyTimetable(sessions)
        : record?.kind === "calendar"
        ? canVerifyCalendar(events)
        : false,
    [record, sessions, events]
  );

  function updateSession(index: number, field: keyof SessionDraft, value: any) {
    setSessions((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: value || null, warnings: [] } : item
      )
    );
    setVerification(null);
    setDirty(true);
  }

  function updateEvent(index: number, field: keyof EventDraft, value: string) {
    setEvents((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: value || null, warnings: [] } : item
      )
    );
    setVerification(null);
    setDirty(true);
  }

  function addSession() {
    setSessions((current) => [
      ...current,
      {
        id: `manual-${crypto.randomUUID()}`,
        session_type: "lecture",
        day: "monday",
        start_time: "09:00",
        end_time: "10:00",
        lab_batch: "both",
        warnings: [],
      },
    ]);
    setVerification(null);
    setDirty(true);
  }

  function addEvent() {
    setEvents((current) => [...current, { id: `manual-${crypto.randomUUID()}`, warnings: [] }]);
    setVerification(null);
    setDirty(true);
  }

  async function persistCorrections() {
    if (!record) return false;
    if (!dirty) return true;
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
      if (!response.ok) throw new Error(detailMessage(body.detail) || "Could not save your corrections.");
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

  async function verify() {
    if (!record || !ready) return;
    const saved = await persistCorrections();
    if (!saved) return;
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch(`/api/extraction/${record.id}/verify`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(
          detailMessage(body.detail) || "Please correct the highlighted information before confirming."
        );
      }
      setVerification(body as ExtractionVerification);
      setRecord((current) => (current ? { ...current, status: "verified" } : current));
      setNotice("Verified. This structured data is ready for Homebound planning.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not verify this data.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-dark-bg dark:text-dark-ink">
        <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
          <div className="mx-auto flex max-w-4xl items-center justify-between">
            <Link href="/upload" className="text-xs font-semibold text-forest dark:text-lime">
              ← Uploads
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <div className="flex flex-1 items-center justify-center gap-3 p-10 text-xs text-ink/70 dark:text-dark-muted">
          <LoaderCircle className="animate-spin" size={18} /> Preparing your review…
        </div>
        <SiteFooter />
      </div>
    );
  }

  if (!record) {
    return (
      <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-dark-bg dark:text-dark-ink">
        <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
          <div className="mx-auto flex max-w-4xl items-center justify-between">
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
        <div className="mx-auto flex max-w-4xl items-center justify-between">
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
        <div className="mx-auto max-w-4xl">
          <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-ink/8 pb-6 dark:border-white/10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.16em] text-forest dark:text-lime">
                Step 2 · Check Every Detail
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink dark:text-dark-ink sm:text-4xl">
                Review your {record.kind === "timetable" ? "timetable" : "calendar"}.
              </h1>
              <p className="mt-2 text-xs text-ink/70 dark:text-dark-muted">
                {record.file_name} ·{" "}
                {record.kind === "timetable" ? sessions.length : events.length} extracted entr
                {(record.kind === "timetable" ? sessions.length : events.length) === 1 ? "y" : "ies"}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Link href="/dashboard" className="text-xs font-semibold text-forest hover:underline dark:text-lime">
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

          <div className="mt-6 flex gap-3 rounded-2xl border border-ink/10 bg-white p-4 text-xs leading-6 text-ink/80 shadow-2xs dark:border-white/10 dark:bg-dark-surface dark:text-dark-muted">
            <ShieldCheck className="mt-0.5 shrink-0 text-forest dark:text-lime" size={18} />
            <p>
              Document extraction can miss details or read a layout incorrectly. Check each entry and correct anything that looks wrong. Nothing is used for planning until you confirm.
            </p>
          </div>

          {record.warnings.length > 0 && (
            <section className="mt-5 rounded-2xl border border-amber-300/40 bg-amber-500/10 p-4 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
              <h2 className="flex items-center gap-2 font-bold text-amber-950 dark:text-amber-100">
                <CircleAlert size={16} /> {record.warnings.length} Extraction Note
                {record.warnings.length === 1 ? "" : "s"}
              </h2>
              <ul className="mt-2 space-y-1.5 list-inside list-disc">
                {record.warnings.map((warning, index) => (
                  <li key={`${warning.code}-${index}`} className="leading-5">
                    {warning.message}
                    {warning.source?.page
                      ? ` · page ${warning.source.page}`
                      : warning.source?.sheet
                      ? ` · ${warning.source.sheet}${warning.source.row ? `, row ${warning.source.row}` : ""}`
                      : ""}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {record.kind === "timetable" ? (
            <>
              <div className="mt-8 flex items-center justify-between border-b border-ink/8 pb-3 dark:border-white/10">
                <div>
                  <h2 className="text-lg font-bold text-ink dark:text-dark-ink">Class Sessions</h2>
                  <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                    Recurring weekly or tied to a specific date.
                  </p>
                </div>
                <button
                  onClick={addSession}
                  className="inline-flex items-center gap-1.5 rounded-full border border-forest/20 bg-forest/5 px-4 py-2 text-xs font-semibold text-forest transition hover:bg-forest/10 dark:border-forest/40 dark:bg-forest/20 dark:text-lime"
                >
                  <Plus size={15} /> Add Session
                </button>
              </div>
              <div className="mt-4 space-y-4">
                {sessions.length === 0 && (
                  <EmptyNotice text="No timetable rows were extracted. Add your first session here." />
                )}
                {sessions.map((session, index) => (
                  <SessionCard
                    key={session.id}
                    session={session}
                    index={index}
                    onChange={updateSession}
                    onDelete={() => {
                      setSessions((current) => current.filter((_, itemIndex) => itemIndex !== index));
                      setVerification(null);
                      setDirty(true);
                    }}
                  />
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="mt-8 flex items-center justify-between border-b border-ink/8 pb-3 dark:border-white/10">
                <div>
                  <h2 className="text-lg font-bold text-ink dark:text-dark-ink">Academic Events</h2>
                  <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                    Review the full date range for each event.
                  </p>
                </div>
                <button
                  onClick={addEvent}
                  className="inline-flex items-center gap-1.5 rounded-full border border-forest/20 bg-forest/5 px-4 py-2 text-xs font-semibold text-forest transition hover:bg-forest/10 dark:border-forest/40 dark:bg-forest/20 dark:text-lime"
                >
                  <Plus size={15} /> Add Event
                </button>
              </div>
              <div className="mt-4 space-y-4">
                {events.length === 0 && (
                  <EmptyNotice text="No dated events were extracted. Add a holiday, exam or deadline here." />
                )}
                {events.map((event, index) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    index={index}
                    onChange={updateEvent}
                    onDelete={() => {
                      setEvents((current) => current.filter((_, itemIndex) => itemIndex !== index));
                      setVerification(null);
                      setDirty(true);
                    }}
                  />
                ))}
              </div>
            </>
          )}

          {error && (
            <p
              role="alert"
              className="mt-5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200"
            >
              {error}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="mt-5 rounded-xl border border-forest/20 bg-forest/10 px-4 py-3 text-xs font-semibold text-forest dark:border-lime/30 dark:bg-forest/30 dark:text-lime"
            >
              {notice}
            </p>
          )}

          {verification && (
            <section className="mt-7 rounded-2xl border border-forest/20 bg-white p-5 shadow-2xs dark:border-lime/30 dark:bg-dark-surface sm:p-6">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 shrink-0 text-forest dark:text-lime" size={20} />
                <div>
                  <h2 className="text-sm font-bold text-ink dark:text-dark-ink">Verified and ready for planning</h2>
                  <p className="mt-1 text-xs leading-6 text-ink/70 dark:text-dark-muted">
                    Your corrected entries match Homebound&apos;s data model. You can still make changes; any modification will need to be re-verified.
                  </p>
                </div>
              </div>
            </section>
          )}

          <div className="sticky bottom-0 -mx-5 mt-9 border-t border-ink/10 bg-paper/95 px-5 py-4 backdrop-blur-md dark:border-white/10 dark:bg-dark-bg/95 sm:-mx-8 sm:px-8">
            <div className="mx-auto flex max-w-4xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-ink/70 dark:text-dark-muted">
                {ready
                  ? "All required fields are present. Confirm after reviewing entries."
                  : "Complete every required field to confirm this document."}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={persistCorrections}
                  disabled={busy || !dirty}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-ink/15 bg-white px-4 py-2.5 text-xs font-semibold text-ink transition hover:border-forest disabled:opacity-40 dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink sm:flex-none"
                >
                  <Save size={14} /> Save Edits
                </button>
                <button
                  onClick={verify}
                  disabled={!ready || busy}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1b3b2e] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850] sm:flex-none"
                >
                  {busy ? <LoaderCircle size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}{" "}
                  Confirm Data
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

function SessionCard({
  session,
  index,
  onChange,
  onDelete,
}: {
  session: SessionDraft;
  index: number;
  onChange: (index: number, field: keyof SessionDraft, value: any) => void;
  onDelete: () => void;
}) {
  return (
    <article className="rounded-2xl border border-ink/10 bg-white p-4 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-5">
      <div className="flex items-center justify-between border-b border-ink/8 pb-3 dark:border-white/10">
        <p className="text-xs font-bold uppercase tracking-wider text-forest dark:text-lime">
          Session {index + 1}
        </p>
        <button
          onClick={onDelete}
          aria-label={`Delete session ${index + 1}`}
          className="rounded-lg p-1.5 text-ink/60 transition hover:bg-rose-50 hover:text-rose-600 dark:text-dark-muted dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
        >
          <Trash2 size={15} />
        </button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Subject">
          <input
            value={session.subject ?? ""}
            onChange={(event) => onChange(index, "subject", event.target.value)}
            placeholder="Course name"
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
        <Field label="Subject Code">
          <input
            value={session.subject_code ?? ""}
            onChange={(event) => onChange(index, "subject_code", event.target.value)}
            placeholder="e.g. CS201"
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
        <Field label="Session Type">
          <select
            value={session.session_type ?? ""}
            onChange={(event) => onChange(index, "session_type", event.target.value)}
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs capitalize text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          >
            <option value="">Choose type…</option>
            {sessionTypes.map((type) => (
              <option key={type} value={type}>
                {label(type)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Schedule">
          <select
            value={session.date ? "date" : "weekly"}
            onChange={(event) => {
              onChange(index, "day", event.target.value === "weekly" ? session.day ?? "" : "");
              onChange(index, "date", event.target.value === "date" ? session.date ?? "" : "");
            }}
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          >
            <option value="weekly">Weekly recurring</option>
            <option value="date">Specific date</option>
          </select>
        </Field>
        {session.date ? (
          <Field label="Date">
            <input
              type="date"
              value={session.date ?? ""}
              onChange={(event) => onChange(index, "date", event.target.value)}
              className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
            />
          </Field>
        ) : (
          <Field label="Day">
            <select
              value={session.day ?? ""}
              onChange={(event) => onChange(index, "day", event.target.value)}
              className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs capitalize text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
            >
              <option value="">Choose day…</option>
              {weekdays.map((day) => (
                <option key={day} value={day}>
                  {label(day)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field label="Starts">
            <input
              type="time"
              value={session.start_time?.slice(0, 5) ?? ""}
              onChange={(event) => onChange(index, "start_time", event.target.value)}
              className="w-full rounded-xl border border-ink/15 bg-white px-2 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
            />
          </Field>
          <Field label="Ends">
            <input
              type="time"
              value={session.end_time?.slice(0, 5) ?? ""}
              onChange={(event) => onChange(index, "end_time", event.target.value)}
              className="w-full rounded-xl border border-ink/15 bg-white px-2 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
            />
          </Field>
        </div>
        <Field label="Section">
          <input
            value={session.parent_section ?? ""}
            onChange={(event) => onChange(index, "parent_section", event.target.value)}
            placeholder="e.g. Section H"
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
        <Field label="Lab Batch">
          <select
            value={session.lab_batch ?? (session.session_type === "practical" ? "unknown" : "both")}
            onChange={(event) => onChange(index, "lab_batch", event.target.value)}
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          >
            <option value="both">Both Batches</option>
            <option value="1">Batch 1</option>
            <option value="2">Batch 2</option>
            <option value="unknown">Unknown</option>
          </select>
        </Field>
        <Field label="Subgroup Label">
          <input
            value={session.original_subgroup ?? session.subgroup ?? ""}
            onChange={(event) => {
              const val = event.target.value.toUpperCase();
              onChange(index, "original_subgroup", val);
              onChange(index, "subgroup", val);
            }}
            placeholder="Source code"
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
        <Field label="Room">
          <input
            value={session.room ?? ""}
            onChange={(event) => onChange(index, "room", event.target.value)}
            placeholder="Optional"
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
        <Field label="Faculty">
          <input
            value={session.faculty ?? ""}
            onChange={(event) => onChange(index, "faculty", event.target.value)}
            placeholder="Optional"
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
      </div>

      <SourceAndWarnings
        source={session.source?.raw_text}
        warnings={session.warnings}
        reference={
          session.source
            ? `${session.source.page ? `Page ${session.source.page}` : session.source.sheet ?? "Source"}${
                session.source.row ? ` · row ${session.source.row}` : ""
              }`
            : "Manually added"
        }
      />
    </article>
  );
}

function EventCard({
  event,
  index,
  onChange,
  onDelete,
}: {
  event: EventDraft;
  index: number;
  onChange: (index: number, field: keyof EventDraft, value: string) => void;
  onDelete: () => void;
}) {
  return (
    <article className="rounded-2xl border border-ink/10 bg-white p-4 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-5">
      <div className="flex items-center justify-between border-b border-ink/8 pb-3 dark:border-white/10">
        <p className="text-xs font-bold uppercase tracking-wider text-forest dark:text-lime">
          Event {index + 1}
        </p>
        <button
          onClick={onDelete}
          aria-label={`Delete event ${index + 1}`}
          className="rounded-lg p-1.5 text-ink/60 transition hover:bg-rose-50 hover:text-rose-600 dark:text-dark-muted dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
        >
          <Trash2 size={15} />
        </button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Event Title">
          <input
            value={event.title ?? ""}
            onChange={(change) => onChange(index, "title", change.target.value)}
            placeholder="Event name"
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
        <Field label="Category">
          <select
            value={event.event_type ?? ""}
            onChange={(change) => onChange(index, "event_type", change.target.value)}
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs capitalize text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          >
            <option value="">Choose category…</option>
            {eventTypes.map((type) => (
              <option key={type} value={type}>
                {label(type)}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Starts">
            <input
              type="date"
              value={event.start_date ?? ""}
              onChange={(change) => onChange(index, "start_date", change.target.value)}
              className="w-full rounded-xl border border-ink/15 bg-white px-2 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
            />
          </Field>
          <Field label="Ends">
            <input
              type="date"
              value={event.end_date ?? ""}
              onChange={(change) => onChange(index, "end_date", change.target.value)}
              className="w-full rounded-xl border border-ink/15 bg-white px-2 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
            />
          </Field>
        </div>
        <Field label="Start Time (Optional)">
          <input
            type="time"
            value={event.start_time ?? ""}
            onChange={(change) => onChange(index, "start_time", change.target.value)}
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
        <Field label="End Time (Optional)">
          <input
            type="time"
            value={event.end_time ?? ""}
            onChange={(change) => onChange(index, "end_time", change.target.value)}
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
        <Field label="Notes">
          <input
            value={event.description ?? ""}
            onChange={(change) => onChange(index, "description", change.target.value)}
            placeholder="Optional details"
            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
          />
        </Field>
      </div>

      <SourceAndWarnings
        source={event.source?.raw_text}
        warnings={event.warnings}
        reference={
          event.source
            ? `${event.source.page ? `Page ${event.source.page}` : event.source.sheet ?? "Source"}${
                event.source.row ? ` · row ${event.source.row}` : ""
              }`
            : "Manually added"
        }
      />
    </article>
  );
}

function SourceAndWarnings({
  source,
  warnings,
  reference,
}: {
  source?: string | null;
  warnings: string[];
  reference: string;
}) {
  return (
    <div className="mt-4 space-y-2 border-t border-ink/8 pt-3 dark:border-white/10">
      <p className="text-[11px] font-bold text-ink/70 dark:text-dark-muted">{reference}</p>
      {source && (
        <details className="text-xs text-ink/70 dark:text-dark-muted">
          <summary className="cursor-pointer font-semibold hover:text-ink dark:hover:text-dark-ink">
            View Source Text
          </summary>
          <p className="mt-2 whitespace-pre-wrap rounded-xl border border-ink/8 bg-paper p-3 text-xs leading-5 text-ink dark:border-white/8 dark:bg-dark-subtle dark:text-dark-ink">
            {source}
          </p>
        </details>
      )}
      {warnings.map((warning, index) => (
        <p key={index} className="flex items-start gap-1.5 text-xs leading-5 text-amber-700 dark:text-amber-300">
          <CircleAlert className="mt-0.5 shrink-0" size={14} />
          {warning}
        </p>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
      {label}
      <span className="mt-1.5 block font-normal normal-case">{children}</span>
    </label>
  );
}

function EmptyNotice({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-ink/15 bg-white/60 p-7 text-center text-xs text-ink/70 dark:border-white/10 dark:bg-dark-surface/50 dark:text-dark-muted">
      {text}
    </div>
  );
}

function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function detailMessage(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((item) => item?.msg).filter(Boolean).join("; ");
  return "";
}
