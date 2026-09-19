// Deliberately no provider transport. This contract is not evidence of Cintoia support.
export type BookingAuthorization = { ownerId: string; watchId: string; consentId: string; expiresAt: string; maximumTotalCents: number; currency: 'EUR' };
export type BookingIntent = { authorization: BookingAuthorization; venueId: string; courtId: string; start: string; end: string; idempotencyKey: string };
export type Quote = { totalCents: number; currency: 'EUR'; mandatoryFeesIncluded: boolean; expiresAt: string; personalized: boolean; requiresPaymentOrApproval: boolean };
export type BookingOutcome = { state: 'confirmed'; providerReservationId: string } | { state: 'rejected' | 'requires_user' | 'uncertain'; reason: string };
export interface BookingAdapter {
  readonly mode: 'dry-run' | 'live';
  quote(intent: BookingIntent): Promise<Quote>;
  reserve(intent: BookingIntent, quote: Quote): Promise<BookingOutcome>;
  reconcile(intent: BookingIntent): Promise<BookingOutcome>;
}
export function authorizeDryRun(intent: BookingIntent, quote: Quote, context: { enabled: boolean; ownerId: string; watchAlreadySucceeded: boolean; conflictingBooking: boolean; unresolvedAttempt: boolean }, now = Date.now()) {
  const a = intent.authorization;
  if (!context.enabled || context.ownerId !== a.ownerId || !a.consentId || Date.parse(a.expiresAt) <= now || !Number.isFinite(Date.parse(a.expiresAt))) throw new Error('Authorization unavailable');
  if (context.watchAlreadySucceeded || context.conflictingBooking || context.unresolvedAttempt) throw new Error('Booking conflict or reconciliation required');
  if (!quote.personalized || !quote.mandatoryFeesIncluded || quote.currency !== a.currency || !Number.isSafeInteger(quote.totalCents) || quote.totalCents < 0 || !Number.isSafeInteger(a.maximumTotalCents) || quote.totalCents > a.maximumTotalCents || Date.parse(quote.expiresAt) <= now || !Number.isFinite(Date.parse(quote.expiresAt))) throw new Error('Authoritative total price required');
  if (quote.requiresPaymentOrApproval) throw new Error('User action required');
}
export class DisabledBookingAdapter implements BookingAdapter {
  readonly mode = 'dry-run' as const;
  async quote(): Promise<Quote> { throw new Error('Cintoia authenticated quote is unverified'); }
  async reserve(): Promise<BookingOutcome> { return { state:'rejected',reason:'Real booking is disabled' }; }
  async reconcile(): Promise<BookingOutcome> { return { state:'uncertain',reason:'Authoritative provider verification is not integrated' }; }
}
