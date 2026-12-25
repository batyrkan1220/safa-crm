/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * GREEN-API (green-api.com) — WhatsApp нөмірін QR арқылы қосу.
 * Құжат: https://green-api.com/docs/
 * Сұраныс: {apiUrl}/waInstance{idInstance}/{method}/{apiTokenInstance}
 * Біздегі беседа идентификаторы — Green API chatId: "77001234567@c.us".
 */

export interface GaConfig {
  api_url?: string;
  media_url?: string;
  id_instance?: string;
  api_token?: string;
  secret?: string;
  state?: string;
  phone?: string;
  responsible_ids?: string[];
}

const DEFAULT_API = 'https://api.green-api.com';

function base(cfg: GaConfig) {
  const url = (cfg.api_url || DEFAULT_API).trim().replace(/\/+$/, '');
  if (!/^https:\/\/[\w.-]+$/i.test(url)) throw new Error('Green API: неверный apiUrl (пример: https://7105.api.greenapi.com)');
  if (!/^\d{6,}$/.test(String(cfg.id_instance ?? '').trim())) throw new Error('Green API: неверный idInstance');
  if (!String(cfg.api_token ?? '').trim()) throw new Error('Green API: не указан apiTokenInstance');
  return { url, id: String(cfg.id_instance).trim(), token: String(cfg.api_token).trim() };
}

/** GREEN-API әдісін шақыру (қате болса — түсінікті мәтінмен Error) */
export async function gaCall(cfg: GaConfig, method: string, body?: unknown, httpMethod?: 'GET' | 'POST') {
  const b = base(cfg);
  const m = httpMethod ?? (body === undefined ? 'GET' : 'POST');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let r: Response;
  try {
    r = await fetch(`${b.url}/waInstance${b.id}/${method}/${b.token}`, {
      method: m,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? 'Green API: нет ответа (таймаут)' : `Green API: ${e?.message ?? 'сеть недоступна'}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await r.text();
  let j: any = null;
  try { j = text ? JSON.parse(text) : null; } catch { j = text; }
  if (r.status === 401 || r.status === 403) throw new Error('Green API: неверный idInstance или apiTokenInstance');
  if (r.status === 466) throw new Error('Green API: исчерпан лимит тарифа (оплатите инстанс)');
  if (r.status === 429) throw new Error('Green API: слишком много запросов, повторите позже');
  if (!r.ok) throw new Error(`Green API: ${j?.message || j?.error || (typeof j === 'string' && j) || 'HTTP ' + r.status}`.slice(0, 300));
  return j;
}

/** Телефон → chatId ("8 700 123-45-67" → "77001234567@c.us") */
export function gaChatId(phone: string) {
  let d = String(phone).replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1);
  if (d.length === 10) d = '7' + d;
  return `${d}@c.us`;
}
/** chatId → телефон цифрлары (топ чаттарда — null) */
export function gaPhone(chatId: string) {
  return /@c\.us$/.test(chatId) ? chatId.replace(/@c\.us$/, '').replace(/\D/g, '') : null;
}

/** Инстанс күйі: authorized / notAuthorized / blocked / starting / yellowCard / sleepMode */
export async function gaState(cfg: GaConfig): Promise<string> {
  const j = await gaCall(cfg, 'getStateInstance');
  return String(j?.stateInstance ?? 'unknown');
}

/** QR-код (base64 PNG) немесе «уже авторизован» */
export async function gaQr(cfg: GaConfig): Promise<{ type: string; message: string }> {
  const j = await gaCall(cfg, 'qr');
  return { type: String(j?.type ?? 'error'), message: String(j?.message ?? '') };
}

/** Қосылған нөмір (авторизацияланған болса) */
export async function gaPhoneOfInstance(cfg: GaConfig): Promise<string | null> {
  try {
    const j = await gaCall(cfg, 'getWaSettings');
    return j?.phone ? String(j.phone).replace(/\D/g, '') : null;
  } catch {
    return null;
  }
}

/* ── Серіктес (Partner) API: инстансты CRM-нің өзі жасайды/жояды, төлем — серіктес аккаунтынан ── */
const PARTNER_URL = () => (process.env.GREEN_API_PARTNER_URL || 'https://api.green-api.com').trim().replace(/\/+$/, '');
export const gaPartnerEnabled = () => !!process.env.GREEN_API_PARTNER_TOKEN?.trim();

async function partnerCall(method: string, body: unknown) {
  const token = process.env.GREEN_API_PARTNER_TOKEN?.trim();
  if (!token) throw new Error('Green API: партнёрский токен не настроен на сервере');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const r = await fetch(`${PARTNER_URL()}/partner/${method}/${token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    const j: any = await r.json().catch(() => null);
    // Қате де HTTP 200 болып келеді: {"code":401,"description":"Unauthorized"}
    if (!r.ok || (j && typeof j.code === 'number' && j.code >= 400)) throw new Error(`Green API (partner): ${j?.description || j?.message || 'HTTP ' + r.status}`);
    return j;
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? 'Green API (partner): нет ответа' : e.message);
  } finally {
    clearTimeout(timer);
  }
}

/** Жаңа инстанс: вебхук пен хабарлама баптаулары бірден беріледі */
export async function gaPartnerCreate(name: string, webhookUrl: string, token: string) {
  const j = await partnerCall('createInstance', {
    name: name.slice(0, 100),
    webhookUrl,
    webhookUrlToken: token,
    incomingWebhook: 'yes',
    outgoingWebhook: 'yes',
    outgoingMessageWebhook: 'yes',
    outgoingAPIMessageWebhook: 'yes',
    stateWebhook: 'yes',
    incomingCallWebhook: 'yes',
    markIncomingMessagesReadedOnReply: 'yes',
  });
  if (!j?.idInstance || !j?.apiTokenInstance) throw new Error('Green API (partner): инстанс не создан');
  return {
    id_instance: String(j.idInstance),
    api_token: String(j.apiTokenInstance),
    api_url: String(j.apiUrl || 'https://api.green-api.com').replace(/\/+$/, ''),
    media_url: String(j.mediaUrl || j.apiUrl || '').replace(/\/+$/, ''),
  };
}

/** Инстансты жою (төлем тоқтайды) */
export async function gaPartnerDelete(idInstance: string | number) {
  return partnerCall('deleteInstanceAccount', { idInstance: Number(idInstance) });
}

/** Вебхук пен хабарламаларды баптау (инстанс қайта жүктеледі, 5 мин ішінде күшіне енеді) */
export async function gaSetup(cfg: GaConfig, webhookUrl: string, token: string) {
  return gaCall(cfg, 'setSettings', {
    webhookUrl,
    webhookUrlToken: token,
    incomingWebhook: 'yes',
    outgoingWebhook: 'yes',
    outgoingMessageWebhook: 'yes',
    outgoingAPIMessageWebhook: 'yes',
    stateWebhook: 'yes',
    incomingCallWebhook: 'yes',
    markIncomingMessagesReadedOnReply: 'yes',
  });
}

/** Хабар жіберу: мәтін және/немесе файлдар. Соңғы хабардың idMessage қайтарады. */
export async function gaSend(cfg: GaConfig, chatId: string, text: string, attachments: { url: string; name?: string; mime?: string }[] = []) {
  let id: string | null = null;
  if (text) {
    const j = await gaCall(cfg, 'sendMessage', { chatId, message: text.slice(0, 20000) });
    id = j?.idMessage ?? id;
  }
  for (const a of attachments) {
    if (!a?.url) continue;
    const fileName = (a.name || a.url.split('/').pop()?.split('?')[0] || 'file').slice(0, 200);
    const j = await gaCall(cfg, 'sendFileByUrl', { chatId, urlFile: a.url, fileName });
    id = j?.idMessage ?? id;
  }
  return id;
}

/** Клиент фотосы (болмаса — null) */
export async function gaAvatar(cfg: GaConfig, chatId: string): Promise<string | null> {
  try {
    const j = await gaCall(cfg, 'getAvatar', { chatId });
    return j?.urlAvatar || null;
  } catch {
    return null;
  }
}

/** Кіріс хабардың мәтіні мен файлы (messageData-дан) */
export function gaContent(md: any): { text: string; file?: { url: string; name: string; mime?: string } } {
  const t = md?.typeMessage;
  const fd = md?.fileMessageData;
  if (t === 'textMessage') return { text: md?.textMessageData?.textMessage ?? '' };
  if (t === 'extendedTextMessage' || t === 'quotedMessage') return { text: md?.extendedTextMessageData?.text ?? md?.textMessageData?.textMessage ?? '' };
  if (fd?.downloadUrl) {
    const name = fd.fileName || fd.downloadUrl.split('/').pop()?.split('?')[0] || t;
    return { text: fd.caption ?? '', file: { url: fd.downloadUrl, name, mime: fd.mimeType } };
  }
  if (t === 'locationMessage') {
    const l = md?.locationMessageData ?? {};
    return { text: `📍 ${l.nameLocation || 'Геолокация'}${l.latitude ? ` https://maps.google.com/?q=${l.latitude},${l.longitude}` : ''}` };
  }
  if (t === 'contactMessage') return { text: `👤 Контакт: ${md?.contactMessageData?.displayName ?? ''}` };
  if (t === 'reactionMessage') return { text: `${md?.extendedTextMessageData?.text ?? '👍'} (реакция)` };
  if (t === 'pollMessage') return { text: `📊 Опрос: ${md?.pollMessageData?.name ?? ''}` };
  if (t === 'stickerMessage') return { text: '[стикер]' };
  return { text: t ? `[${t}]` : '' };
}
