import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { db, env, response } from '@/lib/watches/server';
import { requestClientKey, takeRequestBudget } from '@/lib/request-limit';
import { verifyTelegramLogin } from '@/lib/watches/telegram-login';

export async function POST(request: Request) {
  try {
    const input = await request.json();
    if (input?.action === 'start') return await startBotLogin(request);
    if (typeof input?.token === 'string') return await exchangeBotLogin(input.token);
    const telegram = verifyTelegramLogin(input, env('TELEGRAM_BOT_TOKEN'));
    return createSession(telegram.id, telegram.name, telegram.username, telegram.digest, new Date((telegram.authDate + 300) * 1000));
  } catch {
    return response({ error: 'Telegram-kirjautuminen epäonnistui. Yritä uudelleen.' }, 400);
  }
}

async function startBotLogin(request: Request) {
  const budget = takeRequestBudget(`telegram-login:${requestClientKey(request.headers)}`, 1, Date.now(), 5, 10 * 60_000);
  if (!budget.allowed) return Response.json({ error: 'Liian monta yritystä. Odota hetki ja yritä uudelleen.' }, { status: 429, headers: { 'Retry-After': String(budget.retryAfterSeconds), 'Cache-Control': 'no-store' } });
  const username = env('TELEGRAM_BOT_USERNAME');
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username)) throw new Error('Invalid bot username');
  const admin = db();
  await admin.from('telegram_bot_logins').delete().lt('expires_at', new Date().toISOString());
  const { count, error: countError } = await admin.from('telegram_bot_logins').select('*', { count: 'exact', head: true }).is('consumed_at', null);
  if (countError || (count ?? 0) >= 500) throw countError || new Error('Login capacity reached');
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  const { error } = await admin.from('telegram_bot_logins').insert({ digest: digest(token), expires_at: expiresAt.toISOString() });
  if (error) throw error;
  return response({ token, botUrl: `https://t.me/${username}?start=login_${token}`, expiresAt: expiresAt.toISOString() });
}

async function exchangeBotLogin(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid login token');
  const admin = db();
  const now = new Date().toISOString();
  const { data: pending, error } = await admin.from('telegram_bot_logins').select('chat_id,expires_at,consumed_at').eq('digest', digest(token)).maybeSingle();
  if (error) throw error;
  if (!pending || pending.consumed_at || pending.expires_at <= now) return response({ error: 'Kirjautumislinkki on vanhentunut. Aloita uudelleen.' }, 410);
  if (!pending.chat_id) return response({ status: 'pending' }, 202);
  const session = await createSession(String(pending.chat_id), undefined, undefined);
  if (session.status !== 200) return session;
  const { data: consumed, error: consumeError } = await admin.from('telegram_bot_logins').update({ consumed_at: now }).eq('digest', digest(token)).is('consumed_at', null).gt('expires_at', now).select('digest').maybeSingle();
  if (consumeError) throw consumeError;
  if (!consumed) return response({ error: 'Kirjautumislinkki on jo käytetty.' }, 409);
  return session;
}

function digest(token: string) { return createHash('sha256').update(token).digest('hex'); }

async function createSession(id: string, name?: string, username?: string, nonceDigest?: string, nonceExpiry?: Date) {
    const admin = db();
    if (nonceDigest && nonceExpiry) {
      await admin.from('telegram_login_nonces').delete().lt('expires_at', new Date().toISOString());
      const { error: nonceError } = await admin.from('telegram_login_nonces').insert({ digest: nonceDigest, expires_at: nonceExpiry.toISOString() });
      if (nonceError) throw new Error('Telegram login was already used');
    }

    const { data: existing, error: existingError } = await admin.from('telegram_accounts').select('owner_id').eq('chat_id', id).maybeSingle();
    if (existingError) throw existingError;
    let email = `telegram-${id}@auth.kenttalle.invalid`;
    if (existing?.owner_id) {
      const { data: existingUser, error: existingUserError } = await admin.auth.admin.getUserById(existing.owner_id);
      if (existingUserError || !existingUser.user?.email) throw existingUserError || new Error('Existing Telegram owner is invalid');
      email = existingUser.user.email;
    }
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { data: { telegram_id: id, name, username } },
    });
    if (linkError || !link.properties.hashed_token) throw linkError || new Error('Session could not be created');

    const auth = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_ANON_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await auth.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'email' });
    if (error || !data.user || !data.session) throw error || new Error('Session could not be created');

    const { error: accountError } = await admin.from('telegram_accounts').upsert({ owner_id: data.user.id, chat_id: id });
    if (accountError) throw accountError;
    return response({
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at,
    });
}
