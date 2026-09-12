import type { BookingWindow } from "../domain";
import { isDate } from "../time";
import { ProviderError } from "./errors";

export function finnishDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{2}\.\d{2}\.\d{4}$/.test(value)) throw new ProviderError("response_changed", "Invalid public calendar date");
  const date = value.split(".").reverse().join("-");
  if (!isDate(date)) throw new ProviderError("response_changed", "Invalid public calendar date");
  return date;
}
export function bookingWindow(firstDate: string, lastDate: string): BookingWindow {
  if (firstDate > lastDate) throw new ProviderError("response_changed", "Invalid public calendar window");
  return { firstDate, lastDate };
}
