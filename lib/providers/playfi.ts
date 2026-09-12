import { load } from "cheerio";
import type { AvailabilityProvider, BookingWindow, CourtSlot, Venue, VenueResult } from "../domain";
import { concurrencyLimit } from "../cache";
import { helsinkiInstant } from "../time";
import { assertBookingDate, ProviderError, record } from "./errors";
import { fetchText } from "./http";
import { bookingWindow, finnishDate } from "./calendar";
const run = concurrencyLimit(2);
const sports: Record<string, string> = { smash: "1", olari: "7" };
export function playFiCalendarUrl(venueId: string, date: string): string {
  if (!sports[venueId]) throw new ProviderError("configuration_error", "Missing play.fi calendar");
  const params = new URLSearchParams({ "BookingCalForm[p_laji]": sports[venueId], "BookingCalForm[p_location]": "1", "BookingCalForm[p_pvm]": date, "BookingCalForm[p_calmode]": "2" });
  return `https://play.fi/smashcenter/booking/booking-calendar?${params}`;
}
export function parsePlayFiWindow(html: string): BookingWindow {
  const $ = load(html);
  const matches = $("script").toArray().flatMap(el => [...$(el).text().matchAll(/window\.kvDatepicker_\w+\s*=\s*(\{[^;]+\});/g)]);
  if (matches.length !== 1) throw new ProviderError("response_changed", "Missing public date-picker limits");
  let config: Record<string, unknown>;
  try { config = record(JSON.parse(matches[0][1]), "date-picker"); }
  catch { throw new ProviderError("response_changed", "Invalid public date-picker limits"); }
  return bookingWindow(finnishDate(config.startDate), finnishDate(config.endDate));
}
export function parsePlayFi(html: string, venue: Venue, date: string, fetchedAt: string): CourtSlot[] {
  const $ = load(html);
  if (!$("#form-booking").length || !$(".booking-table table").length) throw new ProviderError("response_changed", "Missing play.fi calendar");
  assertBookingDate(date, parsePlayFiWindow(html));
  if ($("#bookingcalform-p_pvm").val() !== date) throw new ProviderError("response_changed", "Booking calendar did not return the requested date");
  if ($("#bookingcalform-p_laji").val() !== sports[venue.id]) throw new ProviderError("response_changed", "Wrong play.fi venue calendar");
  const slots: CourtSlot[] = [];
  const seen = new Set<string>();
  $(".booking-table td.s-avail").each((_, element) => {
    const anchor = $(element).find("a");
    const href = anchor.attr("href");
    if (!href) throw new ProviderError("response_changed", "Available cell has no booking link");
    const url = new URL(href, "https://play.fi");
    if (url.origin !== "https://play.fi" || url.pathname !== "/smashcenter/booking/create-booking" || url.username || url.password) throw new ProviderError("response_changed", "Invalid play.fi booking link");
    const courtName = anchor.contents().first().text().trim();
    if (/tykki/i.test(courtName)) return;
    if (!(venue.id === "smash" ? /^(?:K|UK)\d+$/ : /^(?:Te|UTe)\d+$/).test(courtName)) throw new ProviderError("response_changed", "Unknown play.fi court type");
    const stamp = url.searchParams.get("alkuaika");
    const courtId = url.searchParams.get("resid");
    const durationMinutes = Number(url.searchParams.get("kesto"));
    if (!stamp || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:00$/.test(stamp) || stamp.slice(0, 10) !== date || !courtId || !/^\d+$/.test(courtId) || !Number.isInteger(durationMinutes) || durationMinutes <= 0 || durationMinutes > 240) throw new ProviderError("response_changed", "Malformed play.fi slot link");
    let start: string;
    try { start = helsinkiInstant(date, stamp.slice(11, 16)); }
    catch { throw new ProviderError("parser_error", "Invalid local booking time"); }
    const end = new Date(Date.parse(start) + durationMinutes * 60000).toISOString();
    const id = `${venue.id}:${courtId}:${start}:${durationMinutes}`;
    if (seen.has(id)) return;
    seen.add(id);
    slots.push({ id, provider: "playfi", venueId: venue.id, venueName: venue.name, courtId, courtName, start, end, durationMinutes, indoor: !courtName.startsWith("U"), bookingUrl: url.href, bookingLinkKind: "slot", fetchedAt });
  });
  // An empty result requires a recognizable table with explicit booked/closed cells.
  if (!slots.length && !$(".booking-table td.s-booked, .booking-table td.s-not-avail").length) throw new ProviderError("response_changed", "Unrecognized empty calendar");
  return slots;
}
export class PlayFiProvider implements AvailabilityProvider {
  readonly id = "playfi" as const;
  async getAvailability(venue: Venue, date: string): Promise<VenueResult> {
    return run(async () => {
      const html = await fetchText(playFiCalendarUrl(venue.id, date));
      const fetchedAt = new Date().toISOString();
      return { venueId: venue.id, provider: this.id, status: "ok", fetchedAt, bookingWindow: parsePlayFiWindow(html), slots: parsePlayFi(html, venue, date, fetchedAt) };
    });
  }
}
