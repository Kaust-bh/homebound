"use client";

import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Building, CheckCircle2, ClipboardPaste, FileSpreadsheet, LoaderCircle, Sparkles, UploadCloud, Users } from "lucide-react";
import Link from "next/link";
import { AiTimetableHelper } from "@/components/AiTimetableHelper";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { extractTimetableStateless } from "@/lib/anonymous";
import { normalizePastedCsv, TIMETABLE_CSV_HEADER_ROW } from "@/lib/ai-prompt";
import { getActiveInstitution, InstitutionRecord, saveExtractedTimetable } from "@/lib/db";

export default function UploadPage() {
  const router = useRouter();
  const [inputMode, setInputMode] = useState<"file" | "text">("text");
  const [file, setFile] = useState<File | null>(null);
  const [csvText, setCsvText] = useState("");
  const [selectedBatch, setSelectedBatch] = useState<"1" | "2" | "skip">("skip");
  const [activeInstitution, setActiveInstitution] = useState<InstitutionRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [successTarget, setSuccessTarget] = useState<"/timetable" | "/planning" | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function loadInst() {
      try {
        const inst = await getActiveInstitution();
        setActiveInstitution(inst);
      } catch {
        // Fallback
      }
    }
    loadInst();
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
    const next = event.target.files?.[0];
    if (next) setInputMode("file");
    acceptFile(next);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    acceptFile(event.dataTransfer.files?.[0]);
  }

  async function handlePasteFromClipboard() {
    setError("");
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          setCsvText(text);
          return;
        }
      }
      setError("Clipboard is empty or blocked. Press Ctrl+V / Cmd+V inside the box instead.");
    } catch {
      setError("Browser blocked automatic clipboard read. Press Ctrl+V / Cmd+V inside the box instead.");
    }
  }

  async function handleUpload(destination: "/timetable" | "/planning" = "/timetable") {
    let targetFile = file;
    let timetableName = file ? file.name.replace(/\.[^/.]+$/, "") : "Pasted Timetable";

    if (inputMode === "text") {
      const normalized = normalizePastedCsv(csvText);
      if (!normalized.ok) {
        setError(normalized.error);
        return;
      }
      targetFile = new File([normalized.csv], "pasted-timetable.csv", { type: "text/csv" });
      timetableName = "Pasted Timetable CSV";
    }

    if (!targetFile) return;
    setBusy(true);
    setError("");

    try {
      const instId = activeInstitution?.id || "mit_manipal";
      const extracted = await extractTimetableStateless(targetFile, instId);
      if (!extracted.sessions || extracted.sessions.length === 0) {
        throw new Error("No classes could be found in this document. Please ensure your timetable has class days and times or standard slot codes.");
      }

      // Persist to local IndexedDB
      const batchChoice = selectedBatch === "skip" ? null : selectedBatch;
      await saveExtractedTimetable({
        institutionId: instId,
        name: timetableName,
        labBatch: batchChoice,
        sessions: extracted.sessions,
      });

      setSuccessTarget(destination);
      setTimeout(() => {
        router.push(destination);
      }, 600);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not read this timetable. Please check the file format or try another document."
      );
    } finally {
      setBusy(false);
    }
  }

  const parsedCsvPreview = inputMode === "text" && csvText.trim() ? normalizePastedCsv(csvText) : null;
  const canContinue = inputMode === "file" ? Boolean(file) : Boolean(csvText.trim());

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <SiteHeader />

      <main className="flex-1 px-5 py-8 sm:px-8">
        <div className="mx-auto max-w-3xl">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-[.16em] text-forest dark:text-lime">
                Local-First · No Account Needed
              </span>
              {activeInstitution && (
                <span className="inline-flex items-center gap-1 rounded-full border border-forest/20 bg-forest/5 px-2.5 py-0.5 text-[11px] font-medium text-forest dark:border-lime/20 dark:bg-lime/10 dark:text-lime">
                  <Building size={12} />
                  <span>{activeInstitution.name}</span>
                </span>
              )}
            </div>

            <h1 className="mt-3 text-4xl font-semibold tracking-[-.045em] sm:text-5xl">
              Upload your weekly timetable.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-7 text-ink/75 dark:text-dark-muted">
              Upload your MIT Manipal class schedule (PDF, XLSX, or CSV). Homebound extracts sessions into your visual weekly timetable and calculates the best travel windows.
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
                  Know your lab batch? This helps us calculate missed classes more accurately. You can change this anytime.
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
            {/* Input Mode Tabs: Paste CSV Text (default) vs Upload File */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Timetable input method"
                className="inline-flex rounded-xl border border-ink/10 bg-paper p-1 dark:border-white/10 dark:bg-dark-subtle"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === "text"}
                  onClick={() => {
                    setInputMode("text");
                    setError("");
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    inputMode === "text"
                      ? "bg-forest text-lime shadow-2xs"
                      : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
                  }`}
                >
                  <ClipboardPaste size={14} /> Paste CSV Text
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === "file"}
                  onClick={() => {
                    setInputMode("file");
                    setError("");
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    inputMode === "file"
                      ? "bg-forest text-lime shadow-2xs"
                      : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
                  }`}
                >
                  <UploadCloud size={14} /> Upload File
                </button>
              </div>

              {inputMode === "text" && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePasteFromClipboard}
                    className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-paper px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-forest hover:text-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime dark:hover:text-lime"
                  >
                    <ClipboardPaste size={13} /> Paste from clipboard
                  </button>
                  {csvText.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setCsvText("");
                        setError("");
                      }}
                      className="text-xs font-semibold text-rose-700 hover:underline dark:text-rose-400"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}
            </div>

            <input ref={input} type="file" accept=".pdf,.xlsx,.csv" className="hidden" onChange={onInputChange} />

            {inputMode === "file" ? (
              <>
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
                </div>

                {file && (
                  <div className="mt-4 flex items-center gap-3 rounded-xl border border-ink/10 bg-paper/60 p-3.5 dark:border-white/10 dark:bg-dark-subtle">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-forest shadow-xs dark:bg-dark-surface dark:text-lime">
                      <FileSpreadsheet size={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{file.name}</span>
                      <span className="text-xs text-ink/70 dark:text-dark-muted">
                        {(file.size / 1024).toFixed(0)} KB · ready to extract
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
              </>
            ) : (
              <div>
                <label htmlFor="csv-text-input" className="sr-only">
                  Paste CSV timetable text
                </label>
                <textarea
                  id="csv-text-input"
                  rows={9}
                  value={csvText}
                  onChange={(e) => {
                    setCsvText(e.target.value);
                    setError("");
                  }}
                  placeholder={`${TIMETABLE_CSV_HEADER_ROW}\nComputer Systems,CS201,Monday,09:00,10:00,Lecture,AB5 204,Dr. Ada Lovelace,Section H,both,\nOperating Systems Lab,CSL202,Tuesday,14:00,16:30,Practical,Lab 3,Prof. Alan Turing,Section H,1,H1`}
                  className="w-full rounded-xl border border-ink/15 bg-paper/60 p-3.5 font-mono text-xs leading-5 text-ink placeholder:text-ink/40 focus:border-forest focus:outline-none dark:border-white/15 dark:bg-dark-subtle/60 dark:text-dark-ink dark:placeholder:text-dark-muted/50 dark:focus:border-lime"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink/70 dark:text-dark-muted">
                  <span>Markdown ```csv code fences from ChatGPT, Gemini, or Claude are stripped automatically.</span>
                  {parsedCsvPreview?.ok && (
                    <span className="rounded-full bg-forest/10 px-2.5 py-0.5 font-semibold text-forest dark:bg-lime/15 dark:text-lime">
                      {parsedCsvPreview.rowCount} session {parsedCsvPreview.rowCount === 1 ? "row" : "rows"} detected
                    </span>
                  )}
                </div>
              </div>
            )}

            {canContinue && !error && !successTarget && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-forest/20 bg-forest/5 px-4 py-3 text-xs dark:border-lime/25 dark:bg-lime/10">
                <div className="flex items-center gap-2 font-medium text-forest dark:text-lime">
                  <CheckCircle2 size={15} className="shrink-0" />
                  <span>
                    {inputMode === "text"
                      ? parsedCsvPreview?.ok
                        ? `CSV ready (${parsedCsvPreview.rowCount} session ${parsedCsvPreview.rowCount === 1 ? "row" : "rows"} detected). Proceed to upload & review.`
                        : "CSV text entered. Proceed to upload & review."
                      : `File "${file?.name}" ready. Proceed to upload & review.`}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleUpload("/timetable")}
                  className="inline-flex items-center gap-1.5 rounded-full bg-forest px-4 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#1b3f32] disabled:opacity-50 dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
                >
                  {busy ? (
                    <>
                      <LoaderCircle size={13} className="animate-spin" /> Uploading…
                    </>
                  ) : (
                    <>
                      <UploadCloud size={13} /> Upload &amp; Proceed <ArrowRight size={13} />
                    </>
                  )}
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

            {successTarget && (
              <div
                role="status"
                className="mt-4 flex items-center gap-2 rounded-xl border border-forest/30 bg-forest/10 px-4 py-3 text-xs font-semibold text-forest dark:border-lime/30 dark:bg-lime/20 dark:text-lime"
              >
                <CheckCircle2 size={16} />{" "}
                {successTarget === "/planning"
                  ? "Saved locally! Opening Planning…"
                  : "Saved locally! Opening your timetable review…"}
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-3 border-t border-ink/8 pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
              <p className="text-xs leading-5 text-ink/70 dark:text-dark-muted">
                Your timetable is processed in memory and saved to your device. No account required.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={!canContinue || busy || Boolean(successTarget)}
                  onClick={() => handleUpload("/planning")}
                  className="inline-flex items-center justify-center rounded-full border border-ink/15 bg-paper px-5 py-3 text-sm font-semibold text-ink shadow-2xs transition hover:border-forest hover:text-forest disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime dark:hover:text-lime"
                >
                  {busy ? (
                    <>
                      <LoaderCircle className="mr-2 animate-spin" size={16} /> Uploading…
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-2" size={15} /> Skip to Planning
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={!canContinue || busy || Boolean(successTarget)}
                  onClick={() => handleUpload("/timetable")}
                  className="inline-flex items-center justify-center rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
                >
                  {busy ? (
                    <>
                      <LoaderCircle className="mr-2 animate-spin" size={16} /> Uploading…
                    </>
                  ) : (
                    <>
                      <UploadCloud className="mr-2" size={16} /> Continue to review <ArrowRight className="ml-2" size={16} />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
