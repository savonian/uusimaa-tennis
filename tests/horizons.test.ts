import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "cheerio";
import { CintoiaProvider, parseCintoiaWindow, cintoiaCalendarUrl } from "../lib/providers/cintoia";
import { parsePlayFi, parsePlayFiWindow } from "../lib/providers/playfi";
import { parseEsport, parseEsportWindow } from "../lib/providers/esport";
import { assertBookingDate } from "../lib/providers/errors";
import { cintoiaAccounts, venues } from "../lib/venues";
import { addDays, helsinkiDate } from "../lib/time";
import { venueCalendarUrl } from "../lib/booking";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const json = (name: string) => JSON.parse(fixture(name));
const venue = (id: string) => venues.find(v => v.id === id)!;
const today = "2026-09-12";
const stamp = "2026-09-12T10:00:00Z";

test("Cintoia public UI limits are inclusive and distinct from the published blob index", () => {
  for (const [id, file, days] of [["tennispuisto", "tennispuisto", 30], ["rosegarden", "rosegarden", 15], ["martinmaki", "evs", 14], ["cherry", "evs", 14]] as const) {
    const window = parseCintoiaWindow(json(`${file}-config.json`), cintoiaAccounts[id], today);
    assert.deepEqual(window, { firstDate: today, lastDate: addDays(today, days) });
    assert.doesNotThrow(() => assertBookingDate(window.lastDate, window));
    assert.throws(() => assertBookingDate(addDays(window.lastDate, 1), window), { code: "unsupported_range", bookingWindow: window });
    assert.throws(() => assertBookingDate(addDays(today, -1), window), { code: "unsupported_range" });
  }
});

test("Cintoia window rolls at Helsinki midnight across DST and year boundaries", () => {
  const raw = json("evs-config.json");
  for (const [instant, first, last] of [["2026-12-31T22:01:00Z", "2027-01-01", "2027-01-15"], ["2026-10-24T21:01:00Z", "2026-10-25", "2026-11-08"]]) {
    assert.deepEqual(parseCintoiaWindow(raw, cintoiaAccounts.cherry, helsinkiDate(new Date(instant))), { firstDate: first, lastDate: last });
  }
  for (const value of ["-1", "NaN", "1.5", "99999"]) {
    const changed = structuredClone(raw); changed[0].document.fields.daysahead.integerValue = value;
    assert.throws(() => parseCintoiaWindow(changed, cintoiaAccounts.cherry, today), { code: "response_changed" });
  }
  assert.throws(() => parseCintoiaWindow(raw, "wrong-account", today), { code: "response_changed" });
  const closed = structuredClone(raw); closed[0].document.fields.closed = { booleanValue: true };
  assert.throws(() => parseCintoiaWindow(closed, cintoiaAccounts.cherry, today), { code: "unavailable" });
});

test("out-of-window Cintoia queries do not fetch resources, indexes, or blobs", async () => {
  const original = globalThis.fetch;
  mock.timers.enable({ apis: ["Date"], now: new Date(stamp) });
  const urls: string[] = [];
  try {
    globalThis.fetch = async input => { urls.push(String(input)); return Response.json(json("rosegarden-config.json")); };
    await assert.rejects(new CintoiaProvider().getAvailability(venue("rosegarden"), "2026-09-28"), { code: "unsupported_range" });
    assert.equal(urls.length, 1);
    assert.ok(urls[0].endsWith(":runQuery"));
  } finally { globalThis.fetch = original; mock.timers.reset(); }
});

test("play.fi rejects dates beyond the picker even if the response echoes them", () => {
  const html = fixture("playfi.html");
  assert.deepEqual(parsePlayFiWindow(html), { firstDate: today, lastDate: "2026-10-03" });
  for (const date of ["2026-09-11", "2026-10-04"]) {
    const $ = load(html); $("#bookingcalform-p_pvm").val(date);
    assert.throws(() => parsePlayFi($.html(), venue("smash"), date, stamp), { code: "unsupported_range" });
  }
  const $ = load(html); $("#bookingcalform-p_pvm").val("2026-10-03"); $(".s-avail, .s-avail-short").attr("class", "s-booked").empty();
  assert.deepEqual(parsePlayFi($.html(), venue("smash"), "2026-10-03", stamp), []);
  assert.throws(() => parsePlayFiWindow(html.replaceAll("endDate", "changed")), { code: "response_changed" });
});

test("Esport distinguishes unavailable dates, silent date fallback, and truly booked days", () => {
  const html = fixture("esport4.html");
  assert.deepEqual(parseEsportWindow(html), { firstDate: today, lastDate: "2026-09-26" });
  assert.throws(() => parseEsport(html, venue("esport"), "2026-09-27", "4", stamp), { code: "unsupported_range" });
  assert.throws(() => parseEsport(html, venue("esport"), "2026-09-13", "4", stamp), { code: "response_changed" });
  const $ = load(html); $("option").removeAttr("selected"); $('option[value="26.09.2026"]').attr("selected", "selected"); $("td.res_success").attr("class", "state_red");
  assert.deepEqual(parseEsport($.html(), venue("esport"), "2026-09-26", "4", stamp), []);
});

test("booking fallbacks preserve venue and supported date parameters", () => {
  assert.equal(new URL(cintoiaCalendarUrl(venue("martinmaki"))).searchParams.get("_c"), "tennis martinmäki");
  assert.equal(new URL(cintoiaCalendarUrl(venue("cherry"))).searchParams.get("_c"), "tennis aktia");
  assert.equal(new URL(cintoiaCalendarUrl(venue("rosegarden"))).searchParams.get("_rcat"), "tennis");
  assert.equal(new URL(venueCalendarUrl(venue("martinmaki"), today)).searchParams.get("_c"), "tennis martinmäki");
  assert.equal(new URL(venueCalendarUrl(venue("olari"), today)).searchParams.get("BookingCalForm[p_pvm]"), today);
  assert.equal(new URL(venueCalendarUrl(venue("esport"), today)).searchParams.get("cdate"), "12.09.2026");
});
