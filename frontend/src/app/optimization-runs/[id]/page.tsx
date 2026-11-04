"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, CircleAlert, LoaderCircle, Bookmark, CalendarDays } from "lucide-react";
import { apiFetch, supabase } from "@/lib/supabase";
import { enumerateDates, formatIndianDate, formatIndianDateRange } from "@/lib/planning";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";

type Missed = {
  date: string;
  session_id: string;
  subject: string;
  subject_code?: string | null;
  session_type: string;
  start_time: string;
  end_time: string;
  weight: number;
};

type Recommendation = {
  id: string;
  rank: number;
  is_saved: boolean;
  departure_date: string;
  return_date: string;
  duration_days: number;
  missed_sessions: Missed[];
  missed_lectures: number;
  missed_tutorials: number;
  missed_practicals: number;
  missed_assessments: number;
  weighted_penalty: number;
  hard_constraint_conflicts: string[];
  eligible: boolean;
  explanation: string;
};

type AcademicEvent = {
  id: string;
  title: string;
  event_type: string;
  start_date: string;
  end_date: string;
};

type Run = {
  id: string;
  semester_id: string;
  timetable_version_id: string;
  timetable_version_number: number;
  academic_data_revision: number;
  is_outdated: boolean;
  created_at: string;
  preferences: {
    duration_days: number;
    earliest_departure: string;
    latest_return: string;
    block_on_exams: boolean;
    excluded_dates: string[];
  };
  input_snapshot: {
    semester: {
      name: string;
      start_date: string;
      end_date: string;
      events: AcademicEvent[];
    };
  };
  recommendations: Recommendation[];
};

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
      if (!data.session) {
        window.location.assign("/login");
        return;
      }
      apiFetch(`/api/optimization-runs/${id}`)
        .then(async (response) => {
          const body = await response.json();
          if (!response.ok) throw new Error(body.detail ?? "This planning run could not be loaded.");
          const loaded = body as Run;
          setRun(loaded);
          if (loaded.recommendations[0]) setSelectedId(loaded.recommendations[0].id);
        })
        .catch((cause: unknown) =>
          setError(cause instanceof Error ? cause.message : "Could not load recommendations.")
        )
        .finally(() => setLoading(false));
    });
  }, [id]);

  const selected = useMemo(
    () => run?.recommendations.find((item) => item.id === selectedId) ?? null,
    [run, selectedId]
  );
  const compared = useMemo(
    () => run?.recommendations.filter((item) => compareIds.includes(item.id)) ?? [],
    [run, compareIds]
  );

  async function toggleSaved(recommendation: Recommendation) {
    setSaving(recommendation.id);
    try {
      const response = await apiFetch(`/api/recommendations/${recommendation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_saved: !recommendation.is_saved }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not update saved recommendation.");
      setRun((current) =>
        current
          ? {
              ...current,
              recommendations: current.recommendations.map((item) =>
                item.id === body.id ? body : item
              ),
            }
          : current
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update saved recommendation.");
    } finally {
      setSaving("");
    }
  }

  function toggleCompare(recommendationId: string) {
    setCompareIds((items) =>
      items.includes(recommendationId)
        ? items.filter((item) => item !== recommendationId)
        : [...items, recommendationId]
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-dark-bg dark:text-dark-ink">
        <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
          <div className="mx-auto flex max-w-6xl items-center justify-between">
            <Link href="/dashboard" className="text-xs font-semibold text-forest dark:text-lime">
              ← Dashboard
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <div className="flex flex-1 items-center justify-center gap-2 p-10 text-xs text-ink/70 dark:text-dark-muted">
          <LoaderCircle size={18} className="animate-spin text-forest dark:text-lime" /> Loading recommendations…
        </div>
        <SiteFooter />
      </div>
    );
  }

  if (!run) {
    return (
      <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-dark-bg dark:text-dark-ink">
        <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
          <div className="mx-auto flex max-w-6xl items-center justify-between">
            <Link href="/dashboard" className="text-xs font-semibold text-forest dark:text-lime">
              ← Dashboard
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <div className="flex-1 p-10">
          <p role="alert" className="text-xs text-rose-700 dark:text-rose-400">
            {error || "Planning run not found."}
          </p>
        </div>
        <SiteFooter />
      </div>
    );
  }

  const semester = run.input_snapshot.semester;

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <Link
            href={`/semesters/${run.semester_id}/plan`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest transition hover:underline dark:text-lime"
          >
            <ArrowLeft size={14} /> Back to Trip Planner
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 px-5 py-8 sm:px-8">
        <div className="mx-auto max-w-6xl">
          <header className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-ink/8 pb-6 dark:border-white/10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.16em] text-forest dark:text-lime">
                Travel Recommendations
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink dark:text-dark-ink sm:text-4xl">
                {semester.name}
              </h1>
              <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                {run.preferences.duration_days} days · timetable v{run.timetable_version_number} ·{" "}
                {new Date(run.created_at).toLocaleString()}
              </p>
            </div>
            <Link
              href={`/semesters/${run.semester_id}/plan`}
              className="rounded-full border border-ink/15 bg-white px-4 py-2 text-xs font-semibold text-ink shadow-2xs transition hover:border-forest dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink dark:hover:border-lime"
            >
              Run Another Search
            </Link>
          </header>

          <div className="mt-6 flex gap-3 rounded-2xl border border-ink/10 bg-white p-4 text-xs leading-6 text-ink/80 shadow-2xs dark:border-white/10 dark:bg-dark-surface dark:text-dark-muted">
            <Check size={17} className="mt-0.5 shrink-0 text-forest dark:text-lime" />
            <p>
              Ranked from verified academic records. Lower weighted penalty ranks first; ties are resolved using practicals, total missed commitments, assessments, then earlier dates. No attendance percentages are estimated.
            </p>
          </div>

          {run.is_outdated && (
            <div
              role="status"
              className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-6 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
            >
              <strong>This run uses an earlier academic data revision.</strong> The timetable, calendar, or schedule overrides changed after this search. Run planning again to use the latest data.
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200"
            >
              {error}
            </p>
          )}

          {run.recommendations.length === 0 ? (
            <section className="mt-7 rounded-2xl border border-amber-300/40 bg-amber-500/10 p-6 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
              <h2 className="flex items-center gap-2 font-bold text-amber-950 dark:text-amber-100">
                <CircleAlert size={17} /> No Eligible Travel Windows
              </h2>
              <p className="mt-2 leading-6">
                The selected dates may be too short, excluded, or overlap hard examination constraints. Adjust dates or exam settings and try again.
              </p>
            </section>
          ) : (
            <>
              <section className="mt-8">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink/8 pb-3 dark:border-white/10">
                  <div>
                    <h2 className="text-lg font-bold text-ink dark:text-dark-ink">Best Travel Windows</h2>
                    <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                      {run.recommendations.length} ranked option{run.recommendations.length === 1 ? "" : "s"}; select two or more to compare.
                    </p>
                  </div>
                  <span className="text-xs text-ink/70 dark:text-dark-muted">
                    Exam restriction: {run.preferences.block_on_exams ? "on" : "off"}
                  </span>
                </div>

                <div className="mt-4 grid gap-3 lg:grid-cols-2">
                  {run.recommendations.map((recommendation) => (
                    <article
                      key={recommendation.id}
                      className={`rounded-2xl border bg-white p-5 shadow-2xs transition dark:bg-dark-surface ${
                        selectedId === recommendation.id
                          ? "border-forest/60 dark:border-lime/60 ring-1 ring-forest/20 dark:ring-lime/20"
                          : "border-ink/10 dark:border-white/10"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-[.13em] text-forest dark:text-lime">
                            Option {recommendation.rank}
                          </p>
                          <h3 className="mt-1 text-xl font-bold tracking-tight text-ink dark:text-dark-ink">
                            {formatIndianDateRange(recommendation.departure_date, recommendation.return_date)}
                          </h3>
                          <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
                            {recommendation.duration_days} calendar days
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-2xl font-bold text-ink dark:text-dark-ink">
                            {recommendation.weighted_penalty}
                          </p>
                          <p className="text-[10px] font-medium uppercase tracking-wider text-ink/70 dark:text-dark-muted">
                            Weighted Penalty
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-2 text-xs sm:grid-cols-6">
                        {Stat("Missed", recommendation.missed_sessions.length)}
                        {Stat("Lectures", recommendation.missed_lectures)}
                        {Stat("Tutorials", recommendation.missed_tutorials)}
                        {Stat("Labs", recommendation.missed_practicals)}
                        {Stat("Exams", recommendation.missed_assessments)}
                        {Stat("Conflicts", recommendation.hard_constraint_conflicts.length)}
                      </div>

                      <p className="mt-4 text-xs leading-5 text-ink/80 dark:text-dark-muted">
                        {recommendation.explanation}
                      </p>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink/8 pt-4 dark:border-white/10">
                        <label className="flex cursor-pointer items-center gap-2 text-xs text-ink/80 dark:text-dark-muted">
                          <input
                            type="checkbox"
                            checked={compareIds.includes(recommendation.id)}
                            onChange={() => toggleCompare(recommendation.id)}
                            className="accent-forest"
                          />
                          Compare
                        </label>
                        <div className="flex gap-2">
                          <button
                            onClick={() => void toggleSaved(recommendation)}
                            disabled={saving === recommendation.id}
                            className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
                          >
                            {saving === recommendation.id ? (
                              <LoaderCircle size={13} className="animate-spin" />
                            ) : (
                              <Bookmark
                                size={13}
                                className={recommendation.is_saved ? "fill-forest text-forest dark:fill-lime dark:text-lime" : ""}
                              />
                            )}
                            {recommendation.is_saved ? "Saved" : "Save"}
                          </button>
                          <button
                            onClick={() => setSelectedId(recommendation.id)}
                            className="rounded-full bg-forest px-4 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#1b3b2e] dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
                          >
                            Details
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>

              {compared.length >= 2 && (
                <section className="mt-8 overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-2xs dark:border-white/10 dark:bg-dark-surface">
                  <div className="border-b border-ink/8 p-5 dark:border-white/10">
                    <h2 className="text-base font-bold text-ink dark:text-dark-ink">Compare Selected Windows</h2>
                    <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                      All counts come from the same verified snapshot.
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[620px] text-left text-xs">
                      <thead className="bg-paper text-ink/70 dark:bg-dark-subtle dark:text-dark-muted">
                        <tr>
                          <th className="p-3 font-semibold">Window</th>
                          <th className="p-3 font-semibold">Missed</th>
                          <th className="p-3 font-semibold">Lectures</th>
                          <th className="p-3 font-semibold">Tutorials</th>
                          <th className="p-3 font-semibold">Labs</th>
                          <th className="p-3 font-semibold">Assessments</th>
                          <th className="p-3 font-semibold">Penalty</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink/8 dark:divide-white/8">
                        {compared.map((item) => (
                          <tr key={item.id}>
                            <td className="p-3 font-semibold text-ink dark:text-dark-ink">
                              {formatIndianDateRange(item.departure_date, item.return_date)}
                            </td>
                            <td className="p-3">{item.missed_sessions.length}</td>
                            <td className="p-3">{item.missed_lectures}</td>
                            <td className="p-3">{item.missed_tutorials}</td>
                            <td className="p-3">{item.missed_practicals}</td>
                            <td className="p-3">{item.missed_assessments}</td>
                            <td className="p-3 font-bold text-forest dark:text-lime">
                              {item.weighted_penalty}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {selected && (
                <section className="mt-8 grid gap-5 xl:grid-cols-[1.1fr_.9fr]">
                  <div className="rounded-2xl border border-ink/10 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-6">
                    <div className="flex items-center justify-between gap-3 border-b border-ink/8 pb-4 dark:border-white/10">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-forest dark:text-lime">
                          Option {selected.rank} Details
                        </p>
                        <h2 className="mt-1 text-lg font-bold text-ink dark:text-dark-ink">
                          Missed Academic Commitments
                        </h2>
                      </div>
                      <span className="rounded-full bg-paper px-3 py-1 text-xs font-semibold text-ink/80 dark:bg-dark-subtle dark:text-dark-ink">
                        {selected.missed_sessions.length} total
                      </span>
                    </div>

                    {selected.missed_sessions.length ? (
                      <div className="mt-4 divide-y divide-ink/8 dark:divide-white/8">
                        {selected.missed_sessions.map((missed, index) => (
                          <div
                            key={`${missed.session_id}-${missed.date}-${index}`}
                            className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-ink dark:text-dark-ink">{missed.subject}</p>
                              <p className="mt-1 text-[11px] text-ink/70 dark:text-dark-muted">
                                {formatIndianDate(missed.date)} · {missed.session_type}
                                {missed.subject_code ? ` · ${missed.subject_code}` : ""}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="font-semibold text-ink dark:text-dark-ink">
                                {missed.start_time.slice(0, 5)}–{missed.end_time.slice(0, 5)}
                              </p>
                              <p className="mt-0.5 text-[11px] text-ink/70 dark:text-dark-muted">
                                weight {missed.weight}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-5 rounded-xl border border-forest/20 bg-forest/10 p-4 text-xs font-semibold text-forest dark:border-lime/30 dark:bg-forest/30 dark:text-lime">
                        No timetable sessions or calendar events fall inside this travel window.
                      </p>
                    )}

                    {selected.hard_constraint_conflicts.length > 0 && (
                      <div className="mt-4 rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs font-medium text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
                        Exam conflicts: {selected.hard_constraint_conflicts.join(", ")}
                      </div>
                    )}
                  </div>

                  <CalendarVisualization
                    start={semester.start_date}
                    end={semester.end_date}
                    events={semester.events}
                    recommendation={selected}
                  />
                </section>
              )}
            </>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

function Stat(label: string, value: number) {
  return (
    <div className="rounded-xl border border-ink/8 bg-paper/60 p-2 text-center dark:border-white/8 dark:bg-dark-subtle/50">
      <p className="text-[10px] font-bold uppercase tracking-wider text-ink/70 dark:text-dark-muted">
        {label}
      </p>
      <p className="mt-1 font-bold text-ink dark:text-dark-ink">{value}</p>
    </div>
  );
}

function CalendarVisualization({
  start,
  end,
  events,
  recommendation,
}: {
  start: string;
  end: string;
  events: AcademicEvent[];
  recommendation: Recommendation;
}) {
  const dates = enumerateDates(start, end);
  const months = [...new Set(dates.map((value) => value.slice(0, 7)))];
  const tripDates = new Set(enumerateDates(recommendation.departure_date, recommendation.return_date));

  return (
    <div className="rounded-2xl border border-ink/10 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-6">
      <div className="flex items-start gap-3 border-b border-ink/8 pb-4 dark:border-white/10">
        <CalendarDays className="mt-0.5 text-forest dark:text-lime" size={20} />
        <div>
          <h2 className="text-base font-bold text-ink dark:text-dark-ink">Academic Calendar</h2>
          <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
            Selected trip dates and verified event ranges.
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-4 text-xs text-ink/80 dark:text-dark-muted">
        <span className="flex items-center gap-1.5">
          <i className="h-3 w-3 rounded-xs bg-forest dark:bg-lime" /> Trip Window
        </span>
        <span className="flex items-center gap-1.5">
          <i className="h-3 w-3 rounded-xs bg-amber-400 dark:bg-amber-500" /> Academic Event
        </span>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {months.map((month) => (
          <Month
            key={month}
            month={month}
            start={start}
            end={end}
            events={events}
            tripDates={tripDates}
          />
        ))}
      </div>

      <div className="mt-5 border-t border-ink/8 pt-4 dark:border-white/10">
        <h3 className="text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
          Verified Calendar Events
        </h3>
        {events.length ? (
          <ul className="mt-3 space-y-2">
            {events.map((event) => (
              <li
                key={event.id}
                className="flex justify-between gap-2 rounded-lg bg-paper/60 p-2 text-xs dark:bg-dark-subtle/50"
              >
                <span className="font-semibold text-ink dark:text-dark-ink">
                  {event.title}{" "}
                  <span className="font-normal text-ink/70 dark:text-dark-muted">
                    · {event.event_type}
                  </span>
                </span>
                <span className="shrink-0 text-ink/70 dark:text-dark-muted">
                  {formatIndianDateRange(event.start_date, event.end_date)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-ink/70 dark:text-dark-muted">No verified events.</p>
        )}
      </div>
    </div>
  );
}

function Month({
  month,
  start,
  end,
  events,
  tripDates,
}: {
  month: string;
  start: string;
  end: string;
  events: AcademicEvent[];
  tripDates: Set<string>;
}) {
  const [year, monthNumber] = month.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, monthNumber - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array(firstDay.getUTCDay()).fill(null),
    ...Array.from(
      { length: daysInMonth },
      (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`
    ),
  ];
  while (cells.length % 7) cells.push(null);

  return (
    <div className="rounded-xl border border-ink/8 bg-paper/40 p-3 dark:border-white/8 dark:bg-dark-subtle/30">
      <h3 className="mb-2 text-center text-xs font-bold text-ink dark:text-dark-ink">
        {firstDay.toLocaleDateString(undefined, {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        })}
      </h3>
      <div className="grid grid-cols-7 gap-1 text-center">
        {["S", "M", "T", "W", "T", "F", "S"].map((day, index) => (
          <span
            key={`${day}-${index}`}
            className="pb-1 text-[10px] font-bold text-ink/70 dark:text-dark-muted"
          >
            {day}
          </span>
        ))}
        {cells.map((value, index) => {
          const inSemester = Boolean(value && value >= start && value <= end);
          const matching = value
            ? events.filter((event) => event.start_date <= value && value <= event.end_date)
            : [];
          const travel = Boolean(value && tripDates.has(value));
          const title = [
            ...matching.map((event) => event.title),
            ...(travel ? ["Selected travel window"] : []),
          ].join(" · ");

          let cellClass = "bg-paper text-ink/65 dark:bg-dark-subtle dark:text-dark-muted";
          if (!inSemester) {
            cellClass = "text-ink/25 dark:text-white/20";
          } else if (travel) {
            cellClass = "bg-forest font-bold text-white dark:bg-lime dark:text-forest";
          } else if (matching.length) {
            cellClass = "bg-amber-400 font-semibold text-amber-950 dark:bg-amber-500 dark:text-amber-950";
          }

          return (
            <span
              key={`${value ?? "blank"}-${index}`}
              title={title}
              className={`grid aspect-square place-items-center rounded-md text-[10px] ${cellClass}`}
            >
              {value ? Number(value.slice(-2)) : ""}
            </span>
          );
        })}
      </div>
    </div>
  );
}
