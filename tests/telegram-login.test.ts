import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import test from 'node:test';
import { verifyTelegramLogin } from '../lib/watches/telegram-login';

const token = '123456789:abcdefghijklmnopqrstuvwxyzABCDEFGHI';
function signed(overrides: Record<string, string | number> = {}) {
  const payload: Record<string, string | number> = { id: 123456789, first_name: 'Test', username: 'tester', auth_date: 2_000_000_000, ...overrides };
  const data = Object.entries(payload).map(([key,value]) => `${key}=${value}`).sort().join('\n');
  const secret = createHash('sha256').update(token).digest();
  return { ...payload, hash: createHmac('sha256', secret).update(data).digest('hex') };
}

test('accepts a recent signed Telegram login payload', () => {
  const result = verifyTelegramLogin(signed(), token, 2_000_000_100);
  assert.equal(result.id, '123456789');
  assert.equal(result.username, 'tester');
});

test('rejects tampering, stale payloads and malformed ids', () => {
  assert.throws(() => verifyTelegramLogin({ ...signed(), first_name: 'Mallory' }, token, 2_000_000_100));
  assert.throws(() => verifyTelegramLogin(signed(), token, 2_000_000_301));
  assert.throws(() => verifyTelegramLogin(signed({ id: 'bad' }), token, 2_000_000_100));
});
