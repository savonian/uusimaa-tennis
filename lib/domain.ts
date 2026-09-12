export type ProviderId = "cintoia" | "playfi" | "esport";
export type BookingWindow = { firstDate: string; lastDate: string };

export type CourtSlot = {
  id: string;
  provider: ProviderId;
  venueId: string;
  venueName: string;
  courtId: string;
  courtName: string;
  start: string;
  end: string;
  durationMinutes: number;
  price?: number;
  currency?: "EUR";
  surface?: string;
  indoor?: boolean;
  bookingUrl: string;
  bookingLinkKind?: "slot" | "calendar";
  fetchedAt: string;
};

export type FailureCode = "unavailable" | "network_error" | "parser_error" | "response_changed" | "unsupported_range" | "rate_limited" | "configuration_error";
export type Venue = {
  id: string;
  name: string;
  city: string;
  provider: ProviderId;
  bookingUrl: string;
};
export type VenueResult = {
  venueId: string;
  provider: ProviderId;
  status: "ok" | "error" | "partial";
  slots: CourtSlot[];
  fetchedAt: string | null;
  error?: { code: FailureCode; message: string };
  cache?: "hit" | "miss" | "stale";
  bookingWindow?: BookingWindow;
};
export interface AvailabilityProvider {
  readonly id: ProviderId;
  getAvailability(venue: Venue, date: string): Promise<VenueResult>;
}
