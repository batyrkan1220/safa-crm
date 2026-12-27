/* eslint-disable @typescript-eslint/no-explicit-any */
import { json, currentUser } from '@/lib/server/auth';
import { sbServer } from '@/lib/supabase/server';
import { tdb } from '@/lib/server/tenant';
import { createLeadInvoice, paySettings, publicInvoice, reconcileInvoice, TERMINAL } from '@/lib/server/payments';

/** Пайдаланушы сделканы көре ала ма (RLS арқылы) */
async function canSeeLead(leadId: number) {
  const sb = await sbServer();
  const { data } = await sb.from('leads').select('id').eq('id', leadId).maybeSingle();
  return !!data;
}

/** GET ?lead_id= — сделканың Kaspi шоттары (+ қосылған ба) */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return json({ error: 'unauthorized' }, 401);
  const st = await paySettings(me.tenant_id);
  const leadId = Number(new URL(req.url).searchParams.get('lead_id'));
  if (!leadId) return json({ enabled: st.enabled, sandbox: st.sandbox, invoices: [] });
  if (!(await canSeeLead(leadId))) return json({ error: 'forbidden' }, 403);
  const { data } = await tdb(me.tenant_id).from('payment_invoices').select('*').eq('lead_id', leadId).order('created_at', { ascending: false }).limit(50);
  let rows: any[] = data ?? [];
  // Ашық шоттарды жеңіл тексеру (тым жиі емес: 20 секундтан ескі болса)
  const stale = rows.filter((r) => !TERMINAL.has(r.status) && r.status !== 'creating' && (!r.last_checked_at || Date.now() - Date.parse(r.last_checked_at) > 20_000)).slice(0, 3);
  if (stale.length && st.enabled) {
    const fresh = await Promise.all(stale.map((r) => reconcileInvoice(me.tenant_id, r).catch(() => r)));
    const m = new Map(fresh.map((r: any) => [r.id, r]));
    rows = rows.map((r) => m.get(r.id) ?? r);
  }
  return json({ enabled: st.enabled, sandbox: st.sandbox, invoices: rows.map(publicInvoice) });
}

/** POST {lead_id, phone, amount, comment?, items?} — жаңа шот */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return json({ error: 'unauthorized' }, 401);
  const b = await req.json().catch(() => ({}));
  const leadId = Number(b.lead_id);
  if (!leadId || !(await canSeeLead(leadId))) return json({ error: 'Сделка не найдена' }, 404);
  const r = await createLeadInvoice(me.tenant_id, me.id, { lead_id: leadId, phone: String(b.phone ?? ''), amount: Number(b.amount), comment: b.comment ? String(b.comment) : undefined, items: Array.isArray(b.items) ? b.items : undefined });
  if (!r.ok) return json({ error: r.error, invoice: (r as any).invoice ?? null }, r.status);
  return json({ ok: true, invoice: r.invoice });
}
