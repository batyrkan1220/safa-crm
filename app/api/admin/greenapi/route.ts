/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomBytes } from 'crypto';
import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { gaImportHistory, gaPartnerCreate, gaPartnerDelete, gaPartnerEnabled, gaPhoneOfInstance, gaQr, gaSetup, gaState } from '@/lib/server/greenapi';

/** Бір компанияға автоматты жасалатын WhatsApp нөмірлер шегі */
const MAX_AUTO = Number(process.env.GREEN_API_MAX_PER_TENANT || 3);

/** Серіктес режимі қосулы ма (UI «Подключить WhatsApp по QR» батырмасын көрсету үшін) */
export async function GET() {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  return json({ partner: gaPartnerEnabled() });
}

/**
 * Green API арнасын басқару (тек әкімші):
 *  action=connect — кілтті тексеру, вебхукты тіркеу, күйін сақтау
 *  action=qr      — QR-код (WhatsApp → Связанные устройства арқылы сканерлеу)
 *  action=state   — күйін жаңарту
 */
export async function POST(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const { channel_id, action = 'connect', name, days: daysIn } = await req.json().catch(() => ({}));
  const admin = tdb(me.tenant_id);

  // Автоматты: инстансты серіктес аккаунтынан жасаймыз — клиент Green API-ге кірмейді, кілт енгізбейді
  if (action === 'create') {
    if (!gaPartnerEnabled()) return json({ ok: false, error: 'Автоподключение недоступно — обратитесь к администратору uCRM' }, 400);
    const { data: existing } = await admin.from('channels').select('id, config').eq('kind', 'green_api');
    if ((existing ?? []).filter((c: any) => c.config?.managed).length >= MAX_AUTO) return json({ ok: false, error: `Лимит WhatsApp-номеров: ${MAX_AUTO}. Обратитесь к администратору uCRM.` }, 400);
    const secret = randomBytes(24).toString('hex');
    const { data: row, error } = await admin.from('channels').insert({ kind: 'green_api', name: String(name || 'WhatsApp').slice(0, 80), is_active: true, config: { secret, managed: true, state: 'starting' } }).select('id').single();
    if (error || !row) return json({ ok: false, error: error?.message ?? 'Не удалось создать канал' }, 500);
    try {
      const origin = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;
      const { data: t } = await admin.from('tenants').select('slug').eq('id', me.tenant_id).maybeSingle();
      const inst = await gaPartnerCreate(`ucrm-${t?.slug ?? me.tenant_id}-${row.id}`, `${origin}/api/webhooks/greenapi/${row.id}?s=${secret}`, secret);
      await admin.from('channels').update({ config: { ...inst, secret, managed: true, state: 'starting', connected_at: new Date().toISOString() } }).eq('id', row.id);
      return json({ ok: true, channel_id: row.id });
    } catch (e: any) {
      await admin.from('channels').delete().eq('id', row.id);
      return json({ ok: false, error: e.message }, 502);
    }
  }

  if (!channel_id) return json({ error: 'Не указан канал' }, 400);
  const { data: ch } = await admin.from('channels').select('*').eq('id', channel_id).eq('kind', 'green_api').maybeSingle();
  if (!ch) return json({ error: 'Канал не найден' }, 404);
  const cfg = ch.config ?? {};
  // Каналды өшіру: автоматты жасалған инстанс серіктес аккаунтынан да жойылады (төлем тоқтайды)
  if (action === 'delete') {
    if (cfg.managed && cfg.id_instance) {
      try { await gaPartnerDelete(cfg.id_instance); } catch (e: any) { return json({ ok: false, error: e.message }, 502); }
    }
    await admin.from('channels').delete().eq('id', ch.id);
    return json({ ok: true });
  }
  // Тарих: кешегі күннің басынан бері (Алматы уақыты); фонда орындалады
  if (action === 'history') {
    const days = Math.min(7, Math.max(1, Number(daysIn) || 2));
    const now = new Date(Date.now() + 5 * 3600e3); // UTC+5
    const since = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)) - 5 * 3600e3;
    if (cfg.history_at && Date.now() - new Date(cfg.history_at).getTime() < 60e3) return json({ ok: true, started: false });
    await admin.from('channels').update({ config: { ...cfg, history_at: new Date().toISOString() } }).eq('id', ch.id);
    gaImportHistory(ch, since)
      .then(async (r) => {
        const { data: cur } = await admin.from('channels').select('config').eq('id', ch.id).maybeSingle();
        await admin.from('channels').update({ config: { ...(cur?.config ?? cfg), history_done: { ...r, at: new Date().toISOString() } } }).eq('id', ch.id);
      })
      .catch(async (e) => { const { logServerError } = await import('@/lib/server/errors'); await logServerError('greenapi', e, { tenant_id: me.tenant_id, channel_id: ch.id, step: 'history' }); });
    return json({ ok: true, started: true });
  }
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
