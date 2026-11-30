import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";

const base = process.env.BASE_URL;
assert.ok(base, "Set BASE_URL to the deployed application");
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Helsinki" }).format(new Date());
const addDays = (day, count) => new Date(Date.parse(`${day}T12:00:00Z`) + count * 86400000).toISOString().slice(0, 10);
const tomorrow = addDays(today, 1);
async function get(query, expected = 200) {
  const response = await fetch(new URL(`/api/availability?${query}`, base), { signal: AbortSignal.timeout(65000) });
  assert.equal(response.status, expected, query);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  return response.json();
}
const all = await get(`date=${tomorrow}`);
assert.equal(all.timeZone, "Europe/Helsinki");
assert.equal(all.providers.length, 9);
assert.equal(all.partial, false, JSON.stringify(all.providers));
const evidence = [];
for (const provider of all.providers) {
  assert.equal(provider.status, "ok");
  assert.ok(provider.bookingWindow);
  const { venueId, bookingWindow } = provider;
  // A successful calendar can be fully booked. For tomorrow's full-day query,
  // every offer counted by the adapter should reach the public response.
  const tomorrowSlots = all.slots.filter(slot => slot.venueId === venueId).length;
  assert.equal(tomorrowSlots, provider.totalSlots, `${venueId}: published offer count`);
  const last = await get(`date=${bookingWindow.lastDate}&venueIds=${venueId}`);
  assert.equal(last.providers[0].status, "ok", JSON.stringify(last.providers));
  const next = addDays(bookingWindow.lastDate, 1);
  if (next <= addDays(today, 30)) {
    const beyond = await get(`date=${next}&venueIds=${venueId}`);
    assert.equal(beyond.providers[0].error?.code, "unsupported_range");
    assert.equal(beyond.partial, true);
    assert.deepEqual(beyond.slots, []);
  } else {
    await get(`date=${next}&venueIds=${venueId}`, 400);
  }
  evidence.push({ venueId, bookingWindow, tomorrowSlots, lastDaySlots: last.slots.length, beyondWindowRejected: true });
}
for (const query of ["date=2026-02-30", "venueIds=unknown", "startTime=21:00&endTime=17:00", `date=${addDays(today, 31)}`]) await get(query, 400);
const empty = await get(`date=${tomorrow}&venueIds=`);
assert.deepEqual(empty.slots, []);
assert.deepEqual(empty.providers, []);
assert.equal((await fetch(new URL("/api/health", base))).status, 404);
const home = await fetch(base);
assert.equal(home.status, 200);
assert.equal(home.headers.get("x-frame-options"), "DENY");
assert.equal(home.headers.get("x-powered-by"), null);
await mkdir(".artifacts", { recursive: true });
await writeFile(".artifacts/verified-production-api.json", JSON.stringify({ base, checkedAt: new Date().toISOString(), evidence }, null, 2));
console.log(evidence);
