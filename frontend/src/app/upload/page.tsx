"use client";

import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Check, FileSpreadsheet, FileText, LoaderCircle, UploadCloud } from "lucide-react";
import Link from "next/link";
import { AiTimetableHelper } from "@/components/AiTimetableHelper";
import { ExtractionKind, ExtractionRecord } from "@/lib/extraction";
import { supabase } from "@/lib/supabase";

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export default function UploadPage() {
  const [kind, setKind] = useState<ExtractionKind>("timetable");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [semesterId, setSemesterId] = useState("");
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const currentSemesterId = query.get("semester_id") ?? "";
    setSemesterId(currentSemesterId);
    if (query.get("kind") === "calendar" || query.get("kind") === "timetable") setKind(query.get("kind") as ExtractionKind);
    supabase.auth.getSession().then(({ data }) => {
      setAuthReady(true);
      if (!data.session) {
        if (currentSemesterId) window.location.assign("/login");
        else window.location.assign("/#planner");
      } else if (!currentSemesterId) {
        window.location.assign("/dashboard");
      }
    });
  }, []);

  function acceptFile(nextFile?: File) {
    setError("");
    if (!nextFile) return;
    if (!/\.(pdf|xlsx|csv)$/i.test(nextFile.name)) {
      setError("Choose a PDF, XLSX or CSV file.");
      setFile(null);
      return;
    }
    if (nextFile.size > 10 * 1024 * 1024) {
      setError("Files must be 10 MB or smaller.");
      setFile(null);
      return;
    }
    setFile(nextFile);
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    acceptFile(event.target.files?.[0]);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    acceptFile(event.dataTransfer.files?.[0]);
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.append("file", file);
    form.append("semester_id", semesterId);
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch(`${apiBase}/api/upload/${kind}`, { method: "POST", body: form, headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "The document could not be processed.");
      window.location.assign(`/extraction/${(body as ExtractionRecord).id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The API could not be reached. Check that Homebound is running.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-paper px-5 py-7 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-ink/70 hover:text-ink"><ArrowLeft size={16} /> Homebound</Link>
        <div className="mt-12">
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-forest">Start with your schedule</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-.045em] sm:text-5xl">Bring the details.<br />We’ll help organize them.</h1>
          <p className="mt-4 max-w-xl leading-7 text-ink/70">Upload a timetable or academic calendar. You’ll review every extracted detail before it can be used for planning.</p>
        </div>

        <div className="mt-9 grid gap-3 sm:grid-cols-2">
          <button onClick={() => setKind("timetable")} className={`flex items-start gap-4 rounded-2xl border p-5 text-left transition ${kind === "timetable" ? "border-forest bg-white shadow-sm" : "border-ink/10 bg-white/50 hover:bg-white"}`}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#eef5de] text-forest"><CalendarDays size={20} /></span>
            <span><span className="block font-semibold">Weekly timetable</span><span className="mt-1 block text-sm leading-5 text-ink/70">Classes, labs, times and groups</span></span>
            {kind === "timetable" && <Check className="ml-auto text-forest" size={18} />}
          </button>
          <button onClick={() => setKind("calendar")} className={`flex items-start gap-4 rounded-2xl border p-5 text-left transition ${kind === "calendar" ? "border-forest bg-white shadow-sm" : "border-ink/10 bg-white/50 hover:bg-white"}`}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#f1f2ff] text-[#6558ac]"><FileText size={20} /></span>
            <span><span className="block font-semibold">Academic calendar</span><span className="mt-1 block text-sm leading-5 text-ink/70">Holidays, exams and deadlines</span></span>
            {kind === "calendar" && <Check className="ml-auto text-forest" size={18} />}
          </button>
        </div>

        {kind === "timetable" && (
          <div className="mt-6">
            <AiTimetableHelper />
          </div>
        )}

        <div className="mt-5 rounded-2xl border border-ink/10 bg-white p-4 sm:p-6">
          <div onDrop={onDrop} onDragOver={(event) => event.preventDefault()} onClick={() => input.current?.click()} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") input.current?.click(); }} className="flex min-h-56 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-ink/20 bg-paper/75 px-5 text-center transition hover:border-forest/50 hover:bg-paper">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-forest shadow-sm"><UploadCloud size={22} /></span>
            <p className="mt-4 font-semibold">Drop your file here, or <span className="text-forest">browse</span></p>
            <p className="mt-2 text-sm text-ink/70">PDF, XLSX or CSV · up to 10 MB</p>
            <input ref={input} type="file" accept=".pdf,.xlsx,.csv" className="hidden" onChange={onInputChange} />
          </div>
          {file && <div className="mt-4 flex items-center gap-3 rounded-xl border border-ink/8 p-3.5"><span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-forest"><FileSpreadsheet size={18} /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{file.name}</span><span className="text-xs text-ink/70">{(file.size / 1024).toFixed(0)} KB · ready to review</span></span><button onClick={() => setFile(null)} className="px-2 text-sm text-ink/70 hover:text-ink">Remove</button></div>}
          {error && <p role="alert" className="mt-4 rounded-xl bg-[#fff1ef] px-4 py-3 text-sm text-[#9e423a]">{error}</p>}
          <div className="mt-5 flex flex-col-reverse gap-3 border-t border-ink/8 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-5 text-ink/70">The original file is stored privately with this semester. Extracted data stays unverified until you confirm it.</p>
            <button disabled={!file || busy || !authReady || !semesterId} onClick={upload} className="inline-flex items-center justify-center rounded-full bg-forest px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1b3b2e] disabled:cursor-not-allowed disabled:opacity-45">{busy ? <><LoaderCircle className="mr-2 animate-spin" size={16} /> Reading document</> : <>Continue to review <ArrowRight className="ml-2" size={16} /></>}</button>
          </div>
        </div>
      </div>
    </main>
  );
}
