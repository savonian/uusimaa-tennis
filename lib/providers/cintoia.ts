import type { AvailabilityProvider, CourtSlot, Venue, VenueResult } from "../domain";
import { providerCache, concurrencyLimit } from "../cache";
import { cintoiaAccounts, cintoiaCategories, cintoiaExcludedResources } from "../venues";
import { helsinkiInstant } from "../time";
import { ProviderError, record, text } from "./errors";
import { fetchJson } from "./http";

const run = concurrencyLimit(3);
const CLOUD = "https://europe-west1-falcon-328a1.cloudfunctions.net/ui-get";
const STORE = "https://firestore.googleapis.com/v1/projects/falcon-328a1/databases/(default)/documents";
type Resource = { name: string; sport: string; category: string };
export function parseResources(raw: unknown): Record<string, Resource> {
  const result = record(record(raw, "resources").result, "resources.result");
  const resources: Record<string, Resource> = {};
  for (const [id, value] of Object.entries(result)) {
    const r = record(value, "resource");
    resources[id] = { name: text(r.displayName, "displayName"), sport: r.type === "court" && r.sport !== null ? text(r.sport, "sport") : "", category: typeof r.category === "string" ? r.category : "" };
  }
  if (!Object.keys(resources).length) throw new ProviderError("configuration_error", "No courts configured");
  return resources;
}
export function parseIndex(raw: unknown, account: string, date: string): string {
  const fields = record(record(raw, "index").fields, "index.fields");
  const item = fields[date.replaceAll("-", "")];
  if (!item) throw new ProviderError("unsupported_range", "Date is outside the public booking calendar");
  const data = record(record(record(item, "day").mapValue, "day.mapValue").fields, "day.fields");
  const key = text(record(data.key, "day.key").stringValue, "day.key.stringValue");
  const url = new URL(key);
  const prefix = `/${account}/${date.replaceAll("-", "")}/`;
  if (url.origin !== "https://falconft.s3.eu-north-1.amazonaws.com" || !url.pathname.startsWith(prefix) || !/^[-\w]+\.json$/.test(url.pathname.slice(prefix.length)) || url.search || url.hash || url.username || url.password) {
    throw new ProviderError("response_changed", "Availability URL is outside the allowed source");
  }
  return url.href;
}
function clock(value: unknown): string {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3])[0-5]\d$/.test(value)) throw new ProviderError("response_changed", "Invalid slot clock");
  return `${value.slice(0, 2)}:${value.slice(2)}`;
}
function price(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new ProviderError("response_changed", "Invalid slot price");
  return value / 100;
}
export function parseSlots(raw: unknown, resources: Record<string, Resource>, venue: Venue, date: string, fetchedAt: string): CourtSlot[] {
  const data = record(raw, "availability");
  const slots: CourtSlot[] = [];
  const seen = new Set<string>();
  for (const [courtId, entries] of Object.entries(data)) {
    const resource = resources[courtId];
    if (!resource) throw new ProviderError("response_changed", "Availability references an unknown court");
    if (!Array.isArray(entries)) throw new ProviderError("response_changed", "Expected slot array");
    if (resource.sport.toLowerCase() !== "tennis" || !cintoiaCategories[venue.id]?.includes(resource.category) || cintoiaExcludedResources[venue.id]?.includes(courtId)) continue;
    for (const entry of entries) {
      const item = record(entry, "slot");
      const startClock = clock(item.s);
      if (item.ex !== undefined && !Array.isArray(item.ex)) throw new ProviderError("response_changed", "Expected duration array");
      for (const option of [item, ...(item.ex as unknown[] || [])]) {
        const variant = record(option, "duration");
        const endClock = variant.e === "2359" ? "24:00" : clock(variant.e);
        let start: string, end: string;
        try { start = helsinkiInstant(date, startClock); end = helsinkiInstant(date, endClock); }
        catch { throw new ProviderError("parser_error", "Slot has an ambiguous or invalid local time"); }
        const durationMinutes = (Date.parse(end) - Date.parse(start)) / 60000;
        if (durationMinutes <= 0 || durationMinutes > 1440 || (variant.du !== undefined && variant.du !== durationMinutes)) throw new ProviderError("response_changed", "Invalid slot duration");
        const id = `${venue.id}:${courtId}:${start}:${durationMinutes}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const cost = price(variant.p);
        slots.push({ id, provider: "cintoia", venueId: venue.id, venueName: venue.name, courtId, courtName: resource.name,
          start, end, durationMinutes, ...(cost !== undefined ? { price: cost, currency: "EUR" as const } : {}),
          ...(/sisä/i.test(resource.category) ? { indoor: true } : /ulko/i.test(resource.category) ? { indoor: false } : {}),
          bookingUrl: venue.bookingUrl, fetchedAt });
      }
    }
  }
  return slots.sort((a, b) => a.start.localeCompare(b.start) || a.courtName.localeCompare(b.courtName, "fi", { numeric: true }) || a.durationMinutes - b.durationMinutes);
}
export class CintoiaProvider implements AvailabilityProvider {
  readonly id = "cintoia" as const;
  async getAvailability(venue: Venue, date: string): Promise<VenueResult> {
    const account = cintoiaAccounts[venue.id];
    if (!account) throw new ProviderError("configuration_error", "Missing Cintoia account");
    return run(async () => {
      const [resourceResult, indexResult] = await Promise.all([
        providerCache.get(`cintoia:resources:${account}`, 3600000, async () => parseResources(await fetchJson(CLOUD, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: { q: "getResources", customerid: account } }),
        }))),
        providerCache.get(`cintoia:index:${account}`, 30000, () => fetchJson(`${STORE}/freeindex/${account}/indexes/public`)),
      ]);
      const url = parseIndex(indexResult.value, account, date);
      const { value: raw } = await providerCache.get(`cintoia:blob:${url}`, 30000, () => fetchJson(url));
      const fetchedAt = new Date().toISOString();
      return { provider: this.id, venueId: venue.id, status: "ok", fetchedAt, slots: parseSlots(raw, resourceResult.value, venue, date, fetchedAt) };
    });
  }
}
