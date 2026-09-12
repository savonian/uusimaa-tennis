import type { BookingWindow, FailureCode } from "../domain";
export class ProviderError extends Error {
  constructor(public code: FailureCode, message: string, public bookingWindow?: BookingWindow) { super(message); }
}
export function assertBookingDate(date: string, window: BookingWindow) {
  if (date < window.firstDate || date > window.lastDate) throw new ProviderError("unsupported_range", "Date is outside the public booking calendar", window);
}
export function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ProviderError("response_changed", `${label}: expected object`);
  return value as Record<string, unknown>;
}
export function text(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 500) throw new ProviderError("response_changed", `${label}: expected text`);
  return value;
}
