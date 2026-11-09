import { describe, expect, it } from "vitest";
import {
  buildSkyscannerFlightUrl,
  formatDateToSkyscannerRoute,
  validateFlightSearchParams,
} from "./skyscanner";
import {
  COMMON_DESTINATION_AIRPORTS,
  getInstitution,
} from "./institutions";

describe("Skyscanner Flight Discovery Integration", () => {
  describe("Date Formatting for Skyscanner", () => {
    it("formats ISO date string YYYY-MM-DD to Skyscanner 6-digit route segment YYMMDD", () => {
      expect(formatDateToSkyscannerRoute("2026-12-18")).toBe("261218");
      expect(formatDateToSkyscannerRoute("2026-07-20")).toBe("260720");
      expect(formatDateToSkyscannerRoute("2027-01-05")).toBe("270105");
    });

    it("preserves already formatted 6-digit strings", () => {
      expect(formatDateToSkyscannerRoute("261218")).toBe("261218");
    });
  });

  describe("Flight Search Parameter Validation", () => {
    it("validates valid search parameters", () => {
      const errors = validateFlightSearchParams({
        origin: "IXE",
        destination: "DEL",
        outboundDate: "2026-12-18",
        returnDate: "2026-12-23",
      });
      expect(errors).toHaveLength(0);
    });

    it("rejects invalid origin airport code", () => {
      const errors = validateFlightSearchParams({
        origin: "MANIPAL",
        destination: "DEL",
        outboundDate: "2026-12-18",
        returnDate: "2026-12-23",
      });
      expect(errors.some((e) => e.includes("origin airport"))).toBe(true);
    });

    it("rejects non-alphabetic airport codes", () => {
      const errors = validateFlightSearchParams({
        origin: "123",
        destination: "A/B",
        outboundDate: "2026-12-18",
        returnDate: "2026-12-23",
      });
      expect(errors).toHaveLength(2);
      expect(errors.some((e) => e.includes("origin airport"))).toBe(true);
      expect(errors.some((e) => e.includes("destination airport"))).toBe(true);
    });

    it("rejects malformed date strings", () => {
      const errors = validateFlightSearchParams({
        origin: "IXE",
        destination: "DEL",
        outboundDate: "not-a-date",
        returnDate: "2026-12-23",
      });
      expect(errors.some((e) => e.includes("valid outbound departure date"))).toBe(true);
    });

    it("accepts same-day flight interval", () => {
      const errors = validateFlightSearchParams({
        origin: "IXE",
        destination: "DEL",
        outboundDate: "2026-12-18",
        returnDate: "2026-12-18",
      });
      expect(errors).toHaveLength(0);
    });

    it("rejects identical origin and destination", () => {
      const errors = validateFlightSearchParams({
        origin: "BLR",
        destination: "BLR",
        outboundDate: "2026-12-18",
        returnDate: "2026-12-23",
      });
      expect(errors.some((e) => e.includes("cannot be the same"))).toBe(true);
    });

    it("rejects return date earlier than outbound date", () => {
      const errors = validateFlightSearchParams({
        origin: "IXE",
        destination: "BOM",
        outboundDate: "2026-12-23",
        returnDate: "2026-12-18",
      });
      expect(errors.some((e) => e.includes("Return date must be on or after"))).toBe(true);
    });
  });

  describe("Deep Link URL Construction", () => {
    it("constructs canonical Skyscanner India search URL with lowercase IATA codes and YYMMDD dates", () => {
      const url = buildSkyscannerFlightUrl({
        origin: "IXE",
        destination: "DEL",
        outboundDate: "2026-12-18",
        returnDate: "2026-12-23",
      });

      expect(url).toBe(
        "https://www.skyscanner.co.in/transport/flights/ixe/del/261218/261223/?adultsv2=1&cabinclass=economy&market=IN&currency=INR"
      );
    });

    it("supports custom cabin classes and adult counts", () => {
      const url = buildSkyscannerFlightUrl({
        origin: "MAA",
        destination: "BOM",
        outboundDate: "2026-10-15",
        returnDate: "2026-10-20",
        adults: 2,
        cabinClass: "premiumeconomy",
      });

      expect(url).toContain("https://www.skyscanner.co.in/transport/flights/maa/bom/261015/261020/");
      expect(url).toContain("cabinclass=premiumeconomy");
      expect(url).toContain("adultsv2=2");
    });

    it("constructs official affiliate link when mediaPartnerId environment variable is set", () => {
      const origEnv = process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID;
      process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID = "test_partner_99";
      try {
        const url = buildSkyscannerFlightUrl({
          origin: "IXE",
          destination: "DEL",
          outboundDate: "2026-12-18",
          returnDate: "2026-12-23",
          cabinClass: "economy",
          adults: 1,
        });

        expect(url).toContain("https://skyscanner.net/g/referrals/v1/flights/day-view?");
        expect(url).toContain("mediaPartnerId=test_partner_99");
        expect(url).toContain("origin=IXE");
        expect(url).toContain("destination=DEL");
        expect(url).toContain("outboundDate=2026-12-18");
        expect(url).toContain("inboundDate=2026-12-23");
      } finally {
        if (origEnv !== undefined) {
          process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID = origEnv;
        } else {
          delete process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID;
        }
      }
    });
  });

  describe("Institution Airport Suggestions", () => {
    it("provides MIT Manipal campus airport suggestions", () => {
      const mit = getInstitution("mit_manipal");
      expect(mit.nearbyAirports.map((a) => a.code)).toEqual(["IXE", "BLR", "GOI"]);
      expect(mit.nearbyAirports[0].city).toBe("Mangaluru");
    });

    it("provides VIT Vellore campus airport suggestions", () => {
      const vellore = getInstitution("vit_vellore");
      expect(vellore.nearbyAirports.map((a) => a.code)).toEqual(["MAA", "BLR", "TIR"]);
    });

    it("provides VIT Chennai campus airport suggestions", () => {
      const chennai = getInstitution("vit_chennai");
      expect(chennai.nearbyAirports.map((a) => a.code)).toEqual(["MAA", "BLR"]);
    });

    it("provides list of common student travel destination airports across India", () => {
      expect(COMMON_DESTINATION_AIRPORTS.length).toBeGreaterThanOrEqual(10);
      const codes = COMMON_DESTINATION_AIRPORTS.map((a) => a.code);
      expect(codes).toContain("DEL");
      expect(codes).toContain("BOM");
      expect(codes).toContain("CCU");
      expect(codes).toContain("HYD");
    });
  });
});
