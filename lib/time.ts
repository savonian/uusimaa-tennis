export const TIME_ZONE = "Europe/Helsinki";
// Product search limit; each provider independently enforces its public window.
export const SEARCH_DAYS = 30;
const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const clockFormat = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const helsinkiDate = (date = new Date()) => dayFormat.format(date);
export const helsinkiTime = (date: Date | string) => clockFormat.format(new Date(date));
export function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function minutes(value: string): number {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) && value !== "24:00") throw new Error("Invalid time");
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}
// Find the actual instant for a wall clock time, including DST transitions.
// Reject nonexistent and ambiguous times instead of silently moving a booking.
export function helsinkiInstant(date: string, time: string): string {
  if (!isDate(date)) throw new Error("Invalid date");
  const mins = minutes(time);
  if (mins === 1440) return helsinkiInstant(addDays(date, 1), "00:00");
  const nominal = Date.parse(`${date}T${time}:00Z`);
  const matches = [2, 3].map(offset => new Date(nominal - offset * 3600000))
    .filter(d => helsinkiDate(d) === date && helsinkiTime(d) === time);
  if (matches.length !== 1) throw new Error("Ambiguous or nonexistent Helsinki time");
  return matches[0].toISOString();
}
export function defaultSearch(now = new Date()) {
  const date = helsinkiDate(now);
  const m = minutes(helsinkiTime(now));
  if (m >= 22 * 60) return { date, startTime: `${String(Math.min(23, Math.floor(m / 60))).padStart(2, "0")}:${m % 60 >= 30 ? "30" : "00"}`, endTime: "24:00" };
  const start = m < 12 * 60 ? Math.max(7 * 60, Math.ceil(m / 30) * 30) : Math.ceil(m / 30) * 30;
  return { date, startTime: `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`, endTime: start >= 22 * 60 ? "24:00" : "22:00" };
}
