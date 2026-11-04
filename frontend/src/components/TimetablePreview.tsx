"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit2,
  Grid,
  Info,
  List,
  MapPin,
  Plus,
  Save,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  canVerifyTimetable,
  ExtractionWarning,
  SessionDraft,
  SessionType,
  Weekday,
} from "@/lib/extraction";

const DAYS_OF_WEEK: Weekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

const ALL_WEEKDAYS: Weekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

const DAY_LABELS: Record<Weekday, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

const DAY_SHORT: Record<Weekday, string> = {
  monday: "Mon",
  tuesday: "Tue",
  wednesday: "Wed",
  thursday: "Thu",
  friday: "Fri",
  saturday: "Sat",
  sunday: "Sun",
};

const SESSION_TYPES: SessionType[] = [
  "lecture",
  "practical",
  "tutorial",
  "quiz",
  "assignment",
  "examination",
];

const TIME_SLOTS = [
  "08:00",
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
];

function parseTimeToMinutes(timeStr?: string | null): number {
  if (!timeStr) return 0;
  const [h, m] = timeStr.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function getTypeStyles(type?: string | null) {
  switch (type?.toLowerCase()) {
    case "practical":
      return {
        card: "border-amber-400/50 bg-amber-500/10 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-200",
        badge: "bg-amber-600/15 text-amber-900 dark:bg-amber-500/30 dark:text-amber-200 font-semibold",
        indicator: "bg-amber-500",
        weightLabel: "4x lab",
      };
    case "tutorial":
      return {
        card: "border-teal-400/50 bg-teal-500/10 text-teal-950 dark:border-teal-500/40 dark:bg-teal-500/20 dark:text-teal-200",
        badge: "bg-teal-600/15 text-teal-900 dark:bg-teal-500/30 dark:text-teal-200 font-medium",
        indicator: "bg-teal-500",
        weightLabel: "1x tut",
      };
    case "quiz":
    case "assignment":
    case "examination":
      return {
        card: "border-rose-400/50 bg-rose-500/10 text-rose-950 dark:border-rose-500/40 dark:bg-rose-500/20 dark:text-rose-200",
        badge: "bg-rose-600/15 text-rose-900 dark:bg-rose-500/30 dark:text-rose-200 font-bold",
        indicator: "bg-rose-500",
        weightLabel: "15x exam",
      };
    case "lecture":
    default:
      return {
        card: "border-forest/20 bg-forest/5 text-ink dark:border-forest/40 dark:bg-forest/20 dark:text-dark-ink",
        badge: "bg-forest/10 text-forest dark:bg-forest/30 dark:text-lime font-medium",
        indicator: "bg-forest dark:bg-lime",
        weightLabel: "1x lecture",
      };
  }
}

export interface TimetablePreviewProps {
  sessions: SessionDraft[];
  onSessionsChange: (sessions: SessionDraft[]) => void;
  onConfirm: () => void;
  confirmLabel?: string;
  confirming?: boolean;
  isDirty?: boolean;
  onSaveEdits?: () => void;
  saving?: boolean;
  externalWarnings?: ExtractionWarning[];
  studentLabBatch?: "all" | "1" | "2";
  onLabBatchChange?: (batch: "all" | "1" | "2") => void;
  studentSubgroup?: string;
  onSubgroupChange?: (subgroup: string) => void;
  studentSection?: string;
  onSectionChange?: (section: string) => void;
}

export function TimetablePreview({
  sessions,
  onSessionsChange,
  onConfirm,
  confirmLabel,
  confirming = false,
  isDirty = false,
  onSaveEdits,
  saving = false,
  externalWarnings = [],
  studentLabBatch = "all",
  onLabBatchChange,
  studentSubgroup = "all",
  onSubgroupChange,
  studentSection = "",
  onSectionChange,
}: TimetablePreviewProps) {
  const [activeTab, setActiveTab] = useState<"grid" | "table">("grid");
  const [editingSession, setEditingSession] = useState<SessionDraft | null>(null);
  const [isNewSession, setIsNewSession] = useState(false);
  const [expandedWarningGroup, setExpandedWarningGroup] = useState<string | null>(null);

  // Subgroups detected across practical sessions
  const detectedSubgroups = useMemo(() => {
    const set = new Set<string>();
    sessions.forEach((s) => {
      if (s.session_type !== "practical") return;
      const sg = s.original_subgroup || s.subgroup;
      if (sg) set.add(sg.toUpperCase());
    });
    return Array.from(set).sort();
  }, [sessions]);

  // Detected lab batches (1 and/or 2) across practical sessions
  const detectedBatches = useMemo(() => {
    const batches = new Set<"1" | "2">();
    sessions.forEach((s) => {
      if (s.session_type !== "practical") return;
      if (s.lab_batch === "1" || s.lab_batch === "2") {
        batches.add(s.lab_batch);
      } else if (s.subgroup?.endsWith("1") || s.original_subgroup?.endsWith("1")) {
        batches.add("1");
      } else if (s.subgroup?.endsWith("2") || s.original_subgroup?.endsWith("2")) {
        batches.add("2");
      }
    });
    return Array.from(batches).sort();
  }, [sessions]);

  // Original subgroup labels mapped to Batch 1 and Batch 2 (e.g. H1/H2, A1/A2)
  const originalSubgroupLabels = useMemo(() => {
    let b1Label = "";
    let b2Label = "";
    sessions.forEach((s) => {
      const sg = s.original_subgroup || s.subgroup || "";
      if ((s.lab_batch === "1" || sg.endsWith("1")) && !b1Label && sg) {
        b1Label = sg;
      }
      if ((s.lab_batch === "2" || sg.endsWith("2")) && !b2Label && sg) {
        b2Label = sg;
      }
    });
    return { b1: b1Label, b2: b2Label };
  }, [sessions]);

  // Practicals with missing or ambiguous batch information
  const ambiguousPracticals = useMemo(() => {
    return sessions.filter(
      (s) =>
        s.session_type === "practical" &&
        (s.lab_batch === "unknown" ||
          (!s.lab_batch && !s.subgroup && !s.batch) ||
          s.warnings.some((w) => typeof w === "string" && w.toLowerCase().includes("batch")))
    );
  }, [sessions]);

  function confirmPracticalBatch(sessionId: string, batch: "1" | "2" | "both") {
    onSessionsChange(
      sessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              lab_batch: batch,
              warnings: s.warnings.filter(
                (w) => typeof w === "string" && !w.toLowerCase().includes("batch")
              ),
            }
          : s
      )
    );
  }

  // Detected parent sections
  const detectedSections = useMemo(() => {
    const set = new Set<string>();
    sessions.forEach((s) => {
      if (s.parent_section) set.add(s.parent_section);
    });
    return Array.from(set).sort();
  }, [sessions]);

  // Quality / Accuracy Metrics
  const metrics = useMemo(() => {
    let lectures = 0;
    let practicals = 0;
    let tutorials = 0;
    let exams = 0;
    let warningsCount = 0;

    sessions.forEach((s) => {
      const type = (s.session_type || "lecture").toLowerCase();
      if (type === "practical") practicals++;
      else if (type === "tutorial") tutorials++;
      else if (type === "quiz" || type === "examination" || type === "assignment") exams++;
      else lectures++;

      if (s.warnings && s.warnings.length > 0) {
        warningsCount += s.warnings.length;
      }
    });

    return {
      total: sessions.length,
      lectures,
      practicals,
      tutorials,
      exams,
      warningsCount: warningsCount + externalWarnings.length,
    };
  }, [sessions, externalWarnings]);

  // Validation Check
  const isTimetableValid = useMemo(() => canVerifyTimetable(sessions), [sessions]);

  const validationErrors = useMemo(() => {
    const errors: string[] = [];
    if (sessions.length === 0) {
      errors.push("Timetable must contain at least one class session.");
    }
    sessions.forEach((s, idx) => {
      if (!s.subject || s.subject.trim() === "") {
        errors.push(`Session ${idx + 1}: Subject / course name is required.`);
      }
      if (!s.start_time || !s.end_time) {
        errors.push(`Session ${idx + 1} (${s.subject || "Unnamed"}): Start and end times are required.`);
      } else if (parseTimeToMinutes(s.end_time) <= parseTimeToMinutes(s.start_time)) {
        errors.push(`Session ${idx + 1} (${s.subject || "Unnamed"}): End time (${s.end_time}) must be after start time (${s.start_time}).`);
      }
    });
    return errors;
  }, [sessions]);

  // Grouped and Deduplicated Warnings
  const groupedWarnings = useMemo(() => {
    const groups: Array<{
      id: string;
      category: "critical" | "batch" | "overlap" | "notes";
      title: string;
      count: number;
      critical: boolean;
      description: string;
      sessions: SessionDraft[];
      messages?: string[];
    }> = [];

    // 1. Critical Validation Incomplete Sessions
    const criticalSessions = sessions.filter(
      (s) =>
        !s.subject?.trim() ||
        !s.start_time ||
        !s.end_time ||
        parseTimeToMinutes(s.end_time) <= parseTimeToMinutes(s.start_time)
    );
    if (criticalSessions.length > 0) {
      groups.push({
        id: "critical-issues",
        category: "critical",
        title: "Incomplete Session Details",
        count: criticalSessions.length,
        critical: true,
        description: "Missing course names or invalid time ranges. These must be resolved before confirmation.",
        sessions: criticalSessions,
      });
    }

    // 2. Ambiguous Practicals / Lab Batches
    if (ambiguousPracticals.length > 0) {
      groups.push({
        id: "batch-warnings",
        category: "batch",
        title: "Unconfirmed Lab Batches",
        count: ambiguousPracticals.length,
        critical: false,
        description: "Practical sessions that need a confirmed lab batch (Batch 1 or Batch 2) so other students aren't penalized for missing labs they don't attend.",
        sessions: ambiguousPracticals,
      });
    }

    // 3. Overlapping Sessions
    const overlapping: SessionDraft[] = [];
    for (let i = 0; i < sessions.length; i++) {
      for (let j = i + 1; j < sessions.length; j++) {
        const a = sessions[i];
        const b = sessions[j];
        if (a.day && b.day && a.day.toLowerCase() === b.day.toLowerCase()) {
          const aStart = parseTimeToMinutes(a.start_time);
          const aEnd = parseTimeToMinutes(a.end_time);
          const bStart = parseTimeToMinutes(b.start_time);
          const bEnd = parseTimeToMinutes(b.end_time);
          if (aStart < bEnd && bStart < aEnd) {
            const sameBatch =
              !a.lab_batch ||
              !b.lab_batch ||
              a.lab_batch === "both" ||
              b.lab_batch === "both" ||
              a.lab_batch === b.lab_batch;
            if (sameBatch) {
              if (!overlapping.some((s) => s.id === a.id)) overlapping.push(a);
              if (!overlapping.some((s) => s.id === b.id)) overlapping.push(b);
            }
          }
        }
      }
    }
    if (overlapping.length > 0) {
      groups.push({
        id: "overlap-warnings",
        category: "overlap",
        title: "Concurrent / Overlapping Classes",
        count: overlapping.length,
        critical: false,
        description: "Sessions scheduled during the same time window. Common for electives or alternating bi-weekly labs.",
        sessions: overlapping,
      });
    }

    // 4. Extraction Document Notes (Deduplicated)
    if (externalWarnings && externalWarnings.length > 0) {
      const msgCount = new Map<string, number>();
      externalWarnings.forEach((w) => {
        const text = w.message || w.code;
        msgCount.set(text, (msgCount.get(text) || 0) + 1);
      });
      const uniqueMessages = Array.from(msgCount.entries()).map(([text, count]) =>
        count > 1 ? `${count} occurrences: ${text}` : text
      );
      groups.push({
        id: "document-notes",
        category: "notes",
        title: "Document Extraction Notes",
        count: externalWarnings.length,
        critical: false,
        description: "Automated OCR notes and parser suggestions from the uploaded file.",
        sessions: [],
        messages: uniqueMessages,
      });
    }

    return groups;
  }, [sessions, ambiguousPracticals, externalWarnings]);

  // Filtered session check based on student lab batch & subgroup
  const isSessionActiveForSubgroup = (session: SessionDraft): boolean => {
    // Universal Lab Batch check
    if (studentLabBatch && studentLabBatch !== "all") {
      if (session.session_type === "practical") {
        if (session.lab_batch === "1" && studentLabBatch !== "1") return false;
        if (session.lab_batch === "2" && studentLabBatch !== "2") return false;
      }
    }
    // Subgroup filtering fallback
    if (studentSubgroup && studentSubgroup !== "all") {
      const effectiveSg = session.original_subgroup || session.subgroup;
      if (effectiveSg && effectiveSg.toUpperCase() !== studentSubgroup.toUpperCase()) {
        if (session.session_type === "practical") return false;
      }
    }
    return true;
  };

  // Inline row updates
  function updateSession(index: number, field: keyof SessionDraft, value: any) {
    onSessionsChange(
      sessions.map((item, idx) => {
        if (idx !== index) return item;
        const updated: SessionDraft = { ...item, [field]: value || null, warnings: [] };
        if (field === "lab_batch") {
          updated.warnings = item.warnings.filter(
            (w) => typeof w === "string" && !w.toLowerCase().includes("batch")
          );
        }
        return updated;
      })
    );
  }

  function removeSession(index: number) {
    onSessionsChange(sessions.filter((_, idx) => idx !== index));
  }

  // Modal Editing Handlers
  function handleOpenEdit(session: SessionDraft) {
    setEditingSession({ ...session });
    setIsNewSession(false);
  }

  function handleOpenCreate() {
    setEditingSession({
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      subject: "",
      subject_code: "",
      session_type: "lecture",
      day: "monday",
      start_time: "09:00",
      end_time: "10:00",
      room: "",
      faculty: "",
      parent_section: studentSection || (detectedSections[0] ?? ""),
      subgroup: studentSubgroup !== "all" ? studentSubgroup : "",
      lab_batch: "both",
      warnings: [],
    });
    setIsNewSession(true);
  }

  function handleSaveModalSession() {
    if (!editingSession) return;
    if (!editingSession.subject || editingSession.subject.trim() === "") return;

    if (isNewSession) {
      onSessionsChange([...sessions, editingSession]);
    } else {
      onSessionsChange(
        sessions.map((s) => (s.id === editingSession.id ? editingSession : s))
      );
    }
    setEditingSession(null);
  }

  function handleDeleteModalSession(id: string) {
    onSessionsChange(sessions.filter((s) => s.id !== id));
    if (editingSession?.id === id) setEditingSession(null);
  }

  return (
    <div className="space-y-6">
      {/* Accuracy & Quality Dashboard */}
      <div className="rounded-2xl border border-ink/10 bg-paper/60 p-4 sm:p-5 dark:border-white/10 dark:bg-dark-surface/60">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-3 dark:border-white/10">
          <div>
            <h3 className="text-sm font-bold text-ink dark:text-dark-ink">
              Extraction &amp; Accuracy Dashboard
            </h3>
            <p className="text-xs text-ink/70 dark:text-dark-muted">
              Parsed deterministically through multi-pass verification.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-forest/10 px-2.5 py-0.5 text-xs font-semibold text-forest dark:bg-forest/30 dark:text-lime">
              <CheckCircle2 size={12} /> Multi-Pass Verified
            </span>
          </div>
        </div>

        {/* Metrics Cards Grid */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
          <div className="rounded-xl border border-ink/8 bg-white p-3 shadow-2xs dark:border-white/10 dark:bg-dark-subtle">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-ink/70 dark:text-dark-muted">
              Total Classes
            </span>
            <strong className="mt-1 block text-2xl font-bold text-ink dark:text-dark-ink">
              {metrics.total}
            </strong>
          </div>

          <div className="rounded-xl border border-ink/8 bg-white p-3 shadow-2xs dark:border-white/10 dark:bg-dark-subtle">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-forest dark:text-lime">
              Lectures (1x)
            </span>
            <strong className="mt-1 block text-2xl font-bold text-ink dark:text-dark-ink">
              {metrics.lectures}
            </strong>
          </div>

          <div className="rounded-xl border border-amber-300/40 bg-amber-500/5 p-3 shadow-2xs dark:border-amber-500/30 dark:bg-amber-500/10">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-amber-700 dark:text-amber-300">
              Practicals (4x)
            </span>
            <strong className="mt-1 block text-2xl font-bold text-amber-950 dark:text-amber-200">
              {metrics.practicals}
            </strong>
          </div>

          <div className="rounded-xl border border-teal-300/40 bg-teal-500/5 p-3 shadow-2xs dark:border-teal-500/30 dark:bg-teal-500/10">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-teal-700 dark:text-teal-300">
              Tutorials (1x)
            </span>
            <strong className="mt-1 block text-2xl font-bold text-teal-950 dark:text-teal-200">
              {metrics.tutorials}
            </strong>
          </div>

          <div className="rounded-xl border border-rose-300/40 bg-rose-500/5 p-3 shadow-2xs dark:border-rose-500/30 dark:bg-rose-500/10">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-rose-700 dark:text-rose-300">
              Tests/Exams (15x)
            </span>
            <strong className="mt-1 block text-2xl font-bold text-rose-950 dark:text-rose-200">
              {metrics.exams}
            </strong>
          </div>

          <div className="rounded-xl border border-ink/8 bg-white p-3 shadow-2xs dark:border-white/10 dark:bg-dark-subtle">
            <span className="block text-[11px] font-medium uppercase tracking-wider text-ink/70 dark:text-dark-muted">
              Warnings
            </span>
            <strong
              className={`mt-1 block text-2xl font-bold ${
                metrics.warningsCount > 0 ? "text-amber-600 dark:text-amber-400" : "text-ink/80 dark:text-dark-ink"
              }`}
            >
              {metrics.warningsCount}
            </strong>
          </div>
        </div>

        {/* Grouped & Deduplicated Warning Summary */}
        {groupedWarnings.length > 0 && (
          <div
            aria-label="Extraction warnings summary"
            className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs dark:bg-amber-500/15"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-2.5">
              <div className="flex items-center gap-2 font-bold text-amber-950 dark:text-amber-200">
                <AlertTriangle size={15} />
                <span>Extraction &amp; Timetable Warnings ({groupedWarnings.length} categories)</span>
              </div>
              <span className="text-[11px] text-amber-900/80 dark:text-amber-300/80">
                Click any warning category to review or jump to affected classes.
              </span>
            </div>

            <div className="mt-3 space-y-2">
              {groupedWarnings.map((group) => {
                const isExpanded = expandedWarningGroup === group.id;

                return (
                  <div
                    key={group.id}
                    className="rounded-lg border border-amber-300/50 bg-white/80 p-3 transition dark:border-white/10 dark:bg-dark-surface"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            group.critical
                              ? "bg-rose-500/20 text-rose-800 dark:bg-rose-500/30 dark:text-rose-200"
                              : "bg-amber-500/20 text-amber-900 dark:bg-amber-500/30 dark:text-amber-200"
                          }`}
                        >
                          {group.count} {group.count === 1 ? "issue" : "issues"}
                        </span>
                        <strong className="font-semibold text-ink dark:text-dark-ink">
                          {group.title}
                        </strong>
                        {group.critical && (
                          <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                            Required to Confirm
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedWarningGroup(isExpanded ? null : group.id)
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest hover:underline dark:text-lime"
                      >
                        {isExpanded ? (
                          <>
                            Hide details <ChevronUp size={13} />
                          </>
                        ) : (
                          <>
                            View classes ({group.sessions.length || (group.messages?.length ?? 0)}){" "}
                            <ChevronDown size={13} />
                          </>
                        )}
                      </button>
                    </div>

                    <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">
                      {group.description}
                    </p>

                    {/* Expanded details */}
                    {isExpanded && (
                      <div className="mt-3 border-t border-ink/8 pt-2.5 dark:border-white/10">
                        {group.sessions.length > 0 ? (
                          <div className="flex flex-wrap gap-2">
                            {group.sessions.map((s) => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => handleOpenEdit(s)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-ink/15 bg-paper px-2.5 py-1 text-xs font-medium text-ink transition hover:border-forest hover:bg-white dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                              >
                                <Edit2 size={11} className="text-forest dark:text-lime" />
                                <span>{s.subject || "Unnamed Class"}</span>
                                <span className="opacity-60">
                                  ({s.day ? DAY_SHORT[s.day] : "Day"} {s.start_time?.slice(0, 5)})
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : group.messages && group.messages.length > 0 ? (
                          <ul className="list-inside list-disc space-y-1 text-[11px] text-ink/75 dark:text-dark-muted">
                            {group.messages.map((msg, i) => (
                              <li key={i}>{msg}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Ambiguous practical sessions confirmation banner */}
        {ambiguousPracticals.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs dark:bg-amber-500/15">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" size={16} />
              <div className="flex-1">
                <strong className="text-amber-950 dark:text-amber-200">
                  {ambiguousPracticals.length} Practical {ambiguousPracticals.length === 1 ? "Session Needs" : "Sessions Need"} Confirmation
                </strong>
                <p className="mt-1 text-amber-900/80 dark:text-amber-300/80">
                  Some lab sessions don&apos;t specify whether they are for Batch 1 or Batch 2. Confirm your batch below so Homebound accurately calculates your attendance:
                </p>
                <div className="mt-3 space-y-2">
                  {ambiguousPracticals.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 p-2.5 border border-amber-300/40 dark:bg-dark-surface dark:border-white/10"
                    >
                      <span className="font-semibold text-ink dark:text-dark-ink">
                        {s.subject} ({s.day ? s.day.charAt(0).toUpperCase() + s.day.slice(1) : "Date"} {s.start_time?.slice(0, 5)}–{s.end_time?.slice(0, 5)})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => confirmPracticalBatch(s.id, "1")}
                          className="rounded-lg bg-forest px-2.5 py-1 text-xs font-semibold text-lime shadow-2xs hover:bg-[#1b3b2e]"
                        >
                          Assign to Batch 1
                        </button>
                        <button
                          type="button"
                          onClick={() => confirmPracticalBatch(s.id, "2")}
                          className="rounded-lg bg-forest px-2.5 py-1 text-xs font-semibold text-lime shadow-2xs hover:bg-[#1b3b2e]"
                        >
                          Assign to Batch 2
                        </button>
                        <button
                          type="button"
                          onClick={() => confirmPracticalBatch(s.id, "both")}
                          className="rounded-lg border border-ink/15 px-2.5 py-1 text-xs font-medium text-ink hover:bg-paper dark:border-white/15 dark:text-dark-ink"
                        >
                          Applies to Both
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Universal Lab Batch Filter Bar */}
        {(metrics.practicals > 0 && (detectedBatches.length > 0 || detectedSubgroups.length > 0)) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/10 bg-white p-3 dark:border-white/10 dark:bg-dark-subtle">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-forest dark:text-lime" />
              <div>
                <span className="text-xs font-bold text-ink dark:text-dark-ink">
                  Your Lab Batch
                </span>
                <p className="text-[11px] text-ink/70 dark:text-dark-muted">
                  Standardized lab subgroups (Batch 1 / Batch 2). Select your batch so optimization skips the other batch&apos;s practicals.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onLabBatchChange?.("all");
                  onSubgroupChange?.("all");
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  (studentLabBatch === "all" || !studentLabBatch) && (studentSubgroup === "all" || !studentSubgroup)
                    ? "bg-forest text-lime shadow-2xs"
                    : "border border-ink/10 bg-paper text-ink/70 hover:text-ink dark:border-white/10 dark:bg-dark-surface dark:text-dark-muted dark:hover:text-dark-ink"
                }`}
              >
                All Classes
              </button>
              <button
                type="button"
                onClick={() => {
                  onLabBatchChange?.("1");
                  onSubgroupChange?.(originalSubgroupLabels.b1 || "1");
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  studentLabBatch === "1"
                    ? "bg-forest text-lime shadow-2xs"
                    : "border border-ink/10 bg-paper text-ink/70 hover:text-ink dark:border-white/10 dark:bg-dark-surface dark:text-dark-muted dark:hover:text-dark-ink"
                }`}
              >
                Batch 1
              </button>
              <button
                type="button"
                onClick={() => {
                  onLabBatchChange?.("2");
                  onSubgroupChange?.(originalSubgroupLabels.b2 || "2");
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  studentLabBatch === "2"
                    ? "bg-forest text-lime shadow-2xs"
                    : "border border-ink/10 bg-paper text-ink/70 hover:text-ink dark:border-white/10 dark:bg-dark-surface dark:text-dark-muted dark:hover:text-dark-ink"
                }`}
              >
                Batch 2
              </button>
            </div>
          </div>
        )}
      </div>

      {/* View Switcher: Weekly Grid vs Table List */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="View switcher"
          className="inline-flex rounded-xl border border-ink/10 bg-white p-1 shadow-2xs dark:border-white/10 dark:bg-dark-surface"
        >
          <button
            type="button"
            onClick={() => setActiveTab("grid")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "grid"
                ? "bg-forest text-lime shadow-2xs"
                : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
            }`}
          >
            <Grid size={13} /> Weekly Grid
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("table")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "table"
                ? "bg-forest text-lime shadow-2xs"
                : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
            }`}
          >
            <List size={13} /> Table &amp; Quick Edit
          </button>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center gap-1.5 rounded-xl border border-forest/20 bg-forest/5 px-3.5 py-1.5 text-xs font-semibold text-forest transition hover:bg-forest/10 dark:border-forest/40 dark:bg-forest/20 dark:text-lime"
        >
          <Plus size={14} /> Add Class
        </button>
      </div>

      {/* VIEW 1: WEEKLY CALENDAR GRID (Mon–Sat, 8:00 to 18:00) */}
      {activeTab === "grid" && (
        <div className="overflow-x-auto rounded-2xl border border-ink/10 bg-white shadow-2xs dark:border-white/10 dark:bg-dark-surface">
          <div className="min-w-[760px]">
            {/* Header row with Days */}
            <div className="grid grid-cols-7 border-b border-ink/10 bg-paper/80 text-xs font-semibold text-ink/70 dark:border-white/10 dark:bg-dark-subtle/80 dark:text-dark-muted">
              <div className="p-3 text-center">Time</div>
              {DAYS_OF_WEEK.map((day) => (
                <div key={day} className="p-3 text-center capitalize">
                  {DAY_SHORT[day]}
                </div>
              ))}
            </div>

            {/* Hourly slots */}
            <div className="divide-y divide-ink/8 dark:divide-white/8">
              {TIME_SLOTS.map((slot) => {
                const slotMinutes = parseTimeToMinutes(slot);
                const nextSlotMinutes = slotMinutes + 60;

                return (
                  <div key={slot} className="grid grid-cols-7 min-h-[68px]">
                    {/* Time Column */}
                    <div className="border-r border-ink/8 p-2 text-center text-[11px] font-mono font-medium text-ink/50 dark:border-white/8 dark:text-dark-muted">
                      {slot}
                    </div>

                    {/* Day Columns */}
                    {DAYS_OF_WEEK.map((day) => {
                      const daySessions = sessions.filter((s) => {
                        if (s.day?.toLowerCase() !== day) return false;
                        const sm = parseTimeToMinutes(s.start_time);
                        return sm >= slotMinutes && sm < nextSlotMinutes;
                      });

                      return (
                        <div
                          key={day}
                          className="border-r border-ink/8 p-1 last:border-r-0 dark:border-white/8 space-y-1"
                        >
                          {daySessions.map((session) => {
                            const styles = getTypeStyles(session.session_type);
                            const isActive = isSessionActiveForSubgroup(session);
                            const hasWarning =
                              (session.warnings && session.warnings.length > 0) ||
                              !session.subject?.trim() ||
                              (session.session_type === "practical" &&
                                (session.lab_batch === "unknown" ||
                                  (!session.lab_batch && !session.subgroup && !session.batch)));

                            return (
                              <div
                                key={session.id}
                                onClick={() => handleOpenEdit(session)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") handleOpenEdit(session);
                                }}
                                className={`cursor-pointer rounded-lg border p-1.5 text-xs transition hover:scale-[1.02] shadow-2xs ${
                                  styles.card
                                } ${!isActive ? "opacity-35 saturate-50" : ""}`}
                                title={`Click to edit ${session.subject || "class"}`}
                              >
                                <div className="flex items-start justify-between gap-1">
                                  <strong className="truncate font-semibold text-[11px] leading-tight">
                                    {session.subject || "Unnamed Course"}
                                  </strong>
                                  <span
                                    className={`inline-block shrink-0 rounded px-1 py-0.2 text-[9px] ${styles.badge}`}
                                  >
                                    {styles.weightLabel}
                                  </span>
                                </div>
                                {session.subject_code && (
                                  <span className="block text-[10px] font-mono opacity-70">
                                    {session.subject_code}
                                  </span>
                                )}
                                <div className="mt-1 flex items-center justify-between text-[10px] opacity-80">
                                  <span>
                                    {session.start_time?.slice(0, 5)}–{session.end_time?.slice(0, 5)}
                                  </span>
                                  {(session.lab_batch === "1" || session.lab_batch === "2") && (
                                    <span className="font-bold">
                                      [{session.lab_batch === "1" ? "Batch 1" : "Batch 2"}]
                                    </span>
                                  )}
                                  {session.lab_batch === "both" && (
                                    <span className="font-bold">[All Batches]</span>
                                  )}
                                  {session.room && (
                                    <span className="truncate max-w-[45px]">{session.room}</span>
                                  )}
                                </div>
                                {hasWarning && (
                                  <div className="mt-1 flex items-center gap-1 text-[9px] font-bold text-amber-800 dark:text-amber-300">
                                    <AlertTriangle size={10} className="shrink-0" />
                                    <span className="truncate">
                                      {!session.subject?.trim()
                                        ? "Incomplete"
                                        : session.lab_batch === "unknown"
                                        ? "Needs Batch"
                                        : "Review note"}
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: INTERACTIVE EDITABLE TABLE */}
      <div
        className={`overflow-x-auto rounded-2xl border border-ink/10 bg-white shadow-2xs dark:border-white/10 dark:bg-dark-surface ${
          activeTab === "table" ? "block" : "hidden sm:block"
        }`}
      >
        <div className="p-3 border-b border-ink/8 flex items-center justify-between dark:border-white/10">
          <span className="text-xs font-bold text-ink dark:text-dark-ink">
            {activeTab === "grid" ? "Detailed Session List" : "Quick Inline Edit"}
          </span>
          <span className="text-[11px] text-ink/70 dark:text-dark-muted">
            Edit fields directly or click any class block in the grid above.
          </span>
        </div>
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-paper text-ink/70 dark:bg-dark-subtle dark:text-dark-muted">
              <tr>
                <th className="p-3 font-semibold">Subject</th>
                <th className="p-3 font-semibold">Code</th>
                <th className="p-3 font-semibold">Type</th>
                <th className="p-3 font-semibold">Day</th>
                <th className="p-3 font-semibold">Start</th>
                <th className="p-3 font-semibold">End</th>
                <th className="p-3 font-semibold">Lab Batch</th>
                <th className="p-3 font-semibold">Room</th>
                <th className="p-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/8 dark:divide-white/8">
              {sessions.map((session, index) => {
                const isActive = isSessionActiveForSubgroup(session);

                return (
                  <tr
                    key={session.id}
                    className={`hover:bg-paper/50 dark:hover:bg-dark-subtle/40 ${
                      !isActive ? "opacity-35" : ""
                    }`}
                  >
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={session.subject ?? ""}
                        onChange={(e) => updateSession(index, "subject", e.target.value)}
                        placeholder="Course name"
                        className="w-full rounded-lg border border-ink/15 px-2 py-1 text-xs dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        aria-label={`Subject for row ${index + 1}`}
                      />
                    </td>
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={session.subject_code ?? ""}
                        onChange={(e) => updateSession(index, "subject_code", e.target.value)}
                        placeholder="e.g. CS2101"
                        className="w-20 rounded-lg border border-ink/15 px-2 py-1 text-xs dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        aria-label={`Subject code for row ${index + 1}`}
                      />
                    </td>
                    <td className="p-2.5">
                      <select
                        value={session.session_type ?? "lecture"}
                        onChange={(e) => updateSession(index, "session_type", e.target.value)}
                        className="rounded-lg border border-ink/15 px-2 py-1 text-xs capitalize dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        aria-label={`Type for row ${index + 1}`}
                      >
                        {SESSION_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t} {t === "practical" ? "(4x)" : t === "examination" ? "(15x)" : "(1x)"}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2.5">
                      <select
                        value={session.day ?? "monday"}
                        onChange={(e) => updateSession(index, "day", e.target.value)}
                        className="rounded-lg border border-ink/15 px-2 py-1 text-xs capitalize dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        aria-label={`Day for row ${index + 1}`}
                      >
                        {ALL_WEEKDAYS.map((w) => (
                          <option key={w} value={w}>
                            {w}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2.5">
                      <input
                        type="time"
                        value={session.start_time?.slice(0, 5) ?? "09:00"}
                        onChange={(e) => updateSession(index, "start_time", e.target.value)}
                        className="rounded-lg border border-ink/15 px-1.5 py-1 text-xs dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        aria-label={`Start time for row ${index + 1}`}
                      />
                    </td>
                    <td className="p-2.5">
                      <input
                        type="time"
                        value={session.end_time?.slice(0, 5) ?? "10:00"}
                        onChange={(e) => updateSession(index, "end_time", e.target.value)}
                        className="rounded-lg border border-ink/15 px-1.5 py-1 text-xs dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        aria-label={`End time for row ${index + 1}`}
                      />
                    </td>
                    <td className="p-2.5">
                      <select
                        value={session.lab_batch ?? (session.session_type === "practical" ? "unknown" : "both")}
                        onChange={(e) => updateSession(index, "lab_batch", e.target.value)}
                        className="rounded-lg border border-ink/15 px-2 py-1 text-xs dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        aria-label={`Lab batch for row ${index + 1}`}
                      >
                        <option value="both">Both Batches</option>
                        <option value="1">Batch 1</option>
                        <option value="2">Batch 2</option>
                        <option value="unknown">Unknown</option>
                      </select>
                    </td>
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={session.room ?? ""}
                        onChange={(e) => updateSession(index, "room", e.target.value)}
                        placeholder="Room"
                        className="w-20 rounded-lg border border-ink/15 px-2 py-1 text-xs dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                        aria-label={`Room for row ${index + 1}`}
                      />
                    </td>
                    <td className="p-2.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(session)}
                          className="rounded-lg p-1 text-ink/60 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
                          title="Open details in modal"
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSession(index)}
                          className="rounded-lg p-1 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                          title="Delete class"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Validation Notices */}
      {validationErrors.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
        >
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle size={15} /> Resolve issues before continuing:
          </div>
          <ul className="mt-1 list-inside list-disc space-y-0.5">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Mandatory Verification & Gating Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-ink/8 dark:border-white/10">
        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center gap-1 rounded-xl border border-ink/15 bg-white px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-forest dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink dark:hover:border-lime"
        >
          <Plus size={14} /> Add another class
        </button>

        <div className="flex items-center gap-2">
          {onSaveEdits && (
            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={onSaveEdits}
              className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white px-4 py-2.5 text-xs font-semibold text-ink transition hover:border-forest disabled:opacity-40 dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
            >
              <Save size={14} /> Save Edits
            </button>
          )}

          <button
            type="button"
            disabled={!isTimetableValid || validationErrors.length > 0 || confirming}
            onClick={onConfirm}
            className="inline-flex items-center gap-2 rounded-full bg-forest px-6 py-2.5 text-xs font-semibold text-white transition hover:bg-[#1b3b2e] disabled:opacity-45 shadow-2xs dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
          >
            {confirming ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                <span>Confirming timetable...</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={14} />
                <span>{confirmLabel || `Confirm timetable (${sessions.length} classes)`}</span>
                <ArrowRight size={14} />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Modal for editing a specific session clicked from the grid or table */}
      {editingSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isNewSession ? "Add Class Session" : "Edit Class Session"}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-2xs"
        >
          <div className="w-full max-w-md rounded-3xl border border-ink/10 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-dark-surface dark:text-dark-ink">
            <div className="flex items-center justify-between border-b border-ink/8 pb-3 dark:border-white/10">
              <h4 className="text-base font-bold">
                {isNewSession ? "Add Class Session" : "Edit Class Session"}
              </h4>
              <button
                type="button"
                onClick={() => setEditingSession(null)}
                className="rounded-full p-1 text-ink/60 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold">Subject / Course Name *</label>
                <input
                  type="text"
                  value={editingSession.subject || ""}
                  onChange={(e) =>
                    setEditingSession({ ...editingSession, subject: e.target.value })
                  }
                  placeholder="e.g. Operating Systems Lab"
                  className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold">Subject Code</label>
                  <input
                    type="text"
                    value={editingSession.subject_code || ""}
                    onChange={(e) =>
                      setEditingSession({ ...editingSession, subject_code: e.target.value.toUpperCase() })
                    }
                    placeholder="e.g. CS2101"
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                </div>

                <div>
                  <label className="block font-semibold">Session Type</label>
                  <select
                    value={editingSession.session_type || "lecture"}
                    onChange={(e) =>
                      setEditingSession({
                        ...editingSession,
                        session_type: e.target.value as SessionType,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs capitalize text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  >
                    {SESSION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t} {t === "practical" ? "(4x)" : t === "examination" ? "(15x)" : "(1x)"}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold">Day of Week</label>
                  <select
                    value={editingSession.day || "monday"}
                    onChange={(e) =>
                      setEditingSession({
                        ...editingSession,
                        day: e.target.value as Weekday,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs capitalize text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  >
                    {ALL_WEEKDAYS.map((d) => (
                      <option key={d} value={d}>
                        {DAY_LABELS[d] || d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold">Faculty / Teacher</label>
                  <input
                    type="text"
                    value={editingSession.faculty || ""}
                    onChange={(e) =>
                      setEditingSession({ ...editingSession, faculty: e.target.value })
                    }
                    placeholder="e.g. Dr. Sharma"
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold">Start Time *</label>
                  <input
                    type="time"
                    value={editingSession.start_time?.slice(0, 5) || "09:00"}
                    onChange={(e) =>
                      setEditingSession({ ...editingSession, start_time: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                </div>

                <div>
                  <label className="block font-semibold">End Time *</label>
                  <input
                    type="time"
                    value={editingSession.end_time?.slice(0, 5) || "10:00"}
                    onChange={(e) =>
                      setEditingSession({ ...editingSession, end_time: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-semibold text-ink dark:text-dark-ink">Room / Lab</label>
                  <input
                    type="text"
                    value={editingSession.room || ""}
                    onChange={(e) =>
                      setEditingSession({ ...editingSession, room: e.target.value })
                    }
                    placeholder="e.g. AB5 304"
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink dark:text-dark-ink">Section</label>
                  <input
                    type="text"
                    value={editingSession.parent_section || ""}
                    onChange={(e) =>
                      setEditingSession({
                        ...editingSession,
                        parent_section: e.target.value,
                      })
                    }
                    placeholder="e.g. Section H"
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink dark:text-dark-ink">Lab Batch</label>
                  <select
                    value={editingSession.lab_batch || (editingSession.session_type === "practical" ? "unknown" : "both")}
                    onChange={(e) =>
                      setEditingSession({
                        ...editingSession,
                        lab_batch: e.target.value as any,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-2 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  >
                    <option value="both">Both Batches</option>
                    <option value="1">Batch 1</option>
                    <option value="2">Batch 2</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink dark:text-dark-ink">Subgroup</label>
                  <input
                    type="text"
                    value={editingSession.original_subgroup || editingSession.subgroup || ""}
                    onChange={(e) =>
                      setEditingSession({
                        ...editingSession,
                        original_subgroup: e.target.value.toUpperCase(),
                        subgroup: e.target.value.toUpperCase(),
                      })
                    }
                    placeholder="Source code"
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs text-ink dark:border-white/15 dark:bg-dark-subtle dark:text-dark-ink"
                  />
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-ink/8 pt-4 dark:border-white/10">
              {!isNewSession ? (
                <button
                  type="button"
                  onClick={() => handleDeleteModalSession(editingSession.id)}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                >
                  <Trash2 size={13} /> Delete Class
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSession(null)}
                  className="rounded-xl border border-ink/15 px-4 py-2 text-xs font-semibold hover:border-ink/30 dark:border-white/15 dark:hover:border-white/30"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!editingSession.subject || !editingSession.subject.trim()}
                  onClick={handleSaveModalSession}
                  className="rounded-xl bg-forest px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#1b3b2e] disabled:opacity-40 dark:bg-lime dark:text-forest dark:hover:bg-[#a6d850]"
                >
                  {isNewSession ? "Add Class" : "Save Class"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
