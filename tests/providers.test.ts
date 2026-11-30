import { test, mock } from "node:test";
import { availability, queryVenue } from "../lib/availability";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "cheerio";
import { CintoiaProvider, parseIndex, parseResources, parseSlots } from "../lib/providers/cintoia";
import { parsePlayFi, PlayFiProvider } from "../lib/providers/playfi";
import { parseEsport, EsportProvider } from "../lib/providers/esport";
import { fetchJson, fetchText } from "../lib/providers/http";
import { venues } from "../lib/venues";
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const json = (name: string) => JSON.parse(fixture(name));
const venue = (id: string) => venues.find(v => v.id === id)!;
const fetchedAt = "2026-09-12T10:20:00.000Z";
const date = "2026-09-12";
const resourceData = parseResources(json("tennispuisto-resources.json"));

test("captured Tennispuisto slot matches expanded public calendar, including real prices", () => {
  const slots = parseSlots(json("tennispuisto-slots.json"), resourceData, venue("tennispuisto"), date, fetchedAt);
  const slot = slots.find(s => s.courtName === "Sisätennis4" && s.start === "2026-09-12T15:00:00.000Z" && s.durationMinutes === 60)!;
  assert.ok(slot);
  assert.equal(slot.price, 36);
  assert.equal(slot.end, "2026-09-12T16:00:00.000Z");
  assert.equal(slot.indoor, true);
  assert.equal(slots.find(s => s.courtName === slot.courtName && s.start === slot.start && s.durationMinutes === 180)?.price, 100);
  assert.equal(new Set(slots.map(s => s.id)).size, slots.length);
});
test("same adapter parses Rosegarden, excludes meeting rooms and ball machines", () => {
  const slots = parseSlots(json("rosegarden-slots.json"), parseResources(json("rosegarden-resources.json")), venue("rosegarden"), date, fetchedAt);
  assert.ok(slots.length > 0);
  assert.ok(slots.every(s => /^Tennis \d+$/.test(s.courtName)));
  assert.equal(slots.find(s => s.courtName === "Tennis 4" && s.start === "2026-09-12T15:00:00.000Z" && s.durationMinutes === 60)?.price, 25);
  assert.ok(slots.some(s => s.courtName === "Tennis 7")); // source sport uses lowercase.
});
test("Cintoia uses live court names and preserves known slots when a new court precedes a directory refresh", async () => {
  const original = globalThis.fetch;
  const blob = "https://falconft.s3.eu-north-1.amazonaws.com/rosegarden-PIYZk2Bv/20260912/public.json";
  const nextBlob = blob.replace("20260912", "20260913");
  let metadataChecks = 0;
  mock.timers.enable({ apis: ["Date"], now: new Date(fetchedAt) });
  try {
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith(":runQuery")) return Response.json(json("rosegarden-config.json"));
      if (url.endsWith("/ui-get")) {
        metadataChecks++;
        assert.equal(new Headers(init?.headers).get("origin"), "https://uusimaa-tennis.vercel.app");
        const metadata = json("rosegarden-resources.json");
        metadata.result.tcenfEolAjzJwBzWPBRq.displayName = "Renamed court";
        return Response.json(metadata);
      }
      if (url.endsWith("/indexes/public")) return Response.json({ fields: {
        "20260912": { mapValue: { fields: { key: { stringValue: blob } } } },
        "20260913": { mapValue: { fields: { key: { stringValue: nextBlob } } } },
      } });
      if (url === nextBlob) return Response.json({
        tcenfEolAjzJwBzWPBRq: [{ s: "1200", e: "1300" }],
        newlyOpenedCourt: [{ s: "1300", e: "1400" }],
      });
      assert.equal(url, blob);
      return Response.json(json("rosegarden-slots.json"));
    };
    const provider = new CintoiaProvider();
    const result = await provider.getAvailability(venue("rosegarden"), date);
    assert.equal(result.status, "ok");
    assert.ok(result.slots.some(slot => slot.courtName === "Renamed court"));
    const next = await provider.getAvailability(venue("rosegarden"), "2026-09-13");
    assert.equal(next.status, "partial");
    assert.deepEqual(next.slots.map(slot => slot.courtName), ["Renamed court"]);
    assert.equal(metadataChecks, 1);
  } finally { globalThis.fetch = original; mock.timers.reset(); }
});
test("empty Cintoia metadata resolves only known courts from each live day", async () => {
  const original = globalThis.fetch;
  mock.timers.enable({ apis: ["Date"], now: new Date(fetchedAt) });
  let metadataChecks = 0;
  try {
    const days = ["20260912", "20260913", "20260914"];
    const fields = Object.fromEntries(days.map(day => [day, { mapValue: { fields: { key: { stringValue: `https://falconft.s3.eu-north-1.amazonaws.com/kauniaistenurheilupuisto-9WQB1q2Z/${day}/public.json` } } } }]));
    const court = { vIWa2V9phGxRPbcBzDnh: [{ s: "1200", e: "1300", p: 1540 }] };
    globalThis.fetch = async input => {
      const url = String(input);
      if (url.endsWith(":runQuery")) return Response.json(json("targa-config.json"));
      if (url.endsWith("/ui-get")) { metadataChecks++; return Response.json({ result: {} }); }
      if (url.endsWith("/indexes/public")) return Response.json({ fields });
      if (url.includes("/20260912/")) return Response.json(court);
      if (url.includes("/20260913/")) return Response.json({ ...court, futureCourt: [{ s: "0800", e: "0900" }] });
      return Response.json({});
    };
    const provider = new CintoiaProvider();
    const known = await provider.getAvailability(venue("targa"), date);
    assert.equal(known.status, "ok");
    assert.deepEqual(known.slots.map(slot => [slot.courtName, slot.durationMinutes, slot.price]), [["T1", 60, 15.4]]);
    const unknown = await provider.getAvailability(venue("targa"), "2026-09-13");
    assert.equal(unknown.status, "partial");
    assert.deepEqual(unknown.slots.map(slot => slot.courtName), ["T1"]);
    const empty = await provider.getAvailability(venue("targa"), "2026-09-14");
    assert.equal(empty.status, "ok");
    assert.deepEqual(empty.slots, []);
    assert.equal(metadataChecks, 1);
  } finally { globalThis.fetch = original; mock.timers.reset(); }
});
test("Cintoia keeps access errors, throttling and malformed metadata distinct", async () => {
  const original = globalThis.fetch;
  mock.timers.enable({ apis: ["Date"], now: new Date(fetchedAt) });
  try {
    for (const [status, code] of [[403, "unavailable"], [429, "rate_limited"], [200, "response_changed"]] as const) {
      globalThis.fetch = async input => {
        const url = String(input);
        if (url.endsWith(":runQuery")) return Response.json(json("evs-config.json"));
        if (url.endsWith("/ui-get")) return Response.json({ malformed: true }, { status });
        return Response.json({ fields: {} });
      };
      await assert.rejects(new CintoiaProvider().getAvailability(venue("cherry"), date), { code });
    }
  } finally { globalThis.fetch = original; mock.timers.reset(); }
});
test("shared EVS account partitions Martinmäki and Cherry; equipment is excluded", () => {
  const resources = parseResources(json("evs-resources.json")), raw = json("evs-slots.json");
  const martin = parseSlots(raw, resources, venue("martinmaki"), date, fetchedAt);
  const cherry = parseSlots(raw, resources, venue("cherry"), date, fetchedAt);
  assert.ok(martin.length && cherry.length);
  assert.ok(martin.every(s => /^Martinmäki [12]$/.test(s.courtName)));
  assert.ok(cherry.every(s => !/tykki|mini|Martinmäki/i.test(s.courtName)));
  assert.equal(martin.find(s => s.courtName === "Martinmäki 1" && s.start === "2026-09-12T15:00:00.000Z" && s.durationMinutes === 60)?.price, 33);
});
test("Cintoia explicit empty availability is distinct from malformed responses", () => {
  assert.deepEqual(parseSlots({}, resourceData, venue("tennispuisto"), date, fetchedAt), []);
  for (const raw of [null, [], "", { unknownCourt: [] }, { "5Ra03Ttkl7dwXwbMuzgJ": null }]) assert.throws(() => parseSlots(raw, resourceData, venue("tennispuisto"), date, fetchedAt));
  for (const item of [{ s: "2560", e: "1900" }, { s: "1800", e: "1700" }, { s: "1800", e: "1900", p: -1 }, { s: "1800", e: "1900", ex: {} }, { s: "1800", e: "1900", ex: [{ e: "2100", du: 999 }] }]) {
    assert.throws(() => parseSlots({ "5Ra03Ttkl7dwXwbMuzgJ": [item] }, resourceData, venue("tennispuisto"), date, fetchedAt));
  }
});
test("unknown price is omitted; midnight closing convention follows Cintoia", () => {
  const slots = parseSlots({ "5Ra03Ttkl7dwXwbMuzgJ": [{ s: "2300", e: "2359" }] }, resourceData, venue("tennispuisto"), date, fetchedAt);
  assert.equal(slots[0].durationMinutes, 60);
  assert.equal(slots[0].price, undefined);
  assert.equal(slots[0].end, "2026-09-12T21:00:00.000Z");
});
test("public index rejects missing dates and untrusted blob destinations", () => {
  const account = "tennispuisto-rTVILEOT";
  const make = (url: string) => ({ fields: { "20260912": { mapValue: { fields: { key: { stringValue: url } } } } } });
  const safe = `https://falconft.s3.eu-north-1.amazonaws.com/${account}/20260912/valid-id.json`;
  assert.equal(parseIndex(make(safe), account, date), safe);
  assert.throws(() => parseIndex({ fields: {} }, account, date), { code: "unsupported_range" });
  for (const url of ["http://127.0.0.1/private", "https://evil.test/a.json", safe.replace(account, "other-account"), safe + "?redirect=1", safe.replace("20260912", "20260913")]) assert.throws(() => parseIndex(make(url), account, date));
});
for (const id of ["smash", "olari"]) test(`play.fi ${id}: public booking links produce only tennis, no invented prices`, () => {
  const html = fixture(id === "smash" ? "playfi.html" : "olari.html");
  const slots = parsePlayFi(html, venue(id), date, fetchedAt);
  assert.ok(slots.length > 0);
  assert.ok(slots.every(s => !/tykki/i.test(s.courtName) && s.price === undefined));
  const slot = slots.find(s => s.courtName === (id === "smash" ? "K4" : "Te2") && s.start === "2026-09-12T15:00:00.000Z");
  assert.equal(slot?.durationMinutes, 60);
  assert.ok(slot?.bookingUrl.includes("create-booking?"));
  assert.throws(() => parsePlayFi(html, venue(id), "2026-09-13", fetchedAt), { code: "response_changed" });
  const $ = load(html);
  if (id === "smash") assert.ok(slots.some(s => s.durationMinutes === 30));
  $(".s-avail, .s-avail-short").attr("class", "s-booked").empty();
  assert.deepEqual(parsePlayFi($.html(), venue(id), date, fetchedAt), []);
  assert.throws(() => parsePlayFi("<html>Maintenance</html>", venue(id), date, fetchedAt), { code: "response_changed" });
});
test("play.fi never trusts arbitrary booking URLs or invalid durations", () => {
  const html = fixture("playfi.html");
  assert.throws(() => parsePlayFi(html.replaceAll("/smashcenter/booking/create-booking", "https://evil.test/x"), venue("smash"), date, fetchedAt));
  assert.throws(() => parsePlayFi(html.replaceAll("kesto=60", "kesto=-60"), venue("smash"), date, fetchedAt));
});
for (const [group, file, d] of [["3", "esport.html", "2026-09-13"], ["4", "esport4.html", date]]) test(`Esport group ${group}: explicit available cells map to correct court and time`, () => {
  const html = fixture(file);
  const slots = parseEsport(html, venue("esport"), d, group, fetchedAt);
  assert.ok(slots.length > 0);
  assert.ok(slots.every(s => s.durationMinutes === 60 && s.price === undefined && s.bookingUrl.includes(`pageId=${group}`)));
  assert.ok(slots.every(s => group === "3" ? /^Tennis [1-8]$/.test(s.courtName) : /^Tennis 1[0-4]$/.test(s.courtName)));
  const $ = load(html);
  $("td.res_success").attr("class", "state_red");
  assert.deepEqual(parseEsport($.html(), venue("esport"), d, group, fetchedAt), []);
  assert.throws(() => parseEsport(html.replaceAll("rescal_header", "changed"), venue("esport"), d, group, fetchedAt));
  assert.throws(() => parseEsport(html.replaceAll("state_white", "new_state"), venue("esport"), d, group, fetchedAt));
});
test("HTTP errors, rate limits, malformed JSON and network failures stay distinct", async () => {
  const original = globalThis.fetch;
  try {
    for (const [status, code] of [[429, "rate_limited"], [503, "unavailable"], [404, "response_changed"]] as const) {
      globalThis.fetch = async () => new Response("failure", { status });
      await assert.rejects(fetchJson("https://example.test"), { code });
    }
    globalThis.fetch = async () => new Response("<html>oops</html>");
    await assert.rejects(fetchJson("https://example.test"), { code: "parser_error" });
    globalThis.fetch = async () => { throw new TypeError("Network error"); };
    await assert.rejects(new PlayFiProvider().getAvailability(venue("smash"), date), { code: "network_error" });
    globalThis.fetch = async () => new Response("x".repeat(4_000_001));
    await assert.rejects(fetchText("https://example.test"), { code: "response_changed" });
  } finally { globalThis.fetch = original; }
});
test("one broken Esport court group preserves successful group with partial status", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async input => String(input).includes("pageId=3") ? new Response(fixture("esport.html")) : new Response("down", { status: 503 });
    const result = await new EsportProvider().getAvailability(venue("esport"), "2026-09-13");
    assert.equal(result.status, "partial");
    assert.ok(result.slots.length > 0);
    assert.equal(result.error?.code, "unavailable");
  } finally { globalThis.fetch = original; }
});
test("aggregation preserves real play.fi results when Cintoia fails", async () => {
  const original = globalThis.fetch;
  mock.timers.enable({ apis: ["Date"], now: new Date(fetchedAt) });
  try {
    globalThis.fetch = async input => String(input).startsWith("https://play.fi/") ? new Response(fixture("playfi.html")) : new Response("unavailable", { status: 503 });
    const result = await availability(new URLSearchParams(`date=${date}&venueIds=tennispuisto,smash&startTime=17:00&endTime=21:00`));
    assert.equal(result.partial, true);
    assert.equal(result.providers.find(v => v.venueId === "tennispuisto")?.status, "error");
    assert.equal(result.providers.find(v => v.venueId === "smash")?.status, "ok");
    assert.ok(result.slots.length > 0);
    assert.ok(result.slots.every(s => s.venueId === "smash"));
  } finally { globalThis.fetch = original; mock.timers.reset(); }
});

test("cached venue windows are refreshed at Helsinki midnight even before TTL expiry", async () => {
  const original = globalThis.fetch;
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-09-12T20:59:50Z") });
  let calls = 0;
  try {
    globalThis.fetch = async () => { calls++; return new Response(fixture("olari.html").replaceAll("2026-09-12", "2026-09-13")); };
    assert.equal((await queryVenue(venue("olari"), "2026-09-13")).status, "ok");
    mock.timers.tick(11000);
    assert.equal((await queryVenue(venue("olari"), "2026-09-13")).cache, "miss");
    assert.equal(calls, 2);
  } finally { globalThis.fetch = original; mock.timers.reset(); }
});
