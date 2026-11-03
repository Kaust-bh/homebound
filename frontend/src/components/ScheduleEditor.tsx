"use client";

import { FormEvent, useEffect, useState } from "react";
import { LoaderCircle, Plus, Trash2 } from "lucide-react";
import { apiErrorMessage } from "@/lib/api-errors";
import { apiFetch } from "@/lib/supabase";

type Session = { id: string; subject: string; subject_code?: string | null; session_type: string; day?: string | null; date?: string | null; start_time: string; end_time: string; room?: string | null; faculty?: string | null; batch?: string | null; weeks?: number[] | null; week_offset?: number | null };
type Event = { id: string; title: string; event_type: string; start_date: string; end_date: string };
type Replacement = { id: string; subject: string; subject_code?: string | null; session_type: string; date: string; start_time: string; end_time: string; room?: string | null; faculty?: string | null; batch?: string | null };
type Override = { date: string; action: "add" | "cancel" | "replace"; session_id?: string | null; replacement?: Replacement | null };
const sessionTypes = ["lecture", "tutorial", "practical", "quiz", "assignment", "examination"];
const eventTypes = ["holiday", "quiz", "assignment", "examination", "other"];

export function ScheduleEditor({ semesterId, startDate, endDate, sessions, initialEvents }: { semesterId: string; startDate: string; endDate: string; sessions: Session[]; initialEvents: Event[] }) {
  const [overrides, setOverrides] = useState<Override[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mode, setMode] = useState<"add" | "cancel" | "replace" | "move">("add");
  const [sessionId, setSessionId] = useState(sessions[0]?.id ?? "");
  const [sourceDate, setSourceDate] = useState(startDate);
  const [targetDate, setTargetDate] = useState(startDate);
  const [subject, setSubject] = useState("");
  const [sessionType, setSessionType] = useState("lecture");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [room, setRoom] = useState("");
  const [subjectCode, setSubjectCode] = useState<string | null>(null);
  const [faculty, setFaculty] = useState<string | null>(null);
  const [batch, setBatch] = useState<string | null>(null);
  const [eventTitle, setEventTitle] = useState("");
  const [eventType, setEventType] = useState("other");
  const [eventStart, setEventStart] = useState(startDate);
  const [eventEnd, setEventEnd] = useState(startDate);
  const [events, setEvents] = useState(initialEvents);

  useEffect(() => {
    apiFetch(`/api/semesters/${semesterId}/schedule-overrides`).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(body, "Schedule changes could not be loaded."));
      setOverrides(body);
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Schedule changes could not be loaded.")).finally(() => setLoading(false));
  }, [semesterId]);

  function makeReplacement(date: string): Replacement {
    return { id: `manual-${crypto.randomUUID()}`, subject: subject.trim(), subject_code: subjectCode, session_type: sessionType, date, start_time: startTime, end_time: endTime, room: room.trim() || null, faculty, batch };
  }

  function selectSession(id: string) {
    setSessionId(id);
    const selected = sessions.find((item) => item.id === id);
    if (!selected) return;
    setSubject(selected.subject);
    setSubjectCode(selected.subject_code ?? null);
    setSessionType(selected.session_type);
    setStartTime(selected.start_time.slice(0, 5));
    setEndTime(selected.end_time.slice(0, 5));
    setRoom(selected.room ?? "");
    setFaculty(selected.faculty ?? null);
    setBatch(selected.batch ?? null);
  }

  async function saveOverrides(next: Override[]) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/semesters/${semesterId}/schedule-overrides`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ overrides: next }) });
      const body = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(body, "Schedule changes could not be saved."));
      setOverrides(body); setNotice("Schedule changes saved. Previous planning runs are marked as potentially outdated.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Schedule changes could not be saved."); }
    finally { setBusy(false); }
  }

  async function submitSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode !== "cancel" && (!subject.trim() || endTime <= startTime)) { setError("Enter a subject and an end time after the start time."); return; }
    const selected = sessions.find((item) => item.id === sessionId);
    if (mode !== "add" && !selected) { setError("Choose a session from the verified timetable."); return; }
    let changes: Override[];
    if (mode === "add") changes = [{ date: targetDate, action: "add", replacement: makeReplacement(targetDate) }];
    else if (mode === "cancel") changes = [{ date: sourceDate, action: "cancel", session_id: sessionId }];
    else if (mode === "replace") changes = [{ date: sourceDate, action: "replace", session_id: sessionId, replacement: makeReplacement(sourceDate) }];
    else changes = [
      { date: sourceDate, action: "cancel", session_id: sessionId },
      { date: targetDate, action: "add", replacement: makeReplacement(targetDate) },
    ];
    await saveOverrides([...overrides, ...changes]);
  }

  async function submitEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/semesters/${semesterId}/academic-events`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: eventTitle, event_type: eventType, start_date: eventStart, end_date: eventEnd }) });
      const body = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(body, "Academic event could not be added."));
      setEvents((current) => [...current, body].sort((a, b) => a.start_date.localeCompare(b.start_date)));
      setEventTitle(""); setNotice("Event added to the verified academic calendar. Previous planning runs are marked as potentially outdated.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Academic event could not be added."); }
    finally { setBusy(false); }
  }

  return <section className="mt-6 rounded-2xl border border-ink/10 bg-white p-5 sm:p-6">
    <div><p className="text-xs font-semibold uppercase tracking-wider text-forest">Schedule management</p><h2 className="mt-1 text-xl font-semibold">One-time changes and extra events</h2><p className="mt-2 text-sm leading-6 text-ink/70">Changes apply to future planning runs. Earlier runs keep their original schedule snapshot.</p></div>
    {error && <p role="alert" className="mt-4 rounded-xl bg-[#fff1ef] px-4 py-3 text-sm text-[#9e423a]">{error}</p>}
    {notice && <p role="status" className="mt-4 rounded-xl bg-[#eef5de] px-4 py-3 text-sm text-forest">{notice}</p>}
    <div className="mt-5 grid gap-5 xl:grid-cols-2">
      <form onSubmit={submitSchedule} className="rounded-2xl bg-paper/75 p-4 sm:p-5">
        <h3 className="font-semibold">Add or change a class</h3>
        <label className="mt-4 block text-xs font-semibold text-ink/70">Change type<select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm"><option value="add">Add one-time class</option><option value="cancel">Cancel scheduled session</option><option value="replace">Change time, room or type</option><option value="move">Move session to another date</option></select></label>
        {mode !== "add" && <label className="mt-3 block text-xs font-semibold text-ink/70">Verified session<select value={sessionId} onChange={(event) => selectSession(event.target.value)} required className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm"><option value="">Choose a session</option>{sessions.map((session) => <option key={session.id} value={session.id}>{session.subject} · {session.session_type} · {session.day ?? session.date}</option>)}</select></label>}
        {mode !== "add" && <label className="mt-3 block text-xs font-semibold text-ink/70">{mode === "move" ? "Cancel on" : "Session date"}<input required type="date" min={startDate} max={endDate} value={sourceDate} onChange={(event) => setSourceDate(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm" /></label>}
        {(mode === "add" || mode === "move") && <label className="mt-3 block text-xs font-semibold text-ink/70">{mode === "move" ? "Move to" : "Class date"}<input required type="date" min={startDate} max={endDate} value={targetDate} onChange={(event) => setTargetDate(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm" /></label>}
        {mode !== "cancel" && <>
          <label className="mt-3 block text-xs font-semibold text-ink/70">Subject<input required value={subject} onChange={(event) => setSubject(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm" placeholder="Subject or lab" /></label>
          <div className="mt-3 grid grid-cols-2 gap-3"><label className="text-xs font-semibold text-ink/70">Session type<select value={sessionType} onChange={(event) => setSessionType(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm">{sessionTypes.map((type) => <option key={type} value={type}>{type}</option>)}</select></label><label className="text-xs font-semibold text-ink/70">Room<input value={room} onChange={(event) => setRoom(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm" placeholder="Optional" /></label></div>
          <div className="mt-3 grid grid-cols-2 gap-3"><label className="text-xs font-semibold text-ink/70">Starts<input required type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm" /></label><label className="text-xs font-semibold text-ink/70">Ends<input required type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm" /></label></div>
        </>}
        <button disabled={busy || loading} className="mt-4 inline-flex items-center gap-2 rounded-full bg-forest px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />}{mode === "cancel" ? "Save cancellation" : mode === "replace" ? "Save class change" : mode === "move" ? "Save reschedule" : "Add one-time class"}</button>
      </form>

      <form onSubmit={submitEvent} className="rounded-2xl bg-paper/75 p-4 sm:p-5"><h3 className="font-semibold">Add an academic event</h3><label className="mt-4 block text-xs font-semibold text-ink/70">Event title<input required maxLength={240} value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm" placeholder="Assessment or university event" /></label><div className="mt-3 grid grid-cols-2 gap-3"><label className="text-xs font-semibold text-ink/70">Category<select value={eventType} onChange={(event) => setEventType(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm">{eventTypes.map((type) => <option key={type} value={type}>{type}</option>)}</select></label><label className="text-xs font-semibold text-ink/70">Starts<input required type="date" min={startDate} max={endDate} value={eventStart} onChange={(event) => setEventStart(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm" /></label></div><label className="mt-3 block text-xs font-semibold text-ink/70">Ends<input required type="date" min={eventStart || startDate} max={endDate} value={eventEnd} onChange={(event) => setEventEnd(event.target.value)} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-sm" /></label><button disabled={busy} className="mt-4 inline-flex items-center gap-2 rounded-full bg-forest px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />}Add event</button></form>
    </div>

    <div className="mt-6 grid gap-5 lg:grid-cols-2"><div><h3 className="font-semibold">Saved schedule overrides</h3>{loading ? <p className="mt-2 flex items-center gap-2 text-sm text-ink/70"><LoaderCircle size={14} className="animate-spin" /> Loading changes…</p> : overrides.length ? <ul className="mt-3 space-y-2">{overrides.map((override, index) => { const target = sessions.find((session) => session.id === override.session_id); return <li key={`${override.date}-${index}`} className="flex items-center justify-between gap-3 rounded-xl border border-ink/8 p-3 text-sm"><span><strong className="capitalize">{override.action}</strong>{target ? ` · ${target.subject}` : override.replacement ? ` · ${override.replacement.subject}` : ""} · {override.date}</span><button type="button" onClick={() => void saveOverrides(overrides.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove ${override.action} on ${override.date}`} disabled={busy} className="rounded-lg p-1.5 text-ink/70 hover:bg-[#fff1ef] hover:text-red-700"><Trash2 size={15} /></button></li>; })}</ul> : <p className="mt-2 text-sm text-ink/70">No one-time changes yet.</p>}</div><div><h3 className="font-semibold">Calendar events for this semester</h3>{events.length ? <ul className="mt-3 space-y-2">{events.map((event) => <li key={event.id} className="flex justify-between gap-2 rounded-xl border border-ink/8 p-3 text-sm"><span>{event.title} <span className="text-ink/70">· {event.event_type}</span></span><span className="shrink-0 text-ink/70">{event.start_date}{event.end_date !== event.start_date ? ` – ${event.end_date}` : ""}</span></li>)}</ul> : <p className="mt-2 text-sm text-ink/70">No verified events have been added.</p>}</div></div>
  </section>;
}
