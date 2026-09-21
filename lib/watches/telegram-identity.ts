type Identity = {
  provider?: string;
  provider_id?: string;
  identity_data?: Record<string, unknown>;
};

export function telegramChatId(user: { identities?: Identity[] | null }) {
  const identity = user.identities?.find(item => item.provider === 'custom:telegram');
  if (!identity) return null;
  const value = identity.provider_id || identity.identity_data?.id || identity.identity_data?.sub;
  const chatId = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : '';
  return /^\d{1,20}$/.test(chatId) ? chatId : null;
}
