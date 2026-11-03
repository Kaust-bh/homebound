"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, CircleAlert, LoaderCircle, Bookmark, CalendarDays } from "lucide-react";
import { apiFetch, supabase } from "@/lib/supabase";
import { enumerateDates } from "@/lib/planning";

type Missed = { date: string; session_id: string; subject: string; subject_code?: string | null; session_type: string; start_time: string; end_time: string; weight: number };
type Recommendation = { id: string; rank: number; is_saved: boolean; departure_date: string; return_date: string; duration_days: number; missed_sessions: Missed[]; missed_lectures: number; missed_tutorials: number; missed_practicals: number; missed_assessments: number; weighted_penalty: number; hard_constraint_conflicts: string[]; eligible: boolean; explanation: string };
type AcademicEvent = { id: string; title: string; event_type: string; start_date: string; end_date: string };
type Run = { id: string; semester_id: string; timetable_version_id: string; timetable_version_number: number; academic_data_revision: number; is_outdated: boolean; created_at: string; preferences: { duration_days: number; earliest_departure: string; latest_return: string; block_on_exams: boolean; excluded_dates: string[] }; input_snapshot: { semester: { name: string; start_date: string; end_date: string; events: AcademicEvent[] } }; recommendations: Recommendation[] };

export default function OptimizationRunPage() {
  const { id } = useParams<{ id: string }>();
  const [run, setRun] = useState<Run | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) { window.location.assign("/login"); return; }
      apiFetch(`/api/optimization-runs/${id}`).then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.detail ?? "This planning run could not be loaded.");
        const loaded = body as Run;
        setRun(loaded);
        if (loaded.recommendations[0]) setSelectedId(loaded.recommendations[0].id);
      }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load recommendations.")).finally(() => setLoading(false));
    });
  }, [id]);

  const selected = useMemo(() => run?.recommendations.find((item) => item.id === selectedId) ?? null, [run, selectedId]);
  const compared = useMemo(() => run?.recommendations.filter((item) => compareIds.includes(item.id)) ?? [], [run, compareIds]);

  async function toggleSaved(recommendation: Recommendation) {
    setSaving(recommendation.id);
    try {
      const response = await apiFetch(`/api/recommendations/${recommendation.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ is_saved: !recommendation.is_saved }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not update saved recommendation.");
      setRun((current) => current ? { ...current, recommendations: current.recommendations.map((item) => item.id === body.id ? body : item) } : current);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update saved recommendation."); }
    finally { setSaving(""); }
  }

  function toggleCompare(recommendationId: string) {
    setCompareIds((items) => items.includes(recommendationId) ? items.filter((id) => id !== recommendationId) : [...items, recommendationId]);
  }

  if (loading) return <main className="min-h-screen bg-paper p-10 text-sm text-ink/70"><LoaderCircle size={17} className="mr-2 inline animate-spin" /> Loading recommendations…</main>;
  if (!run) return <main className="min-h-screen bg-paper p-10"><Link href="/dashboard" className="text-forest">← Dashboard</Link><p role="alert" className="mt-5 text-sm text-red-700">{error || "Planning run not found."}</p></main>;
  const semester = run.input_snapshot.semester;

  return <main className="min-h-screen bg-paper px-5 py-8 sm:px-8"><div className="mx-auto max-w-6xl">
    <Link href={`/semesters/${run.semester_id}/plan`} className="inline-flex items-center gap-2 text-sm text-forest"><ArrowLeft size={15} /> Back to trip planner</Link>
    <header className="mt-8 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.16em] text-forest">Travel recommendations</p><h1 className="mt-2 text-4xl font-semibold tracking-[-.04em]">{semester.name}</h1><p className="mt-2 text-sm text-ink/70">{run.preferences.duration_days} days · timetable version {run.timetable_version_number} · {new Date(run.created_at).toLocaleString()}</p></div><Link href={`/semesters/${run.semester_id}/plan`} className="rounded-full border border-ink/15 bg-white px-4 py-2.5 text-sm font-medium">Run another search</Link></header>
    <div className="mt-5 flex gap-3 rounded-xl border border-[#e5e9d7] bg-[#f0f4e6] p-4 text-sm leading-6 text-ink/65"><Check size={17} className="mt-1 shrink-0 text-forest" /><p>Ranked from verified academic records. Lower weighted penalty ranks first; ties are resolved using practicals, total missed commitments, assessments, then earlier dates. No attendance percentages are estimated.</p></div>
    {run.is_outdated && <div role="status" className="mt-4 rounded-xl border border-[#f1dfb7] bg-[#fff9eb] p-4 text-sm leading-6 text-[#765a1c]"><strong>This run uses an earlier academic data revision.</strong> The timetable, calendar, semester dates or schedule overrides changed after this search. These results remain reproducible from their saved snapshot; run planning again to use the latest verified data.</div>}
    {error && <p role="alert" className="mt-4 rounded-xl bg-[#fff1ef] px-4 py-3 text-sm text-[#9e423a]">{error}</p>}

    {run.recommendations.length === 0 ? <section className="mt-7 rounded-2xl border border-[#f1dfb7] bg-[#fff9eb] p-6"><h2 className="flex items-center gap-2 font-semibold text-[#765a1c]"><CircleAlert size={17} /> No eligible travel windows</h2><p className="mt-2 text-sm leading-6 text-ink/70">The selected dates may be too short, excluded, or overlap hard examination constraints. Adjust the dates or exam restriction and try again.</p></section> : <>
      <section className="mt-8"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-xl font-semibold">Best travel windows</h2><p className="mt-1 text-sm text-ink/70">{run.recommendations.length} ranked option{run.recommendations.length === 1 ? "" : "s"}; select two or more to compare.</p></div><span className="text-xs text-ink/70">Exam restriction: {run.preferences.block_on_exams ? "on" : "off"}</span></div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">{run.recommendations.map((recommendation) => <article key={recommendation.id} className={`rounded-2xl border bg-white p-5 ${selectedId === recommendation.id ? "border-forest/50 shadow-sm" : "border-ink/10"}`}>
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[.13em] text-forest">Option {recommendation.rank}</p><h3 className="mt-1 text-xl font-semibold">{dateLabel(recommendation.departure_date)} – {dateLabel(recommendation.return_date)}</h3><p className="mt-1 text-sm text-ink/70">{recommendation.duration_days} calendar days</p></div><div className="text-right"><p className="text-2xl font-semibold">{recommendation.weighted_penalty}</p><p className="text-xs text-ink/70">weighted penalty</p></div></div>
          <div className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">{Stat("Missed", recommendation.missed_sessions.length)}{Stat("Lectures", recommendation.missed_lectures)}{Stat("Tutorials", recommendation.missed_tutorials)}{Stat("Labs", recommendation.missed_practicals)}{Stat("Assessments", recommendation.missed_assessments)}{Stat("Conflicts", recommendation.hard_constraint_conflicts.length)}</div>
          <p className="mt-4 text-sm leading-6 text-ink/70">{recommendation.explanation}</p>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink/8 pt-4"><label className="flex items-center gap-2 text-xs text-ink/70"><input type="checkbox" checked={compareIds.includes(recommendation.id)} onChange={() => toggleCompare(recommendation.id)} className="accent-[#294b3d]" />Compare</label><div className="flex gap-2"><button onClick={() => void toggleSaved(recommendation)} disabled={saving === recommendation.id} className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 px-3 py-2 text-xs font-medium">{saving === recommendation.id ? <LoaderCircle size={14} className="animate-spin" /> : <Bookmark size={14} className={recommendation.is_saved ? "fill-forest text-forest" : ""} />}{recommendation.is_saved ? "Saved" : "Save"}</button><button onClick={() => setSelectedId(recommendation.id)} className="rounded-full bg-forest px-4 py-2 text-xs font-semibold text-white">Details</button></div></div>
        </article>)}</div>
      </section>

      {compared.length >= 2 && <section className="mt-7 overflow-hidden rounded-2xl border border-ink/10 bg-white"><div className="border-b border-ink/8 p-5"><h2 className="text-lg font-semibold">Compare selected windows</h2><p className="mt-1 text-sm text-ink/70">All counts come from the same verified input snapshot.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-paper text-xs text-ink/70"><tr><th className="p-3">Window</th><th className="p-3">Missed</th><th className="p-3">Lectures</th><th className="p-3">Tutorials</th><th className="p-3">Labs</th><th className="p-3">Assessments</th><th className="p-3">Penalty</th></tr></thead><tbody>{compared.map((item) => <tr key={item.id} className="border-t border-ink/8"><td className="p-3 font-medium">{dateLabel(item.departure_date)} – {dateLabel(item.return_date)}</td><td className="p-3">{item.missed_sessions.length}</td><td className="p-3">{item.missed_lectures}</td><td className="p-3">{item.missed_tutorials}</td><td className="p-3">{item.missed_practicals}</td><td className="p-3">{item.missed_assessments}</td><td className="p-3 font-semibold">{item.weighted_penalty}</td></tr>)}</tbody></table></div></section>}

      {selected && <section className="mt-7 grid gap-5 xl:grid-cols-[1.1fr_.9fr]"><div className="rounded-2xl border border-ink/10 bg-white p-5 sm:p-6"><div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-forest">Option {selected.rank} details</p><h2 className="mt-1 text-xl font-semibold">Missed academic commitments</h2></div><span className="rounded-full bg-paper px-3 py-1.5 text-xs text-ink/70">{selected.missed_sessions.length} total</span></div>{selected.missed_sessions.length ? <div className="mt-4 divide-y divide-ink/8">{selected.missed_sessions.map((missed, index) => <div key={`${missed.session_id}-${missed.date}-${index}`} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium">{missed.subject}</p><p className="mt-1 text-xs text-ink/70">{dateLabel(missed.date)} · {missed.session_type}{missed.subject_code ? ` · ${missed.subject_code}` : ""}</p></div><div className="text-right"><p className="text-sm">{missed.start_time.slice(0, 5)}–{missed.end_time.slice(0, 5)}</p><p className="mt-1 text-xs text-ink/70">weight {missed.weight}</p></div></div>)}</div> : <p className="mt-5 rounded-xl bg-[#eef5de] p-4 text-sm text-forest">No timetable sessions or calendar events fall inside this travel window.</p>}{selected.hard_constraint_conflicts.length > 0 && <div className="mt-4 rounded-xl bg-[#fff1ef] p-4 text-sm text-[#9e423a]">Exam conflicts: {selected.hard_constraint_conflicts.join(", ")}</div>}</div>
        <CalendarVisualization start={semester.start_date} end={semester.end_date} events={semester.events} recommendation={selected} />
      </section>}
    </>}
  </div></main>;
}

function Stat(label: string, value: number) { return <div className="rounded-xl bg-paper/80 p-2.5"><p className="text-[10px] uppercase tracking-wider text-ink/70">{label}</p><p className="mt-1 font-semibold">{value}</p></div>; }
function dateLabel(value: string) { return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }); }

function CalendarVisualization({ start, end, events, recommendation }: { start: string; end: string; events: AcademicEvent[]; recommendation: Recommendation }) {
  const dates = enumerateDates(start, end);
  const months = [...new Set(dates.map((value) => value.slice(0, 7)))];
  const tripDates = new Set(enumerateDates(recommendation.departure_date, recommendation.return_date));
  return <div className="rounded-2xl border border-ink/10 bg-white p-5"><div className="flex items-start gap-3"><CalendarDays className="mt-1 text-forest" size={18} /><div><h2 className="text-lg font-semibold">Academic calendar</h2><p className="mt-1 text-xs text-ink/70">Selected trip dates and verified event ranges.</p></div></div><div className="mt-4 flex flex-wrap gap-3 text-[11px] text-ink/70"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-forest" />Trip</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[#f3d48c]" />Academic event</span></div><div className="mt-4 grid gap-4 sm:grid-cols-2">{months.map((month) => <Month key={month} month={month} start={start} end={end} events={events} tripDates={tripDates} />)}</div><div className="mt-5 border-t border-ink/8 pt-4"><h3 className="text-xs font-semibold uppercase tracking-wider text-ink/70">Verified calendar events</h3>{events.length ? <ul className="mt-2 space-y-2">{events.map((event) => <li key={event.id} className="flex justify-between gap-2 text-xs"><span>{event.title} <span className="text-ink/70">· {event.event_type}</span></span><span className="shrink-0 text-ink/70">{event.start_date}{event.end_date !== event.start_date ? ` – ${event.end_date}` : ""}</span></li>)}</ul> : <p className="mt-2 text-xs text-ink/70">No verified events.</p>}</div></div>;
}

function Month({ month, start, end, events, tripDates }: { month: string; start: string; end: string; events: AcademicEvent[]; tripDates: Set<string> }) {
  const [year, monthNumber] = month.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, monthNumber - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(firstDay.getUTCDay()).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  return <div><h3 className="mb-2 text-sm font-semibold">{firstDay.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })}</h3><div className="grid grid-cols-7 gap-1 text-center">{["S", "M", "T", "W", "T", "F", "S"].map((day, index) => <span key={`${day}-${index}`} className="pb-1 text-[10px] font-semibold text-ink/70">{day}</span>)}{cells.map((value, index) => {
    const inSemester = Boolean(value && value >= start && value <= end);
    const matching = value ? events.filter((event) => event.start_date <= value && value <= event.end_date) : [];
    const travel = Boolean(value && tripDates.has(value));
    const title = [...matching.map((event) => event.title), ...(travel ? ["Selected travel window"] : [])].join(" · ");
    return <span key={`${value ?? "blank"}-${index}`} title={title} className={`grid aspect-square place-items-center rounded-md text-[10px] ${!inSemester ? "text-ink/70" : travel ? "bg-forest font-semibold text-white" : matching.length ? "bg-[#f3d48c] text-[#624915]" : "bg-paper text-ink/65"}`}>{value ? Number(value.slice(-2)) : ""}</span>;
  })}</div></div>;
}
