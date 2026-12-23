/* eslint-disable @typescript-eslint/no-explicit-any */
import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { binotelCreds, syncBinotelEmployees } from '@/lib/server/binotel';

/**
 * Binotel баптауы (тек әкімші).
 *  action=save — кілттерді сақтау (бос өріс = бұрынғысы қалады), провайдер таңдау, тексеру + қызметкерлер тізімі
 *  action=sync — Binotel қызметкерлерін қайта жүктеу
 *  action=info — вебхук адресі (Binotel техқолдауына жіберу үшін)
 */
export async function POST(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const tid = me.tenant_id;
  const db = tdb(tid);
  const b = await req.json().catch(() => ({}));
  const action = b.action ?? 'info';

  if (action === 'provider') {
    const provider = b.provider === 'binotel' || b.provider === 'sipuni' ? b.provider : 'own';
    const { data: p } = await db.from('pbx_settings').select('tenant_id').maybeSingle();
    const q = p ? await db.from('pbx_settings').update({ provider }).eq('tenant_id', tid) : await db.from('pbx_settings').insert({ provider });
    return q.error ? json({ error: q.error.message }, 500) : json({ ok: true });
  }

  if (action === 'sip') {
    // Сипуни-линияның SIP деректері (Сипуни → Пользователи → Данные устройств → «Другое SIP устройство»)
    const patch: any = {
      sip_server: String(b.sip_server ?? '').trim() || 'ats01.kz.sipuni.com',
      sip_login: String(b.sip_login ?? '').trim() || null,
    };
    if (typeof b.sip_password === 'string' && b.sip_password) patch.sip_password = b.sip_password;
    if (b.clear) Object.assign(patch, { sip_login: null, sip_password: null });
    const { error } = await db.from('binotel_employees').update(patch).eq('employee_id', String(b.employee_id ?? ''));
    return error ? json({ error: error.message }, 500) : json({ ok: true });
  }

  if (action === 'save') {
    const { data: cur } = await db.from('binotel_settings').select('tenant_id').maybeSingle();
    const patch: any = { updated_at: new Date().toISOString() };
    if (typeof b.api_key === 'string' && b.api_key.trim()) patch.api_key = b.api_key.trim();
    if (typeof b.api_secret === 'string' && b.api_secret.trim()) patch.api_secret = b.api_secret.trim();
    if (typeof b.create_leads === 'boolean') patch.create_leads = b.create_leads;
    const r = cur ? await db.from('binotel_settings').update(patch).eq('tenant_id', tid) : await db.from('binotel_settings').insert(patch);
    if (r.error) return json({ error: r.error.message }, 500);
    if (b.provider === 'own' || b.provider === 'binotel' || b.provider === 'sipuni') {
      const { data: p } = await db.from('pbx_settings').select('tenant_id').maybeSingle();
      const pv = { provider: b.provider, enabled: b.provider !== 'own' ? true : undefined, updated_at: new Date().toISOString() };
      if (pv.enabled === undefined) delete (pv as any).enabled;
      const q = p ? await db.from('pbx_settings').update(pv).eq('tenant_id', tid) : await db.from('pbx_settings').insert(pv);
      if (q.error) return json({ error: q.error.message }, 500);
    }
  }

  if (action === 'save' || action === 'sync') {
    const creds = await binotelCreds(tid);
    if (!creds) return json({ error: 'Укажите ключи API' }, 400);
    const { data: ps } = await db.from('pbx_settings').select('provider').maybeSingle();
    const provider = ps?.provider === 'sipuni' ? 'sipuni' : 'binotel';
    try {
      const n = await syncBinotelEmployees(tid, creds, provider);
      return json({ ok: true, employees: n, ...(await info(tid)) });
    } catch (e: any) {
      await db.from('binotel_settings').update({ status: { ok: false, error: e.message, at: new Date().toISOString() } }).eq('tenant_id', tid);
      return json({ error: e.message, ...(await info(tid)) }, 502);
    }
  }

  if (action === 'provider_info') return json(await info(tid, b.provider));
  return json(await info(tid));
}

async function info(tid: number, want?: string) {
  const db = tdb(tid);
  const [{ data }, { data: ps }] = await Promise.all([db.from('binotel_settings').select('hook_secret').maybeSingle(), db.from('pbx_settings').select('provider').maybeSingle()]);
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '');
  const kind = want === 'sipuni' || want === 'binotel' ? want : ps?.provider === 'sipuni' ? 'sipuni' : 'binotel';
  return { webhook: data?.hook_secret ? `${base}/api/webhooks/${kind}/${tid}?s=${data.hook_secret}` : null };
}
