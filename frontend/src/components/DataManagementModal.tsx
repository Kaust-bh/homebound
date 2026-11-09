"use client";

import { ChangeEvent, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  BackupPayload,
  BackupPreviewSummary,
  clearAllLocalData,
  downloadBackupFile,
  exportDatabaseToJson,
  importDatabaseFromJson,
  previewBackup,
  validateBackup,
} from "@/lib/db";

interface DataManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataChanged?: () => void;
}

export function DataManagementModal({
  isOpen,
  onClose,
  onDataChanged,
}: DataManagementModalProps) {
  const [activeTab, setActiveTab] = useState<"export" | "import" | "danger">("export");
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  // Import state
  const [importedPayload, setImportedPayload] = useState<BackupPayload | null>(null);
  const [previewSummary, setPreviewSummary] = useState<BackupPreviewSummary | null>(null);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Danger zone state
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!isOpen) return null;

  async function handleExport() {
    setBusy(true);
    setStatusMessage(null);
    try {
      const payload = await exportDatabaseToJson();
      downloadBackupFile(payload);
      setStatusMessage({
        type: "success",
        text: `Exported ${payload.data.sessions.length} class sessions and ${payload.data.semesters.length} semester(s) to JSON.`,
      });
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to export local data.",
      });
    } finally {
      setBusy(false);
    }
  }

  function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    setStatusMessage(null);
    setImportedPayload(null);
    setPreviewSummary(null);

    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const rawJson = JSON.parse(event.target?.result as string);
        const validation = validateBackup(rawJson);
        if (!validation.valid) {
          setStatusMessage({ type: "error", text: validation.error });
          return;
        }

        setImportedPayload(validation.payload);
        const summary = await previewBackup(validation.payload);
        setPreviewSummary(summary);
      } catch {
        setStatusMessage({
          type: "error",
          text: "Invalid JSON file. Please choose a valid Homebound backup file.",
        });
      }
    };
    reader.readAsText(file);
  }

  async function handleExecuteImport() {
    if (!importedPayload) return;
    setBusy(true);
    setStatusMessage(null);

    try {
      const result = await importDatabaseFromJson(importedPayload, importMode);
      if (!result.success) {
        setStatusMessage({ type: "error", text: result.error || "Failed to import data." });
        return;
      }

      setStatusMessage({
        type: "success",
        text: `Successfully imported ${result.importedSemesters} semester(s) and ${result.importedSessions} session(s) in ${importMode} mode!`,
      });
      setImportedPayload(null);
      setPreviewSummary(null);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "An error occurred during import.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAll() {
    setBusy(true);
    setStatusMessage(null);
    try {
      await clearAllLocalData();
      setStatusMessage({
        type: "success",
        text: "All local schedules, preferences, and cached data have been deleted.",
      });
      setConfirmDelete(false);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to delete local data.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manage Local Data"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="relative w-full max-w-lg rounded-3xl border border-ink/10 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-dark-surface sm:p-8">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-ink/8 pb-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest/10 text-forest dark:bg-lime/20 dark:text-lime">
              <Database size={18} />
            </span>
            <div>
              <h3 className="text-lg font-bold text-ink dark:text-dark-ink">
                My Local Schedule Data
              </h3>
              <p className="text-xs text-ink/70 dark:text-dark-muted">
                100% stored on your device in IndexedDB. Never uploaded to the cloud.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-full p-1.5 text-ink/50 hover:bg-paper hover:text-ink dark:text-dark-muted dark:hover:bg-dark-subtle dark:hover:text-dark-ink"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="mt-5 flex gap-2 border-b border-ink/8 pb-3 dark:border-white/10">
          <button
            type="button"
            onClick={() => {
              setActiveTab("export");
              setStatusMessage(null);
            }}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === "export"
                ? "bg-forest text-white dark:bg-lime dark:text-forest"
                : "bg-paper text-ink/70 hover:text-ink dark:bg-dark-subtle dark:text-dark-muted"
            }`}
          >
            Export Backup
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("import");
              setStatusMessage(null);
            }}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === "import"
                ? "bg-forest text-white dark:bg-lime dark:text-forest"
                : "bg-paper text-ink/70 hover:text-ink dark:bg-dark-subtle dark:text-dark-muted"
            }`}
          >
            Import Backup
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("danger");
              setStatusMessage(null);
            }}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === "danger"
                ? "bg-rose-600 text-white dark:bg-rose-500"
                : "bg-paper text-rose-700 hover:text-rose-900 dark:bg-dark-subtle dark:text-rose-400"
            }`}
          >
            Delete Data
          </button>
        </div>

        {/* Tab 1: Export */}
        {activeTab === "export" && (
          <div className="mt-5 space-y-4">
            <p className="text-xs leading-relaxed text-ink/70 dark:text-dark-muted">
              Download your complete schedule, customized sessions, and travel preferences as a
              standard JSON file. You can restore it on any device or browser anytime.
            </p>
            <div className="rounded-2xl border border-ink/8 bg-paper/60 p-4 dark:border-white/8 dark:bg-dark-subtle/50">
              <ul className="space-y-1.5 text-xs text-ink/80 dark:text-dark-muted">
                <li className="flex items-center gap-2">
                  <CheckCircle2 size={13} className="text-forest dark:text-lime" />
                  Preserves weekly timetable classes &amp; lab groups
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 size={13} className="text-forest dark:text-lime" />
                  Preserves custom session timings and edited rooms
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 size={13} className="text-forest dark:text-lime" />
                  Versioned JSON schema (safe for future updates)
                </li>
              </ul>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleExport}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-forest py-3 text-xs font-bold text-white shadow-sm transition hover:bg-[#1b3b2e] disabled:opacity-50 dark:bg-lime dark:text-forest dark:hover:bg-[#d4eca4]"
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
              Download Backup (.json)
            </button>
          </div>
        )}

        {/* Tab 2: Import */}
        {activeTab === "import" && (
          <div className="mt-5 space-y-4">
            <p className="text-xs leading-relaxed text-ink/70 dark:text-dark-muted">
              Restore a previously exported Homebound backup file. You can choose to merge it as a
              new semester or replace your current schedule.
            </p>

            <div
              onClick={() => fileInputRef.current?.click()}
              className="cursor-pointer rounded-2xl border-2 border-dashed border-ink/15 p-5 text-center transition hover:border-forest dark:border-white/15 dark:hover:border-lime"
            >
              <FileJson size={28} className="mx-auto text-forest dark:text-lime" />
              <p className="mt-2 text-xs font-semibold text-ink dark:text-dark-ink">
                Select a Homebound JSON backup
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleFileSelect}
              />
            </div>

            {/* Import Preview */}
            {previewSummary && (
              <div className="space-y-3 rounded-2xl border border-forest/20 bg-forest/5 p-4 text-xs dark:border-lime/20 dark:bg-lime/5">
                <h4 className="font-bold text-forest dark:text-lime">Backup Summary Preview</h4>
                <div className="grid grid-cols-2 gap-2 text-ink/80 dark:text-dark-muted">
                  <div>Semesters: <strong>{previewSummary.semesterCount}</strong></div>
                  <div>Sessions: <strong>{previewSummary.sessionCount}</strong></div>
                  <div>Exported: <strong>{previewSummary.exportedAt.slice(0, 10)}</strong></div>
                  <div>Schema Version: <strong>v{previewSummary.version}</strong></div>
                </div>

                {previewSummary.duplicateSemesterNames.length > 0 && (
                  <div className="rounded-xl bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-200">
                    <p className="font-semibold">⚠️ Duplicate semester name detected:</p>
                    <p>{previewSummary.duplicateSemesterNames.join(", ")}</p>
                    <p className="mt-1">
                      In <strong>Merge</strong> mode, it will be imported as a separate copy so your
                      existing schedule is never overwritten.
                    </p>
                  </div>
                )}

                <div className="pt-2">
                  <label className="block text-[11px] font-semibold text-ink dark:text-dark-ink">
                    Import Mode:
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setImportMode("merge")}
                      className={`flex-1 rounded-xl py-1.5 text-xs font-semibold transition ${
                        importMode === "merge"
                          ? "bg-forest text-white dark:bg-lime dark:text-forest"
                          : "border border-ink/10 bg-white text-ink/70 dark:border-white/10 dark:bg-dark-surface dark:text-dark-muted"
                      }`}
                    >
                      Merge (Preserve existing)
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode("replace")}
                      className={`flex-1 rounded-xl py-1.5 text-xs font-semibold transition ${
                        importMode === "replace"
                          ? "bg-rose-600 text-white"
                          : "border border-ink/10 bg-white text-ink/70 dark:border-white/10 dark:bg-dark-surface dark:text-dark-muted"
                      }`}
                    >
                      Replace all local data
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleExecuteImport}
                  className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-forest py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#1b3b2e] disabled:opacity-50 dark:bg-lime dark:text-forest dark:hover:bg-[#d4eca4]"
                >
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  Confirm &amp; Import Schedule
                </button>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Danger Zone (Delete Data) */}
        {activeTab === "danger" && (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 text-xs text-rose-900 dark:text-rose-200">
              <div className="flex items-start gap-2">
                <AlertTriangle size={16} className="shrink-0 text-rose-600 dark:text-rose-400" />
                <div>
                  <h4 className="font-bold">Clear All Local Data</h4>
                  <p className="mt-1 text-[11px] leading-relaxed">
                    This permanently deletes all saved timetables, custom session edits, preferences,
                    and optimization history from your browser&apos;s IndexedDB. This action cannot be
                    undone.
                  </p>
                </div>
              </div>
            </div>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-300 bg-rose-50 py-3 text-xs font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-200 dark:hover:bg-rose-500/30"
              >
                <Trash2 size={15} /> Clear All Local Data
              </button>
            ) : (
              <div className="space-y-2 rounded-2xl border border-rose-500 p-4 dark:border-rose-400">
                <p className="text-center text-xs font-bold text-rose-700 dark:text-rose-300">
                  Are you absolutely sure? All local schedules will be permanently wiped.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="flex-1 rounded-xl bg-paper py-2 text-xs font-semibold text-ink dark:bg-dark-subtle dark:text-dark-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDeleteAll}
                    className="flex-1 rounded-xl bg-rose-600 py-2 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={14} className="animate-spin inline" /> : "Yes, Delete Everything"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Status Alert */}
        {statusMessage && (
          <div
            role="alert"
            className={`mt-4 rounded-xl px-3.5 py-2.5 text-xs font-medium ${
              statusMessage.type === "success"
                ? "bg-forest/10 text-forest dark:bg-lime/20 dark:text-lime"
                : statusMessage.type === "error"
                ? "bg-rose-500/10 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200"
                : "bg-paper text-ink dark:bg-dark-subtle dark:text-dark-ink"
            }`}
          >
            {statusMessage.text}
          </div>
        )}
      </div>
    </div>
  );
}
