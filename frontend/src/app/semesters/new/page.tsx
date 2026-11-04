"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, CalendarDays, LoaderCircle } from "lucide-react";
import { apiFetch, supabase } from "@/lib/supabase";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";

export default function NewSemesterPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) window.location.assign("/login");
    });
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      const response = await apiFetch("/api/semesters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: f.get("name"),
          start_date: f.get("start_date"),
          end_date: f.get("end_date"),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Could not create semester.");
      window.location.assign(`/semesters/${body.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create semester.");
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <header className="border-b border-ink/8 px-6 py-4 dark:border-white/10">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest transition hover:underline dark:text-lime"
          >
            <ArrowLeft size={14} /> Back to Semesters
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 px-5 py-10">
        <div className="mx-auto max-w-2xl">
          <form
            onSubmit={submit}
            className="rounded-3xl border border-ink/10 bg-white p-7 shadow-xs dark:border-white/10 dark:bg-dark-surface sm:p-9"
          >
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-forest/10 text-forest dark:bg-forest/30 dark:text-lime">
                <CalendarDays size={18} />
              </span>
              <p className="text-xs font-bold uppercase tracking-[.16em] text-forest dark:text-lime">
                New Semester
              </p>
            </div>

            <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink dark:text-dark-ink">
              Set your semester dates
            </h1>
            <p className="mt-2 text-sm text-ink/70 dark:text-dark-muted">
              Upload and verify your weekly timetable after creating it. MIT Manipal&apos;s academic calendar is centrally applied.
            </p>

            <div className="mt-8 space-y-5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                  Semester Name
                </label>
                <input
                  required
                  name="name"
                  placeholder="e.g. Odd Semester 2026-27"
                  className="mt-2 w-full rounded-xl border border-ink/15 bg-white px-4 py-3 text-sm text-ink placeholder:text-ink/40 focus:border-forest focus:outline-hidden focus:ring-2 focus:ring-forest/20 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:placeholder:text-dark-muted dark:focus:border-lime dark:focus:ring-lime/20"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                    Starts
                  </label>
                  <input
                    required
                    type="date"
                    name="start_date"
                    className="mt-2 w-full rounded-xl border border-ink/15 bg-white px-4 py-3 text-sm text-ink focus:border-forest focus:outline-hidden focus:ring-2 focus:ring-forest/20 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:focus:border-lime dark:focus:ring-lime/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                    Ends
                  </label>
                  <input
                    required
                    type="date"
                    name="end_date"
                    className="mt-2 w-full rounded-xl border border-ink/15 bg-white px-4 py-3 text-sm text-ink focus:border-forest focus:outline-hidden focus:ring-2 focus:ring-forest/20 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:focus:border-lime dark:focus:ring-lime/20"
                  />
                </div>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="mt-5 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs font-medium text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200"
              >
                {error}
              </p>
            )}

            <div className="mt-8 flex justify-end">
              <button
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1b3b2e] disabled:opacity-50 dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
              >
                {busy ? (
                  <>
                    <LoaderCircle size={16} className="animate-spin" /> Saving…
                  </>
                ) : (
                  "Create Semester"
                )}
              </button>
            </div>
          </form>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
