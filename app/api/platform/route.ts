import { statfs } from 'fs/promises';
import { json, currentUser } from '@/lib/server/auth';
import { sbAdmin } from '@/lib/supabase/admin';

/** uCRM платформа әкімшісі: тек platform_admins тізіміндегі адамдарға */
async function platformAdmin() {
  const u = await currentUser();
  if (!u) return null;
  const { data } = await sbAdmin().from('platform_admins').select('user_id').eq('user_id', u.id).maybeSingle();
  return data ? u : null;
}

const ok = (r: { error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message);
};

export async function GET() {
  const me = await platformAdmin();
  if (!me) return json({ error: 'forbidden' }, 403);
  const db = sbAdmin();
  const [tenants, plans, payments, usage, totals, requests, wa, pbx, kaspi] = await Promise.all([
    db.from('tenants').select('*').order('created_at', { ascending: false }),
    db.from('plans').select('*').order('sort'),
    db.from('tenant_payments').select('*').order('paid_at', { ascending: false }).limit(500),
    db.rpc('platform_usage'),
    db.rpc('platform_totals'),
    db.from('plan_requests').select('*').order('created_at', { ascending: false }).limit(100),
    db.from('channels').select('tenant_id').eq('kind', 'green_api').eq('is_active', true),
    db.from('pbx_settings').select('tenant_id').eq('enabled', true),
    db.from('payment_settings').select('tenant_id, enabled, tole_connection_id'),
  ]);
  // Ақылы арналар (әрқайсысы айына 5 000 ₸): WhatsApp нөмірлері және телефония желілері
  const extras: Record<number, { wa: number; lines: number }> = {};
  for (const r of wa.data ?? []) (extras[r.tenant_id] ??= { wa: 0, lines: 0 }).wa++;
  for (const r of pbx.data ?? []) (extras[r.tenant_id] ??= { wa: 0, lines: 0 }).lines++;
  let disk: { total: number; free: number } | null = null;
  try {
    const s = await statfs('/');
    disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
  } catch {}
  return json({
    tenants: tenants.data ?? [],
    plans: plans.data ?? [],
    payments: payments.data ?? [],
    usage: usage.data ?? [],
    totals: totals.data ?? null,
    requests: requests.data ?? [],
    extras,
    kaspi: kaspi.data ?? [],
    kaspiConfigured: !!process.env.TOLE_API_KEY,
    kaspiSandbox: (process.env.TOLE_API_KEY || '').startsWith('tole_sk_test'),
    disk,
    error: tenants.error?.message ?? usage.error?.message ?? null,
  });
}

type Body = Record<string, unknown> & { action: string };

export async function POST(req: Request) {
  const me = await platformAdmin();
  if (!me) return json({ error: 'forbidden' }, 403);
  const b = (await req.json().catch(() => ({}))) as Body;
  const db = sbAdmin();
  const str = (v: unknown) => (v === undefined || v === null || v === '' ? null : String(v));
  const num = (v: unknown) => (v === undefined || v === null || v === '' ? null : Number(v));
  try {
    switch (b.action) {
      case 'tenant': {
        const patch: Record<string, unknown> = {};
        for (const k of ['name', 'plan', 'status', 'notes', 'phone'] as const) if (k in b) patch[k] = str(b[k]);
        for (const k of ['trial_ends_at', 'paid_until'] as const) if (k in b) patch[k] = str(b[k]);
        if ('max_users' in b) patch.max_users = num(b.max_users);
        if (patch.status && !['active', 'blocked'].includes(String(patch.status))) return json({ error: 'bad status' }, 400);
        ok(await db.from('tenants').update(patch).eq('id', Number(b.id)));
        return json({ ok: true });
      }
      case 'payment': {
        const tid = Number(b.tenant_id);
        const amount = Number(b.amount ?? 0);
        const months = Math.max(0, Math.min(60, Number(b.months ?? 1)));
        const plan = str(b.plan);
        const users = num(b.users);
        ok(await db.from('tenant_payments').insert({ tenant_id: tid, amount, months, plan, users, note: str(b.note), created_by: me.id }));
        // Оплаченный период ұзартылады: бүгіннен немесе бұрынғы мерзімнен (қайсысы кейін болса)
        const { data: t } = await db.from('tenants').select('paid_until').eq('id', tid).single();
        const from = t?.paid_until && new Date(t.paid_until) > new Date() ? new Date(t.paid_until) : new Date();
        if (months > 0) from.setMonth(from.getMonth() + months);
        const patch: Record<string, unknown> = { status: 'active' };
        if (months > 0) patch.paid_until = from.toISOString();
        if (plan) patch.plan = plan;
        if (users) patch.max_users = users; // төленген орын саны = қолданушы лимиті
        ok(await db.from('tenants').update(patch).eq('id', tid));
        await db.from('plan_requests').update({ status: 'done' }).eq('tenant_id', tid).eq('status', 'new');
        return json({ ok: true });
      }
      case 'kaspi': {
        // Компанияға Kaspi счёт қосу/өшіру: Tole-дағы сол компанияның Kaspi қосылымы (connection id)
        const conn = str(b.connection_id);
        if (conn && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(conn)) return json({ error: 'Connection ID — UUID' }, 400);
        ok(await db.from('payment_settings').upsert({ tenant_id: Number(b.id), enabled: !!b.enabled, tole_connection_id: conn, updated_at: new Date().toISOString() }, { onConflict: 'tenant_id' }));
        return json({ ok: true });
      }
      case 'request_status':
        ok(await db.from('plan_requests').update({ status: b.status === 'rejected' ? 'rejected' : 'done' }).eq('id', Number(b.id)));
        return json({ ok: true });
      case 'payment_delete':
        ok(await db.from('tenant_payments').delete().eq('id', Number(b.id)));
        return json({ ok: true });
      case 'plan': {
        const code = String(b.code ?? '').trim().toLowerCase();
        if (!/^[a-z0-9_-]{2,30}$/.test(code)) return json({ error: 'Код: латиница, 2–30 символов' }, 400);
        ok(await db.from('plans').upsert({
          code, name: str(b.name) ?? code, price: num(b.price) ?? 0, max_users: num(b.max_users), max_storage_mb: num(b.max_storage_mb),
          description: str(b.description), sort: num(b.sort) ?? 100, is_active: b.is_active !== false,
        }));
        return json({ ok: true });
      }
      case 'plan_delete': {
        const code = String(b.code ?? '');
        const { count } = await db.from('tenants').select('id', { count: 'exact', head: true }).eq('plan', code);
        if (count) return json({ error: `Тариф используется в ${count} компаниях` }, 400);
        ok(await db.from('plans').delete().eq('code', code));
        return json({ ok: true });
      }
      default:
        return json({ error: 'unknown action' }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
}
