export type TripPreferencesInput = {
  duration_days: number;
  earliest_departure: string;
  latest_return: string;
  excluded_dates: string[];
  block_on_exams: boolean;
};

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
