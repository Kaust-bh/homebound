"use client";

import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, FileSpreadsheet, LoaderCircle, UploadCloud, Users } from "lucide-react";
import Link from "next/link";
import { AiTimetableHelper } from "@/components/AiTimetableHelper";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";
import { ExtractionRecord } from "@/lib/extraction";
import { supabase } from "@/lib/supabase";

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export default function UploadPage() {
  const [file, setFile] = useState<File | null>(null);
  const [selectedBatch, setSelectedBatch] = useState<"1" | "2" | "skip">("skip");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [semesterId, setSemesterId] = useState("");
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const currentSemesterId = query.get("semester_id") ?? "";
    setSemesterId(currentSemesterId);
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
      const response = await fetch(`${apiBase}/api/upload/timetable`, {
        method: "POST",
        body: form,
        headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "The document could not be processed.");
      const batchQuery = selectedBatch !== "skip" ? `?batch=${selectedBatch}` : "";
      window.location.assign(`/extraction/${(body as ExtractionRecord).id}${batchQuery}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The API could not be reached. Check that Homebound is running.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-6 py-6 sm:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-ink/75 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
        >
          <ArrowLeft size={16} /> Homebound
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex-1 px-5 py-6 sm:px-8">
        <div className="mx-auto max-w-3xl">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[.16em] text-forest dark:text-lime">
              Start with your schedule
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-[-.045em] sm:text-5xl">
              Upload your weekly timetable.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-7 text-ink/75 dark:text-dark-muted">
              Homebound already knows MIT Manipal&apos;s academic calendar. Just upload your class schedule, review the extracted sessions, and find the best time to go home.
            </p>
          </div>

          {/* Optional Lab Batch Selector Before Upload */}
          <section
            aria-label="Lab batch selection"
            className="mt-8 rounded-2xl border border-ink/10 bg-white p-5 shadow-xs dark:border-white/10 dark:bg-dark-surface sm:p-6"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-forest dark:text-lime">
                    <Users size={14} /> Lab Batch
                  </span>
                  <span className="rounded-full bg-forest/10 px-2 py-0.5 text-[10px] font-semibold text-forest dark:bg-lime/20 dark:text-lime">
                    Optional
                  </span>
                </div>
                <h2 className="mt-1 text-base font-bold text-ink dark:text-dark-ink">
                  Which lab batch are you in?
                </h2>
                <p className="mt-1 text-xs leading-5 text-ink/70 dark:text-dark-muted">
                  Know your lab batch? This helps us calculate missed classes more accurately. You can skip this and confirm later.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedBatch("1")}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                    selectedBatch === "1"
                      ? "bg-forest text-lime shadow-2xs"
                      : "border border-ink/15 bg-paper text-ink hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  }`}
                >
                  Batch 1
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBatch("2")}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                    selectedBatch === "2"
                      ? "bg-forest text-lime shadow-2xs"
                      : "border border-ink/15 bg-paper text-ink hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  }`}
                >
                  Batch 2
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBatch("skip")}
                  className={`rounded-xl px-4 py-2 text-xs transition ${
                    selectedBatch === "skip"
                      ? "border-2 border-forest bg-forest/5 font-semibold text-forest dark:border-lime dark:text-lime"
                      : "border border-ink/10 text-ink/60 hover:text-ink dark:border-white/10 dark:text-dark-muted"
                  }`}
                >
                  Not sure / Skip
                </button>
              </div>
            </div>
          </section>

          <div className="mt-6">
            <AiTimetableHelper />
          </div>

          <div className="mt-5 rounded-2xl border border-ink/10 bg-white p-5 sm:p-6 shadow-xs dark:border-white/10 dark:bg-dark-surface">
            <div
              onDrop={onDrop}
              onDragOver={(event) => event.preventDefault()}
              onClick={() => input.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") input.current?.click();
              }}
              className="flex min-h-52 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-ink/20 bg-paper/60 px-5 text-center transition hover:border-forest/50 hover:bg-paper dark:border-white/20 dark:bg-dark-subtle/50 dark:hover:border-lime/50 dark:hover:bg-dark-subtle"
            >
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-forest shadow-xs dark:bg-dark-surface dark:text-lime">
                <UploadCloud size={22} />
              </span>
              <p className="mt-4 font-semibold text-sm">
                Drop your timetable here, or <span className="text-forest underline dark:text-lime">browse</span>
              </p>
              <p className="mt-1.5 text-xs text-ink/70 dark:text-dark-muted">PDF, XLSX or CSV · up to 10 MB</p>
              <input ref={input} type="file" accept=".pdf,.xlsx,.csv" className="hidden" onChange={onInputChange} />
            </div>

            {file && (
              <div className="mt-4 flex items-center gap-3 rounded-xl border border-ink/10 bg-paper/60 p-3.5 dark:border-white/10 dark:bg-dark-subtle">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-forest shadow-xs dark:bg-dark-surface dark:text-lime">
                  <FileSpreadsheet size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{file.name}</span>
                  <span className="text-xs text-ink/70 dark:text-dark-muted">
                    {(file.size / 1024).toFixed(0)} KB · ready to review
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  className="px-2 text-xs font-semibold text-rose-700 hover:underline dark:text-rose-400"
                >
                  Remove
                </button>
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="mt-4 rounded-xl border border-rose-300/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-200"
              >
                {error}
              </p>
            )}

            <div className="mt-5 flex flex-col-reverse gap-3 border-t border-ink/8 pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
              <p className="text-xs leading-5 text-ink/70 dark:text-dark-muted">
                The original file is stored privately with this semester. Extracted data stays unverified until you confirm it.
              </p>
              <button
                disabled={!file || busy || !authReady || !semesterId}
                onClick={upload}
                className="inline-flex items-center justify-center rounded-full bg-forest px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
              >
                {busy ? (
                  <>
                    <LoaderCircle className="mr-2 animate-spin" size={16} /> Reading document…
                  </>
                ) : (
                  <>
                    Continue to review <ArrowRight className="ml-2" size={16} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
