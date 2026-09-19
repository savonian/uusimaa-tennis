import type { CourtSlot } from '../domain';
import { helsinkiDate, helsinkiTime } from '../time';
export type Delivery = { outcome: 'sent' | 'retry' | 'failed' | 'unknown'; messageId?: string; retrySeconds?: number };
export interface NotificationAdapter { send(destination: string, slot: CourtSlot): Promise<Delivery> }
export function notificationText(s: CourtSlot) {
  return `${s.venueName} — ${s.courtName}\n${helsinkiDate(new Date(s.start))} ${helsinkiTime(s.start)}–${helsinkiTime(s.end)} (Europe/Helsinki)\n${s.durationMinutes} min · ${s.price === undefined ? 'price unavailable' : `${s.price.toFixed(2)} EUR total (observed)`}\nChecked: ${helsinkiDate(new Date(s.fetchedAt))} ${helsinkiTime(s.fetchedAt)} Europe/Helsinki\n${s.bookingUrl}\nThe court is not reserved. Confirm availability and final price with the provider.`;
}
export class TelegramAdapter implements NotificationAdapter {
  constructor(private token: string, private transport: typeof fetch = fetch) {}
  async send(chat: string, slot: CourtSlot): Promise<Delivery> {
    try {
      const r = await this.transport(`https://api.telegram.org/bot${this.token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: notificationText(slot), link_preview_options: { is_disabled: true } }), signal: AbortSignal.timeout(8000), redirect: 'error' });
      const body = await r.json();
      if (r.ok && body.ok === true && body.result?.message_id) return { outcome: 'sent', messageId: String(body.result.message_id) };
      if (body.ok === false && body.error_code === 429) return { outcome: 'retry', retrySeconds: Math.max(60, Math.min(86400, Number(body.parameters?.retry_after) || 60)) };
      if (body.ok === false && r.status >= 400 && r.status < 500) return { outcome: 'failed' };
      return { outcome: 'unknown' };
    } catch { return { outcome: 'unknown' }; }
  }
}
