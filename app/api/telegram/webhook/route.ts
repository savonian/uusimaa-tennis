import { createHash } from 'node:crypto';
import { db, response, secretMatches } from '@/lib/watches/server';
export async function POST(request: Request) {
  if (!secretMatches(request.headers.get('x-telegram-bot-api-secret-token'), process.env.TELEGRAM_WEBHOOK_SECRET)) return response({ error: 'Unauthorized' }, 401);
  try {
    const body = await request.json(); const m = body.message;
    const updateId = Number.isSafeInteger(body.update_id) ? body.update_id : null;
    if (m?.chat?.type !== 'private' || m.from?.is_bot || m.from?.id !== m.chat.id) { console.info(JSON.stringify({ event: 'telegram_webhook', updateId, outcome: 'ignored' })); return response({ ok: true }); }
    const token = typeof m.text === 'string' && m.text.match(/^\/start ([A-Za-z0-9_-]{43})$/)?.[1];
    if (token) { const { data, error } = await db().rpc('consume_telegram_link', { p_digest: createHash('sha256').update(token).digest('hex'), p_chat: String(m.chat.id) }); if (error) throw error; console.info(JSON.stringify({ event: 'telegram_webhook', updateId, outcome: data ? 'linked' : 'invalid_link' })); }
    else console.info(JSON.stringify({ event: 'telegram_webhook', updateId, outcome: 'ignored' }));
    return response({ ok: true });
  } catch { return response({ error: 'Webhook processing failed' }, 503); }
}
