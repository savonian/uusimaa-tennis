import type { CourtSlot, VenueResult } from '../domain';
import { addDays, helsinkiDate, helsinkiInstant, isDate, minutes } from '../time';
import { venues } from '../venues';

export type WatchSpec = { venueIds: string[]; courtIds: string[]; firstDate: string; lastDate: string; startTime: string; endTime: string; durationMinutes: number; maxTotalPrice: number | null; expiresAt: string; notifyExisting: boolean; notifications: boolean };
export type Watch = { id: string; owner_id: string; spec: WatchSpec; paused: boolean };
export type WatchScopeStatus = { watch_id: string; scope: string; last_attempt_at: string; last_success_at: string | null; status: 'ok' | 'error' | 'partial' | 'stale'; error_code: string | null };
export type CoverageState = 'waiting' | 'current' | 'stale' | 'error';
export function coverageState(item: WatchScopeStatus | undefined, now: number, staleAfterSeconds: number): CoverageState {
  if (!item) return 'waiting';
  if (item.status !== 'ok') return 'error';
  if (!item.last_success_at) return 'waiting';
  return now - Date.parse(item.last_success_at) > staleAfterSeconds * 1000 ? 'stale' : 'current';
}
export function expectedWatchScopes(watch: Watch): string[] {
  const scopes: string[] = [];
  for (let date = watch.spec.firstDate; date <= watch.spec.lastDate; date = addDays(date, 1)) for (const venue of watch.spec.venueIds) scopes.push(`${venue}:${date}`);
  return scopes;
}
export function validateWatch(value: unknown, now = new Date()): WatchSpec {
  if (!value || typeof value !== 'object') throw new Error('Invalid watch');
  const s = value as WatchSpec;
  if (!Array.isArray(s.venueIds) || !s.venueIds.length || s.venueIds.length > venues.length || s.venueIds.some(id => !venues.some(v => v.id === id)) || new Set(s.venueIds).size !== s.venueIds.length) throw new Error('Choose venues');
  if (!Array.isArray(s.courtIds) || s.courtIds.length > 100 || s.courtIds.some(id => typeof id !== 'string' || id.length > 150)) throw new Error('Invalid courts');
  if (!isDate(s.firstDate) || !isDate(s.lastDate) || s.firstDate < helsinkiDate(now) || s.lastDate < s.firstDate || s.lastDate > addDays(helsinkiDate(now), 30) || s.lastDate > addDays(s.firstDate, 6)) throw new Error('Choose up to seven days within the next 30 days');
  if (minutes(s.startTime) >= minutes(s.endTime) || !Number.isInteger(s.durationMinutes) || s.durationMinutes < 30 || s.durationMinutes > 240) throw new Error('Invalid time or duration');
  for (let d = s.firstDate; d <= s.lastDate; d = addDays(d, 1)) {
    if (Date.parse(helsinkiInstant(d, s.endTime)) - Date.parse(helsinkiInstant(d, s.startTime)) < s.durationMinutes * 60000) throw new Error('Duration exceeds time window');
  }
  if (s.maxTotalPrice !== null && (typeof s.maxTotalPrice !== 'number' || !Number.isFinite(s.maxTotalPrice) || s.maxTotalPrice < 0 || s.maxTotalPrice > 1000)) throw new Error('Invalid maximum total price');
  if (!Number.isFinite(Date.parse(s.expiresAt)) || Date.parse(s.expiresAt) <= +now || Date.parse(s.expiresAt) > Date.parse(helsinkiInstant(s.lastDate, '24:00'))) throw new Error('Invalid expiry');
  if (typeof s.notifyExisting !== 'boolean' || typeof s.notifications !== 'boolean') throw new Error('Choose notification preferences');
  return { venueIds: s.venueIds, courtIds: s.courtIds, firstDate: s.firstDate, lastDate: s.lastDate, startTime: s.startTime, endTime: s.endTime, durationMinutes: s.durationMinutes, maxTotalPrice: s.maxTotalPrice, expiresAt: new Date(s.expiresAt).toISOString(), notifyExisting: s.notifyExisting, notifications: s.notifications };
}
export const slotKey = (s: CourtSlot) => [s.provider, s.venueId, s.courtId, s.start, s.end].join('|');
export function fresh(result: VenueResult, now: number) {
  return result.status === 'ok' && result.cache !== 'stale' && !!result.fetchedAt && now - Date.parse(result.fetchedAt) >= 0 && now - Date.parse(result.fetchedAt) <= 30000 && result.slots.every(s => now - Date.parse(s.fetchedAt) >= 0 && now - Date.parse(s.fetchedAt) <= 30000);
}
export function matches(w: Watch, result: VenueResult, date: string, now = Date.now()): CourtSlot[] {
  const s = w.spec;
  if (w.paused || Date.parse(s.expiresAt) <= now || date < s.firstDate || date > s.lastDate || !fresh(result, now)) return [];
  let start: number, end: number;
  try { start = Date.parse(helsinkiInstant(date, s.startTime)); end = Date.parse(helsinkiInstant(date, s.endTime)); } catch { return []; }
  return result.slots.filter(slot => {
    const venue = venues.find(v => v.id === slot.venueId);
    let trusted = false;
    try { const url = new URL(slot.bookingUrl); trusted = !!venue && url.origin === new URL(venue.bookingUrl).origin && !url.username && !url.password; } catch {}
    return trusted && s.venueIds.includes(slot.venueId) && (!s.courtIds.length || s.courtIds.includes(`${slot.venueId}:${slot.courtId}`)) &&
      Date.parse(slot.start) > now && Date.parse(slot.start) >= start && Date.parse(slot.end) <= end &&
      slot.durationMinutes === s.durationMinutes && Date.parse(slot.end) - Date.parse(slot.start) === s.durationMinutes * 60000 &&
      now - Date.parse(slot.fetchedAt) >= 0 && now - Date.parse(slot.fetchedAt) <= 30000 &&
      (s.maxTotalPrice === null || (slot.price !== undefined && Number.isFinite(slot.price) && slot.price >= 0 && slot.price <= s.maxTotalPrice));
  });
}
