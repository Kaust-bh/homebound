"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, supabase } from "@/lib/supabase";
import { ScheduleEditor } from "@/components/ScheduleEditor";

type Document = { id: string; file_name: string; document_kind: string; extraction_status: string | null };
type Semester = {
  id: string; name: string; start_date: string; end_date: string;
  timetable_version: number | null; calendar_verified_at: string | null;
  academic_data_revision: number;
  sessions: { id: string; subject: string; day?: string; start_time: string; end_time: string; session_type: string }[];
  events: { id: string; title: string; start_date: string; end_date: string; event_type: string }[];
  documents: Document[];
};

export default function SemesterPage() {
  const { id } = useParams<{ id: string }>();
  const [semester, setSemester] = useState<Semester | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) { window.location.assign("/login"); return; }
      apiFetch(`/api/semesters/${id}`).then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.detail ?? "Semester could not be loaded.");
        setSemester(body);
      }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Semester could not be loaded.")).finally(() => setLoading(false));
    });
  }, [id]);

  async function remove() {
    if (!window.confirm("Delete this semester and its saved documents?")) return;
    const response = await apiFetch(`/api/semesters/${id}`, { method: "DELETE" });
    if (response.ok) window.location.assign("/dashboard");
    else setError("Could not delete semester.");
  }

  if (loading) return <main className="min-h-screen bg-paper p-10 text-ink/70">Loading semester…</main>;
  if (!semester) return <main className="min-h-screen bg-paper p-10"><Link href="/dashboard" className="text-forest">← Semesters</Link><p role="alert" className="mt-6 text-red-700">{error || "Semester not found."}</p></main>;

  return <main className="min-h-screen bg-paper px-5 py-8 sm:px-8"><div className="mx-auto max-w-5xl">
    <Link href="/dashboard" className="text-sm text-forest">← Semesters</Link>
    <div className="mt-8 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.16em] text-forest">Semester details</p><h1 className="mt-2 text-4xl font-semibold">{semester.name}</h1><p className="mt-2 text-sm text-ink/70">{semester.start_date} – {semester.end_date}</p></div><div className="flex items-center gap-3"><Link href={`/semesters/${id}/plan`} className="rounded-full bg-forest px-5 py-3 text-sm font-semibold text-white">Plan a trip</Link><button onClick={remove} className="rounded-full border border-red-200 px-4 py-2 text-sm text-red-700">Delete semester</button></div></div>
    {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    <section className="mt-8 grid gap-4 sm:grid-cols-2"><Status title="Timetable" status={semester.timetable_version ? `Verified · version ${semester.timetable_version}` : "No verified timetable"} href={`/upload?semester_id=${id}&kind=timetable`} button="Upload timetable"/><Status title="Academic calendar" status={semester.calendar_verified_at ? "Verified" : "No verified calendar"} href={`/upload?semester_id=${id}&kind=calendar`} button="Upload calendar"/></section>
    <section className="mt-8 rounded-2xl border border-ink/10 bg-white p-5"><h2 className="text-xl font-semibold">Saved schedule</h2>{semester.sessions.length ? <div className="mt-4 divide-y divide-ink/8">{semester.sessions.map((session) => <div key={session.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="font-medium">{session.subject} <span className="font-normal text-ink/70">· {session.session_type}</span></span><span className="text-ink/70">{session.day ?? "Specific date"} · {session.start_time.slice(0, 5)}–{session.end_time.slice(0, 5)}</span></div>)}</div> : <p className="mt-3 text-sm text-ink/70">Verified timetable sessions will appear here.</p>}</section>
    <section className="mt-5 rounded-2xl border border-ink/10 bg-white p-5"><h2 className="text-xl font-semibold">Academic events</h2>{semester.events.length ? <div className="mt-4 divide-y divide-ink/8">{semester.events.map((event) => <div key={event.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="font-medium">{event.title} <span className="font-normal text-ink/70">· {event.event_type}</span></span><span className="text-ink/70">{event.start_date}{event.end_date !== event.start_date ? ` – ${event.end_date}` : ""}</span></div>)}</div> : <p className="mt-3 text-sm text-ink/70">Verified calendar events will appear here.</p>}</section>
    <section className="mt-5 rounded-2xl border border-ink/10 bg-white p-5"><h2 className="text-xl font-semibold">Documents</h2>{semester.documents.length ? <ul className="mt-3 space-y-2">{semester.documents.map((document) => <li key={document.id} className="flex justify-between gap-2 text-sm"><span>{document.file_name} <span className="text-ink/70">· {document.document_kind}</span></span><span className="text-ink/70">{document.extraction_status ?? "uploaded"}</span></li>)}</ul> : <p className="mt-3 text-sm text-ink/70">Uploaded files are kept private and associated with this semester.</p>}</section>
    <ScheduleEditor semesterId={semester.id} startDate={semester.start_date} endDate={semester.end_date} sessions={semester.sessions} initialEvents={semester.events} />
  </div></main>;
}

function Status({ title, status, href, button }: { title: string; status: string; href: string; button: string }) {
  return <article className="rounded-2xl border border-ink/10 bg-white p-5"><h2 className="text-lg font-semibold">{title}</h2><p className="mt-2 text-sm text-ink/70">{status}</p><Link href={href} className="mt-5 inline-flex rounded-full bg-forest px-4 py-2.5 text-sm font-semibold text-white">{button}</Link></article>;
}
