"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowLeft, LoaderCircle, Plane } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";

export default function RegisterPage() {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    if (signUpError) {
      setError(signUpError.message);
    } else if (data.session) {
      window.location.assign("/dashboard");
    } else {
      setNotice("Check your email to confirm your account, then sign in.");
    }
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
            Create your account
          </h1>
          <p className="mt-2 text-sm text-ink/75 dark:text-dark-muted">
            Your semesters and documents stay private to you.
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
            Password (min 8 characters)
            <input
              required
              minLength={8}
              type="password"
              name="password"
              placeholder="••••••••"
              autoComplete="new-password"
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

          {notice && (
            <p
              role="status"
              className="mt-4 rounded-xl border border-forest/20 bg-forest/10 px-4 py-3 text-xs font-medium text-forest dark:border-lime/30 dark:bg-lime/20 dark:text-lime"
            >
              {notice}
            </p>
          )}

          <button
            disabled={busy}
            type="submit"
            className="mt-6 flex w-full items-center justify-center rounded-full bg-forest p-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] disabled:opacity-50 dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
          >
            {busy ? (
              <>
                <LoaderCircle className="mr-2 animate-spin" size={16} /> Creating account…
              </>
            ) : (
              "Create account"
            )}
          </button>

          <p className="mt-6 text-center text-xs text-ink/75 dark:text-dark-muted">
            Already registered?{" "}
            <Link
              className="font-semibold text-forest underline decoration-forest/30 underline-offset-4 hover:decoration-forest dark:text-lime dark:decoration-lime/40 dark:hover:decoration-lime"
              href="/login"
            >
              Sign in
            </Link>
          </p>
        </form>
      </main>

      <SiteFooter />
    </div>
  );
}
