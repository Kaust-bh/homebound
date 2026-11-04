"use client";

import { FormEvent, useEffect, useState } from "react";
import { LoaderCircle, Plus, Trash2 } from "lucide-react";
import { apiErrorMessage } from "@/lib/api-errors";
import { apiFetch } from "@/lib/supabase";

type Session = {
  id: string;
  subject: string;
  subject_code?: string | null;
  session_type: string;
  day?: string | null;
  date?: string | null;
  start_time: string;
  end_time: string;
  room?: string | null;
  faculty?: string | null;
  batch?: string | null;
  weeks?: number[] | null;
  week_offset?: number | null;
};

type Event = {
  id: string;
  title: string;
  event_type: string;
  start_date: string;
  end_date: string;
};

type Replacement = {
  id: string;
  subject: string;
  subject_code?: string | null;
  session_type: string;
  date: string;
  start_time: string;
  end_time: string;
  room?: string | null;
  faculty?: string | null;
  batch?: string | null;
};

type Override = {
  date: string;
  action: "add" | "cancel" | "replace";
  session_id?: string | null;
  replacement?: Replacement | null;
};

const sessionTypes = ["lecture", "tutorial", "practical", "quiz", "assignment", "examination"];
const eventTypes = ["holiday", "quiz", "assignment", "examination", "other"];

export function ScheduleEditor({
  semesterId,
  startDate,
  endDate,
  sessions,
  initialEvents,
}: {
  semesterId: string;
  startDate: string;
  endDate: string;
  sessions: Session[];
  initialEvents: Event[];
}) {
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
    apiFetch(`/api/semesters/${semesterId}/schedule-overrides`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(apiErrorMessage(body, "Schedule changes could not be loaded."));
        setOverrides(body);
      })
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Schedule changes could not be loaded.")
      )
      .finally(() => setLoading(false));
  }, [semesterId]);

  function makeReplacement(date: string): Replacement {
    return {
      id: `manual-${crypto.randomUUID()}`,
      subject: subject.trim(),
      subject_code: subjectCode,
      session_type: sessionType,
      date,
      start_time: startTime,
      end_time: endTime,
      room: room.trim() || null,
      faculty,
      batch,
    };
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
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(`/api/semesters/${semesterId}/schedule-overrides`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ overrides: next }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(body, "Schedule changes could not be saved."));
      setOverrides(body);
      setNotice("Schedule changes saved. Earlier planning runs are marked as potentially outdated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Schedule changes could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function submitSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode !== "cancel" && (!subject.trim() || endTime <= startTime)) {
      setError("Enter a subject and an end time after the start time.");
      return;
    }
    const selected = sessions.find((item) => item.id === sessionId);
    if (mode !== "add" && !selected) {
      setError("Choose a session from the verified timetable.");
      return;
    }
    let changes: Override[];
    if (mode === "add") changes = [{ date: targetDate, action: "add", replacement: makeReplacement(targetDate) }];
    else if (mode === "cancel") changes = [{ date: sourceDate, action: "cancel", session_id: sessionId }];
    else if (mode === "replace") {
      changes = [{ date: sourceDate, action: "replace", session_id: sessionId, replacement: makeReplacement(sourceDate) }];
    } else {
      changes = [
        { date: sourceDate, action: "cancel", session_id: sessionId },
        { date: targetDate, action: "add", replacement: makeReplacement(targetDate) },
      ];
    }
    await saveOverrides([...overrides, ...changes]);
  }

  async function submitEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(`/api/semesters/${semesterId}/academic-events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: eventTitle,
          event_type: eventType,
          start_date: eventStart,
          end_date: eventEnd,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(body, "Academic event could not be added."));
      setEvents((current) => [...current, body].sort((a, b) => a.start_date.localeCompare(b.start_date)));
      setEventTitle("");
      setNotice("Event added to calendar. Earlier planning runs are marked as potentially outdated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Academic event could not be added.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-ink/10 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-6">
      <div className="border-b border-ink/8 pb-4 dark:border-white/10">
        <p className="text-xs font-bold uppercase tracking-wider text-forest dark:text-lime">
          Schedule Management
        </p>
        <h2 className="mt-1 text-lg font-bold text-ink dark:text-dark-ink">
          One-Time Changes and Extra Events
        </h2>
        <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
          Changes apply to future planning runs. Earlier runs keep their original schedule snapshot.
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-forest/20 bg-forest/10 px-4 py-3 text-xs font-semibold text-forest dark:border-lime/30 dark:bg-forest/30 dark:text-lime"
        >
          {notice}
        </p>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <form
          onSubmit={submitSchedule}
          className="rounded-2xl border border-ink/8 bg-paper/60 p-4 dark:border-white/8 dark:bg-dark-subtle/50 sm:p-5"
        >
          <h3 className="text-sm font-bold text-ink dark:text-dark-ink">Add or Change a Class</h3>
          <label className="mt-3 block text-xs font-bold text-ink/80 dark:text-dark-muted">
            Change Type
            <select
              value={mode}
              onChange={(event) => setMode(event.target.value as typeof mode)}
              className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
            >
              <option value="add">Add one-time class</option>
              <option value="cancel">Cancel scheduled session</option>
              <option value="replace">Change time, room or type</option>
              <option value="move">Move session to another date</option>
            </select>
          </label>
          {mode !== "add" && (
            <label className="mt-3 block text-xs font-bold text-ink/80 dark:text-dark-muted">
              Verified Session
              <select
                value={sessionId}
                onChange={(event) => selectSession(event.target.value)}
                required
                className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
              >
                <option value="">Choose a session</option>
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.subject} · {session.session_type} · {session.day ?? session.date}
                  </option>
                ))}
              </select>
            </label>
          )}
          {mode !== "add" && (
            <label className="mt-3 block text-xs font-bold text-ink/80 dark:text-dark-muted">
              {mode === "move" ? "Cancel On" : "Session Date"}
              <input
                required
                type="date"
                min={startDate}
                max={endDate}
                value={sourceDate}
                onChange={(event) => setSourceDate(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
              />
            </label>
          )}
          {(mode === "add" || mode === "move") && (
            <label className="mt-3 block text-xs font-bold text-ink/80 dark:text-dark-muted">
              {mode === "move" ? "Move To" : "Class Date"}
              <input
                required
                type="date"
                min={startDate}
                max={endDate}
                value={targetDate}
                onChange={(event) => setTargetDate(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
              />
            </label>
          )}
          {mode !== "cancel" && (
            <>
              <label className="mt-3 block text-xs font-bold text-ink/80 dark:text-dark-muted">
                Subject
                <input
                  required
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink placeholder:text-ink/40 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  placeholder="Subject or lab"
                />
              </label>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="text-xs font-bold text-ink/80 dark:text-dark-muted">
                  Session Type
                  <select
                    value={sessionType}
                    onChange={(event) => setSessionType(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  >
                    {sessionTypes.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-bold text-ink/80 dark:text-dark-muted">
                  Room
                  <input
                    value={room}
                    onChange={(event) => setRoom(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink placeholder:text-ink/40 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                    placeholder="Optional"
                  />
                </label>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="text-xs font-bold text-ink/80 dark:text-dark-muted">
                  Starts
                  <input
                    required
                    type="time"
                    value={startTime}
                    onChange={(event) => setStartTime(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                </label>
                <label className="text-xs font-bold text-ink/80 dark:text-dark-muted">
                  Ends
                  <input
                    required
                    type="time"
                    value={endTime}
                    onChange={(event) => setEndTime(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                </label>
              </div>
            </>
          )}
          <button
            disabled={busy || loading}
            className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-forest px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#1b3b2e] disabled:opacity-50 dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
          >
            {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}
            {mode === "cancel"
              ? "Save Cancellation"
              : mode === "replace"
              ? "Save Class Change"
              : mode === "move"
              ? "Save Reschedule"
              : "Add One-Time Class"}
          </button>
        </form>

        <form
          onSubmit={submitEvent}
          className="rounded-2xl border border-ink/8 bg-paper/60 p-4 dark:border-white/8 dark:bg-dark-subtle/50 sm:p-5"
        >
          <h3 className="text-sm font-bold text-ink dark:text-dark-ink">Add an Academic Event</h3>
          <label className="mt-3 block text-xs font-bold text-ink/80 dark:text-dark-muted">
            Event Title
            <input
              required
              maxLength={240}
              value={eventTitle}
              onChange={(event) => setEventTitle(event.target.value)}
              className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink placeholder:text-ink/40 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
              placeholder="Assessment or university event"
            />
          </label>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="text-xs font-bold text-ink/80 dark:text-dark-muted">
              Category
              <select
                value={eventType}
                onChange={(event) => setEventType(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
              >
                {eventTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-bold text-ink/80 dark:text-dark-muted">
              Starts
              <input
                required
                type="date"
                min={startDate}
                max={endDate}
                value={eventStart}
                onChange={(event) => setEventStart(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
              />
            </label>
          </div>
          <label className="mt-3 block text-xs font-bold text-ink/80 dark:text-dark-muted">
            Ends
            <input
              required
              type="date"
              min={eventStart || startDate}
              max={endDate}
              value={eventEnd}
              onChange={(event) => setEventEnd(event.target.value)}
              className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
            />
          </label>
          <button
            disabled={busy}
            className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-forest px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#1b3b2e] disabled:opacity-50 dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
          >
            {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}
            Add Event
          </button>
        </form>
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
            Saved Schedule Overrides
          </h3>
          {loading ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-ink/70 dark:text-dark-muted">
              <LoaderCircle size={14} className="animate-spin" /> Loading changes…
            </p>
          ) : overrides.length ? (
            <ul className="mt-3 space-y-2">
              {overrides.map((override, index) => {
                const target = sessions.find((session) => session.id === override.session_id);
                return (
                  <li
                    key={`${override.date}-${index}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-ink/8 bg-paper/60 p-3 text-xs dark:border-white/8 dark:bg-dark-subtle/50"
                  >
                    <span>
                      <strong className="capitalize text-ink dark:text-dark-ink">{override.action}</strong>
                      {target ? ` · ${target.subject}` : override.replacement ? ` · ${override.replacement.subject}` : ""}{" "}
                      · {override.date}
                    </span>
                    <button
                      type="button"
                      onClick={() => void saveOverrides(overrides.filter((_, itemIndex) => itemIndex !== index))}
                      aria-label={`Remove ${override.action} on ${override.date}`}
                      disabled={busy}
                      className="rounded-lg p-1.5 text-ink/60 transition hover:bg-rose-50 hover:text-rose-600 dark:text-dark-muted dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-ink/70 dark:text-dark-muted">No one-time changes yet.</p>
          )}
        </div>

        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
            Calendar Events for this Semester
          </h3>
          {events.length ? (
            <ul className="mt-3 space-y-2">
              {events.map((event) => (
                <li
                  key={event.id}
                  className="flex justify-between gap-2 rounded-xl border border-ink/8 bg-paper/60 p-3 text-xs dark:border-white/8 dark:bg-dark-subtle/50"
                >
                  <span className="font-semibold text-ink dark:text-dark-ink">
                    {event.title}{" "}
                    <span className="font-normal text-ink/70 dark:text-dark-muted">· {event.event_type}</span>
                  </span>
                  <span className="shrink-0 text-ink/70 dark:text-dark-muted">
                    {event.start_date}
                    {event.end_date !== event.start_date ? ` – ${event.end_date}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-ink/70 dark:text-dark-muted">No verified events have been added.</p>
          )}
        </div>
      </div>
    </section>
  );
}
