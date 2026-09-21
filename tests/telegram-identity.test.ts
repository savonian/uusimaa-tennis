import { test } from 'node:test';
import assert from 'node:assert/strict';
import { telegramChatId } from '../lib/watches/telegram-identity';

test('Telegram delivery identity comes only from the verified custom provider', () => {
  assert.equal(telegramChatId({ identities: [{ provider: 'custom:telegram', provider_id: '123456789' }] }), '123456789');
  assert.equal(telegramChatId({ identities: [{ provider: 'email', provider_id: '123456789' }] }), null);
  assert.equal(telegramChatId({ identities: [{ provider: 'custom:telegram', provider_id: 'not-a-chat' }] }), null);
  assert.equal(telegramChatId({ identities: [{ provider: 'custom:telegram', identity_data: { id: 987654321 } }] }), '987654321');
});
