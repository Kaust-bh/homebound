"use client";
import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setBusy(true); setError(""); const form = new FormData(event.currentTarget); const { error } = await supabase.auth.signInWithPassword({ email: String(form.get("email")), password: String(form.get("password")) }); if (error) setError(error.message); else window.location.assign("/dashboard"); setBusy(false); }
  return <main className="min-h-screen bg-paper px-5 py-12"><form method="post" data-hydrated={hydrated ? "true" : undefined} onSubmit={submit} className="mx-auto mt-10 max-w-md rounded-3xl border border-ink/10 bg-white p-7"><Link href="/" className="text-sm text-forest">Homebound</Link><h1 className="mt-8 text-3xl font-semibold">Welcome back</h1><p className="mt-2 text-sm text-ink/70">Sign in to manage your semesters.</p><label className="mt-7 block text-sm">Email<input required type="email" name="email" className="mt-2 w-full rounded-xl border p-3" /></label><label className="mt-4 block text-sm">Password<input required type="password" name="password" className="mt-2 w-full rounded-xl border p-3" /></label>{error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}<button disabled={busy} className="mt-6 w-full rounded-full bg-forest p-3 font-semibold text-white">{busy ? "Signing in…" : "Sign in"}</button><p className="mt-5 text-sm text-ink/70">New to Homebound? <Link className="text-forest" href="/register">Create an account</Link></p></form></main>;
}
