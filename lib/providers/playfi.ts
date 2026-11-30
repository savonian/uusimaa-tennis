import { load } from "cheerio";
import type { AvailabilityProvider, BookingWindow, CourtSlot, Venue, VenueResult } from "../domain";
import { CapacityError, concurrencyLimit } from "../cache";
import { helsinkiInstant } from "../time";
import { assertBookingDate, ProviderError, record } from "./errors";
import { fetchText } from "./http";
import { bookingWindow, finnishDate } from "./calendar";
const run = concurrencyLimit(2);
const calendars: Record<string, { tenant: string; sports: string[]; courts: RegExp[] }> = {
  smash: { tenant: "smashcenter", sports: ["1"], courts: [/^(?:K|UK)\d+$/] },
  olari: { tenant: "smashcenter", sports: ["7"], courts: [/^(?:Te|UTe)\d+$/] },
  laajasalo: { tenant: "laajasalo", sports: ["1", "2"], courts: [/^T[1-6]$/, /^(?:Massa T[7-9]|Kova T10)$/] },
};
function calendar(venueId: string, sport?: string) {
  const config = calendars[venueId];
  const group = sport ?? config?.sports[0];
  if (!config || !group || !config.sports.includes(group)) throw new ProviderError("configuration_error", "Missing play.fi calendar");
  return { ...config, sport: group, courts: config.courts[config.sports.indexOf(group)] };
}
export function playFiCalendarUrl(venueId: string, date: string, sport?: string): string {
  const config = calendar(venueId, sport);
  const params = new URLSearchParams({ "BookingCalForm[p_laji]": config.sport, "BookingCalForm[p_location]": "1", "BookingCalForm[p_pvm]": date, "BookingCalForm[p_calmode]": "2" });
  return `https://play.fi/${config.tenant}/booking/booking-calendar?${params}`;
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
export function parsePlayFi(html: string, venue: Venue, date: string, fetchedAt: string, sport?: string): CourtSlot[] {
  const config = calendar(venue.id, sport);
  const $ = load(html);
  if (!$("#form-booking").length || !$(".booking-table table").length) throw new ProviderError("response_changed", "Missing play.fi calendar");
  assertBookingDate(date, parsePlayFiWindow(html));
  if ($("#bookingcalform-p_pvm").val() !== date) throw new ProviderError("response_changed", "Booking calendar did not return the requested date");
  if ($("#bookingcalform-p_laji").val() !== config.sport) throw new ProviderError("response_changed", "Wrong play.fi venue calendar");
  const slots: CourtSlot[] = [];
  const seen = new Set<string>();
  // A short cell at closing time can be displayed without a bookable offer.
  $(".booking-table td.s-avail, .booking-table td.s-avail-short:has(a)").each((_, element) => {
    const anchor = $(element).find("a");
    const href = anchor.attr("href");
    if (!href) throw new ProviderError("response_changed", "Available cell has no booking link");
    const url = new URL(href, "https://play.fi");
    if (url.origin !== "https://play.fi" || url.pathname !== `/${config.tenant}/booking/create-booking` || url.username || url.password) throw new ProviderError("response_changed", "Invalid play.fi booking link");
    const courtName = anchor.contents().first().text().trim();
    if (/tykki/i.test(courtName)) return;
    if (!config.courts.test(courtName)) throw new ProviderError("response_changed", "Unknown play.fi court type");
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
    const priceLabel = anchor.next("span").text().trim();
    const quote = /^(\d+(?:[,.]\d{1,2})?)\s*€(?:\s*\((\d+)\s*min\))?$/.exec(priceLabel);
    const price = quote && (!quote[2] || Number(quote[2]) === durationMinutes)
      ? Number(quote[1].replace(",", ".")) : undefined;
    slots.push({ id, provider: "playfi", venueId: venue.id, venueName: venue.name, courtId, courtName, start, end, durationMinutes, ...(price !== undefined ? { price, currency: "EUR" as const } : {}), indoor: venue.id === "laajasalo" ? config.sport === "1" : !courtName.startsWith("U"), bookingUrl: url.href, bookingLinkKind: "slot", fetchedAt });
  });
  if (!slots.length && !$(".booking-table td.s-booked, .booking-table td.s-not-avail").length) {
    const noOpeningHours = $(".booking-table p").toArray().some(p => $(p).text().trim() === "Ei aukioloaikaa valitulle päivälle.");
    if (!noOpeningHours) throw new ProviderError("response_changed", "Unrecognized empty calendar");
  }
  return slots;
}
export class PlayFiProvider implements AvailabilityProvider {
  readonly id = "playfi" as const;
  async getAvailability(venue: Venue, date: string): Promise<VenueResult> {
    const config = calendar(venue.id);
    const responses = await Promise.allSettled(config.sports.map(sport => run(async () => {
      const html = await fetchText(playFiCalendarUrl(venue.id, date, sport));
      const fetchedAt = new Date().toISOString();
      return { fetchedAt, bookingWindow: parsePlayFiWindow(html), slots: parsePlayFi(html, venue, date, fetchedAt, sport) };
    })));
    const successes = responses.filter(r => r.status === "fulfilled");
    const failures = responses.filter(r => r.status === "rejected");
    if (!successes.length) throw failures[0].reason;
    const error = failures[0]?.reason;
    const windows = successes.map(r => r.value.bookingWindow);
    return { venueId: venue.id, provider: this.id, status: failures.length ? "partial" : "ok", fetchedAt: successes[0].value.fetchedAt,
      bookingWindow: { firstDate: windows.map(w => w.firstDate).sort().at(-1)!, lastDate: windows.map(w => w.lastDate).sort()[0] },
      slots: successes.flatMap(r => r.value.slots),
      ...(error ? { error: { code: error instanceof ProviderError ? error.code : error instanceof CapacityError ? "rate_limited" as const : "parser_error" as const, message: "Some play.fi court groups could not be checked" } } : {}) };
  }
}
