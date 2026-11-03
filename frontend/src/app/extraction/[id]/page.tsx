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
      if (!data.session) { window.location.assign("/login"); return; }
      return apiFetch(`/api/extraction/${params.id}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.detail ?? "This review could not be loaded.");
        const extracted = body as ExtractionRecord;
        setRecord(extracted);
        setSessions(extracted.sessions);
        setEvents(extracted.events);
        if (extracted.status === "verified") {
          setVerification({ extraction_id: extracted.id, status: "verified", sessions: extracted.verified_sessions, events: extracted.verified_events });
        }
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "The API could not be reached."))
      .finally(() => setLoading(false));
    });
  }, [params.id]);

  const ready = useMemo(() => record?.kind === "timetable"
    ? canVerifyTimetable(sessions)
    : record?.kind === "calendar" ? canVerifyCalendar(events) : false, [record, sessions, events]);

  function updateSession(index: number, field: keyof SessionDraft, value: string) {
    setSessions((current) => current.map((item, itemIndex) => itemIndex === index
      ? { ...item, [field]: value || null, warnings: [] }
      : item));
    setVerification(null);
    setDirty(true);
  }

  function updateEvent(index: number, field: keyof EventDraft, value: string) {
    setEvents((current) => current.map((item, itemIndex) => itemIndex === index
      ? { ...item, [field]: value || null, warnings: [] }
      : item));
    setVerification(null);
    setDirty(true);
  }

  function addSession() {
    setSessions((current) => [...current, { id: `manual-${crypto.randomUUID()}`, warnings: [] }]);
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
      if (!response.ok) throw new Error(detailMessage(body.detail) || "Please correct the highlighted information before confirming.");
      setVerification(body as ExtractionVerification);
      setRecord((current) => current ? { ...current, status: "verified" } : current);
      setNotice("Verified. This structured data is ready for Homebound planning.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not verify this data.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Shell><div className="flex items-center gap-3 py-24 text-sm text-ink/70"><LoaderCircle className="animate-spin" size={18} /> Preparing your review…</div></Shell>;
  if (!record) return <Shell><div className="mt-14 rounded-2xl border border-[#f1d5d1] bg-white p-6"><h1 className="text-xl font-semibold">Review unavailable</h1><p role="alert" className="mt-2 text-sm text-[#9e423a]">{error || "This extraction could not be found."}</p><Link href="/upload" className="mt-5 inline-flex text-sm font-medium text-forest">Upload a new document</Link></div></Shell>;

  return (
    <Shell>
      <div className="mt-10 flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-[.16em] text-forest">Step 2 · Check every detail</p><h1 className="mt-3 text-4xl font-semibold tracking-[-.045em]">Review your {record.kind === "timetable" ? "timetable" : "calendar"}.</h1><p className="mt-3 text-sm text-ink/70">{record.file_name} <span className="px-1.5">·</span> {record.kind === "timetable" ? sessions.length : events.length} extracted entr{(record.kind === "timetable" ? sessions.length : events.length) === 1 ? "y" : "ies"}</p></div>
        <div className="flex items-center gap-2"><Link href="/dashboard" className="text-sm text-forest">My semesters</Link><span className={`rounded-full px-3.5 py-2 text-xs font-semibold ${verification ? "bg-[#eaf3dc] text-forest" : "bg-[#fff4dd] text-[#876219]"}`}>{verification ? "Verified" : "Needs your review"}</span></div>
      </div>

      <div className="mt-7 flex gap-3 rounded-xl border border-[#e5e9d7] bg-[#f0f4e6] p-4 text-sm leading-6 text-ink/65"><ShieldCheck className="mt-0.5 shrink-0 text-forest" size={18} /><p>Document extraction can miss details or read a layout incorrectly. Check the source snippet for each entry and correct anything that looks wrong. Nothing is used for planning until you confirm.</p></div>

      {record.warnings.length > 0 && <section className="mt-5 rounded-xl border border-[#f1dfb7] bg-[#fff9eb] p-4"><h2 className="flex items-center gap-2 text-sm font-semibold text-[#765a1c]"><CircleAlert size={16} /> {record.warnings.length} extraction note{record.warnings.length === 1 ? "" : "s"}</h2><ul className="mt-2 space-y-2">{record.warnings.map((warning, index) => <li key={`${warning.code}-${index}`} className="text-sm leading-5 text-ink/65">{warning.message}{warning.source?.page ? ` · page ${warning.source.page}` : warning.source?.sheet ? ` · ${warning.source.sheet}${warning.source.row ? `, row ${warning.source.row}` : ""}` : ""}</li>)}</ul></section>}

      {record.kind === "timetable" ? <>
        <div className="mt-8 flex items-center justify-between"><div><h2 className="text-lg font-semibold">Class sessions</h2><p className="mt-1 text-sm text-ink/70">Recurring weekly or tied to a specific date.</p></div><button onClick={addSession} className="inline-flex items-center gap-2 rounded-full border border-ink/15 bg-white px-4 py-2.5 text-sm font-medium hover:border-forest"><Plus size={16} /> Add session</button></div>
        <div className="mt-4 space-y-4">{sessions.length === 0 && <EmptyNotice text="No timetable rows were extracted. Add your first session here." />}{sessions.map((session, index) => <SessionCard key={session.id} session={session} index={index} onChange={updateSession} onDelete={() => { setSessions((current) => current.filter((_, itemIndex) => itemIndex !== index)); setVerification(null); setDirty(true); }} />)}</div>
      </> : <>
        <div className="mt-8 flex items-center justify-between"><div><h2 className="text-lg font-semibold">Academic events</h2><p className="mt-1 text-sm text-ink/70">Review the full date range for each event.</p></div><button onClick={addEvent} className="inline-flex items-center gap-2 rounded-full border border-ink/15 bg-white px-4 py-2.5 text-sm font-medium hover:border-forest"><Plus size={16} /> Add event</button></div>
        <div className="mt-4 space-y-4">{events.length === 0 && <EmptyNotice text="No dated events were extracted. Add a holiday, exam or deadline here." />}{events.map((event, index) => <EventCard key={event.id} event={event} index={index} onChange={updateEvent} onDelete={() => { setEvents((current) => current.filter((_, itemIndex) => itemIndex !== index)); setVerification(null); setDirty(true); }} />)}</div>
      </>}

      {error && <p role="alert" className="mt-5 rounded-xl bg-[#fff1ef] px-4 py-3 text-sm text-[#9e423a]">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-xl bg-[#eef5de] px-4 py-3 text-sm text-forest">{notice}</p>}

      {verification && <section className="mt-7 rounded-2xl border border-forest/15 bg-white p-5 sm:p-6"><div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 shrink-0 text-forest" size={20} /><div><h2 className="font-semibold">Verified and ready for planning</h2><p className="mt-1 text-sm leading-6 text-ink/70">Your corrected {record.kind} entries now match Homebound’s scheduling data model. You can still edit them; any change needs to be saved and verified again.</p></div></div></section>}

      <div className="sticky bottom-0 -mx-5 mt-9 border-t border-ink/10 bg-paper/95 px-5 py-4 backdrop-blur sm:-mx-8 sm:px-8"><div className="mx-auto flex max-w-3xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs leading-5 text-ink/70">{ready ? "All required fields are present. Confirm only after reviewing the entries." : "Complete every required field to confirm this document."}</p><div className="flex gap-2"><button onClick={persistCorrections} disabled={busy || !dirty} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-ink/15 bg-white px-4 py-3 text-sm font-medium hover:border-forest disabled:opacity-50 sm:flex-none"><Save size={15} /> Save edits</button><button onClick={verify} disabled={!ready || busy} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-forest px-5 py-3 text-sm font-semibold text-white hover:bg-[#1b3b2e] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none">{busy ? <LoaderCircle size={16} className="animate-spin" /> : <CheckCircle2 size={16} />} Confirm data</button></div></div></div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="min-h-screen bg-paper px-5 py-7 sm:px-8"><div className="mx-auto max-w-4xl"><Link href="/upload" className="inline-flex items-center gap-2 text-sm text-ink/70 hover:text-ink"><ArrowLeft size={16} /> Uploads</Link>{children}</div></main>;
}

function SessionCard({ session, index, onChange, onDelete }: { session: SessionDraft; index: number; onChange: (index: number, field: keyof SessionDraft, value: string) => void; onDelete: () => void }) {
  return <article className="rounded-2xl border border-ink/10 bg-white p-4 sm:p-5">
    <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wider text-ink/70">Session {index + 1}</p><button onClick={onDelete} aria-label={`Delete session ${index + 1}`} className="rounded-lg p-2 text-ink/70 hover:bg-[#fff1ef] hover:text-[#9e423a]"><Trash2 size={16} /></button></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="Subject"><input value={session.subject ?? ""} onChange={(event) => onChange(index, "subject", event.target.value)} placeholder="Subject name" /></Field>
      <Field label="Subject code"><input value={session.subject_code ?? ""} onChange={(event) => onChange(index, "subject_code", event.target.value)} placeholder="Optional" /></Field>
      <Field label="Session type"><select value={session.session_type ?? ""} onChange={(event) => onChange(index, "session_type", event.target.value)}><option value="">Choose type…</option>{sessionTypes.map((type) => <option key={type} value={type}>{label(type)}</option>)}</select></Field>
      <Field label="Schedule"><select value={session.date ? "date" : "weekly"} onChange={(event) => { onChange(index, "day", event.target.value === "weekly" ? session.day ?? "" : ""); onChange(index, "date", event.target.value === "date" ? session.date ?? "" : ""); }}><option value="weekly">Weekly recurring</option><option value="date">Specific date</option></select></Field>
      {session.date ? <Field label="Date"><input type="date" value={session.date ?? ""} onChange={(event) => onChange(index, "date", event.target.value)} /></Field> : <Field label="Day"><select value={session.day ?? ""} onChange={(event) => onChange(index, "day", event.target.value)}><option value="">Choose day…</option>{weekdays.map((day) => <option key={day} value={day}>{label(day)}</option>)}</select></Field>}
      <div className="grid grid-cols-2 gap-2"><Field label="Starts"><input type="time" value={session.start_time?.slice(0, 5) ?? ""} onChange={(event) => onChange(index, "start_time", event.target.value)} /></Field><Field label="Ends"><input type="time" value={session.end_time?.slice(0, 5) ?? ""} onChange={(event) => onChange(index, "end_time", event.target.value)} /></Field></div>
      <Field label="Room"><input value={session.room ?? ""} onChange={(event) => onChange(index, "room", event.target.value)} placeholder="Optional" /></Field>
      <Field label="Faculty"><input value={session.faculty ?? ""} onChange={(event) => onChange(index, "faculty", event.target.value)} placeholder="Optional" /></Field>
      <Field label="Batch / section"><input value={session.batch ?? ""} onChange={(event) => onChange(index, "batch", event.target.value)} placeholder="Optional" /></Field>
    </div>
    <SourceAndWarnings source={session.source?.raw_text} warnings={session.warnings} reference={session.source ? `${session.source.page ? `Page ${session.source.page}` : session.source.sheet ?? "Source"}${session.source.row ? ` · row ${session.source.row}` : ""}` : "Manually added"} />
  </article>;
}

function EventCard({ event, index, onChange, onDelete }: { event: EventDraft; index: number; onChange: (index: number, field: keyof EventDraft, value: string) => void; onDelete: () => void }) {
  return <article className="rounded-2xl border border-ink/10 bg-white p-4 sm:p-5">
    <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wider text-ink/70">Event {index + 1}</p><button onClick={onDelete} aria-label={`Delete event ${index + 1}`} className="rounded-lg p-2 text-ink/70 hover:bg-[#fff1ef] hover:text-[#9e423a]"><Trash2 size={16} /></button></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="Event title"><input value={event.title ?? ""} onChange={(change) => onChange(index, "title", change.target.value)} placeholder="Event name" /></Field>
      <Field label="Category"><select value={event.event_type ?? ""} onChange={(change) => onChange(index, "event_type", change.target.value)}><option value="">Choose category…</option>{eventTypes.map((type) => <option key={type} value={type}>{label(type)}</option>)}</select></Field>
      <div className="grid grid-cols-2 gap-2"><Field label="Starts"><input type="date" value={event.start_date ?? ""} onChange={(change) => onChange(index, "start_date", change.target.value)} /></Field><Field label="Ends"><input type="date" value={event.end_date ?? ""} onChange={(change) => onChange(index, "end_date", change.target.value)} /></Field></div>
      <Field label="Start time (optional)"><input type="time" value={event.start_time ?? ""} onChange={(change) => onChange(index, "start_time", change.target.value)} /></Field>
      <Field label="End time (optional)"><input type="time" value={event.end_time ?? ""} onChange={(change) => onChange(index, "end_time", change.target.value)} /></Field>
      <Field label="Notes"><input value={event.description ?? ""} onChange={(change) => onChange(index, "description", change.target.value)} placeholder="Optional details" /></Field>
    </div>
    <SourceAndWarnings source={event.source?.raw_text} warnings={event.warnings} reference={event.source ? `${event.source.page ? `Page ${event.source.page}` : event.source.sheet ?? "Source"}${event.source.row ? ` · row ${event.source.row}` : ""}` : "Manually added"} />
  </article>;
}

function SourceAndWarnings({ source, warnings, reference }: { source?: string | null; warnings: string[]; reference: string }) {
  return <div className="mt-4 space-y-2 border-t border-ink/8 pt-3"><p className="text-[11px] font-medium text-ink/70">{reference}</p>{source && <details className="text-xs text-ink/70"><summary className="cursor-pointer font-medium">View source text</summary><p className="mt-2 whitespace-pre-wrap rounded-lg bg-paper p-3 leading-5">{source}</p></details>}{warnings.map((warning, index) => <p key={index} className="flex items-start gap-2 text-xs leading-5 text-[#876219]"><CircleAlert className="mt-0.5 shrink-0" size={14} />{warning}</p>)}</div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block min-w-0 text-xs font-medium text-ink/70">{label}<span className="mt-1.5 block">{children}</span></label>;
}

function EmptyNotice({ text }: { text: string }) {
  return <div className="rounded-2xl border border-dashed border-ink/15 bg-white/60 p-7 text-center text-sm text-ink/70">{text}</div>;
}

function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function detailMessage(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((item) => item?.msg).filter(Boolean).join("; ");
  return "";
}
