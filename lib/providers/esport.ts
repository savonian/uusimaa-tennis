import { load } from "cheerio";
import type { AvailabilityProvider, BookingWindow, CourtSlot, Venue, VenueResult } from "../domain";
import { CapacityError, concurrencyLimit } from "../cache";
import { helsinkiInstant } from "../time";
import { assertBookingDate, ProviderError } from "./errors";
import { fetchText } from "./http";
import { bookingWindow, finnishDate } from "./calendar";
const run = concurrencyLimit(2);
export const esportGroups = ["3", "4"] as const;
export function esportCalendarUrl(date: string, group: string): string {
  if (!esportGroups.includes(group as "3" | "4")) throw new ProviderError("configuration_error", "Unknown Esport court group");
  const params = new URLSearchParams({ func: "mod_rc_v2", pageId: group, cdate: date.split("-").reverse().join(".") });
  return `https://varaus.esportcenter.fi/varaus/index.php?${params}`;
}
export function parseEsportWindow(html: string): BookingWindow {
  const $ = load(html);
  const dates = $("select[name=cdate] option").toArray().map(el => finnishDate($(el).attr("value"))).sort();
  if (!dates.length) throw new ProviderError("response_changed", "Missing Esport booking dates");
  return bookingWindow(dates[0], dates[dates.length - 1]);
}
export function parseEsport(html: string, venue: Venue, date: string, group: string, fetchedAt: string): CourtSlot[] {
  const $ = load(html);
  const selectedDate = $("select[name=cdate] option[selected]").attr("value");
  if (!$("#cal_table").length || !$("form[name=filter_form]").length) throw new ProviderError("response_changed", "Missing Esport public calendar");
  const window = parseEsportWindow(html);
  assertBookingDate(date, window);
  if (!$("select[name=cdate] option").toArray().some(el => $(el).attr("value") === date.split("-").reverse().join("."))) throw new ProviderError("unsupported_range", "Date is not offered in the public calendar", window);
  if (selectedDate !== date.split("-").reverse().join(".")) throw new ProviderError("response_changed", "Esport returned a different date within its booking window");
  if ($("input[name=pageId][checked]").val() !== group) throw new ProviderError("response_changed", "Wrong Esport court group");
  const table = $("#cal_table table.calendar_table");
  if (table.length !== 1) throw new ProviderError("response_changed", "Unrecognized Esport table structure");
  const headers = table.find("th.rescal_header").toArray().map(el => ({ id: $(el).attr("data-obj-code"), name: $(el).text().trim() }));
  if (headers.length !== (group === "3" ? 8 : 5) || headers.some(h => !h.id || !/^\d+$/.test(h.id) || !/^Tennis \d+$/.test(h.name))) throw new ProviderError("response_changed", "Esport court headers changed");
  const rows = table.find("tr").filter((_, el) => $(el).children("th.datarow").length > 0);
  if (!rows.length) throw new ProviderError("response_changed", "Missing Esport time rows");
  const slots: CourtSlot[] = [];
  rows.each((_, el) => {
    const row = $(el);
    const time = row.children("th.datarow").text().trim().match(/^(\d{2}:\d{2}) - (\d{2}:\d{2})$/);
    const cells = row.children("td");
    if (!time || cells.length !== headers.length) throw new ProviderError("response_changed", "Esport row layout changed");
    cells.each((i, cell) => {
      const c = $(cell);
      if (!c.hasClass("state_white") && !c.hasClass("state_red")) throw new ProviderError("response_changed", "Unknown Esport availability state");
      if (!c.hasClass("res_success") || !c.hasClass("state_white")) return;
      let start: string, end: string;
      try { start = helsinkiInstant(date, time[1]); end = helsinkiInstant(date, time[2]); }
      catch { throw new ProviderError("parser_error", "Invalid Esport slot time"); }
      const durationMinutes = (Date.parse(end) - Date.parse(start)) / 60000;
      if (durationMinutes <= 0 || durationMinutes > 120) throw new ProviderError("response_changed", "Invalid Esport duration");
      const courtId = headers[i].id!;
      slots.push({ id: `${venue.id}:${courtId}:${start}:${durationMinutes}`, provider: "esport", venueId: venue.id, venueName: venue.name, courtId, courtName: headers[i].name, start, end, durationMinutes, bookingUrl: esportCalendarUrl(date, group), bookingLinkKind: "calendar", fetchedAt });
    });
  });
  return slots;
}
export class EsportProvider implements AvailabilityProvider {
  readonly id = "esport" as const;
  async getAvailability(venue: Venue, date: string): Promise<VenueResult> {
    const responses = await Promise.allSettled(esportGroups.map(group => run(async () => {
      const html = await fetchText(esportCalendarUrl(date, group));
      const fetchedAt = new Date().toISOString();
      return { fetchedAt, bookingWindow: parseEsportWindow(html), slots: parseEsport(html, venue, date, group, fetchedAt) };
    })));
    const successes = responses.filter(r => r.status === "fulfilled");
    const failures = responses.filter(r => r.status === "rejected");
    if (!successes.length) throw failures[0].reason;
    const error = failures.length ? failures[0].reason : null;
    const failureCode = error instanceof ProviderError ? error.code : error instanceof CapacityError ? "rate_limited" : "parser_error";
    const windows = successes.map(r => r.value.bookingWindow);
    return { venueId: venue.id, provider: this.id, status: failures.length ? "partial" : "ok", fetchedAt: successes[0].value.fetchedAt, bookingWindow: { firstDate: windows.map(w => w.firstDate).sort().at(-1)!, lastDate: windows.map(w => w.lastDate).sort()[0] }, slots: successes.flatMap(r => r.value.slots), ...(error ? { error: { code: failureCode, message: "Some Esport court groups could not be checked" } } : {}) };
  }
}
