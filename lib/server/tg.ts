/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Telegram боты + Mini App (uCRM мобильді нұсқасы).
 * Токен тек серверде: TELEGRAM_BOT_TOKEN (/etc/safa-crm.env). Бот аты: TELEGRAM_BOT_USERNAME (әдепкі ucrmkz_bot).
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { sbAdmin } from '../supabase/admin';

/* Токен: сервер env (TELEGRAM_BOT_TOKEN) немесе Админ бетінен енгізілген (system_state 'tg_bot', тек сервер оқиды) */
let cache: { token: string; username: string; at: number } | null = null;
export async function tgLoad(force = false) {
  if (!force && cache && Date.now() - cache.at < 60_000) return cache;
  let token = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  let username = process.env.TELEGRAM_BOT_USERNAME?.trim() || '';
  if (!token) {
    const { data } = await sbAdmin().from('system_state').select('value').eq('key', 'tg_bot').maybeSingle();
    token = String((data as any)?.value?.token ?? '');
    username = username || String((data as any)?.value?.username ?? '');
  }
  cache = { token, username: (username || 'ucrmkz_bot').replace(/^@/, ''), at: Date.now() };
  return cache;
}
export const tgToken = () => cache?.token ?? process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
export const tgBotName = () => cache?.username ?? (process.env.TELEGRAM_BOT_USERNAME || 'ucrmkz_bot').replace(/^@/, '');
/** Вебхук құпиясы — токеннен шығарылады (бөлек айнымалы керек емес) */
export const tgHookSecret = () => (tgToken() ? createHash('sha256').update('ucrm-tg-hook:' + tgToken()).digest('hex').slice(0, 48) : '');

export async function tgApi(method: string, body: unknown) {
  const t = tgToken();
  if (!t) throw new Error('TELEGRAM_BOT_TOKEN не задан на сервере');
  const r = await fetch(`https://api.telegram.org/bot${t}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j: any = await r.json().catch(() => null);
  if (!j?.ok) throw new Error(`Telegram ${method}: ${j?.description ?? r.status}`);
  return j.result;
}

/** Mini App initData тексеру (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app) */
export function tgVerifyInit(initData: string, maxAgeSec = 24 * 3600): { id: number; first_name?: string; username?: string } | null {
  const t = tgToken();
  if (!t || !initData) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const dcs = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(t).digest();
  const calc = createHmac('sha256', secret).update(dcs).digest('hex');
  const a = Buffer.from(calc), b = Buffer.from(hash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (Date.now() / 1000 - Number(p.get('auth_date') || 0) > maxAgeSec) return null;
  try { return JSON.parse(p.get('user') || 'null'); } catch { return null; }
}

/** initData → uCRM қызметкері (байланған болса) */
export async function tgProfile(req: Request) {
  await tgLoad();
  const u = tgVerifyInit(req.headers.get('x-tg-init') || '');
  if (!u?.id) return { tg: null, profile: null as any };
  const { data } = await sbAdmin().from('profiles').select('id, full_name, role, tenant_id, is_active, email').eq('telegram_id', u.id).maybeSingle();
  return { tg: u, profile: data && data.is_active && data.tenant_id ? data : null };
}

/** Қызметкерге Telegram хабарлама (байланған болса), «Открыть» батырмасы Mini App-та сделканы ашады. Қатесі еленбейді. */
export async function tgNotify(userId: string | null | undefined, text: string, leadId?: number | null) {
  try {
    if (!userId) return;
    await tgLoad();
    if (!tgToken()) return;
    const { data } = await sbAdmin().from('profiles').select('telegram_id').eq('id', userId).maybeSingle();
    const chat = (data as any)?.telegram_id;
    if (!chat) return;
    const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://ucrm.kz').replace(/\/$/, '');
    await tgApi('sendMessage', {
      chat_id: chat,
      text: text.slice(0, 3500),
      disable_web_page_preview: true,
      ...(leadId ? { reply_markup: { inline_keyboard: [[{ text: '📂 Открыть сделку', web_app: { url: `${base}/tg?lead=${leadId}` } }]] } } : {}),
    });
  } catch { /* хабарлама жіберілмесе — CRM жұмысына әсер етпейді */ }
}
