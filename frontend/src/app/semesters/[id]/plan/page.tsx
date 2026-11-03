"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { CalendarDays, CircleAlert, LoaderCircle, Plus, Sparkles, X } from "lucide-react";
import { apiFetch, supabase } from "@/lib/supabase";
import { TripPreferencesInput, validateTripPreferences } from "@/lib/planning";

type Semester = { id: string; name: string; start_date: string; end_date: string; timetable_version: number | null; calendar_verified_at: string | null };
type RunSummary = { id: string; created_at: string; timetable_version_number: number; recommendation_count: number; saved_recommendation_count: number; is_outdated: boolean; preferences: TripPreferencesInput };

export default function PlanTripPage() {
  const { id } = useParams<{ id: string }>();
  const [semester, setSemester] = useState<Semester | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [duration, setDuration] = useState(2);
  const [earliest, setEarliest] = useState("");
  const [latest, setLatest] = useState("");
  const [blockOnExams, setBlockOnExams] = useState(true);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [excludedDraft, setExcludedDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) { window.location.assign("/login"); return; }
      Promise.all([apiFetch(`/api/semesters/${id}`), apiFetch(`/api/semesters/${id}/optimization-runs`)]).then(async ([semesterResponse, runsResponse]) => {
        const semesterBody = await semesterResponse.json();
        if (!semesterResponse.ok) throw new Error(semesterBody.detail ?? "Semester could not be loaded.");
        const runsBody = await runsResponse.json();
        if (!runsResponse.ok) throw new Error(runsBody.detail ?? "Previous planning runs could not be loaded.");
        setSemester(semesterBody);
        setEarliest(semesterBody.start_date);
        setLatest(semesterBody.end_date);
        setRuns(runsBody);
      }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load planning data.")).finally(() => setLoading(false));
    });
  }, [id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const preferences: TripPreferencesInput = { duration_days: duration, earliest_departure: earliest, latest_return: latest, excluded_dates: excluded, block_on_exams: blockOnExams };
    const errors = validateTripPreferences(preferences);
    if (semester && (earliest < semester.start_date || latest > semester.end_date)) errors.push("Choose a travel range inside the semester dates.");
    setFieldErrors(errors);
    setError("");
    if (errors.length) return;
    setBusy(true);
    try {
      const response = await apiFetch(`/api/semesters/${id}/optimize`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preferences }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Homebound could not generate travel windows.");
      window.location.assign(`/optimization-runs/${body.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The optimization service could not be reached.");
      setBusy(false);
    }
  }

  function addExcludedDate() {
    if (!excludedDraft || excluded.includes(excludedDraft)) return;
    setExcluded((values) => [...values, excludedDraft].sort());
    setExcludedDraft("");
  }

  if (loading) return <main className="min-h-screen bg-paper p-10 text-sm text-ink/70">Loading travel planner…</main>;
  if (!semester) return <main className="min-h-screen bg-paper p-10"><Link href="/dashboard" className="text-forest">← Semesters</Link><p role="alert" className="mt-5 text-sm text-red-700">{error || "Semester could not be loaded."}</p></main>;

  return <main className="min-h-screen bg-paper px-5 py-8 sm:px-8"><div className="mx-auto max-w-5xl">
    <Link href={`/semesters/${id}`} className="text-sm text-forest">← {semester.name}</Link>
    <div className="mt-9"><p className="text-xs font-semibold uppercase tracking-[.16em] text-forest">Trip planner</p><h1 className="mt-2 text-4xl font-semibold tracking-[-.04em]">Find a good time to go.</h1><p className="mt-3 max-w-2xl leading-7 text-ink/70">Homebound searches your verified timetable and calendar, then ranks travel windows by missed academic commitments.</p></div>

    <section className="mt-7 grid gap-3 sm:grid-cols-2"><Readiness title="Verified timetable" ready={Boolean(semester.timetable_version)} detail={semester.timetable_version ? `Version ${semester.timetable_version}` : "Upload and confirm a timetable before planning."} href={`/upload?semester_id=${id}&kind=timetable`} /><Readiness title="Verified academic calendar" ready={Boolean(semester.calendar_verified_at)} detail={semester.calendar_verified_at ? "Calendar events are linked to this semester." : "Upload and confirm a calendar with at least one event."} href={`/upload?semester_id=${id}&kind=calendar`} /></section>

    <form onSubmit={submit} className="mt-6 rounded-3xl border border-ink/10 bg-white p-5 sm:p-7">
      <div className="flex items-start gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#eef5de] text-forest"><CalendarDays size={19} /></span><div><h2 className="text-xl font-semibold">Your trip constraints</h2><p className="mt-1 text-sm text-ink/70">Dates are inclusive: a 2-day trip covers both departure and return dates.</p></div></div>
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <label className="text-sm font-medium">Duration<select value={duration} onChange={(event) => setDuration(Number(event.target.value))} className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3">{Array.from({ length: 20 }, (_, index) => index + 2).map((days) => <option key={days} value={days}>{days} days</option>)}</select></label>
        <label className="text-sm font-medium">Earliest departure<input required type="date" min={semester.start_date} max={semester.end_date} value={earliest} onChange={(event) => setEarliest(event.target.value)} className="mt-2 w-full rounded-xl border border-ink/15 p-3" /></label>
        <label className="text-sm font-medium">Latest return<input required type="date" min={semester.start_date} max={semester.end_date} value={latest} onChange={(event) => setLatest(event.target.value)} className="mt-2 w-full rounded-xl border border-ink/15 p-3" /></label>
      </div>
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <div><h3 className="text-sm font-semibold">Dates you cannot travel</h3><p className="mt-1 text-xs leading-5 text-ink/70">Any window overlapping one of these dates is removed.</p><div className="mt-3 flex gap-2"><input type="date" min={semester.start_date} max={semester.end_date} value={excludedDraft} onChange={(event) => setExcludedDraft(event.target.value)} aria-label="Date to exclude" className="min-w-0 flex-1 rounded-xl border border-ink/15 p-3" /><button type="button" onClick={addExcludedDate} disabled={!excludedDraft} className="inline-flex items-center gap-1 rounded-xl border border-ink/15 px-3 text-sm disabled:opacity-40"><Plus size={15} /> Add</button></div>{excluded.length > 0 && <ul className="mt-3 flex flex-wrap gap-2">{excluded.map((date) => <li key={date} className="flex items-center gap-2 rounded-full bg-paper px-3 py-1.5 text-xs">{date}<button type="button" onClick={() => setExcluded((values) => values.filter((item) => item !== date))} aria-label={`Remove ${date}`}><X size={13} /></button></li>)}</ul>}</div>
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-paper/80 p-4"><input type="checkbox" checked={blockOnExams} onChange={(event) => setBlockOnExams(event.target.checked)} className="mt-1 accent-[#294b3d]" /><span><span className="block text-sm font-semibold">Avoid examinations</span><span className="mt-1 block text-xs leading-5 text-ink/70">Windows overlapping an exam are excluded. Turn this off to include exam dates as weighted missed commitments.</span></span></label>
      </div>
      {fieldErrors.length > 0 && <div role="alert" className="mt-5 rounded-xl border border-[#f1dfb7] bg-[#fff9eb] p-4 text-sm text-[#765a1c]"><div className="flex items-center gap-2 font-semibold"><CircleAlert size={16} /> Check these trip details</div><ul className="mt-2 list-inside list-disc space-y-1">{fieldErrors.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      {error && <p role="alert" className="mt-5 rounded-xl bg-[#fff1ef] px-4 py-3 text-sm text-[#9e423a]">{error}</p>}
      <div className="mt-6 flex flex-col gap-3 border-t border-ink/8 pt-5 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs leading-5 text-ink/70">Uses only verified semester records. No attendance percentages are inferred.</p><button disabled={busy} className="inline-flex items-center justify-center rounded-full bg-forest px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? <><LoaderCircle className="mr-2 animate-spin" size={16} /> Finding windows…</> : <><Sparkles className="mr-2" size={16} /> Find travel windows</>}</button></div>
    </form>

    <section className="mt-9"><div className="flex items-end justify-between gap-3"><div><h2 className="text-xl font-semibold">Previous planning runs</h2><p className="mt-1 text-sm text-ink/70">Your saved comparisons remain tied to the timetable version used.</p></div><span className="text-sm text-ink/70">{runs.length} run{runs.length === 1 ? "" : "s"}</span></div>{runs.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2">{runs.map((run) => <Link key={run.id} href={`/optimization-runs/${run.id}`} className="rounded-2xl border border-ink/10 bg-white p-4 transition hover:border-forest/40"><div className="flex items-center justify-between gap-2"><p className="font-semibold">{new Date(run.created_at).toLocaleString()}</p>{run.is_outdated && <span className="rounded-full bg-[#fff4dd] px-2.5 py-1 text-[10px] font-semibold text-[#876219]">Earlier data</span>}</div><p className="mt-1 text-sm text-ink/70">{run.preferences.duration_days} days · timetable v{run.timetable_version_number} · {run.recommendation_count} windows</p><p className="mt-2 text-xs text-forest">{run.saved_recommendation_count} saved recommendation{run.saved_recommendation_count === 1 ? "" : "s"}</p></Link>)}</div> : <p className="mt-4 rounded-2xl border border-dashed border-ink/20 bg-white/70 p-6 text-sm text-ink/70">Your planning history will appear here after your first search.</p>}</section>
  </div></main>;
}

function Readiness({ title, ready, detail, href }: { title: string; ready: boolean; detail: string; href: string }) { return <article className="rounded-2xl border border-ink/10 bg-white p-4"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{title}</h2><span className={`rounded-full px-3 py-1 text-xs font-semibold ${ready ? "bg-[#eaf3dc] text-forest" : "bg-[#fff4dd] text-[#876219]"}`}>{ready ? "Ready" : "Needed"}</span></div><p className="mt-2 text-sm text-ink/70">{detail}</p>{!ready && <Link href={href} className="mt-3 inline-flex text-sm font-medium text-forest">Add verified data →</Link>}</article>; }
