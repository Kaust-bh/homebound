"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Info,
  LoaderCircle,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  RotateCcw,
} from "lucide-react";
import {
  AnonymousRecommendation,
  evaluateDatesAnonymous,
} from "@/lib/anonymous";
import { SessionDraft } from "@/lib/extraction";
import {
  AirportSuggestion,
  COMMON_DESTINATION_AIRPORTS,
  getInstitution,
} from "@/lib/institutions";
import {
  formatIndianDate,
  formatIndianDateRange,
  formatSubjectMissBreakdown,
  summarizeMissedBySubject,
  TripPreferencesInput,
} from "@/lib/planning";
import {
  buildSkyscannerFlightUrl,
  CABIN_CLASSES,
  CabinClass,
  validateFlightSearchParams,
} from "@/lib/skyscanner";
import { getPreferences, saveFlightPreferences } from "@/lib/db";

interface FlightDiscoveryProps {
  recommendation: AnonymousRecommendation;
  recommendations?: AnonymousRecommendation[];
  onSelectRecommendation?: (rank: number) => void;
  sessions: SessionDraft[];
  institutionId?: string;
  semesterId?: string;
  preferences?: Partial<TripPreferencesInput>;
  isCalendarVerified?: boolean;
}

export function FlightDiscovery({
  recommendation,
  recommendations = [],
  onSelectRecommendation,
  sessions,
  institutionId = "mit_manipal",
  semesterId,
  preferences,
  isCalendarVerified = true,
}: FlightDiscoveryProps) {
  const institution = useMemo(() => getInstitution(institutionId), [institutionId]);

  // Selected airport state
  const defaultOrigin = institution.nearbyAirports[0]?.code || "IXE";
  const defaultDestination = "DEL";

  const [origin, setOrigin] = useState(defaultOrigin);
  const [destination, setDestination] = useState(defaultDestination);
  const [cabinClass, setCabinClass] = useState<CabinClass>("economy");

  // Flight dates state
  const [outboundDate, setOutboundDate] = useState(recommendation.departure_date);
  const [returnDate, setReturnDate] = useState(recommendation.return_date);

  // Recalculated academic impact state
  const [recalculating, setRecalculating] = useState(false);
  const [editedImpact, setEditedImpact] = useState<AnonymousRecommendation | null>(null);
  const [recalcError, setRecalcError] = useState("");
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  // Disclaimer modal or expanded details
  const [showExternalWarning, setShowExternalWarning] = useState(false);

  // Sync outbound & return dates strictly with the selected top travel window
  useEffect(() => {
    setOutboundDate(recommendation.departure_date);
    setReturnDate(recommendation.return_date);
    setEditedImpact(null);
    setRecalcError("");
    setValidationErrors([]);
  }, [recommendation.rank, recommendation.departure_date, recommendation.return_date]);

  // Restore saved airport preferences from IndexedDB
  useEffect(() => {
    if (!semesterId) return;
    async function loadSavedFlightPrefs() {
      try {
        const saved = await getPreferences(semesterId!);
        if (saved) {
          if (saved.origin_airport) setOrigin(saved.origin_airport.toUpperCase());
          if (saved.destination_airport) setDestination(saved.destination_airport.toUpperCase());
          if (saved.cabin_class) setCabinClass(saved.cabin_class as CabinClass);
        }
      } catch {
        // Fallback to defaults
      }
    }
    loadSavedFlightPrefs();
  }, [semesterId]);

  const datesModified =
    outboundDate !== recommendation.departure_date || returnDate !== recommendation.return_date;

  // Real-time impact recalculation when dates are modified
  useEffect(() => {
    if (!datesModified) {
      setEditedImpact(null);
      setRecalcError("");
      return;
    }

    if (!isCalendarVerified) {
      setEditedImpact(null);
      return;
    }

    if (!outboundDate || !returnDate || returnDate < outboundDate) {
      return;
    }

    let isCurrent = true;
    setRecalculating(true);
    setRecalcError("");

    const timer = setTimeout(async () => {
      try {
        const impact = await evaluateDatesAnonymous(
          sessions,
          outboundDate,
          returnDate,
          preferences,
          institutionId
        );
        if (isCurrent) {
          setEditedImpact(impact);
        }
      } catch (cause) {
        if (isCurrent) {
          setRecalcError(
            cause instanceof Error ? cause.message : "Unable to recalculate academic impact for these dates."
          );
        }
      } finally {
        if (isCurrent) {
          setRecalculating(false);
        }
      }
    }, 350);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [datesModified, outboundDate, returnDate, sessions, preferences, institutionId, isCalendarVerified]);

  // Reset to recommended dates
  function handleResetDates() {
    setOutboundDate(recommendation.departure_date);
    setReturnDate(recommendation.return_date);
    setEditedImpact(null);
    setRecalcError("");
    setValidationErrors([]);
  }

  // Compute validated Skyscanner URL reactively so the CTA is a native <a> link
  // (avoids mobile Safari/Chrome popup blockers triggered by window.open after async await).
  const currentSearchParams = useMemo(
    () => ({
      origin,
      destination,
      outboundDate,
      returnDate,
      cabinClass,
      market: "IN",
      currency: "INR",
    }),
    [origin, destination, outboundDate, returnDate, cabinClass],
  );

  const liveValidationErrors = useMemo(
    () => validateFlightSearchParams(currentSearchParams),
    [currentSearchParams],
  );

  const skyscannerUrl = useMemo(
    () => (liveValidationErrors.length === 0 ? buildSkyscannerFlightUrl(currentSearchParams) : null),
    [liveValidationErrors, currentSearchParams],
  );

  // Persist selected airports and dates non-blockingly when user clicks the link
  function handleSkyscannerLinkClick() {
    setValidationErrors([]);
    setShowExternalWarning(false);

    if (semesterId) {
      void saveFlightPreferences(semesterId, institutionId, {
        originAirport: origin,
        destinationAirport: destination,
        cabinClass,
        lastSelectedDeparture: outboundDate,
        lastSelectedReturn: returnDate,
      }).catch(() => {
        // Non-blocking persistence error
      });
    }
  }

  function handleInvalidSearchClick() {
    setValidationErrors(liveValidationErrors);
  }

  // Calculate comparative deltas if edited
  const currentImpact = editedImpact || recommendation;
  const modifiedSubjectCounts = useMemo(
    () => summarizeMissedBySubject(currentImpact.missed_sessions || []),
    [currentImpact.missed_sessions],
  );
  const deltaPenalty = editedImpact
    ? Math.round((editedImpact.weighted_penalty - recommendation.weighted_penalty) * 10) / 10
    : 0;
  const deltaLectures = editedImpact
    ? editedImpact.missed_lectures - recommendation.missed_lectures
    : 0;
  const deltaPracticals = editedImpact
    ? editedImpact.missed_practicals - recommendation.missed_practicals
    : 0;
  const deltaTutorials = editedImpact
    ? editedImpact.missed_tutorials - recommendation.missed_tutorials
    : 0;
  const deltaAssessments = editedImpact
    ? editedImpact.missed_assessments - recommendation.missed_assessments
    : 0;

  const hasNewExamConflicts =
    editedImpact && editedImpact.hard_constraint_conflicts.length > 0 && recommendation.hard_constraint_conflicts.length === 0;

  return (
    <section
      aria-label="Flight Discovery"
      className="flex h-full flex-col rounded-2xl border border-forest/20 bg-white p-5 shadow-2xs dark:border-lime/20 dark:bg-dark-surface sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-ink/8 pb-5 dark:border-white/10">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-forest text-lime shadow-xs">
            <Plane size={20} strokeWidth={2.2} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold tracking-tight text-ink dark:text-dark-ink">
                Discover Flights
              </h2>
              <span className="rounded-full bg-forest/10 px-2 py-0.5 text-[10px] font-bold text-forest dark:bg-lime/20 dark:text-lime">
                Powered by Skyscanner
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink/70 dark:text-dark-muted">
              Pre-filled with your optimal academic travel dates. Edit dates or airports anytime.
            </p>
          </div>
        </div>

        {datesModified && (
          <button
            type="button"
            onClick={handleResetDates}
            className="inline-flex items-center gap-1.5 rounded-full border border-forest/20 bg-white px-3 py-1.5 text-xs font-semibold text-forest shadow-2xs transition hover:bg-forest/5 dark:border-lime/30 dark:bg-dark-surface dark:text-lime"
          >
            <RotateCcw size={13} /> Reset to Recommended Window
          </button>
        )}
      </div>

      {/* Recommended vs Modified Dates Banner */}
      <div className="mt-6 rounded-2xl border border-ink/8 bg-white p-4 shadow-2xs dark:border-white/10 dark:bg-dark-surface">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink/60 dark:text-dark-muted">
              Optimal Academic Travel Window
            </p>
            <p className="mt-0.5 text-sm font-semibold text-ink dark:text-dark-ink">
              {formatIndianDateRange(recommendation.departure_date, recommendation.return_date)}
              <span className="ml-2 text-xs font-normal text-ink/65 dark:text-dark-muted">
                ({recommendation.duration_days} nights · Lowest academic impact)
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs text-ink/75 dark:text-dark-muted">
            <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400" />
            <span>{recommendation.explanation}</span>
          </div>
        </div>
      </div>

      {/* Airport & Cabin Selection */}
      <div className="mt-6 grid gap-6 sm:grid-cols-2">
        {/* Origin Airport */}
        <div>
          <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
            <PlaneTakeoff size={14} className="text-forest dark:text-lime" /> Departure Airport (Origin)
          </label>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              value={origin}
              maxLength={3}
              onChange={(e) => setOrigin(e.target.value.toUpperCase())}
              placeholder="e.g. IXE"
              aria-label="Departure airport code"
              className="w-24 rounded-xl border border-ink/15 bg-white px-3.5 py-2 font-mono text-sm font-bold uppercase text-ink shadow-2xs focus:border-forest focus:outline-none dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {institution.nearbyAirports.map((airport) => (
                <button
                  key={airport.code}
                  type="button"
                  onClick={() => setOrigin(airport.code)}
                  title={`${airport.name} (${airport.distance || airport.city})`}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    origin === airport.code
                      ? "bg-forest text-lime shadow-2xs"
                      : "border border-ink/10 bg-paper/60 text-ink/80 hover:border-forest/40 dark:border-white/10 dark:bg-dark-subtle dark:text-dark-muted"
                  }`}
                >
                  {airport.code} · {airport.city}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-1 text-[11px] text-ink/60 dark:text-dark-muted">
            Nearby airports for {institution.shortName} ({institution.campus}).
          </p>
        </div>

        {/* Destination Airport */}
        <div>
          <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
            <PlaneLanding size={14} className="text-forest dark:text-lime" /> Destination Airport
          </label>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              value={destination}
              maxLength={3}
              onChange={(e) => setDestination(e.target.value.toUpperCase())}
              placeholder="e.g. DEL"
              aria-label="Destination airport code"
              className="w-24 rounded-xl border border-ink/15 bg-white px-3.5 py-2 font-mono text-sm font-bold uppercase text-ink shadow-2xs focus:border-forest focus:outline-none dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
            />
            <select
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              aria-label="Common destination airports"
              className="flex-1 rounded-xl border border-ink/15 bg-white px-3 py-2 text-xs font-medium text-ink shadow-2xs focus:border-forest focus:outline-none dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
            >
              {COMMON_DESTINATION_AIRPORTS.map((airport) => (
                <option key={airport.code} value={airport.code}>
                  {airport.code} - {airport.city} ({airport.name})
                </option>
              ))}
            </select>
          </div>
          <p className="mt-1 text-[11px] text-ink/60 dark:text-dark-muted">
            Select your home city or enter any 3-letter IATA airport code.
          </p>
        </div>
      </div>

      {/* Top Travel Windows Quick Selector */}
      {recommendations.length > 0 && (
        <div className="mt-5 rounded-2xl border border-ink/8 bg-paper/70 p-3.5 dark:border-white/8 dark:bg-dark-subtle/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink/75 dark:text-dark-muted">
              Top Travel Windows
            </span>
            <span className="text-[11px] text-ink/65 dark:text-dark-muted">
              Dates synced to Option {recommendation.rank} ({formatIndianDateRange(recommendation.departure_date, recommendation.return_date)})
            </span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {recommendations.map((rec) => {
              const isActive = rec.rank === recommendation.rank && !datesModified;
              return (
                <button
                  key={rec.rank}
                  type="button"
                  onClick={() => {
                    onSelectRecommendation?.(rec.rank);
                    setOutboundDate(rec.departure_date);
                    setReturnDate(rec.return_date);
                    setEditedImpact(null);
                    setRecalcError("");
                    setValidationErrors([]);
                  }}
                  className={`rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    isActive
                      ? "bg-forest text-lime shadow-2xs"
                      : "border border-ink/10 bg-white text-ink/80 hover:border-forest hover:text-forest dark:border-white/10 dark:bg-dark-surface dark:text-dark-muted dark:hover:border-lime dark:hover:text-lime"
                  }`}
                >
                  Option {rec.rank}: {formatIndianDate(rec.departure_date).slice(0, 5)} → {formatIndianDate(rec.return_date).slice(0, 5)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Flight Dates & Cabin Class */}
      <div className="mt-6 grid gap-6 sm:grid-cols-3">
        {/* Outbound Date */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
            Outbound Flight
          </label>
          <input
            type="date"
            value={outboundDate}
            onChange={(e) => setOutboundDate(e.target.value)}
            className="mt-2 w-full rounded-xl border border-ink/15 bg-white px-3.5 py-2.5 text-xs font-semibold text-ink shadow-2xs focus:border-forest focus:outline-none dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
          />
          {outboundDate !== recommendation.departure_date && (
            <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
              Edited from optimal ({formatIndianDate(recommendation.departure_date)})
            </p>
          )}
        </div>

        {/* Return Date */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
            Return Flight
          </label>
          <input
            type="date"
            value={returnDate}
            min={outboundDate}
            onChange={(e) => setReturnDate(e.target.value)}
            className="mt-2 w-full rounded-xl border border-ink/15 bg-white px-3.5 py-2.5 text-xs font-semibold text-ink shadow-2xs focus:border-forest focus:outline-none dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
          />
          {returnDate !== recommendation.return_date && (
            <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
              Edited from optimal ({formatIndianDate(recommendation.return_date)})
            </p>
          )}
        </div>

        {/* Cabin Class */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-ink/80 dark:text-dark-muted">
            Cabin Class
          </label>
          <select
            value={cabinClass}
            onChange={(e) => setCabinClass(e.target.value as CabinClass)}
            className="mt-2 w-full rounded-xl border border-ink/15 bg-white px-3.5 py-2.5 text-xs font-semibold text-ink shadow-2xs focus:border-forest focus:outline-none dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink"
          >
            {CABIN_CLASSES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Comparative Academic Impact Section (When dates are modified) */}
      {datesModified && (
        <div className="mt-6 rounded-2xl border border-amber-300/40 bg-amber-500/10 p-5 dark:border-amber-500/30 dark:bg-amber-500/15">
          <div className="flex items-start gap-3">
            {recalculating ? (
              <LoaderCircle size={20} className="mt-0.5 shrink-0 animate-spin text-amber-700 dark:text-amber-300" />
            ) : hasNewExamConflicts ? (
              <AlertCircle size={20} className="mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
            ) : (
              <AlertTriangle size={20} className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" />
            )}

            <div className="flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-amber-950 dark:text-amber-100">
                  {recalculating
                    ? "Recalculating Academic Impact..."
                    : hasNewExamConflicts
                    ? "Critical: Exam Conflict on Modified Dates!"
                    : "Modified Dates Academic Impact Comparison"}
                </h3>
                <span className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                  {formatIndianDateRange(outboundDate, returnDate)}
                </span>
              </div>

              {!isCalendarVerified ? (
                <p className="mt-1.5 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
                  Academic calendar verification pending for {institution.shortName}. You can still discover flights for these dates, but reliable academic impact calculations will be activated once official calendar dates are verified.
                </p>
              ) : recalculating ? (
                <p className="mt-1.5 text-xs text-amber-800 dark:text-amber-200">
                  Evaluating missed lectures, lab sessions, and exam dates against the {institution.shortName} calendar...
                </p>
              ) : recalcError ? (
                <p className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                  {recalcError}
                </p>
              ) : (
                <div className="mt-2 space-y-2 text-xs">
                  {/* Exam Conflicts Alert */}
                  {hasNewExamConflicts && (
                    <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 p-3 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/20 dark:text-rose-100">
                      <p className="font-bold">
                        ⚠️ These dates overlap with scheduled examination(s):
                      </p>
                      <ul className="mt-1 list-disc pl-5 font-semibold">
                        {editedImpact?.hard_constraint_conflicts.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Impact Breakdown Table */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-xl bg-white/70 p-2.5 dark:bg-dark-surface/70">
                      <p className="text-[10px] uppercase tracking-wider text-ink/60 dark:text-dark-muted">
                        Missed Lectures
                      </p>
                      <p className="text-base font-bold text-ink dark:text-dark-ink">
                        {currentImpact.missed_lectures}{" "}
                        {deltaLectures !== 0 && (
                          <span
                            className={`text-xs ${
                              deltaLectures > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700"
                            }`}
                          >
                            ({deltaLectures > 0 ? `+${deltaLectures}` : deltaLectures})
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="rounded-xl bg-white/70 p-2.5 dark:bg-dark-surface/70">
                      <p className="text-[10px] uppercase tracking-wider text-ink/60 dark:text-dark-muted">
                        Missed Practicals
                      </p>
                      <p className="text-base font-bold text-ink dark:text-dark-ink">
                        {currentImpact.missed_practicals}{" "}
                        {deltaPracticals !== 0 && (
                          <span
                            className={`text-xs ${
                              deltaPracticals > 0 ? "text-rose-700 dark:text-rose-300" : "text-emerald-700"
                            }`}
                          >
                            ({deltaPracticals > 0 ? `+${deltaPracticals}` : deltaPracticals})
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="rounded-xl bg-white/70 p-2.5 dark:bg-dark-surface/70">
                      <p className="text-[10px] uppercase tracking-wider text-ink/60 dark:text-dark-muted">
                        Missed Tutorials
                      </p>
                      <p className="text-base font-bold text-ink dark:text-dark-ink">
                        {currentImpact.missed_tutorials}{" "}
                        {deltaTutorials !== 0 && (
                          <span
                            className={`text-xs ${
                              deltaTutorials > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700"
                            }`}
                          >
                            ({deltaTutorials > 0 ? `+${deltaTutorials}` : deltaTutorials})
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="rounded-xl bg-white/70 p-2.5 dark:bg-dark-surface/70">
                      <p className="text-[10px] uppercase tracking-wider text-ink/60 dark:text-dark-muted">
                        Weighted Penalty
                      </p>
                      <p className="text-base font-bold text-ink dark:text-dark-ink">
                        {currentImpact.weighted_penalty}{" "}
                        {deltaPenalty !== 0 && (
                          <span
                            className={`text-xs ${
                              deltaPenalty > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700"
                            }`}
                          >
                            ({deltaPenalty > 0 ? `+${deltaPenalty}` : deltaPenalty})
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  {modifiedSubjectCounts.length > 0 && (
                    <div className="rounded-xl bg-white/70 p-2.5 dark:bg-dark-surface/70">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-ink/65 dark:text-dark-muted">
                        Classes Missed per Subject
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {modifiedSubjectCounts.map((item) => (
                          <span
                            key={item.subject}
                            title={`${item.subject}${item.subjectCode ? ` (${item.subjectCode})` : ""}: ${formatSubjectMissBreakdown(item)}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-ink/10 bg-white px-2 py-0.5 text-[11px] font-medium text-ink dark:border-white/10 dark:bg-dark-surface dark:text-dark-ink"
                          >
                            <span>{item.subject}</span>
                            <span className="rounded bg-forest/12 px-1.5 py-0.2 text-[10px] font-bold tabular-nums text-forest dark:bg-lime/20 dark:text-lime">
                              {item.total}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-amber-900 dark:text-amber-200">
                    {currentImpact.explanation}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Flight Search Validation Errors */}
      {validationErrors.length > 0 && (
        <div
          role="alert"
          aria-label="Flight search errors"
          className="mt-6 rounded-2xl border border-rose-300/50 bg-rose-500/10 p-4 text-xs font-medium text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/20 dark:text-rose-100"
        >
          <div className="flex items-center gap-2 font-bold text-rose-950 dark:text-rose-100">
            <AlertCircle size={16} className="text-rose-600 dark:text-rose-400" />
            <span>Please check these flight parameters:</span>
          </div>
          <ul className="mt-2 list-inside list-disc space-y-1">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Action Button & Disclosure */}
      <div className="mt-auto pt-6">
        <div className="flex flex-col items-center justify-between gap-4 border-t border-ink/8 pt-5 sm:flex-row dark:border-white/10">
          <div className="flex items-center gap-2 text-xs text-ink/65 dark:text-dark-muted">
            <Info size={15} className="shrink-0 text-forest dark:text-lime" />
            <span>
              You will be redirected to Skyscanner in a new tab. Homebound never books flights or collects payment.
            </span>
          </div>

          {skyscannerUrl ? (
            <a
              href={skyscannerUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleSkyscannerLinkClick}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84] sm:w-auto"
            >
              <span>Search Flights on Skyscanner</span>
              <ExternalLink size={16} />
            </a>
          ) : (
            <button
              type="button"
              onClick={handleInvalidSearchClick}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84] sm:w-auto"
            >
              <span>Search Flights on Skyscanner</span>
              <ExternalLink size={16} />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
