import { createHash, randomBytes } from 'node:crypto';
import { db, env, response, userDb } from '@/lib/watches/server';
export async function GET(request: Request) {
  try { const { owner } = await userDb(request); const { data, error } = await db().from('telegram_accounts').select('owner_id').eq('owner_id', owner).maybeSingle(); if (error) throw error; return response({ linked: !!data }); } catch { return response({ error: 'Sign in required' }, 401); }
}
export async function POST(request: Request) {
  try {
    const { owner } = await userDb(request);
    const token = randomBytes(32).toString('base64url');
    const { error } = await db().from('telegram_links').upsert({ owner_id: owner, digest: createHash('sha256').update(token).digest('hex'), expires_at: new Date(Date.now() + 600000).toISOString() });
    if (error) throw error;
    return response({ url: `https://t.me/${env('TELEGRAM_BOT_USERNAME')}?start=${token}` });
  } catch { return response({ error: 'Could not create Telegram link' }, 400); }
}
export async function DELETE(request: Request) {
  try { const { owner } = await userDb(request); const client = db(); for (const table of ['telegram_links','telegram_accounts']) { const { error } = await client.from(table).delete().eq('owner_id',owner); if (error) throw error; } return response({ ok: true }); } catch { return response({ error: 'Could not unlink Telegram' }, 400); }
}
