"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Check, List } from "lucide-react";
import type { MissedSession } from "@/lib/anonymous";
import {
  enumerateDates,
  formatIndianDate,
  formatIndianDateWithWeekday,
  formatSubjectMissBreakdown,
  summarizeMissedBySubject,
} from "@/lib/planning";

interface MissedSessionsCalendarProps {
  departureDate: string;
  returnDate: string;
  missedSessions: MissedSession[];
  title?: string;
}

interface PositionedSession {
  session: MissedSession;
  startMin: number;
  endMin: number;
  colIndex: number;
  colCount: number;
}

const HOUR_HEIGHT = 58; // px per hour for comfortable 1h block readability
const SHORT_WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function parseMinutes(value?: string | null): number {
  if (!value) return 9 * 60;
  const parts = value.split(":");
  const h = Number(parts[0] ?? 9);
  const m = Number(parts[1] ?? 0);
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60;
  return h * 60 + m;
}

function formatHourLabel(hour: number): string {
  if (hour === 0) return "12 AM";
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return "12 PM";
  return `${hour - 12} PM`;
}

function parseIsoParts(iso: string): { weekday: string; dayNum: number; monthShort: string } {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    weekday: SHORT_WEEKDAYS[dt.getUTCDay()],
    dayNum: d,
    monthShort: SHORT_MONTHS[m - 1] ?? "",
  };
}

function getSessionTheme(sessionType: string) {
  const type = sessionType.toLowerCase();
  if (type === "practical" || type === "lab") {
    return {
      card: "border-amber-500/45 border-l-amber-500 bg-amber-500/15 text-amber-950 dark:border-amber-400/40 dark:border-l-amber-400 dark:bg-amber-500/25 dark:text-amber-100",
      badge: "bg-amber-500/20 text-amber-900 dark:bg-amber-400/25 dark:text-amber-200",
      label: "Lab · 4x",
    };
  }
  if (type === "examination" || type === "quiz" || type === "assignment") {
    return {
      card: "border-rose-500/45 border-l-rose-500 bg-rose-500/15 text-rose-950 dark:border-rose-400/40 dark:border-l-rose-400 dark:bg-rose-500/25 dark:text-rose-100",
      badge: "bg-rose-500/20 text-rose-900 dark:bg-rose-400/25 dark:text-rose-200",
      label: `${type === "examination" ? "Exam" : type === "quiz" ? "Quiz" : "Task"} · 15x`,
    };
  }
  if (type === "tutorial") {
    return {
      card: "border-teal-500/40 border-l-teal-600 bg-teal-500/12 text-teal-950 dark:border-teal-400/40 dark:border-l-teal-400 dark:bg-teal-500/20 dark:text-teal-100",
      badge: "bg-teal-500/20 text-teal-900 dark:bg-teal-400/25 dark:text-teal-200",
      label: "Tut · 1x",
    };
  }
  return {
    card: "border-forest/35 border-l-forest bg-forest/10 text-forest dark:border-lime/35 dark:border-l-lime dark:bg-forest/55 dark:text-lime",
    badge: "bg-forest/15 text-forest dark:bg-lime/20 dark:text-lime",
    label: "1x",
  };
}

/**
 * Compute side-by-side column positions for overlapping sessions within a single day,
 * mirroring Google Calendar's week view layout.
 */
function layoutDaySessions(daySessions: MissedSession[]): PositionedSession[] {
  const sorted = [...daySessions]
    .map((session) => {
      const startMin = parseMinutes(session.start_time);
      const rawEnd = parseMinutes(session.end_time);
      const endMin = rawEnd > startMin ? rawEnd : startMin + 60;
      return { session, startMin, endMin };
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  // Cluster overlapping sessions into connected groups so each group gets its own colCount
  const positioned: PositionedSession[] = [];
  let cluster: Array<{ session: MissedSession; startMin: number; endMin: number; colIndex: number }> = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const maxCol = Math.max(...cluster.map((item) => item.colIndex)) + 1;
    for (const item of cluster) {
      positioned.push({
        session: item.session,
        startMin: item.startMin,
        endMin: item.endMin,
        colIndex: item.colIndex,
        colCount: maxCol,
      });
    }
    cluster = [];
    clusterEnd = -1;
  };

  let colEndTimes: number[] = [];

  for (const item of sorted) {
    if (cluster.length > 0 && item.startMin >= clusterEnd) {
      flushCluster();
      colEndTimes = [];
    }

    let placedCol = colEndTimes.findIndex((endTime) => endTime <= item.startMin);
    if (placedCol === -1) {
      placedCol = colEndTimes.length;
      colEndTimes.push(item.endMin);
    } else {
      colEndTimes[placedCol] = item.endMin;
    }

    cluster.push({ ...item, colIndex: placedCol });
    clusterEnd = Math.max(clusterEnd, item.endMin);
  }
  flushCluster();

  return positioned;
}

export function MissedSessionsCalendar({
  departureDate,
  returnDate,
  missedSessions,
  title = "Missed Classes & Labs",
}: MissedSessionsCalendarProps) {
  const [viewMode, setViewMode] = useState<"calendar" | "list">("calendar");
  const [weekPage, setWeekPage] = useState(0);

  const allDays = useMemo(
    () => enumerateDates(departureDate, returnDate),
    [departureDate, returnDate],
  );

  // Split long trips (>7 days) into clean 7-day Google Calendar week pages
  const weekChunks = useMemo(() => {
    if (allDays.length === 0) return [];
    const chunks: string[][] = [];
    for (let i = 0; i < allDays.length; i += 7) {
      chunks.push(allDays.slice(i, i + 7));
    }
    return chunks;
  }, [allDays]);

  const safeWeekPage = weekPage < weekChunks.length ? weekPage : 0;
  const visibleDays = weekChunks[safeWeekPage] ?? allDays;

  const sessionsByDate = useMemo(() => {
    const map = new Map<string, MissedSession[]>();
    for (const ms of missedSessions) {
      const existing = map.get(ms.date) ?? [];
      existing.push(ms);
      map.set(ms.date, existing);
    }
    return map;
  }, [missedSessions]);

  const subjectSummary = useMemo(
    () => summarizeMissedBySubject(missedSessions),
    [missedSessions],
  );

  const { startHour, endHour, hours } = useMemo(() => {
    if (missedSessions.length === 0) {
      return { startHour: 8, endHour: 17, hours: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17] };
    }
    let minH = 8;
    let maxH = 17;
    for (const s of missedSessions) {
      const sh = Math.floor(parseMinutes(s.start_time) / 60);
      const eh = Math.ceil(parseMinutes(s.end_time) / 60);
      if (sh < minH) minH = sh;
      if (eh > maxH) maxH = eh;
    }
    minH = Math.max(6, minH);
    maxH = Math.min(22, Math.max(minH + 4, maxH));
    const hrs: number[] = [];
    for (let h = minH; h <= maxH; h++) hrs.push(h);
    return { startHour: minH, endHour: maxH, hours: hrs };
  }, [missedSessions]);

  const totalGridHeight = (endHour - startHour) * HOUR_HEIGHT;
  const gridStartMin = startHour * 60;

  if (missedSessions.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-forest/20 bg-forest/10 p-4 text-xs font-semibold text-forest dark:border-lime/30 dark:bg-lime/15 dark:text-lime">
        <Check size={16} className="shrink-0" />
        <span>Zero classes or labs fall within this travel window! Perfect time to travel.</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Header: Title, Legend, View Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h5 className="text-xs font-bold uppercase tracking-wider text-ink dark:text-dark-ink">
            {title}
          </h5>
          <div className="hidden flex-wrap items-center gap-2 text-[11px] text-ink/70 dark:text-dark-muted sm:flex">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-xs bg-forest dark:bg-lime" /> Lecture (1x)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-xs bg-teal-500" /> Tutorial (1x)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-xs bg-amber-500" /> Lab (4x)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-xs bg-rose-500" /> Exam (15x)
            </span>
          </div>
        </div>

        <div
          role="group"
          aria-label="Missed classes view mode"
          className="inline-flex rounded-lg border border-ink/10 bg-paper p-0.5 dark:border-white/10 dark:bg-dark-subtle"
        >
          <button
            type="button"
            onClick={() => setViewMode("calendar")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              viewMode === "calendar"
                ? "bg-forest text-lime shadow-2xs"
                : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
            }`}
          >
            <CalendarDays size={12} /> Calendar
          </button>
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              viewMode === "list"
                ? "bg-forest text-lime shadow-2xs"
                : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
            }`}
          >
            <List size={12} /> List
          </button>
        </div>
      </div>

      {/* Missed Classes by Subject Summary */}
      {subjectSummary.length > 0 && (
        <div className="rounded-xl border border-ink/8 bg-paper/60 p-3 dark:border-white/10 dark:bg-dark-subtle/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink/70 dark:text-dark-muted">
              Missed by Subject ({subjectSummary.length}{" "}
              {subjectSummary.length === 1 ? "subject" : "subjects"})
            </span>
            <span className="text-[11px] font-semibold text-ink/70 dark:text-dark-muted">
              {missedSessions.length} total {missedSessions.length === 1 ? "class" : "classes"}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {subjectSummary.map((item) => {
              const breakdown = formatSubjectMissBreakdown(item);
              const badgeStyle =
                item.assessments > 0
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-900 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-200"
                  : item.practicals > 0
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-950 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200"
                  : "border-ink/10 bg-white text-ink dark:border-white/10 dark:bg-dark-surface dark:text-dark-ink";
              const countStyle =
                item.assessments > 0
                  ? "bg-rose-500/20 text-rose-950 dark:bg-rose-400/25 dark:text-rose-100"
                  : item.practicals > 0
                  ? "bg-amber-500/20 text-amber-950 dark:bg-amber-400/25 dark:text-amber-100"
                  : "bg-forest/12 text-forest dark:bg-lime/20 dark:text-lime";
              const showDetail = item.practicals > 0 || item.assessments > 0 || item.tutorials > 0;
              return (
                <div
                  key={item.subject}
                  title={`${item.subject}${item.subjectCode ? ` (${item.subjectCode})` : ""}: ${breakdown} · penalty ${item.weightedPenalty}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs shadow-2xs ${badgeStyle}`}
                >
                  <span className="font-semibold">{item.subject}</span>
                  <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${countStyle}`}>
                    {item.total}
                  </span>
                  {showDetail && (
                    <span className="text-[10px] opacity-75">({breakdown})</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Week selector pills for trips longer than 7 days */}
      {viewMode === "calendar" && weekChunks.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {weekChunks.map((chunk, idx) => {
            const first = chunk[0];
            const last = chunk[chunk.length - 1];
            const weekMissedCount = chunk.reduce(
              (acc, day) => acc + (sessionsByDate.get(day)?.length ?? 0),
              0,
            );
            const isActive = idx === safeWeekPage;
            return (
              <button
                key={first}
                type="button"
                onClick={() => setWeekPage(idx)}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  isActive
                    ? "bg-forest text-lime shadow-2xs"
                    : "border border-ink/10 bg-paper text-ink/75 hover:border-forest dark:border-white/10 dark:bg-dark-subtle dark:text-dark-muted dark:hover:border-lime"
                }`}
              >
                Week {idx + 1} ({formatIndianDate(first).slice(0, 5)}–{formatIndianDate(last).slice(0, 5)}) ·{" "}
                {weekMissedCount}
              </button>
            );
          })}
        </div>
      )}

      {viewMode === "calendar" ? (
        <div className="overflow-x-auto rounded-2xl border border-ink/10 bg-white dark:border-white/10 dark:bg-dark-bg/80">
          <div style={{ minWidth: `${Math.max(540, 56 + visibleDays.length * 108)}px` }}>
            {/* Sticky-style Google Calendar Day Header Row */}
            <div
              className="grid border-b border-ink/10 bg-paper/70 dark:border-white/10 dark:bg-dark-subtle/70"
              style={{
                gridTemplateColumns: `56px repeat(${visibleDays.length}, minmax(0, 1fr))`,
              }}
            >
              <div className="flex items-end justify-end border-r border-ink/8 px-2 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-ink/50 dark:border-white/8 dark:text-dark-muted">
                IST
              </div>
              {visibleDays.map((iso) => {
                const { weekday, dayNum, monthShort } = parseIsoParts(iso);
                const dayCount = sessionsByDate.get(iso)?.length ?? 0;
                const hasClasses = dayCount > 0;

                return (
                  <div
                    key={iso}
                    className="flex flex-col items-center justify-center border-r border-ink/8 px-1.5 py-2.5 text-center last:border-r-0 dark:border-white/8"
                  >
                    <span className="text-[10px] font-bold tracking-widest text-ink/60 dark:text-dark-muted">
                      {weekday}
                    </span>
                    <div className="mt-1 flex items-center gap-1">
                      <span
                        className={`grid h-7 w-7 place-items-center rounded-full text-xs font-bold ${
                          hasClasses
                            ? "bg-forest text-white dark:bg-lime dark:text-dark-bg"
                            : "text-ink/70 dark:text-dark-muted"
                        }`}
                      >
                        {dayNum}
                      </span>
                      <span className="text-[10px] font-medium text-ink/55 dark:text-dark-muted">
                        {monthShort}
                      </span>
                    </div>
                    <span
                      className={`mt-1 rounded-full px-1.5 py-0.2 text-[9px] font-semibold ${
                        hasClasses
                          ? "bg-amber-500/15 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300"
                          : "bg-forest/8 text-forest/75 dark:bg-lime/10 dark:text-lime/80"
                      }`}
                    >
                      {hasClasses ? `${dayCount} missed` : "Free"}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Time Axis + Day Columns Body */}
            <div
              className="grid"
              style={{
                gridTemplateColumns: `56px repeat(${visibleDays.length}, minmax(0, 1fr))`,
                height: `${totalGridHeight}px`,
              }}
            >
              {/* Left Hour Axis */}
              <div className="relative border-r border-ink/8 bg-paper/40 dark:border-white/8 dark:bg-dark-subtle/30">
                {hours.slice(0, -1).map((hour, idx) => (
                  <div
                    key={hour}
                    className="absolute right-2 -translate-y-1/2 text-[10px] font-medium tabular-nums text-ink/55 dark:text-dark-muted"
                    style={{ top: `${idx === 0 ? 10 : idx * HOUR_HEIGHT}px` }}
                  >
                    {formatHourLabel(hour)}
                  </div>
                ))}
              </div>

              {/* Day Columns */}
              {visibleDays.map((iso) => {
                const daySessions = sessionsByDate.get(iso) ?? [];
                const positioned = layoutDaySessions(daySessions);

                return (
                  <div
                    key={iso}
                    className={`relative border-r border-ink/8 last:border-r-0 dark:border-white/8 ${
                      daySessions.length === 0 ? "bg-paper/25 dark:bg-white/[0.015]" : ""
                    }`}
                  >
                    {/* Hourly gridlines */}
                    {hours.slice(0, -1).map((hour, idx) => (
                      <div
                        key={hour}
                        className="pointer-events-none absolute inset-x-0 border-t border-ink/8 dark:border-white/8"
                        style={{ top: `${idx * HOUR_HEIGHT}px`, height: `${HOUR_HEIGHT}px` }}
                      >
                        <div className="mt-[29px] border-t border-dashed border-ink/[0.04] dark:border-white/[0.04]" />
                      </div>
                    ))}

                    {/* Positioned Event Blocks */}
                    {positioned.map((item, idx) => {
                      const topPx = ((item.startMin - gridStartMin) / 60) * HOUR_HEIGHT + 2;
                      const rawHeight = ((item.endMin - item.startMin) / 60) * HOUR_HEIGHT - 4;
                      const heightPx = Math.max(rawHeight, 36);
                      const widthPct = 100 / item.colCount;
                      const leftPct = item.colIndex * widthPct;
                      const theme = getSessionTheme(item.session.session_type);
                      const isCompact = heightPx < 56;

                      return (
                        <div
                          key={`${item.session.session_id}-${iso}-${idx}`}
                          title={`${item.session.subject}${item.session.subject_code ? ` (${item.session.subject_code})` : ""} · ${formatIndianDateWithWeekday(iso)} · ${item.session.start_time.slice(0, 5)}–${item.session.end_time.slice(0, 5)} · ${item.session.session_type} (penalty weight: ${item.session.weight})`}
                          className={`absolute overflow-hidden rounded-lg border border-l-[3px] px-1.5 py-1 shadow-2xs transition hover:z-20 hover:shadow-md ${theme.card}`}
                          style={{
                            top: `${topPx}px`,
                            height: `${heightPx}px`,
                            left: `calc(${leftPct}% + 3px)`,
                            width: `calc(${widthPct}% - 6px)`,
                          }}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <p
                              className={`font-semibold leading-tight text-[11px] ${
                                isCompact ? "truncate" : "line-clamp-2"
                              }`}
                            >
                              {item.session.subject}
                            </p>
                            <span
                              className={`shrink-0 rounded px-1 py-0.2 text-[9px] font-bold ${theme.badge}`}
                            >
                              {item.session.weight}x
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[10px] tabular-nums opacity-80">
                            {item.session.start_time.slice(0, 5)}–{item.session.end_time.slice(0, 5)}
                            {!isCompact && item.session.session_type === "practical" ? " · Lab" : ""}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Chronological List View */
        <div className="divide-y divide-ink/8 rounded-xl border border-ink/10 bg-white px-3.5 dark:divide-white/8 dark:border-white/10 dark:bg-dark-surface">
          {missedSessions.map((ms, idx) => {
            const theme = getSessionTheme(ms.session_type);
            return (
              <div
                key={`${ms.session_id}-${ms.date}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div>
                  <strong className="text-ink dark:text-dark-ink">{ms.subject}</strong>
                  <span className="ml-1 text-[11px] capitalize text-ink/75 dark:text-dark-muted">
                    ({ms.session_type})
                  </span>
                  <p className="mt-0.5 text-[11px] text-ink/70 dark:text-dark-muted">
                    {formatIndianDateWithWeekday(ms.date)} · {ms.start_time.slice(0, 5)}–{ms.end_time.slice(0, 5)}
                    {ms.subject_code ? ` · ${ms.subject_code}` : ""}
                  </p>
                </div>
                <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${theme.badge}`}>
                  penalty weight: {ms.weight}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
