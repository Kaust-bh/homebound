"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, FileSpreadsheet, Paperclip, Sparkles } from "lucide-react";
import { AI_PROVIDERS, getTimetableExtractionPrompt } from "@/lib/ai-prompt";

export function AiTimetableHelper() {
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const promptText = getTimetableExtractionPrompt();

  async function handleCopy() {
    let success = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(promptText);
        success = true;
      }
    } catch {
      // Browser blocked clipboard API; try document.execCommand fallback
    }

    if (!success && typeof document !== "undefined") {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = promptText;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        success = document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {
        success = false;
      }
    }

    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } else {
      setShowPrompt(true);
    }
  }

  return (
    <section
      aria-labelledby="ai-helper-heading"
      className="rounded-2xl border border-ink/10 bg-white p-5 sm:p-6 shadow-xs dark:border-white/10 dark:bg-dark-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-forest/10 px-3 py-1 text-xs font-semibold text-forest dark:bg-forest/30 dark:text-lime">
          <Sparkles size={14} aria-hidden="true" />
          Don&apos;t have a CSV? Use AI to convert your timetable.
        </span>
      </div>

      <h2
        id="ai-helper-heading"
        className="mt-3 text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl dark:text-dark-ink"
      >
        Already have your timetable? Let AI format it.
      </h2>
      <p className="mt-1.5 max-w-2xl text-sm leading-6 text-ink/75 dark:text-dark-muted">
        Turn any timetable screenshot, photo, or messy PDF into a Homebound-compatible CSV in three
        simple steps using ChatGPT, Gemini, or Claude.
      </p>

      {/* 3-Step Process */}
      <ol className="mt-6 space-y-4">
        {/* Step 1 */}
        <li className="rounded-xl border border-ink/10 bg-paper/60 p-4 sm:p-5 dark:border-white/10 dark:bg-dark-subtle/70">
          <div className="flex items-start gap-3.5">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-forest text-xs font-bold text-white dark:bg-lime dark:text-dark-bg">
              1
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-ink dark:text-dark-ink">
                Choose an AI assistant &amp; copy the extraction prompt
              </h3>
              <p className="mt-1 text-xs leading-5 text-ink/75 dark:text-dark-muted">
                Pick your preferred AI tool and copy our optimized timetable extraction prompt.
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-full bg-forest px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
                >
                  {copied ? (
                    <>
                      <Check size={14} className="text-lime dark:text-dark-bg" aria-hidden="true" />
                      <span>Copied prompt!</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} aria-hidden="true" />
                      <span>Copy prompt</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowPrompt((current) => !current)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs font-medium text-ink transition hover:border-forest hover:text-forest dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink dark:hover:border-lime dark:hover:text-lime"
                  aria-expanded={showPrompt}
                >
                  {showPrompt ? "Hide prompt" : "View prompt"}
                </button>

                <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                  <span className="text-xs font-semibold text-ink/80 dark:text-dark-muted">Open:</span>
                  {AI_PROVIDERS.map((provider) => (
                    <a
                      key={provider.id}
                      href={provider.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-ink/10 bg-white px-2.5 py-1 text-xs font-medium text-ink transition hover:border-forest hover:text-forest dark:border-white/10 dark:bg-dark-surface dark:text-dark-ink dark:hover:border-lime dark:hover:text-lime"
                      title={provider.description}
                    >
                      {provider.name}
                      <ExternalLink size={11} className="opacity-70" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </div>

              {showPrompt && (
                <div className="mt-3 rounded-lg border border-ink/10 bg-white p-3 text-xs text-ink/80 dark:border-white/10 dark:bg-dark-bg dark:text-dark-ink">
                  <div className="flex items-center justify-between pb-2 border-b border-ink/10 dark:border-white/10">
                    <span className="font-semibold text-ink dark:text-dark-ink">Ready-made Prompt:</span>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="text-xs font-semibold text-forest hover:underline dark:text-lime"
                    >
                      {copied ? "Copied!" : "Copy text"}
                    </button>
                  </div>
                  <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-ink dark:text-dark-ink">
                    {promptText}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </li>

        {/* Step 2 */}
        <li className="rounded-xl border border-ink/10 bg-paper/60 p-4 sm:p-5 dark:border-white/10 dark:bg-dark-subtle/70">
          <div className="flex items-start gap-3.5">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-forest text-xs font-bold text-white dark:bg-lime dark:text-dark-bg">
              2
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-ink dark:text-dark-ink">
                Paste the prompt and attach your timetable
              </h3>
              <p className="mt-1 text-xs leading-5 text-ink/80 dark:text-dark-muted">
                Paste the prompt into the AI chat and send it together with your timetable document or image.
              </p>
              <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-forest/15 bg-forest/5 p-2.5 text-xs text-forest dark:border-lime/20 dark:bg-lime/10 dark:text-lime">
                <Paperclip size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Reminder:</strong> Remember to attach your timetable (photo, screenshot, PDF, or document) so the AI can extract your classes.
                </span>
              </div>
            </div>
          </div>
        </li>

        {/* Step 3 */}
        <li className="rounded-xl border border-ink/10 bg-paper/60 p-4 sm:p-5 dark:border-white/10 dark:bg-dark-subtle/70">
          <div className="flex items-start gap-3.5">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-forest text-xs font-bold text-white dark:bg-lime dark:text-dark-bg">
              3
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-ink dark:text-dark-ink">
                Copy &amp; paste the CSV text (or download) into Homebound
              </h3>
              <p className="mt-1 text-xs leading-5 text-ink/80 dark:text-dark-muted">
                Copy the CSV text block from your AI assistant and paste it into the <strong>Paste CSV Text</strong> tab below, or download and upload the .csv file.
              </p>
              <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-forest/15 bg-forest/5 p-2.5 text-xs text-forest dark:border-lime/20 dark:bg-lime/10 dark:text-lime">
                <FileSpreadsheet size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Reminder:</strong> Download the generated CSV and upload it back to Homebound, or paste the CSV text directly below. You will review and verify every session before it is confirmed.
                </span>
              </div>
            </div>
          </div>
        </li>
      </ol>

      <p className="mt-4 text-xs leading-5 text-ink/75 dark:text-dark-muted">
        Homebound never transmits your timetable documents to external services. You remain in full control and verify all extracted data.
      </p>
    </section>
  );
}
