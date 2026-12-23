/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomBytes } from 'crypto';
import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { gaPhoneOfInstance, gaQr, gaSetup, gaState } from '@/lib/server/greenapi';

/**
 * Green API арнасын басқару (тек әкімші):
 *  action=connect — кілтті тексеру, вебхукты тіркеу, күйін сақтау
 *  action=qr      — QR-код (WhatsApp → Связанные устройства арқылы сканерлеу)
 *  action=state   — күйін жаңарту
 */
export async function POST(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const { channel_id, action = 'connect' } = await req.json().catch(() => ({}));
  if (!channel_id) return json({ error: 'Не указан канал' }, 400);
  const admin = tdb(me.tenant_id);
  const { data: ch } = await admin.from('channels').select('*').eq('id', channel_id).eq('kind', 'green_api').maybeSingle();
  if (!ch) return json({ error: 'Канал не найден' }, 404);
  const cfg = ch.config ?? {};
  try {
    if (action === 'qr') {
      const q = await gaQr(cfg);
      if (q.type === 'alreadyLogged') {
        const phone = (await gaPhoneOfInstance(cfg)) ?? cfg.phone ?? null;
        await admin.from('channels').update({ config: { ...cfg, state: 'authorized', phone } }).eq('id', ch.id);
        return json({ ok: true, authorized: true, phone });
      }
      if (q.type !== 'qrCode') return json({ ok: false, error: q.message || 'QR пока недоступен — подождите несколько секунд' });
      return json({ ok: true, qr: q.message });
    }

    const state = await gaState(cfg);
    const phone = state === 'authorized' ? await gaPhoneOfInstance(cfg) : null;
    if (action === 'state') {
      await admin.from('channels').update({ config: { ...cfg, state, ...(phone ? { phone } : {}), state_at: new Date().toISOString() } }).eq('id', ch.id);
      return json({ ok: true, state, phone: phone ?? cfg.phone ?? null });
    }

    // connect: секрет (бір рет), вебхук, күй
    const secret = cfg.secret ?? randomBytes(24).toString('hex');
    const origin = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;
    const hook = `${origin}/api/webhooks/greenapi/${ch.id}?s=${secret}`;
    // Алдымен секретті сақтаймыз — вебхук бірден келуі мүмкін
    await admin.from('channels').update({ config: { ...cfg, secret, state, ...(phone ? { phone } : {}), connected_at: new Date().toISOString() } }).eq('id', ch.id);
    await gaSetup(cfg, hook, secret);
    return json({ ok: true, state, phone: phone ?? cfg.phone ?? null });
  } catch (e: any) {
    return json({ ok: false, error: e.message }, 502);
  }
}
