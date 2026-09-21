import { createClient } from '@supabase/supabase-js';
import { db, env, response } from '@/lib/watches/server';
import { verifyTelegramLogin } from '@/lib/watches/telegram-login';

export async function POST(request: Request) {
  try {
    const telegram = verifyTelegramLogin(await request.json(), env('TELEGRAM_BOT_TOKEN'));
    const admin = db();
    await admin.from('telegram_login_nonces').delete().lt('expires_at', new Date().toISOString());
    const { error: nonceError } = await admin.from('telegram_login_nonces').insert({
      digest: telegram.digest,
      expires_at: new Date((telegram.authDate + 300) * 1000).toISOString(),
    });
    if (nonceError) throw new Error('Telegram login was already used');

    const email = `telegram-${telegram.id}@auth.kenttalle.invalid`;
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { data: { telegram_id: telegram.id, name: telegram.name, username: telegram.username } },
    });
    if (linkError || !link.properties.hashed_token) throw linkError || new Error('Session could not be created');

    const auth = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_ANON_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await auth.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'email' });
    if (error || !data.user || !data.session) throw error || new Error('Session could not be created');

    const { error: accountError } = await admin.from('telegram_accounts').upsert({ owner_id: data.user.id, chat_id: telegram.id });
    if (accountError) throw accountError;
    return response({
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at,
    });
  } catch {
    return response({ error: 'Telegram-kirjautuminen epäonnistui. Yritä uudelleen.' }, 400);
  }
}
