import type { AvailabilityProvider, BookingWindow, CourtSlot, Venue, VenueResult } from "../domain";
import { providerCache, concurrencyLimit } from "../cache";
import { cintoiaAccounts, cintoiaCategories, cintoiaExcludedResources } from "../venues";
import { addDays, helsinkiDate, helsinkiInstant, isDate } from "../time";
import { assertBookingDate, ProviderError, record, text } from "./errors";
import { fetchJson } from "./http";
import { cintoiaDirectory, type CourtDirectory } from "./cintoia-courts";

const run = concurrencyLimit(3);
const CLOUD = "https://europe-west1-falcon-328a1.cloudfunctions.net/ui-get";
const STORE = "https://firestore.googleapis.com/v1/projects/falcon-328a1/databases/(default)/documents";
class EmptyMetadataError extends ProviderError {
  constructor() { super("unavailable", "Public court metadata is temporarily unavailable"); }
}
export function parseCintoiaWindow(raw: unknown, account: string, today = helsinkiDate()): BookingWindow {
  if (!Array.isArray(raw)) throw new ProviderError("response_changed", "Missing Cintoia calendar configuration");
  const docs = raw.filter(row => row && typeof row === "object" && "document" in row);
  if (docs.length !== 1) throw new ProviderError("response_changed", "Expected one public calendar configuration");
  const fields = record(record(record(docs[0], "config").document, "document").fields, "config.fields");
  if (text(record(fields.accountkey, "accountkey").stringValue, "accountkey") !== account) throw new ProviderError("response_changed", "Wrong Cintoia account configuration");
  if (fields.closed && record(fields.closed, "closed").booleanValue !== false) throw new ProviderError("unavailable", "Public calendar is closed");
  const memberships = fields.onlyMembers && record(record(fields.onlyMembers, "onlyMembers").mapValue, "onlyMembers.mapValue").fields;
  if (memberships) for (const key of ["memberships", "reservations"]) {
    const field = record(memberships, "onlyMembers.fields")[key];
    if (field) {
      const values = record(record(field, key).arrayValue, `${key}.arrayValue`).values;
      if (values !== undefined && (!Array.isArray(values) || values.length > 0)) throw new ProviderError("unavailable", "Calendar requires membership");
    }
  }
  const value = fields.daysahead ? record(fields.daysahead, "daysahead").integerValue : "13";
  if (typeof value !== "string" || !/^\d+$/.test(value) || Number(value) > 366) throw new ProviderError("response_changed", "Invalid booking horizon");
  // The public UI uses `daysahead || 13` and an inclusive date-picker maximum.
  const days = Number(value) || 13;
  const opening = fields.openingdate ? text(record(fields.openingdate, "openingdate").stringValue, "openingdate") : today;
  if (!isDate(opening)) throw new ProviderError("response_changed", "Invalid calendar opening date");
  return { firstDate: opening > today ? opening : today, lastDate: addDays(today, days) };
}
export function cintoiaCalendarUrl(venue: Venue, category = cintoiaCategories[venue.id]?.[0]): string {
  const url = new URL(venue.bookingUrl);
  if (category) url.searchParams.set(["martinmaki", "cherry"].includes(venue.id) ? "_c" : "_rcat", category);
  return url.href;
}
export function parseResources(raw: unknown): CourtDirectory {
  const result = record(record(raw, "resources").result, "resources.result");
  const resources: CourtDirectory = {};
  for (const [id, value] of Object.entries(result)) {
    const r = record(value, "resource");
    const name = text(r.displayName, "displayName");
    const sport = r.type === "court" && r.sport !== null ? text(r.sport, "sport") : "";
    resources[id] = sport.toLowerCase() === "tennis" ? { name, category: typeof r.category === "string" ? r.category : "" } : null;
  }
  if (!Object.keys(resources).length) throw new EmptyMetadataError();
  return resources;
}
async function getCourtDirectory(account: string) {
  try {
    const { value } = await providerCache.get(`cintoia:resources:${account}`, 3600000, async () => {
      // An empty reply is shared briefly, so selecting other dates does not hammer the metadata service.
      const raw = await providerCache.get(`cintoia:metadata:${account}`, 60000, () => fetchJson(CLOUD, {
        method: "POST", headers: { "Content-Type": "application/json", Origin: "https://uusimaa-tennis.vercel.app" },
        body: JSON.stringify({ data: { q: "getResources", customerid: account } }),
      }));
      return parseResources(raw.value);
    });
    return value;
  } catch (error) {
    if (error instanceof EmptyMetadataError && cintoiaDirectory[account]) return cintoiaDirectory[account];
    throw error;
  }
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
export function parseSlots(raw: unknown, resources: CourtDirectory, venue: Venue, date: string, fetchedAt: string, onUnknownCourt?: () => void): CourtSlot[] {
  const data = record(raw, "availability");
  const slots: CourtSlot[] = [];
  const seen = new Set<string>();
  for (const [courtId, entries] of Object.entries(data)) {
    const resource = resources[courtId];
    if (!Array.isArray(entries)) throw new ProviderError("response_changed", "Expected slot array");
    if (!Object.hasOwn(resources, courtId)) {
      if (!onUnknownCourt) throw new ProviderError("response_changed", "Availability references an unknown court");
      onUnknownCourt();
      continue;
    }
    if (!resource || !cintoiaCategories[venue.id]?.includes(resource.category) || cintoiaExcludedResources[venue.id]?.includes(courtId)) continue;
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
          ...(/sisä/i.test(resource.category) || (venue.id === "targa" && resource.category === "tennis") ? { indoor: true } : /ulko/i.test(resource.category) ? { indoor: false } : {}),
          bookingUrl: cintoiaCalendarUrl(venue, resource.category), bookingLinkKind: "calendar", fetchedAt });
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
      const { value: config } = await providerCache.get(`cintoia:config:${account}`, 300000, () => fetchJson(`${STORE}:runQuery`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "inits" }], where: { compositeFilter: { op: "AND", filters: [
          { fieldFilter: { field: { fieldPath: "type" }, op: "EQUAL", value: { stringValue: "webr" } } },
          { fieldFilter: { field: { fieldPath: "hosts" }, op: "ARRAY_CONTAINS", value: { stringValue: new URL(venue.bookingUrl).hostname } } },
        ] } } } }),
      }));
      const bookingWindow = parseCintoiaWindow(config, account);
      assertBookingDate(date, bookingWindow);
      const [directory, indexResult] = await Promise.all([
        getCourtDirectory(account),
        providerCache.get(`cintoia:index:${account}`, 30000, () => fetchJson(`${STORE}/freeindex/${account}/indexes/public`)),
      ]);
      let url: string;
      try { url = parseIndex(indexResult.value, account, date); }
      catch (error) {
        if (error instanceof ProviderError && error.code === "unsupported_range") throw new ProviderError("unavailable", "Public availability for this date has not been published", bookingWindow);
        throw error;
      }
      const { value: raw } = await providerCache.get(`cintoia:blob:${url}`, 30000, () => fetchJson(url));
      const fetchedAt = new Date().toISOString();
      let partial = false;
      const slots = parseSlots(raw, directory, venue, date, fetchedAt, () => { partial = true; });
      return { provider: this.id, venueId: venue.id, status: partial ? "partial" : "ok", fetchedAt, bookingWindow, slots,
        ...(partial ? { error: { code: "unavailable" as const, message: "Some courts could not be identified in the public court directory" } } : {}) };
    });
  }
}
