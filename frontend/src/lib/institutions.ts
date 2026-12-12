export type InstitutionId = "mit_manipal";
export type CalendarStatus = "verified" | "pending_verification";

export interface AirportSuggestion {
  code: string;
  name: string;
  city: string;
  distance?: string;
}

export interface Institution {
  id: InstitutionId;
  code: string;
  name: string;
  shortName: string;
  campus: string;
  state: string;
  calendarStatus: CalendarStatus;
  calendarMessage: string;
  defaultAcademicYear: string;
  isSupported: boolean;
  nearbyAirports: AirportSuggestion[];
}

export const COMMON_DESTINATION_AIRPORTS: AirportSuggestion[] = [
  { code: "DEL", name: "Indira Gandhi International Airport", city: "New Delhi" },
  { code: "BOM", name: "Chhatrapati Shivaji Maharaj International Airport", city: "Mumbai" },
  { code: "BLR", name: "Kempegowda International Airport", city: "Bengaluru" },
  { code: "HYD", name: "Rajiv Gandhi International Airport", city: "Hyderabad" },
  { code: "CCU", name: "Netaji Subhash Chandra Bose International Airport", city: "Kolkata" },
  { code: "MAA", name: "Chennai International Airport", city: "Chennai" },
  { code: "COK", name: "Cochin International Airport", city: "Kochi" },
  { code: "PNQ", name: "Pune International Airport", city: "Pune" },
  { code: "AMD", name: "Sardar Vallabhbhai Patel International Airport", city: "Ahmedabad" },
  { code: "JAI", name: "Jaipur International Airport", city: "Jaipur" },
  { code: "LKO", name: "Chaudhary Charan Singh International Airport", city: "Lucknow" },
  { code: "PAT", name: "Jayprakash Narayan International Airport", city: "Patna" },
  { code: "GAU", name: "Lokpriya Gopinath Bordoloi International Airport", city: "Guwahati" },
  { code: "IXC", name: "Shaheed Bhagat Singh International Airport", city: "Chandigarh" },
  { code: "BBI", name: "Biju Patnaik International Airport", city: "Bhubaneswar" },
  { code: "TRV", name: "Trivandrum International Airport", city: "Thiruvananthapuram" },
];

export const INSTITUTIONS: Institution[] = [
  {
    id: "mit_manipal",
    code: "mit_manipal",
    name: "Manipal Institute of Technology",
    shortName: "MIT Manipal",
    campus: "Manipal",
    state: "Karnataka",
    calendarStatus: "verified",
    calendarMessage: "Verified central academic calendar (45 events).",
    defaultAcademicYear: "2026-27",
    isSupported: true,
    nearbyAirports: [
      { code: "IXE", name: "Mangaluru International Airport", city: "Mangaluru", distance: "~65 km from Manipal" },
      { code: "BLR", name: "Kempegowda International Airport", city: "Bengaluru", distance: "~390 km / Rail connection" },
      { code: "GOI", name: "Dabolim Airport", city: "Goa", distance: "~280 km from Manipal" },
    ],
  },
];

export const DEFAULT_INSTITUTION_ID: InstitutionId = "mit_manipal";

export function getInstitution(_id?: string | null): Institution {
  return INSTITUTIONS[0];
}

export function isCalendarVerified(_id?: string | null): boolean {
  return true;
}
