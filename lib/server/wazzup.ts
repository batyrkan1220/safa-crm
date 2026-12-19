/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Wazzup (wazzup24.com) API v3 — WhatsApp, Telegram, Instagram, VK, Avito, MAX арналары бір кілтпен.
 * Құжат: https://wazzup24.ru/help/api-ru/
 * Біздегі беседа идентификаторы: "<wazzupChannelId>|<chatType>|<chatId>" — жауап беру үшін үшеуі де керек.
 */
const API = 'https://api.wazzup24.com/v3';

export const wzChatKey = (channelId: string, chatType: string, chatId: string) => `${channelId}|${chatType}|${chatId}`;
export function wzParseChat(key: string) {
  const [channelId, chatType, ...rest] = key.split('|');
  return { channelId, chatType, chatId: rest.join('|') };
}

async function call(apiKey: string, method: string, path: string, body?: unknown) {
  const r = await fetch(API + path, {
    method,
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let j: any = null;
  try { j = text ? JSON.parse(text) : null; } catch { j = text; }
  if (!r.ok) throw new Error(j?.description || j?.error || `Wazzup HTTP ${r.status}`);
  return j;
}

/** Wazzup аккаунтындағы арналар тізімі */
export async function wzChannels(apiKey: string) {
  const list = await call(apiKey, 'GET', '/channels');
  return (Array.isArray(list) ? list : []).map((c: any) => ({
    channelId: c.channelId, transport: c.transport, plainId: c.plainId, state: c.state, name: c.name ?? null,
  }));
}

/** Вебхук адресін тіркеу (Wazzup алдымен {test:true} жібереді — біз 200 қайтарамыз) */
export async function wzSetWebhook(apiKey: string, uri: string) {
  return call(apiKey, 'PATCH', '/webhooks', {
    webhooksUri: uri,
    subscriptions: { messagesAndStatuses: true, contactsAndDealsCreation: false, channelsUpdates: true },
  });
}

/** Хабар жіберу: мәтін және/немесе файлдар (Wazzup бір хабарда не мәтін, не файл қабылдайды) */
export async function wzSend(apiKey: string, chatKey: string, text: string, attachments: { url: string; name?: string }[], crmUserId?: string | null) {
  const { channelId, chatType, chatId } = wzParseChat(chatKey);
  let id: string | null = null;
  const base: any = { channelId, chatType, chatId, ...(crmUserId ? { crmUserId } : {}) };
  if (text) {
    const j = await call(apiKey, 'POST', '/message', { ...base, text, crmMessageId: crypto.randomUUID() });
    id = j?.messageId ?? id;
  }
  for (const a of attachments) {
    const j = await call(apiKey, 'POST', '/message', { ...base, contentUri: a.url, crmMessageId: crypto.randomUUID() });
    id = j?.messageId ?? id;
  }
  return id;
}

/** Бірінші болып жазу: телефон бойынша WhatsApp беседасының кілті */
export function wzKeyForPhone(channelId: string, transport: string, phone: string) {
  const digits = phone.replace(/\D/g, '');
  const chatType = transport === 'wapi' || transport === 'whatsapp' ? 'whatsapp' : transport;
  return wzChatKey(channelId, chatType, digits);
}
