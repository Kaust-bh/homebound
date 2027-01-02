export type TripPreferencesInput = {
  duration_days: number;
  earliest_departure: string;
  latest_return: string;
  excluded_dates: string[];
  block_on_exams: boolean;
  student_subgroup?: string | null;
  student_section?: string | null;
  student_lab_batch?: "1" | "2" | null;
};

export type ConstrainedTripInput = {
  required_home_start: string;
  required_home_end: string;
  trip_duration_days: number;
  excluded_dates: string[];
  block_on_exams: boolean;
  student_subgroup?: string | null;
  student_section?: string | null;
  student_lab_batch?: "1" | "2" | null;
};

export function countInclusiveDays(start: string, end: string): number {
  const first = Date.parse(`${start}T00:00:00Z`);
  const last = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) return 0;
  return Math.floor((last - first) / 86400000) + 1;
}

export function validateConstrainedTrip(
  value: ConstrainedTripInput,
  calendarBounds?: { startDate: string; endDate: string },
): string[] {
  const errors: string[] = [];
  if (
    !Number.isInteger(value.trip_duration_days) ||
    value.trip_duration_days < 1 ||
    value.trip_duration_days > 21
  ) {
    errors.push("Trip duration must be between 1 and 21 calendar days.");
  }

  const start = Date.parse(`${value.required_home_start}T00:00:00Z`);
  const end = Date.parse(`${value.required_home_end}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    errors.push("Choose valid required home start and end dates.");
  } else {
    if (end < start) {
      errors.push("Required home end date must be on or after the start date.");
    } else {
      const requiredDays = Math.floor((end - start) / 86400000) + 1;
      if (Number.isInteger(value.trip_duration_days) && value.trip_duration_days < requiredDays) {
        errors.push(
          `Trip duration (${value.trip_duration_days} ${value.trip_duration_days === 1 ? "day" : "days"}) cannot be shorter than your required home stay (${requiredDays} ${requiredDays === 1 ? "day" : "days"}).`,
        );
      }
    }

    if (
      calendarBounds &&
      (value.required_home_start < calendarBounds.startDate ||
        value.required_home_end > calendarBounds.endDate)
    ) {
      errors.push(
        `Select required home dates inside the academic calendar (${formatIndianDateRange(calendarBounds.startDate, calendarBounds.endDate)}).`,
      );
    }
  }

  if (new Set(value.excluded_dates).size !== value.excluded_dates.length) {
    errors.push("Remove duplicate excluded dates.");
  }

  return errors;
}

export function validateTripPreferences(value: TripPreferencesInput): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(value.duration_days) || value.duration_days < 2 || value.duration_days > 21) {
    errors.push("Trip duration must be between 2 and 21 days.");
  }
  const start = Date.parse(`${value.earliest_departure}T00:00:00Z`);
  const end = Date.parse(`${value.latest_return}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) errors.push("Choose valid departure and return dates.");
  else {
    if (end < start) errors.push("Latest return must be on or after earliest departure.");
    if ((end - start) / 86400000 + 1 < value.duration_days) errors.push("The date range is shorter than the selected trip duration.");
  }
  if (new Set(value.excluded_dates).size !== value.excluded_dates.length) errors.push("Remove duplicate excluded dates.");
  return errors;
}

export function enumerateDates(start: string, end: string): string[] {
  const first = Date.parse(`${start}T00:00:00Z`);
  const last = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) return [];
  return Array.from({ length: Math.floor((last - first) / 86400000) + 1 }, (_, index) =>
    new Date(first + index * 86400000).toISOString().slice(0, 10),
  );
}

/**
 * Format an ISO YYYY-MM-DD date string into Indian standard DD/MM/YY format deterministically,
 * avoiding client timezone drift.
 *
 * Example: '2026-09-14' -> '14/09/26'
 */
export function formatIndianDate(isoDate?: string | null): string {
  if (!isoDate || typeof isoDate !== "string") return "";
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  const [, year, month, day] = match;
  const shortYear = year.slice(-2);
  return `${day}/${month}/${shortYear}`;
}

/**
 * Format a date range into 'DD/MM/YY – DD/MM/YY'.
 */
export function formatIndianDateRange(startIso?: string | null, endIso?: string | null): string {
  const start = formatIndianDate(startIso);
  const end = formatIndianDate(endIso);
  if (!start && !end) return "";
  if (!end) return start;
  if (!start) return end;
  return `${start} – ${end}`;
}

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Format an ISO date into 'Day, DD/MM/YY' deterministically (e.g. 'Mon, 14/09/26').
 */
export function formatIndianDateWithWeekday(isoDate?: string | null): string {
  if (!isoDate) return "";
  const formatted = formatIndianDate(isoDate);
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return formatted;
  const [, y, m, d] = match;
  // Use UTC to compute day of week deterministically
  const dateUtc = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  const dayName = WEEKDAY_NAMES[dateUtc.getUTCDay()];
  return `${dayName}, ${formatted}`;
}

export type SemesterType = "odd" | "even";

export interface SemesterInfo {
  semester: SemesterType;
  academicYear: string;
  label: string;
  shortLabel: string;
  startDate: string;
  endDate: string;
}

export interface CentralCalendarLike {
  start_date: string;
  end_date: string;
  events?: Array<{ title?: string; start_date: string; end_date?: string; event_type?: string }>;
}

export interface DatedItemLike {
  date?: string | null;
}

/**
 * Detect or resolve MIT Manipal semester information from:
 * 1. Specific dates present in the uploaded timetable (if available).
 * 2. Official centralized academic calendar milestone events.
 * 3. Reference date / current date as default fallback.
 *
 * MIT Manipal calendar runs:
 * - Odd Semester: July to December (e.g., 2026-07-13 to 2026-12-21)
 * - Even Semester: January to June (e.g., 2027-01-04 to 2027-06-26)
 */
export function detectSemester(
  calendar?: CentralCalendarLike | null,
  referenceDateOrSessions?: string | DatedItemLike[],
  maybeReferenceDate?: string,
): { current: SemesterInfo; available: Record<SemesterType, SemesterInfo> } {
  let refDateStr = typeof referenceDateOrSessions === "string" ? referenceDateOrSessions : maybeReferenceDate;
  const sessions = Array.isArray(referenceDateOrSessions) ? referenceDateOrSessions : [];

  const ref = refDateStr || new Date().toISOString().slice(0, 10);
  const refYear = Number(ref.slice(0, 4));
  const refMonth = Number(ref.slice(5, 7));

  // Determine academic year based on reference date:
  // If July (7) or later, academic year is refYear-(refYear+1)
  // If before July (1..6), academic year is (refYear-1)-refYear
  const startAcademicYear = refMonth >= 7 ? refYear : refYear - 1;
  const nextAcademicYear = startAcademicYear + 1;
  const academicYearStr = `${startAcademicYear}-${String(nextAcademicYear).slice(-2)}`;

  // Default baseline date ranges for MIT Manipal academic calendar
  let oddStart = `${startAcademicYear}-07-13`;
  let oddEnd = `${startAcademicYear}-12-21`;
  let evenStart = `${nextAcademicYear}-01-04`;
  let evenEnd = `${nextAcademicYear}-06-26`;

  // Refine boundaries using central calendar events and dates
  if (calendar) {
    const calStart = calendar.start_date;
    const calEnd = calendar.end_date;

    if (calendar.events && calendar.events.length > 0) {
      const oddEvents = calendar.events.filter((e) => {
        const title = (e.title || "").toLowerCase();
        if (title.includes("odd semester")) return true;
        if (title.includes("even semester")) return false;
        const m = Number(e.start_date.slice(5, 7));
        return m >= 7 && m <= 12;
      });
      const evenEvents = calendar.events.filter((e) => {
        const title = (e.title || "").toLowerCase();
        if (title.includes("even semester")) return true;
        if (title.includes("odd semester")) return false;
        const m = Number(e.start_date.slice(5, 7));
        return m >= 1 && m <= 6;
      });

      if (oddEvents.length > 0) {
        const oddStarts = oddEvents.map((e) => e.start_date).sort();
        const oddEnds = oddEvents.map((e) => e.end_date || e.start_date).sort();
        if (calStart <= oddStarts[0]) oddStart = calStart;
        oddEnd = oddEnds[oddEnds.length - 1];
      }
      if (evenEvents.length > 0) {
        const evenStarts = evenEvents.map((e) => e.start_date).sort();
        const evenEnds = evenEvents.map((e) => e.end_date || e.start_date).sort();
        evenStart = evenStarts[0];
        if (calEnd >= evenEnds[evenEnds.length - 1]) evenEnd = calEnd;
      }
    } else {
      if (calStart.startsWith(`${startAcademicYear}-`)) oddStart = calStart;
      if (calEnd.startsWith(`${nextAcademicYear}-`)) evenEnd = calEnd;
    }
  }

  // Check if uploaded timetable sessions contain explicit date fields to infer semester
  let inferredFromSessions: SemesterType | null = null;
  if (sessions.length > 0) {
    let oddSessionCount = 0;
    let evenSessionCount = 0;
    for (const item of sessions) {
      if (item.date) {
        const m = Number(item.date.slice(5, 7));
        if (m >= 7 && m <= 12) oddSessionCount++;
        else if (m >= 1 && m <= 6) evenSessionCount++;
      }
    }
    if (oddSessionCount > evenSessionCount) {
      inferredFromSessions = "odd";
    } else if (evenSessionCount > oddSessionCount) {
      inferredFromSessions = "even";
    }
  }

  const oddInfo: SemesterInfo = {
    semester: "odd",
    academicYear: academicYearStr,
    label: `Odd Semester ${academicYearStr} (Jul–Dec)`,
    shortLabel: "Odd Sem (Jul–Dec)",
    startDate: oddStart,
    endDate: oddEnd,
  };

  const evenInfo: SemesterInfo = {
    semester: "even",
    academicYear: academicYearStr,
    label: `Even Semester ${academicYearStr} (Jan–Jun)`,
    shortLabel: "Even Sem (Jan–Jun)",
    startDate: evenStart,
    endDate: evenEnd,
  };

  // Determine active semester: Priority 1: Timetable dates; Priority 2: Reference date
  const activeSemester: SemesterType =
    inferredFromSessions !== null
      ? inferredFromSessions
      : refMonth >= 1 && refMonth <= 6
      ? "even"
      : "odd";

  return {
    current: activeSemester === "even" ? evenInfo : oddInfo,
    available: {
      odd: oddInfo,
      even: evenInfo,
    },
  };
}

export const DEFAULT_EVEN_SEMESTER_LATEST_RETURN = "2027-05-01";

/**
 * Returns default Earliest Departure and Latest Return dates for Trip Preferences.
 * For Even Semester 2026-27, defaults Latest Return to 1 May 2027 (prior to end-semester break)
 * while still allowing users to manually pick dates up to the full academic calendar end.
 */
export function getDefaultTripDateRange(sem: SemesterInfo): { startDate: string; endDate: string } {
  if (sem.semester === "even" && sem.academicYear === "2026-27") {
    return {
      startDate: sem.startDate,
      endDate: DEFAULT_EVEN_SEMESTER_LATEST_RETURN,
    };
  }
  return {
    startDate: sem.startDate,
    endDate: sem.endDate,
  };
}

export interface SubjectMissSummary {
  subject: string;
  subjectCode: string | null;
  total: number;
  lectures: number;
  tutorials: number;
  practicals: number;
  assessments: number;
  weightedPenalty: number;
}

/**
 * Group missed sessions within a travel window by subject and count how many
 * classes of each subject are missed, sorted by most-missed first.
 */
export function summarizeMissedBySubject(
  missedSessions: Array<{
    subject: string;
    subject_code?: string | null;
    session_type: string;
    weight: number;
  }>,
): SubjectMissSummary[] {
  if (!missedSessions || missedSessions.length === 0) return [];

  const bySubject = new Map<string, SubjectMissSummary>();

  for (const session of missedSessions) {
    const cleanName = (session.subject || "").trim() || "Untitled Subject";
    const key = cleanName.toLowerCase();
    const cleanCode = session.subject_code ? session.subject_code.trim() : null;
    const type = (session.session_type || "").trim().toLowerCase();
    const weight = Number.isFinite(session.weight) ? session.weight : 0;

    let entry = bySubject.get(key);
    if (!entry) {
      entry = {
        subject: cleanName,
        subjectCode: cleanCode || null,
        total: 0,
        lectures: 0,
        tutorials: 0,
        practicals: 0,
        assessments: 0,
        weightedPenalty: 0,
      };
      bySubject.set(key, entry);
    } else if (!entry.subjectCode && cleanCode) {
      entry.subjectCode = cleanCode;
    }

    entry.total += 1;
    entry.weightedPenalty = Math.round((entry.weightedPenalty + weight) * 10) / 10;

    if (type === "practical" || type === "lab") {
      entry.practicals += 1;
    } else if (type === "examination" || type === "quiz" || type === "assignment") {
      entry.assessments += 1;
    } else if (type === "tutorial") {
      entry.tutorials += 1;
    } else {
      entry.lectures += 1;
    }
  }

  return Array.from(bySubject.values()).sort(
    (a, b) =>
      b.total - a.total ||
      b.weightedPenalty - a.weightedPenalty ||
      a.subject.localeCompare(b.subject),
  );
}

/**
 * Format a compact per-type breakdown for a subject's missed classes
 * (e.g. "2 lectures, 1 lab").
 */
export function formatSubjectMissBreakdown(item: SubjectMissSummary): string {
  const parts: string[] = [];
  if (item.lectures > 0) parts.push(`${item.lectures} ${item.lectures === 1 ? "lecture" : "lectures"}`);
  if (item.tutorials > 0) parts.push(`${item.tutorials} ${item.tutorials === 1 ? "tutorial" : "tutorials"}`);
  if (item.practicals > 0) parts.push(`${item.practicals} ${item.practicals === 1 ? "lab" : "labs"}`);
  if (item.assessments > 0) parts.push(`${item.assessments} ${item.assessments === 1 ? "exam" : "exams"}`);
  return parts.join(", ");
}
