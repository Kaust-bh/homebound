"use client";
import Link from "next/link";
import { FormEvent, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function RegisterPage() {
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setBusy(true); setError(""); const form = new FormData(event.currentTarget); const { data, error } = await supabase.auth.signUp({ email: String(form.get("email")), password: String(form.get("password")) }); if (error) setError(error.message); else if (data.session) window.location.assign("/dashboard"); else setNotice("Check your email to confirm your account, then sign in."); setBusy(false); }
  return <main className="min-h-screen bg-paper px-5 py-12"><form onSubmit={submit} className="mx-auto mt-10 max-w-md rounded-3xl border border-ink/10 bg-white p-7"><Link href="/" className="text-sm text-forest">Homebound</Link><h1 className="mt-8 text-3xl font-semibold">Create your account</h1><p className="mt-2 text-sm text-ink/70">Your semesters and documents stay private to you.</p><label className="mt-7 block text-sm">Email<input required type="email" name="email" className="mt-2 w-full rounded-xl border p-3" /></label><label className="mt-4 block text-sm">Password<input required minLength={8} type="password" name="password" className="mt-2 w-full rounded-xl border p-3" /></label>{error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}{notice && <p role="status" className="mt-4 text-sm text-forest">{notice}</p>}<button disabled={busy} className="mt-6 w-full rounded-full bg-forest p-3 font-semibold text-white">{busy ? "Creating account…" : "Create account"}</button><p className="mt-5 text-sm text-ink/70">Already registered? <Link className="text-forest" href="/login">Sign in</Link></p></form></main>;
}
