"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Building,
  Calendar,
  CheckCircle2,
  Download,
  FileJson,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import {
  clearAllLocalData,
  createSemester,
  deleteSemester,
  exportDatabaseToJson,
  getActiveInstitution,
  getActiveSemester,
  importDatabaseFromJson,
  InstitutionRecord,
  listInstitutions,
  listSemesters,
  previewBackup,
  SemesterRecord,
  setActiveInstitution,
  setActiveSemester,
} from "@/lib/db";
import { formatIndianDateRange } from "@/lib/planning";

export default function SettingsPage() {
  const [institutions, setInstitutions] = useState<InstitutionRecord[]>([]);
  const [activeInstitutionId, setActiveInstitutionId] = useState<string>("mit_manipal");
  const [semesters, setSemesters] = useState<SemesterRecord[]>([]);
  const [activeSemesterId, setActiveSemesterId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Create semester form state
  const [showCreateSemester, setShowCreateSemester] = useState(false);
  const [newSemName, setNewSemName] = useState("");
  const [newSemStart, setNewSemStart] = useState("2027-01-05");
  const [newSemEnd, setNewSemEnd] = useState("2027-05-15");

  // Import state
  const [importJsonText, setImportJsonText] = useState("");
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [importPreview, setImportPreview] = useState<any>(null);
  const [importError, setImportError] = useState("");
  const [showImportSection, setShowImportSection] = useState(false);

  // Clear all state
  const [confirmClear, setConfirmClear] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const allInst = await listInstitutions();
      setInstitutions(allInst);
      const activeInst = await getActiveInstitution();
      setActiveInstitutionId(activeInst.id);

      const active = await getActiveSemester(activeInst.id);
      setActiveSemesterId(active?.id || "");
      const all = await listSemesters(activeInst.id);
      setSemesters(all);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to load settings.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleSwitchInstitution(instId: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await setActiveInstitution(instId);
      window.dispatchEvent(new Event("homebound_institution_changed"));
      const allInst = await listInstitutions();
      setInstitutions(allInst);
      setActiveInstitutionId(instId);
      const activeSem = await getActiveSemester(instId);
      setActiveSemesterId(activeSem?.id || "");
      const allSem = await listSemesters(instId);
      setSemesters(allSem);
      const target = allInst.find((i) => i.id === instId);
      setNotice(`Active institution switched to ${target?.short_name || instId}. Timetables and semesters are isolated per institution.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to switch institution.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSwitchSemester(semId: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await setActiveSemester(semId);
      setActiveSemesterId(semId);
      const all = await listSemesters();
      setSemesters(all);
      setNotice("Active semester updated successfully.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to switch active semester.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateSemester(e: React.FormEvent) {
    e.preventDefault();
    if (!newSemName || !newSemStart || !newSemEnd) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await createSemester({
        name: newSemName,
        startDate: newSemStart,
        endDate: newSemEnd,
      });
      setShowCreateSemester(false);
      setNewSemName("");
      await loadData();
      setNotice(`Created and switched to semester: "${created.name}".`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to create semester.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSemester(semId: string, semName: string) {
    const ok = window.confirm(`Permanently delete "${semName}" and all its timetables and history?`);
    if (!ok) return;

    setBusy(true);
    setError("");
    setNotice("");
    try {
      await deleteSemester(semId);
      await loadData();
      setNotice(`Deleted semester: "${semName}".`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to delete semester.");
    } finally {
      setBusy(false);
    }
  }

  async function handleExportBackup() {
    try {
      const payload = await exportDatabaseToJson();
      const jsonString = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonString], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `homebound-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setNotice("Backup JSON file downloaded successfully.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to export backup.");
    }
  }

  function handleImportFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      setImportJsonText(text);
      try {
        const parsed = JSON.parse(text);
        const preview = previewBackup(parsed);
        setImportPreview(preview);
        setImportError("");
      } catch (err) {
        setImportError(err instanceof Error ? err.message : "Invalid backup file format.");
        setImportPreview(null);
      }
    };
    reader.readAsText(file);
  }

  async function handleExecuteImport() {
    if (!importJsonText) return;
    setBusy(true);
    setImportError("");
    try {
      const parsed = JSON.parse(importJsonText);
      const result = await importDatabaseFromJson(parsed, importMode);
      if (!result.success) {
        throw new Error(result.error || "Import failed");
      }
      setNotice(
        `Imported successfully! (${result.importedSemesters} semesters, ${result.importedSessions} classes).`
      );
      setImportJsonText("");
      setImportPreview(null);
      setShowImportSection(false);
      await loadData();
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClearAllData() {
    setBusy(true);
    try {
      await clearAllLocalData();
      setConfirmClear(false);
      setNotice("All local schedules, history, and settings have been completely cleared.");
      await loadData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to clear data.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <SiteHeader />

      <main className="flex-1 px-5 py-8 sm:px-8">
        <div className="mx-auto max-w-4xl space-y-10">
          {/* Header */}
          <div className="border-b border-ink/8 pb-6 dark:border-white/10">
            <p className="text-xs font-bold uppercase tracking-[.16em] text-forest dark:text-lime">
              Settings & Preferences
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink dark:text-dark-ink sm:text-4xl">
              Platform & Data Settings
            </h1>
            <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
              Manage your academic institution, semesters, and local-first browser storage.
            </p>
          </div>

          {notice && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-forest/20 bg-forest/5 p-4 text-xs font-semibold text-forest dark:border-lime/30 dark:bg-forest/20 dark:text-lime"
            >
              <CheckCircle2 size={16} /> {notice}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-300/40 bg-rose-500/10 p-4 text-xs font-semibold text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/20 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {/* Section 1: Institution Selection */}
          <section
            aria-label="Institution selection"
            className="rounded-3xl border border-ink/10 bg-white p-6 shadow-xs dark:border-white/10 dark:bg-dark-surface sm:p-7"
          >
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest/10 text-forest dark:bg-lime/20 dark:text-lime">
                <Building size={20} />
              </span>
              <div>
                <h2 className="text-lg font-bold text-ink dark:text-dark-ink">
                  Academic Institution
                </h2>
                <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
                  Homebound applies verified centralized calendars and timetable models specific to your university.
                </p>
              </div>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-3">
              {institutions.map((inst) => {
                const isActive = inst.id === activeInstitutionId;
                const isVerified = inst.calendar_status === "verified";

                return (
                  <div
                    key={inst.id}
                    data-institution-id={inst.id}
                    className={`relative flex flex-col justify-between rounded-2xl p-5 transition ${
                      isActive
                        ? "border-2 border-forest bg-forest/5 shadow-xs dark:border-lime dark:bg-lime/10"
                        : "border border-ink/10 bg-paper/30 hover:border-ink/20 dark:border-white/10 dark:bg-dark-subtle/30"
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-ink dark:text-dark-ink">
                          {inst.short_name}
                        </h3>
                        {isActive ? (
                          <span className="rounded-full bg-forest px-2 py-0.5 text-[10px] font-bold text-white dark:bg-lime dark:text-dark-bg">
                            Active
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSwitchInstitution(inst.id)}
                            disabled={busy}
                            className="rounded-full border border-ink/15 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-ink/80 transition hover:bg-forest/10 hover:text-forest dark:border-white/20 dark:bg-dark-surface dark:text-dark-muted dark:hover:text-lime"
                          >
                            Select
                          </button>
                        )}
                      </div>

                      <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                        {inst.campus}, {inst.state}
                      </p>

                      <p className="mt-1 text-[11px] text-ink/60 dark:text-dark-muted">
                        System: {inst.academic_system === "ffcs_slots" ? "VTOP FFCS Slot Matrix" : "Weekly Timetable Grid"}
                      </p>
                    </div>

                    <div className="mt-4 border-t border-ink/6 pt-3 dark:border-white/5">
                      {isVerified ? (
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 size={13} className="shrink-0" />
                          <span>Verified Central Calendar (45 events)</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          <AlertTriangle size={13} className="shrink-0" />
                          <span>Academic calendar verification pending</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 2: Semester Management */}
          <section
            aria-label="Semester management"
            className="rounded-3xl border border-ink/10 bg-white p-6 shadow-xs dark:border-white/10 dark:bg-dark-surface sm:p-7"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest/10 text-forest dark:bg-lime/20 dark:text-lime">
                  <Calendar size={20} />
                </span>
                <div>
                  <h2 className="text-lg font-bold text-ink dark:text-dark-ink">
                    Semester Management
                  </h2>
                  <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
                    Switch between semesters or configure custom dates.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowCreateSemester(!showCreateSemester)}
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-paper px-4 py-2 text-xs font-semibold text-ink transition hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
              >
                <Plus size={14} /> {showCreateSemester ? "Cancel" : "Add Semester"}
              </button>
            </div>

            {/* Create Semester Form */}
            {showCreateSemester && (
              <form
                onSubmit={handleCreateSemester}
                className="mt-6 rounded-2xl border border-ink/10 bg-paper/50 p-5 dark:border-white/10 dark:bg-dark-subtle/50"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                  New Semester
                </h3>
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-ink/70 dark:text-dark-muted">
                      Semester Name
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="e.g. Even Semester 2026-27"
                      value={newSemName}
                      onChange={(e) => setNewSemName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink/70 dark:text-dark-muted">
                      Start Date
                    </label>
                    <input
                      required
                      type="date"
                      value={newSemStart}
                      onChange={(e) => setNewSemStart(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink/70 dark:text-dark-muted">
                      End Date
                    </label>
                    <input
                      required
                      type="date"
                      value={newSemEnd}
                      onChange={(e) => setNewSemEnd(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-ink/15 bg-white p-2.5 text-xs text-ink dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
                    />
                  </div>
                </div>

                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateSemester(false)}
                    className="rounded-full px-4 py-2 text-xs font-medium text-ink/70 hover:underline dark:text-dark-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !newSemName}
                    className="rounded-full bg-forest px-5 py-2 text-xs font-semibold text-white shadow-xs dark:bg-lime dark:text-dark-bg"
                  >
                    Save Semester
                  </button>
                </div>
              </form>
            )}

            {/* List Semesters */}
            <div className="mt-6 divide-y divide-ink/8 dark:divide-white/8">
              {semesters.map((sem) => {
                const isActive = sem.id === activeSemesterId;
                return (
                  <div
                    key={sem.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-ink dark:text-dark-ink">
                          {sem.name}
                        </span>
                        {isActive && (
                          <span className="rounded-full bg-forest/10 px-2 py-0.5 text-[10px] font-bold text-forest dark:bg-lime/20 dark:text-lime">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-ink/65 dark:text-dark-muted">
                        {formatIndianDateRange(sem.start_date, sem.end_date)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => handleSwitchSemester(sem.id)}
                          className="rounded-full border border-ink/15 px-3 py-1.5 text-xs font-semibold text-ink/80 transition hover:border-forest hover:text-forest dark:border-white/15 dark:text-dark-muted dark:hover:border-lime dark:hover:text-lime"
                        >
                          Make Active
                        </button>
                      )}
                      {semesters.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSemester(sem.id, sem.name)}
                          className="rounded-full p-2 text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                          title="Delete semester"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 3: Data & Backup Management */}
          <section
            aria-label="Data and backup management"
            className="rounded-3xl border border-ink/10 bg-white p-6 shadow-xs dark:border-white/10 dark:bg-dark-surface sm:p-7"
          >
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest/10 text-forest dark:bg-lime/20 dark:text-lime">
                <FileJson size={20} />
              </span>
              <div>
                <h2 className="text-lg font-bold text-ink dark:text-dark-ink">
                  Data Backup & Restoration
                </h2>
                <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
                  Export your timetable and history to JSON, or restore from a previous backup.
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
              >
                <Download size={14} /> Download Backup (.json)
              </button>

              <button
                type="button"
                onClick={() => setShowImportSection(!showImportSection)}
                className="inline-flex items-center gap-2 rounded-full border border-ink/15 bg-paper px-4 py-2.5 text-xs font-semibold text-ink transition hover:border-forest dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink dark:hover:border-lime"
              >
                <Upload size={14} /> {showImportSection ? "Close Restore Tool" : "Restore from Backup"}
              </button>
            </div>

            {/* Restore Tool */}
            {showImportSection && (
              <div className="mt-6 rounded-2xl border border-ink/10 bg-paper/50 p-5 dark:border-white/10 dark:bg-dark-subtle/50">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
                  Restore from JSON File
                </h3>
                <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                  Select a valid Homebound JSON backup file.
                </p>

                <div className="mt-4">
                  <input
                    type="file"
                    accept=".json"
                    onChange={handleImportFileSelect}
                    className="text-xs text-ink/80 file:mr-3 file:rounded-full file:border-0 file:bg-forest/10 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-forest dark:file:bg-lime/20 dark:file:text-lime"
                  />
                </div>

                {importError && (
                  <p className="mt-3 text-xs font-semibold text-rose-700 dark:text-rose-400">
                    {importError}
                  </p>
                )}

                {importPreview && (
                  <div className="mt-4 space-y-3 rounded-xl border border-forest/20 bg-forest/5 p-4 text-xs dark:border-lime/30 dark:bg-forest/20">
                    <p className="font-bold text-forest dark:text-lime">
                      Backup Preview: {importPreview.timetableCount} timetables · {importPreview.sessionCount} classes · {importPreview.historyCount} past searches
                    </p>

                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === "merge"}
                          onChange={() => setImportMode("merge")}
                          className="accent-forest"
                        />
                        <span>Merge with current data</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === "replace"}
                          onChange={() => setImportMode("replace")}
                          className="accent-forest"
                        />
                        <span>Replace existing data</span>
                      </label>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleExecuteImport}
                      className="rounded-full bg-forest px-5 py-2 text-xs font-semibold text-white shadow-xs dark:bg-lime dark:text-dark-bg"
                    >
                      {busy ? "Importing…" : "Execute Restoration"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Section 4: Privacy & Danger Zone */}
          <section
            aria-label="Danger zone"
            className="rounded-3xl border border-rose-300/40 bg-rose-50/40 p-6 dark:border-rose-500/30 dark:bg-rose-500/5 sm:p-7"
          >
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-500/10 text-rose-700 dark:bg-rose-500/20 dark:text-rose-400">
                <AlertTriangle size={20} />
              </span>
              <div>
                <h2 className="text-lg font-bold text-rose-950 dark:text-rose-200">
                  Delete All Local Data
                </h2>
                <p className="mt-0.5 text-xs text-rose-800/80 dark:text-rose-300/80">
                  Permanently deletes all saved timetables, classes, preferences, and optimization history from this browser.
                </p>
              </div>
            </div>

            <div className="mt-6">
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="rounded-full border border-rose-300 bg-white px-5 py-2.5 text-xs font-semibold text-rose-700 shadow-2xs hover:bg-rose-50 dark:border-rose-500/40 dark:bg-dark-surface dark:text-rose-400 dark:hover:bg-rose-500/10"
                >
                  Clear All Local Data
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs font-bold text-rose-900 dark:text-rose-200">
                    Are you sure? This cannot be undone.
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleClearAllData}
                    className="rounded-full bg-rose-700 px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-rose-800"
                  >
                    {busy ? "Deleting…" : "Yes, Delete Everything"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-xs text-ink/70 hover:underline dark:text-dark-muted"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
