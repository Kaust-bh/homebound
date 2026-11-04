"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Calendar, FileText, Plus, Trash2 } from "lucide-react";
import { apiFetch, supabase } from "@/lib/supabase";
import { ScheduleEditor } from "@/components/ScheduleEditor";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";
import { formatIndianDateRange } from "@/lib/planning";

type Document = {
  id: string;
  file_name: string;
  document_kind: string;
  extraction_status: string | null;
};

type Semester = {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  timetable_version: number | null;
  calendar_verified_at: string | null;
  academic_data_revision: number;
  sessions: {
    id: string;
    subject: string;
    day?: string;
    start_time: string;
    end_time: string;
    session_type: string;
  }[];
  events: {
    id: string;
    title: string;
    start_date: string;
    end_date: string;
    event_type: string;
  }[];
  documents: Document[];
};

export default function SemesterPage() {
  const { id } = useParams<{ id: string }>();
  const [semester, setSemester] = useState<Semester | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) {
        window.location.assign("/login");
        return;
      }
      apiFetch(`/api/semesters/${id}`)
        .then(async (response) => {
          const body = await response.json();
          if (!response.ok) throw new Error(body.detail ?? "Semester could not be loaded.");
          setSemester(body);
        })
        .catch((cause: unknown) =>
          setError(cause instanceof Error ? cause.message : "Semester could not be loaded.")
        )
        .finally(() => setLoading(false));
    });
  }, [id]);

  async function remove() {
    if (!window.confirm("Delete this semester and its saved documents?")) return;
    const response = await apiFetch(`/api/semesters/${id}`, { method: "DELETE" });
    if (response.ok) window.location.assign("/dashboard");
    else setError("Could not delete semester.");
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-dark-bg dark:text-dark-ink">
        <div className="flex-1 p-10 text-sm text-ink/70 dark:text-dark-muted">Loading semester…</div>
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
          <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
            {error || "Semester not found."}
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
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest transition hover:underline dark:text-lime"
          >
            <ArrowLeft size={14} /> Back to Semesters
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 px-5 py-8 sm:px-8">
        <div className="mx-auto max-w-5xl">
          <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-ink/8 pb-6 dark:border-white/10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.16em] text-forest dark:text-lime">
                Semester Details
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink dark:text-dark-ink sm:text-4xl">
                {semester.name}
              </h1>
              <p className="mt-1 text-sm text-ink/70 dark:text-dark-muted">
                {formatIndianDateRange(semester.start_date, semester.end_date)}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Link
                href={`/semesters/${id}/plan`}
                className="rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1b3b2e] dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
              >
                Plan a Trip
              </Link>
              <button
                onClick={remove}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 px-4 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-400 dark:hover:bg-rose-500/10"
              >
                <Trash2 size={13} /> Delete Semester
              </button>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200"
            >
              {error}
            </p>
          )}

          <section className="mt-6 grid gap-4 sm:grid-cols-2">
            <Status
              title="Timetable"
              status={
                semester.timetable_version
                  ? `Verified · version ${semester.timetable_version}`
                  : "No verified timetable"
              }
              href={`/upload?semester_id=${id}`}
              button="Upload Timetable"
            />
            <Status
              title="Academic Calendar"
              status="Centrally maintained MIT Manipal calendar is automatically applied for holidays, exams and events."
              badge="Central Calendar Applied"
            />
          </section>

          <section className="mt-6 rounded-2xl border border-ink/10 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-6">
            <h2 className="text-lg font-bold text-ink dark:text-dark-ink">Saved Schedule</h2>
            {semester.sessions.length ? (
              <div className="mt-4 divide-y divide-ink/8 dark:divide-white/8">
                {semester.sessions.map((session) => (
                  <div
                    key={session.id}
                    className="flex flex-wrap justify-between gap-2 py-3 text-xs"
                  >
                    <span className="font-semibold text-ink dark:text-dark-ink">
                      {session.subject}{" "}
                      <span className="font-normal text-ink/70 dark:text-dark-muted">
                        · {session.session_type}
                      </span>
                    </span>
                    <span className="text-ink/70 dark:text-dark-muted">
                      {session.day ?? "Specific date"} · {session.start_time.slice(0, 5)}–
                      {session.end_time.slice(0, 5)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-ink/70 dark:text-dark-muted">
                Verified timetable sessions will appear here.
              </p>
            )}
          </section>

          <section className="mt-6 rounded-2xl border border-ink/10 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-6">
            <h2 className="text-lg font-bold text-ink dark:text-dark-ink">Academic Events</h2>
            {semester.events.length ? (
              <div className="mt-4 divide-y divide-ink/8 dark:divide-white/8">
                {semester.events.map((event) => (
                  <div
                    key={event.id}
                    className="flex flex-wrap justify-between gap-2 py-3 text-xs"
                  >
                    <span className="font-semibold text-ink dark:text-dark-ink">
                      {event.title}{" "}
                      <span className="font-normal text-ink/70 dark:text-dark-muted">
                        · {event.event_type}
                      </span>
                    </span>
                    <span className="text-ink/70 dark:text-dark-muted">
                      {formatIndianDateRange(event.start_date, event.end_date)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-ink/70 dark:text-dark-muted">
                Verified calendar events will appear here.
              </p>
            )}
          </section>

          <section className="mt-6 rounded-2xl border border-ink/10 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-6">
            <h2 className="text-lg font-bold text-ink dark:text-dark-ink">Documents</h2>
            {semester.documents.length ? (
              <ul className="mt-4 space-y-2">
                {semester.documents.map((document) => (
                  <li
                    key={document.id}
                    className="flex justify-between gap-2 rounded-xl border border-ink/8 bg-paper/60 p-3 text-xs dark:border-white/8 dark:bg-dark-subtle/50"
                  >
                    <span className="font-medium text-ink dark:text-dark-ink">
                      {document.file_name}{" "}
                      <span className="text-ink/70 dark:text-dark-muted">
                        · {document.document_kind}
                      </span>
                    </span>
                    <span className="capitalize text-forest dark:text-lime">
                      {document.extraction_status ?? "uploaded"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-xs text-ink/70 dark:text-dark-muted">
                Uploaded files are kept private and associated with this semester.
              </p>
            )}
          </section>

          <div className="mt-8">
            <ScheduleEditor
              semesterId={semester.id}
              startDate={semester.start_date}
              endDate={semester.end_date}
              sessions={semester.sessions}
              initialEvents={semester.events}
            />
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

function Status({
  title,
  status,
  href,
  button,
  badge,
}: {
  title: string;
  status: string;
  href?: string;
  button?: string;
  badge?: string;
}) {
  return (
    <article className="rounded-2xl border border-ink/10 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-dark-surface sm:p-6">
      <h2 className="text-base font-bold text-ink dark:text-dark-ink">{title}</h2>
      <p className="mt-2 text-xs text-ink/70 dark:text-dark-muted">{status}</p>
      {href && button ? (
        <Link
          href={href}
          className="mt-5 inline-flex rounded-full bg-forest px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#1b3b2e] dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
        >
          {button}
        </Link>
      ) : badge ? (
        <span className="mt-5 inline-flex items-center rounded-full bg-forest/10 px-3 py-1 text-xs font-semibold text-forest dark:bg-lime/20 dark:text-lime">
          {badge}
        </span>
      ) : null}
    </article>
  );
}
