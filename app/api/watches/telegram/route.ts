import { db, response, userDb } from '@/lib/watches/server';
import { telegramChatId } from '@/lib/watches/telegram-identity';
export async function GET(request: Request) {
  try { const { owner } = await userDb(request); const { data, error } = await db().from('telegram_accounts').select('owner_id').eq('owner_id', owner).maybeSingle(); if (error) throw error; return response({ linked: !!data }); } catch { return response({ error: 'Sign in required' }, 401); }
}
export async function POST(request: Request) {
  try {
    const { owner, user } = await userDb(request);
    const chatId = telegramChatId(user);
    if (!chatId) {
      const { data, error } = await db().from('telegram_accounts').select('owner_id').eq('owner_id', owner).maybeSingle();
      if (error) throw error;
      return response({ linked: !!data });
    }
    const client = db();
    const { error } = await client.from('telegram_accounts').upsert({ owner_id: owner, chat_id: chatId });
    if (error) throw error;
    await client.from('telegram_links').delete().eq('owner_id', owner);
    return response({ linked: true });
  } catch { return response({ error: 'Could not verify Telegram identity' }, 400); }
}
export async function DELETE(request: Request) {
  try { const { owner } = await userDb(request); const client = db(); for (const table of ['telegram_links','telegram_accounts']) { const { error } = await client.from(table).delete().eq('owner_id',owner); if (error) throw error; } return response({ ok: true }); } catch { return response({ error: 'Could not unlink Telegram' }, 400); }
}
