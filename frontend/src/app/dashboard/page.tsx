"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Calendar, LoaderCircle, Plane, Plus } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";
import { apiFetch, supabase } from "@/lib/supabase";

type Semester = {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  timetable_version: number | null;
  calendar_verified_at: string | null;
};

export default function DashboardPage() {
  const [items, setItems] = useState<Semester[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) {
        window.location.assign("/login");
        return;
      }
      apiFetch("/api/semesters")
        .then(async (r) => {
          const body = await r.json();
          if (!r.ok) throw new Error(body.detail ?? "Could not load semesters.");
          setItems(body);
        })
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false));
    });
  }, []);

  async function logout() {
    await supabase.auth.signOut();
    window.location.assign("/login");
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-6 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 font-bold tracking-tight">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-forest text-lime shadow-xs">
            <Plane size={16} strokeWidth={2.2} />
          </span>
          <span>homebound</span>
        </Link>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <button
            onClick={logout}
            className="rounded-full border border-ink/15 px-3 py-1.5 text-xs font-semibold text-ink/75 transition hover:border-forest hover:text-forest dark:border-white/15 dark:text-dark-muted dark:hover:border-lime dark:hover:text-lime"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="flex-1 px-5 py-8 sm:px-8">
        <div className="mx-auto max-w-5xl">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink/10 pb-6 dark:border-white/10">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[.16em] text-forest dark:text-lime">
                Your academic data
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Semesters</h1>
              <p className="mt-1 text-sm text-ink/75 dark:text-dark-muted">
                Manage your saved class schedules and semester travel plans.
              </p>
            </div>
            <Link
              href="/semesters/new"
              className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
            >
              <Plus size={16} /> Create semester
            </Link>
          </div>

          {loading ? (
            <div className="mt-12 flex items-center gap-2 text-sm text-ink/70 dark:text-dark-muted">
              <LoaderCircle className="animate-spin" size={18} /> Loading your semesters…
            </div>
          ) : error ? (
            <p
              role="alert"
              className="mt-8 rounded-xl border border-rose-300/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-200"
            >
              {error}
            </p>
          ) : items.length === 0 ? (
            <div className="mt-8 rounded-3xl border border-dashed border-ink/20 bg-white p-10 text-center shadow-xs dark:border-white/15 dark:bg-dark-surface sm:p-14">
              <h2 className="text-xl font-semibold">No semesters yet</h2>
              <p className="mt-2 max-w-md mx-auto text-sm text-ink/75 dark:text-dark-muted">
                Create a semester to save and verify your weekly timetable with MIT Manipal&apos;s central academic calendar.
              </p>
              <Link
                href="/semesters/new"
                className="mt-6 inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
              >
                Create your first semester <ArrowRight size={16} />
              </Link>
            </div>
          ) : (
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {items.map((item) => (
                <Link
                  key={item.id}
                  href={`/semesters/${item.id}`}
                  className="group rounded-3xl border border-ink/10 bg-white p-6 shadow-xs transition hover:border-forest/40 dark:border-white/10 dark:bg-dark-surface dark:hover:border-lime/40"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h2 className="text-xl font-bold tracking-tight text-ink group-hover:text-forest dark:text-dark-ink dark:group-hover:text-lime">
                        {item.name}
                      </h2>
                      <p className="mt-1 text-xs text-ink/75 dark:text-dark-muted">
                        {item.start_date} – {item.end_date}
                      </p>
                    </div>
                    <ArrowRight
                      size={18}
                      className="text-ink/40 transition group-hover:translate-x-1 group-hover:text-forest dark:text-white/30 dark:group-hover:text-lime"
                    />
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2 text-xs">
                    <span className="rounded-full border border-ink/10 bg-paper px-3 py-1 font-medium text-ink/80 dark:border-white/10 dark:bg-dark-subtle dark:text-dark-muted">
                      {item.timetable_version ? `Timetable v${item.timetable_version}` : "No verified timetable"}
                    </span>
                    <span className="rounded-full border border-ink/10 bg-paper px-3 py-1 font-medium text-ink/80 dark:border-white/10 dark:bg-dark-subtle dark:text-dark-muted">
                      {item.calendar_verified_at ? "Calendar verified" : "No verified calendar"}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
