import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { CintoiaProvider } from "../lib/providers/cintoia";
import { PlayFiProvider } from "../lib/providers/playfi";
import { EsportProvider } from "../lib/providers/esport";
import { venues } from "../lib/venues";
import { addDays, helsinkiDate } from "../lib/time";

const adapters = { cintoia: new CintoiaProvider(), playfi: new PlayFiProvider(), esport: new EsportProvider() };
async function main() {
await mkdir(".artifacts", { recursive: true });
const evidence = [];
for (const venue of venues) {
  const adapter = adapters[venue.provider];
  const tomorrow = await adapter.getAvailability(venue, addDays(helsinkiDate(), 1));
  assert.equal(tomorrow.status, "ok", `${venue.id}: ${JSON.stringify(tomorrow.error)}`);
  assert.ok(tomorrow.bookingWindow);
  const lastDate = tomorrow.bookingWindow.lastDate;
  const last = await adapter.getAvailability(venue, lastDate);
  assert.equal(last.status, "ok", `${venue.id} last date: ${JSON.stringify(last.error)}`);
  await assert.rejects(adapter.getAvailability(venue, addDays(lastDate, 1)), { code: "unsupported_range" });
  const row = { venue: venue.id, checkedAt: new Date().toISOString(), window: tomorrow.bookingWindow, tomorrowSlots: tomorrow.slots.length, lastDateSlots: last.slots.length, nextDate: "unsupported_range" };
  evidence.push(row);
  console.log(row);
}
await writeFile(".artifacts/verified-horizons.json", JSON.stringify(evidence, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
