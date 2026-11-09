export type CabinClass = "economy" | "premiumeconomy" | "business" | "first";

export interface SkyscannerFlightSearchParams {
  origin: string; // 3-letter IATA (e.g. "IXE")
  destination: string; // 3-letter IATA (e.g. "DEL")
  outboundDate: string; // ISO format "YYYY-MM-DD"
  returnDate: string; // ISO format "YYYY-MM-DD"
  adults?: number;
  cabinClass?: CabinClass;
  market?: string;
  currency?: string;
}

export const CABIN_CLASSES: Array<{ value: CabinClass; label: string }> = [
  { value: "economy", label: "Economy" },
  { value: "premiumeconomy", label: "Premium Economy" },
  { value: "business", label: "Business" },
  { value: "first", label: "First Class" },
];

const IATA_AIRPORT_REGEX = /^[A-Z]{3}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Format an ISO YYYY-MM-DD date into Skyscanner route segment format (YYMMDD).
 * e.g. "2026-12-18" -> "261218"
 */
export function formatDateToSkyscannerRoute(isoDate: string): string {
  if (!isoDate) return "";
  const cleaned = isoDate.replace(/-/g, "").trim();
  if (cleaned.length === 8) {
    return cleaned.slice(2);
  }
  if (cleaned.length === 6) {
    return cleaned;
  }
  return isoDate;
}

/**
 * Validate flight search parameters before generating link or navigating.
 */
export function validateFlightSearchParams(params: SkyscannerFlightSearchParams): string[] {
  const errors: string[] = [];
  const cleanOrigin = params.origin?.trim().toUpperCase();
  const cleanDest = params.destination?.trim().toUpperCase();

  if (!cleanOrigin || !IATA_AIRPORT_REGEX.test(cleanOrigin)) {
    errors.push("Choose or enter a valid 3-letter origin airport code (e.g., IXE, MAA).");
  }
  if (!cleanDest || !IATA_AIRPORT_REGEX.test(cleanDest)) {
    errors.push("Choose or enter a valid 3-letter destination airport code (e.g., DEL, BOM).");
  }
  if (cleanOrigin && cleanDest && cleanOrigin === cleanDest) {
    errors.push("Origin and destination airports cannot be the same.");
  }
  if (!params.outboundDate || !ISO_DATE_REGEX.test(params.outboundDate) || isNaN(Date.parse(params.outboundDate))) {
    errors.push("Please specify a valid outbound departure date.");
  }
  if (!params.returnDate || !ISO_DATE_REGEX.test(params.returnDate) || isNaN(Date.parse(params.returnDate))) {
    errors.push("Please specify a valid return date.");
  }
  if (params.outboundDate && params.returnDate && params.returnDate < params.outboundDate) {
    errors.push("Return date must be on or after the outbound departure date.");
  }

  return errors;
}

/**
 * Construct the official Skyscanner flight discovery deep link or affiliate link.
 */
export function buildSkyscannerFlightUrl(params: SkyscannerFlightSearchParams): string {
  const originClean = (params.origin || "").trim().toUpperCase();
  const destClean = (params.destination || "").trim().toUpperCase();
  const adults = params.adults && params.adults > 0 ? params.adults : 1;
  const cabin = params.cabinClass || "economy";
  const market = params.market || "IN";
  const currency = params.currency || "INR";

  // Check if official Affiliate / Media Partner ID is configured
  const mediaPartnerId =
    typeof process !== "undefined" && process.env?.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID
      ? process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID.trim()
      : "";

  if (mediaPartnerId) {
    const q = new URLSearchParams({
      mediaPartnerId,
      origin: originClean,
      destination: destClean,
      outboundDate: params.outboundDate,
      inboundDate: params.returnDate,
      cabinclass: cabin,
      adultsv2: String(adults),
      currency,
      market,
    });
    return `https://skyscanner.net/g/referrals/v1/flights/day-view?${q.toString()}`;
  }

  // Canonical Skyscanner India search deep-link format
  const outDate = formatDateToSkyscannerRoute(params.outboundDate);
  const retDate = formatDateToSkyscannerRoute(params.returnDate);

  return `https://www.skyscanner.co.in/transport/flights/${encodeURIComponent(originClean.toLowerCase())}/${encodeURIComponent(destClean.toLowerCase())}/${encodeURIComponent(outDate)}/${encodeURIComponent(retDate)}/?adultsv2=${adults}&cabinclass=${encodeURIComponent(
    cabin
  )}&market=${encodeURIComponent(market)}&currency=${encodeURIComponent(currency)}`;
}
