import type { AvailabilityProvider, Venue, VenueResult } from "./domain";
import { CintoiaProvider } from "./providers/cintoia";
import { PlayFiProvider } from "./providers/playfi";
import { EsportProvider } from "./providers/esport";
import { ProviderError } from "./providers/errors";
import { CapacityError, providerCache } from "./cache";
import { addDays, helsinkiDate, helsinkiTime, isDate, minutes, SEARCH_DAYS } from "./time";
import { venues } from "./venues";
import { recordHealth } from "./health";
const adapters: Partial<Record<string, AvailabilityProvider>> = { cintoia: new CintoiaProvider(), playfi: new PlayFiProvider(), esport: new EsportProvider() };
export async function queryVenue(venue: Venue, date: string): Promise<VenueResult> {
  const started = Date.now();
  const { value, hit } = await providerCache.get(`result:${helsinkiDate()}:${venue.id}:${date}`, 30000, async (): Promise<VenueResult> => {
    try {
      const adapter = adapters[venue.provider];
      if (!adapter) throw new ProviderError("configuration_error", "This booking service is not connected yet");
      return await adapter.getAvailability(venue, date);
    } catch (error) {
      const failure = error instanceof ProviderError ? error : error instanceof CapacityError ? new ProviderError("rate_limited", "Availability is busy; try again shortly") : new ProviderError("parser_error", "Availability could not be read");
      return { provider: venue.provider, venueId: venue.id, status: "error", slots: [], fetchedAt: null, ...(failure.bookingWindow ? { bookingWindow: failure.bookingWindow } : {}), error: { code: failure.code, message: failure.message } };
    }
  });
  const event = { provider: venue.provider, venue: venue.id, status: value.status, code: value.error?.code, slots: value.slots.length, ms: Date.now() - started, cache: hit ? "hit" : "miss" };
  recordHealth(event);
  console.info(JSON.stringify({ event: "availability", ...event }));
  return { ...value, cache: hit ? "hit" : "miss" };
}
export function parseSearch(params: URLSearchParams) {
  const today = helsinkiDate();
  const date = params.get("date") || today;
  if (!isDate(date) || date < today || date > addDays(today, SEARCH_DAYS)) throw new Error(`Choose a date from today through the next ${SEARCH_DAYS} days`);
  const startTime = params.get("startTime") || "00:00";
  const endTime = params.get("endTime") || "24:00";
  if (minutes(startTime) >= minutes(endTime)) throw new Error("End time must be after start time");
  const ids = params.get("venueIds")?.split(",").filter(Boolean);
  const providers = params.get("providerIds")?.split(",").filter(Boolean);
  if (ids?.some(id => !venues.some(v => v.id === id)) || providers?.some(p => !["cintoia", "playfi", "esport"].includes(p))) throw new Error("Unknown venue or provider");
  const selected = venues.filter(v => (!ids || ids.includes(v.id)) && (!providers || providers.includes(v.provider)));
  return { date, startTime, endTime, selected };
}
export async function availability(params: URLSearchParams) {
  const { date, startTime, endTime, selected } = parseSearch(params);
  const results = await Promise.all(selected.map(v => queryVenue(v, date)));
  const now = Date.now();
  const slots = results.flatMap(r => r.slots).filter(s => Date.parse(s.start) > now && minutes(helsinkiTime(s.start)) >= minutes(startTime) &&
    (helsinkiDate(new Date(s.end)) > date ? 1440 : minutes(helsinkiTime(s.end))) <= minutes(endTime));
  return { date, startTime, endTime, timeZone: "Europe/Helsinki", slots, providers: results.map(({ slots: all, ...status }) => ({ ...status, totalSlots: all.length })), partial: results.some(r => r.status !== "ok"), updatedAt: new Date().toISOString() };
}
