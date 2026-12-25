import { randomBytes } from 'crypto';
import QRCode from 'qrcode';
import { currentUser, json } from '@/lib/server/auth';
import { sbAdmin } from '@/lib/supabase/admin';
import { tgBotName, tgToken, tgLoad } from '@/lib/server/tg';

/** Профильден: «Подключить Telegram» — бір реттік сілтеме t.me/<bot>?start=<код> (15 мин) */
export async function POST() {
  const me = await currentUser();
  if (!me) return json({ error: 'Войдите в CRM' }, 401);
  await tgLoad();
  if (!tgToken()) return json({ error: 'Telegram-бот ещё не настроен на сервере' }, 400);
  const code = randomBytes(12).toString('base64url');
  const admin = sbAdmin();
  await admin.from('tg_link_codes').delete().eq('user_id', me.id);
  await admin.from('tg_link_codes').insert({ code, user_id: me.id, tenant_id: me.tenant_id });
  const url = `https://t.me/${tgBotName()}?start=${code}`;
  // Телефонмен сканерлеу үшін QR (SVG)
  const qr = await QRCode.toString(url, { type: 'svg', margin: 1, width: 240, color: { dark: '#0f172a', light: '#ffffff' } });
  return json({ ok: true, url, qr });
}

/** Telegram-ды ажырату */
export async function DELETE() {
  const me = await currentUser();
  if (!me) return json({ error: 'Войдите в CRM' }, 401);
  await sbAdmin().from('profiles').update({ telegram_id: null }).eq('id', me.id);
  return json({ ok: true });
}
