import { test } from "node:test";
import assert from "node:assert/strict";
import { helsinkiInstant, helsinkiDate, defaultSearch, addDays, isDate, minutes } from "../lib/time";
import { CapacityError, RequestCache, concurrencyLimit } from "../lib/cache";
import { parseSearch } from "../lib/availability";
test("Helsinki date boundary and summer/winter offsets", () => {
  assert.equal(helsinkiDate(new Date("2026-09-12T21:30:00Z")), "2026-09-13");
  assert.equal(helsinkiInstant("2026-01-10", "18:00"), "2026-01-10T16:00:00.000Z");
  assert.equal(helsinkiInstant("2026-07-10", "18:00"), "2026-07-10T15:00:00.000Z");
  assert.equal(helsinkiInstant("2026-03-29", "02:30"), "2026-03-29T00:30:00.000Z");
  assert.equal(helsinkiInstant("2026-03-29", "04:30"), "2026-03-29T01:30:00.000Z");
  assert.throws(() => helsinkiInstant("2026-03-29", "03:30"));
  assert.throws(() => helsinkiInstant("2026-10-25", "03:30"));
  assert.equal(helsinkiInstant("2026-09-12", "24:00"), "2026-09-12T21:00:00.000Z");
});
test("default searches stay on today, including late evening; date validation is strict", () => {
  for (const stamp of ["2026-09-12T04:00Z", "2026-09-12T13:40Z", "2026-09-12T18:45Z", "2026-09-12T20:55Z"]) {
    const now = new Date(stamp), s = defaultSearch(now);
    assert.equal(s.date, helsinkiDate(now));
    assert.ok(minutes(s.startTime) < minutes(s.endTime));
  }
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(isDate("2026-02-30"), false);
  assert.equal(isDate("2028-02-29"), true);
  assert.throws(() => parseSearch(new URLSearchParams("venueIds=unknown")));
  assert.throws(() => parseSearch(new URLSearchParams("startTime=20:00&endTime=17:00")));
  assert.throws(() => parseSearch(new URLSearchParams("date=2026-02-30")));
});
test("cache deduplicates in-flight requests, expires, bounds memory, and does not retain throws", async () => {
  let now = 0, calls = 0;
  const cache = new RequestCache(2, () => now);
  const loader = async () => ++calls;
  const [a, b] = await Promise.all([cache.get("x", 30, loader), cache.get("x", 30, loader)]);
  assert.equal(calls, 1); assert.equal(a.value, b.value);
  assert.equal((await cache.get("x", 30, loader)).hit, true);
  now = 31;
  assert.equal((await cache.get("x", 30, loader)).value, 2);
  await cache.get("y", 30, loader); await cache.get("z", 30, loader);
  assert.equal((await cache.get("x", 30, loader)).hit, false);
  await assert.rejects(cache.get("broken", 30, async () => { throw new Error("down"); }));
  assert.equal((await cache.get("broken", 30, loader)).hit, false);
});
test("concurrency limiter releases permits on both success and failure", async () => {
  let active = 0, max = 0;
  const limit = concurrencyLimit(2);
  const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => limit(async () => {
    active++; max = Math.max(max, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    if (i === 2) throw new Error("upstream down");
    return i;
  })));
  assert.equal(max, 2);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 7);
});

test("overloaded queues are bounded, time out, and recover without leaking permits", async () => {
  const limit = concurrencyLimit(1, 1, 20);
  let release!: () => void;
  const active = limit(() => new Promise<void>(resolve => { release = resolve; }));
  const queued = limit(async () => "should time out");
  await assert.rejects(limit(async () => "must not run"), CapacityError);
  await assert.rejects(queued, CapacityError);
  release(); await active;
  assert.equal(await limit(async () => "recovered"), "recovered");
});
