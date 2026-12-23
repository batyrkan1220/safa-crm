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
    const provider = b.provider === 'binotel' ? 'binotel' : 'own';
    const { data: p } = await db.from('pbx_settings').select('tenant_id').maybeSingle();
    const q = p ? await db.from('pbx_settings').update({ provider }).eq('tenant_id', tid) : await db.from('pbx_settings').insert({ provider });
    return q.error ? json({ error: q.error.message }, 500) : json({ ok: true });
  }

  if (action === 'save') {
    const { data: cur } = await db.from('binotel_settings').select('tenant_id').maybeSingle();
    const patch: any = { updated_at: new Date().toISOString() };
    if (typeof b.api_key === 'string' && b.api_key.trim()) patch.api_key = b.api_key.trim();
    if (typeof b.api_secret === 'string' && b.api_secret.trim()) patch.api_secret = b.api_secret.trim();
    if (typeof b.create_leads === 'boolean') patch.create_leads = b.create_leads;
    const r = cur ? await db.from('binotel_settings').update(patch).eq('tenant_id', tid) : await db.from('binotel_settings').insert(patch);
    if (r.error) return json({ error: r.error.message }, 500);
    if (b.provider === 'own' || b.provider === 'binotel') {
      const { data: p } = await db.from('pbx_settings').select('tenant_id').maybeSingle();
      const pv = { provider: b.provider, enabled: b.provider === 'binotel' ? true : undefined, updated_at: new Date().toISOString() };
      if (pv.enabled === undefined) delete (pv as any).enabled;
      const q = p ? await db.from('pbx_settings').update(pv).eq('tenant_id', tid) : await db.from('pbx_settings').insert(pv);
      if (q.error) return json({ error: q.error.message }, 500);
    }
  }

  if (action === 'save' || action === 'sync') {
    const creds = await binotelCreds(tid);
    if (!creds) return json({ error: 'Укажите ключ и секрет API Binotel' }, 400);
    try {
      const n = await syncBinotelEmployees(tid, creds);
      return json({ ok: true, employees: n, ...(await info(tid)) });
    } catch (e: any) {
      await db.from('binotel_settings').update({ status: { ok: false, error: e.message, at: new Date().toISOString() } }).eq('tenant_id', tid);
      return json({ error: e.message, ...(await info(tid)) }, 502);
    }
  }

  return json(await info(tid));
}

async function info(tid: number) {
  const { data } = await tdb(tid).from('binotel_settings').select('hook_secret').maybeSingle();
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '');
  return { webhook: data?.hook_secret ? `${base}/api/webhooks/binotel/${tid}?s=${data.hook_secret}` : null };
}
