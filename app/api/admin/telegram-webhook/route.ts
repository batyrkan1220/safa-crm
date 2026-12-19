import { randomBytes } from 'crypto';
import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';

/** Telegram ботқа webhook орнату */
export async function POST(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const { channel_id } = await req.json();
  const admin = tdb(me.tenant_id);
  const { data: ch } = await admin.from('channels').select('*').eq('id', channel_id).single();
  if (!ch?.config?.bot_token) return json({ error: 'Нет токена' }, 400);
  const secret = ch.config.secret ?? randomBytes(16).toString('hex');
  if (!ch.config.secret) await admin.from('channels').update({ config: { ...ch.config, secret } }).eq('id', ch.id);
  const base = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;
  const r = await fetch(`https://api.telegram.org/bot${ch.config.bot_token}/setWebhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: `${base}/api/webhooks/telegram/${ch.id}`, secret_token: secret, allowed_updates: ['message', 'edited_message', 'business_message'] }),
  });
  return json(await r.json());
}
