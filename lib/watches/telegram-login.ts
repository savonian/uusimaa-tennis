import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export type TelegramLoginPayload = {
  id: string | number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: string | number;
  hash: string;
};

const allowedKeys = new Set(['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date']);

export function verifyTelegramLogin(input: unknown, botToken: string, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!input || typeof input !== 'object' || botToken.length < 32) throw new Error('Invalid Telegram login');
  const payload = input as Record<string, unknown>;
  const id = typeof payload.id === 'number' ? String(payload.id) : typeof payload.id === 'string' ? payload.id : '';
  const authDate = typeof payload.auth_date === 'number' ? payload.auth_date : Number(payload.auth_date);
  const hash = typeof payload.hash === 'string' ? payload.hash.toLowerCase() : '';
  if (!/^\d{1,20}$/.test(id) || !Number.isInteger(authDate) || !/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid Telegram login');
  if (authDate > nowSeconds + 30 || nowSeconds - authDate > 300) throw new Error('Telegram login expired');

  const lines = Object.entries(payload)
    .filter(([key, value]) => allowedKeys.has(key) && value !== undefined && value !== null)
    .map(([key, value]) => `${key}=${String(value)}`)
    .sort();
  const secret = createHash('sha256').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(lines.join('\n')).digest();
  const actual = Buffer.from(hash, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error('Invalid Telegram login');

  return {
    id,
    authDate,
    digest: createHash('sha256').update(hash).digest('hex'),
    name: [payload.first_name, payload.last_name].filter(value => typeof value === 'string' && value).join(' ').slice(0, 160),
    username: typeof payload.username === 'string' ? payload.username.slice(0, 64) : '',
  };
}
