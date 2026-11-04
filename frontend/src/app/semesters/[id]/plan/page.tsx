"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, CalendarDays, CircleAlert, LoaderCircle, Plus, Sparkles, X } from "lucide-react";
import { apiFetch, supabase } from "@/lib/supabase";
import { formatIndianDate, formatIndianDateRange, TripPreferencesInput, validateTripPreferences } from "@/lib/planning";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";

type Semester = {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  timetable_version: number | null;
  calendar_verified_at: string | null;
};

type RunSummary = {
  id: string;
  created_at: string;
  timetable_version_number: number;
  recommendation_count: number;
  saved_recommendation_count: number;
  is_outdated: boolean;
  preferences: TripPreferencesInput;
};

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
      if (!data.session) {
        window.location.assign("/login");
        return;
      }
      Promise.all([
        apiFetch(`/api/semesters/${id}`),
        apiFetch(`/api/semesters/${id}/optimization-runs`),
      ])
        .then(async ([semesterResponse, runsResponse]) => {
          const semesterBody = await semesterResponse.json();
          if (!semesterResponse.ok) throw new Error(semesterBody.detail ?? "Semester could not be loaded.");
          const runsBody = await runsResponse.json();
          if (!runsResponse.ok) throw new Error(runsBody.detail ?? "Previous planning runs could not be loaded.");
          setSemester(semesterBody);
          setEarliest(semesterBody.start_date);
          setLatest(semesterBody.end_date);
          setRuns(runsBody);
        })
        .catch((cause: unknown) =>
          setError(cause instanceof Error ? cause.message : "Could not load planning data.")
        )
        .finally(() => setLoading(false));
    });
  }, [id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const preferences: TripPreferencesInput = {
      duration_days: duration,
      earliest_departure: earliest,
      latest_return: latest,
      excluded_dates: excluded,
      block_on_exams: blockOnExams,
    };
    const errors = validateTripPreferences(preferences);
    if (semester && (earliest < semester.start_date || latest > semester.end_date)) {
      errors.push("Choose a travel range inside the semester dates.");
    }
    setFieldErrors(errors);
    setError("");
    if (errors.length) return;
    setBusy(true);
    try {
      const response = await apiFetch(`/api/semesters/${id}/optimize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences }),
      });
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

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-dark-bg dark:text-dark-ink">
        <div className="flex-1 p-10 text-xs text-ink/70 dark:text-dark-muted">Loading travel planner…</div>
        <SiteFooter />
      </div>
    );
  }

  if (!semester) {
    return (
      <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-dark-bg dark:text-dark-ink">
        <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
          <div className="mx-auto flex max-w-5xl items-center justify-between">
            <Link href="/dashboard" className="text-xs font-semibold text-forest dark:text-lime">
              ← Semesters
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <div className="flex-1 p-10">
          <p role="alert" className="text-xs text-rose-700 dark:text-rose-400">
            {error || "Semester could not be loaded."}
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
            href={`/semesters/${id}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest transition hover:underline dark:text-lime"
          >
            <ArrowLeft size={14} /> Back to {semester.name}
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 px-5 py-8 sm:px-8">
        <div className="mx-auto max-w-5xl">
          <div className="mt-4">
            <p className="text-xs font-bold uppercase tracking-[.16em] text-forest dark:text-lime">
              Trip Planner
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink dark:text-dark-ink sm:text-4xl">
              Find a good time to go home.
            </h1>
            <p className="mt-2 max-w-2xl text-xs leading-6 text-ink/70 dark:text-dark-muted">
              Homebound searches your verified timetable and calendar, then ranks travel windows by missed academic commitments.
            </p>
          </div>

          <section className="mt-6 grid gap-3 sm:grid-cols-2">
            <Readiness
              title="Verified Timetable"
              ready={Boolean(semester.timetable_version)}
              detail={
                semester.timetable_version
                  ? `Version ${semester.timetable_version}`
                  : "Upload and confirm a timetable before planning."
              }
              href={`/upload?semester_id=${id}&kind=timetable`}
            />
            <Readiness
              title="Verified Academic Calendar"
              ready={Boolean(semester.calendar_verified_at)}
              detail={
                semester.calendar_verified_at
                  ? "Calendar events are linked to this semester."
                  : "Upload and confirm a calendar with at least one event."
              }
              href={`/upload?semester_id=${id}&kind=calendar`}
            />
          </section>

          <form
            onSubmit={submit}
            className="mt-6 rounded-3xl border border-ink/10 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-dark-surface sm:p-7"
          >
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest/10 text-forest dark:bg-forest/30 dark:text-lime">
                <CalendarDays size={20} />
              </span>
              <div>
                <h2 className="text-lg font-bold text-ink dark:text-dark-ink">Your Trip Constraints</h2>
                <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                  Dates are inclusive: a 2-day trip covers both departure and return dates.
                </p>
              </div>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                  Duration
                </label>
                <select
                  value={duration}
                  onChange={(event) => setDuration(Number(event.target.value))}
                  className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                >
                  {Array.from({ length: 20 }, (_, index) => index + 2).map((days) => (
                    <option key={days} value={days}>
                      {days} days
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                  Earliest Departure
                </label>
                <input
                  required
                  type="date"
                  min={semester.start_date}
                  max={semester.end_date}
                  value={earliest}
                  onChange={(event) => setEarliest(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                  Latest Return
                </label>
                <input
                  required
                  type="date"
                  min={semester.start_date}
                  max={semester.end_date}
                  value={latest}
                  onChange={(event) => setLatest(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                />
              </div>
            </div>

            <div className="mt-6 grid gap-5 md:grid-cols-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                  Dates you cannot travel
                </h3>
                <p className="mt-1 text-xs leading-5 text-ink/70 dark:text-dark-muted">
                  Any window overlapping one of these dates is excluded.
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    type="date"
                    min={semester.start_date}
                    max={semester.end_date}
                    value={excludedDraft}
                    onChange={(event) => setExcludedDraft(event.target.value)}
                    aria-label="Date to exclude"
                    className="min-w-0 flex-1 rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                  <button
                    type="button"
                    onClick={addExcludedDate}
                    disabled={!excludedDraft}
                    className="inline-flex items-center gap-1 rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs font-semibold text-ink transition hover:border-forest disabled:opacity-40 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
                  >
                    <Plus size={14} /> Add
                  </button>
                </div>
                {excluded.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {excluded.map((date) => (
                      <li
                        key={date}
                        className="flex items-center gap-1.5 rounded-full border border-ink/10 bg-paper px-3 py-1 text-xs font-medium text-ink dark:border-white/10 dark:bg-dark-subtle dark:text-dark-ink"
                      >
                        {formatIndianDate(date)}
                        <button
                          type="button"
                          onClick={() => setExcluded((values) => values.filter((item) => item !== date))}
                          aria-label={`Remove ${date}`}
                          className="hover:text-rose-600"
                        >
                          <X size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-ink/8 bg-paper/60 p-4 dark:border-white/8 dark:bg-dark-subtle/50">
                <input
                  type="checkbox"
                  checked={blockOnExams}
                  onChange={(event) => setBlockOnExams(event.target.checked)}
                  className="mt-1 accent-forest"
                />
                <span>
                  <span className="block text-xs font-bold text-ink dark:text-dark-ink">
                    Avoid Examinations
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-ink/70 dark:text-dark-muted">
                    Windows overlapping an exam are excluded. Turn this off to include exam dates as weighted missed commitments.
                  </span>
                </span>
              </label>
            </div>

            {fieldErrors.length > 0 && (
              <div
                role="alert"
                className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
              >
                <div className="flex items-center gap-2 font-bold">
                  <CircleAlert size={16} /> Check these trip details
                </div>
                <ul className="mt-2 list-inside list-disc space-y-1">
                  {fieldErrors.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="mt-5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200"
              >
                {error}
              </p>
            )}

            <div className="mt-6 flex flex-col gap-3 border-t border-ink/8 pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
              <p className="text-xs text-ink/70 dark:text-dark-muted">
                Uses only verified semester records. No attendance percentages are inferred.
              </p>
              <button
                disabled={busy}
                className="inline-flex items-center justify-center rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1b3b2e] disabled:opacity-50 dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
              >
                {busy ? (
                  <>
                    <LoaderCircle className="mr-2 animate-spin" size={16} /> Finding Windows…
                  </>
                ) : (
                  <>
                    <Sparkles className="mr-2" size={16} /> Find Travel Windows
                  </>
                )}
              </button>
            </div>
          </form>

          <section className="mt-9">
            <div className="flex items-end justify-between gap-3 border-b border-ink/8 pb-3 dark:border-white/10">
              <div>
                <h2 className="text-lg font-bold text-ink dark:text-dark-ink">Previous Planning Runs</h2>
                <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                  Your saved comparisons remain tied to the timetable version used.
                </p>
              </div>
              <span className="text-xs text-ink/70 dark:text-dark-muted">
                {runs.length} run{runs.length === 1 ? "" : "s"}
              </span>
            </div>
            {runs.length ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {runs.map((run) => (
                  <Link
                    key={run.id}
                    href={`/optimization-runs/${run.id}`}
                    className="rounded-2xl border border-ink/10 bg-white p-4 shadow-2xs transition hover:border-forest/40 dark:border-white/10 dark:bg-dark-surface dark:hover:border-lime/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-ink dark:text-dark-ink">
                        {new Date(run.created_at).toLocaleString()}
                      </p>
                      {run.is_outdated && (
                        <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                          Earlier Data
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-ink/70 dark:text-dark-muted">
                      {run.preferences.duration_days} days · timetable v{run.timetable_version_number} · {run.recommendation_count} windows
                    </p>
                    <p className="mt-2 text-xs font-semibold text-forest dark:text-lime">
                      {run.saved_recommendation_count} saved recommendation{run.saved_recommendation_count === 1 ? "" : "s"}
                    </p>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-2xl border border-dashed border-ink/20 bg-white/70 p-6 text-center text-xs text-ink/70 dark:border-white/10 dark:bg-dark-surface/50 dark:text-dark-muted">
                Your planning history will appear here after your first search.
              </p>
            )}
          </section>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

function Readiness({
  title,
  ready,
  detail,
  href,
}: {
  title: string;
  ready: boolean;
  detail: string;
  href: string;
}) {
  return (
    <article className="rounded-2xl border border-ink/10 bg-white p-4 shadow-2xs dark:border-white/10 dark:bg-dark-surface">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-bold text-ink dark:text-dark-ink">{title}</h2>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
            ready
              ? "bg-forest/10 text-forest dark:bg-forest/30 dark:text-lime"
              : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
          }`}
        >
          {ready ? "Ready" : "Needed"}
        </span>
      </div>
      <p className="mt-2 text-xs text-ink/70 dark:text-dark-muted">{detail}</p>
      {!ready && (
        <Link
          href={href}
          className="mt-3 inline-flex text-xs font-semibold text-forest hover:underline dark:text-lime"
        >
          Add verified data →
        </Link>
      )}
    </article>
  );
}
