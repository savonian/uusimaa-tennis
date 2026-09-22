import type { Venue } from "./domain";
export const venues: Venue[] = [
  { id: "laajasalo", name: "Laajasalon Tennishallit", city: "Helsinki · Laajasalo", provider: "playfi", bookingUrl: "https://play.fi/laajasalo/booking/booking-calendar" },
  { id: "targa", name: "Grani Tennis / Targa Arena", city: "Espoo · Ymmersta / Kauniainen", provider: "cintoia", bookingUrl: "https://targaarena.cintoia.com/" },
  { id: "tennispuisto", name: "Tapiolan Tennispuisto", city: "Espoo · Tapiola", provider: "cintoia", bookingUrl: "https://tennispuisto.cintoia.com/" },
  { id: "rosegarden", name: "Rosegarden", city: "Espoo · Laajalahti", provider: "cintoia", bookingUrl: "https://rosegarden.cintoia.com/" },
  { id: "martinmaki", name: "Martinmäen Tenniskeskus", city: "Espoo · Martinmäki", provider: "cintoia", bookingUrl: "https://evs.feel.cintoia.com/" },
  { id: "cherry", name: "Cherry Arena", city: "Espoo · Martinmäki", provider: "cintoia", bookingUrl: "https://evs.feel.cintoia.com/" },
  { id: "smash", name: "Smash Center", city: "Helsinki · Myllypuro", provider: "playfi", bookingUrl: "https://play.fi/smashcenter/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=1" },
  { id: "olari", name: "Smash Olari", city: "Espoo · Olari", provider: "playfi", bookingUrl: "https://play.fi/smashcenter/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=7" },
  { id: "esport", name: "Esport Center", city: "Espoo · Niittykumpu", provider: "esport", bookingUrl: "https://varaus.esportcenter.fi/varaus/index.php?func=mod_rc_v2&pageId=3" },
];
export const cintoiaAccounts: Record<string, string> = {
  targa: "kauniaistenurheilupuisto-9WQB1q2Z",
  tennispuisto: "tennispuisto-rTVILEOT",
  rosegarden: "rosegarden-PIYZk2Bv",
  martinmaki: "evs-4FD8m7rCa7wOuCADvzZZ",
  cherry: "evs-4FD8m7rCa7wOuCADvzZZ",
};
export const cintoiaCategories: Record<string, string[]> = {
  targa: ["tennis", "ulkotennis"],
  tennispuisto: ["sisätennis", "ulkotennis"],
  rosegarden: ["tennis"],
  martinmaki: ["tennis martinmäki"],
  cherry: ["tennis aktia"],
};
export const cintoiaExcludedResources: Record<string, string[]> = {
  tennispuisto: ["HMC1t3gofjjIcQ9e4vLK"], // Practice court without full court markings.
  cherry: ["J9u2JVBuzXlQS6Si7ZQp"], // Ball machine hire does not include a court.
};
