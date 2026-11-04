"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, Plane } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => setHydrated(true), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    if (signInError) setError(signInError.message);
    else window.location.assign("/dashboard");
    setBusy(false);
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-6 sm:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
        >
          <ArrowLeft size={16} /> Home
        </Link>
        <div className="flex items-center gap-3">
          <ThemeToggle />
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8">
        <form
          method="post"
          data-hydrated={hydrated ? "true" : undefined}
          onSubmit={submit}
          className="w-full max-w-md rounded-3xl border border-ink/10 bg-white p-7 shadow-xs sm:p-9 dark:border-white/10 dark:bg-dark-surface"
        >
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest text-lime shadow-xs">
              <Plane size={18} strokeWidth={2.2} />
            </span>
            <span className="text-lg font-bold tracking-tight">homebound</span>
          </div>

          <h1 className="mt-8 text-3xl font-semibold tracking-tight text-ink dark:text-dark-ink">
            Welcome back
          </h1>
          <p className="mt-2 text-sm text-ink/75 dark:text-dark-muted">
            Sign in to manage your semesters and saved plans.
          </p>

          <label className="mt-7 block text-xs font-semibold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
            Email
            <input
              required
              type="email"
              name="email"
              placeholder="student@example.test"
              autoComplete="email"
              className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3 text-sm text-ink outline-none transition focus:border-forest focus:ring-2 focus:ring-forest/15 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:focus:border-lime dark:focus:ring-lime/20"
            />
          </label>

          <label className="mt-4 block text-xs font-semibold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
            Password
            <input
              required
              type="password"
              name="password"
              placeholder="••••••••"
              autoComplete="current-password"
              className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-3 text-sm text-ink outline-none transition focus:border-forest focus:ring-2 focus:ring-forest/15 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:focus:border-lime dark:focus:ring-lime/20"
            />
          </label>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-rose-300/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-200"
            >
              {error}
            </p>
          )}

          <button
            disabled={busy}
            type="submit"
            className="mt-6 flex w-full items-center justify-center rounded-full bg-forest p-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] disabled:opacity-50 dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
          >
            {busy ? (
              <>
                <LoaderCircle className="mr-2 animate-spin" size={16} /> Signing in…
              </>
            ) : (
              "Sign in"
            )}
          </button>

          <p className="mt-6 text-center text-xs text-ink/75 dark:text-dark-muted">
            New to Homebound?{" "}
            <Link
              className="font-semibold text-forest underline decoration-forest/30 underline-offset-4 hover:decoration-forest dark:text-lime dark:decoration-lime/40 dark:hover:decoration-lime"
              href="/register"
            >
              Create an account
            </Link>
          </p>
        </form>
      </main>

      <SiteFooter />
    </div>
  );
}
