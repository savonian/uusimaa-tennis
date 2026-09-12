import type { Venue } from "./domain";
import { cintoiaCategories } from "./venues";

// Calendar fallbacks retain every public parameter the provider actually supports.
// Cintoia's full calendar supports category links, but no public date/slot parameter.
export function venueCalendarUrl(venue: Venue, date: string): string {
  const url = new URL(venue.bookingUrl);
  if (venue.provider === "cintoia") url.searchParams.set(["martinmaki", "cherry"].includes(venue.id) ? "_c" : "_rcat", cintoiaCategories[venue.id][0]);
  if (venue.provider === "playfi") url.searchParams.set("BookingCalForm[p_pvm]", date);
  if (venue.provider === "esport") url.searchParams.set("cdate", date.split("-").reverse().join("."));
  return url.href;
}
