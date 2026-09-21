import { createHash } from 'node:crypto';
import { db, env, response, secretMatches } from '@/lib/watches/server';
export async function POST(request: Request) {
  if (!secretMatches(request.headers.get('x-telegram-bot-api-secret-token'), process.env.TELEGRAM_WEBHOOK_SECRET)) return response({ error: 'Unauthorized' }, 401);
  try {
    const body = await request.json(); const m = body.message;
    const updateId = Number.isSafeInteger(body.update_id) ? body.update_id : null;
    if (m?.chat?.type !== 'private' || m.from?.is_bot || m.from?.id !== m.chat.id) { console.info(JSON.stringify({ event: 'telegram_webhook', updateId, outcome: 'ignored' })); return response({ ok: true }); }
    const text = typeof m.text === 'string' ? m.text : '';
    const loginToken = text.match(/^\/start login_([A-Za-z0-9_-]{43})$/)?.[1];
    const linkToken = text.match(/^\/start ([A-Za-z0-9_-]{43})$/)?.[1];
    if (loginToken) {
      const { data, error } = await db().rpc('complete_telegram_bot_login', { p_digest: createHash('sha256').update(loginToken).digest('hex'), p_chat: String(m.chat.id) });
      if (error) throw error;
      if (data) {
        const sent = await fetch(`https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/sendMessage`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
          body: JSON.stringify({ chat_id: String(m.chat.id), text: 'Telegram on yhdistetty Kentälle-hakuvahtiin. Palaa selaimeen tallentamaan hakuvahti.' }),
        });
        if (!sent.ok) console.info(JSON.stringify({ event: 'telegram_login_confirmation', updateId, outcome: 'failed', status: sent.status }));
      }
      console.info(JSON.stringify({ event: 'telegram_webhook', updateId, outcome: data ? 'login_completed' : 'invalid_login' }));
    } else if (linkToken) {
      const { data, error } = await db().rpc('consume_telegram_link', { p_digest: createHash('sha256').update(linkToken).digest('hex'), p_chat: String(m.chat.id) });
      if (error) throw error;
      console.info(JSON.stringify({ event: 'telegram_webhook', updateId, outcome: data ? 'linked' : 'invalid_link' }));
    } else console.info(JSON.stringify({ event: 'telegram_webhook', updateId, outcome: 'ignored' }));
    return response({ ok: true });
  } catch { return response({ error: 'Webhook processing failed' }, 503); }
}
