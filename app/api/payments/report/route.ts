/* eslint-disable @typescript-eslint/no-explicit-any */
import { json, currentUser } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';

/**
 * GET ?from=ISO&to=ISO — Kaspi шоттары бойынша есеп (әкімші/РОП):
 * әр менеджер: шығарған шот саны мен сомасы, төленгені, күтудегісі, конверсия.
 */
export async function GET(req: Request) {
  const me = await currentUser();
  if (!me) return json({ error: 'unauthorized' }, 401);
  if (me.role !== 'admin' && me.role !== 'rop') return json({ error: 'forbidden' }, 403);
  const u = new URL(req.url);
  const from = u.searchParams.get('from');
  const to = u.searchParams.get('to');
  const db = tdb(me.tenant_id);
  const rows: any[] = [];
  for (let off = 0; off < 50000; off += 1000) {
    let q: any = db.from('payment_invoices').select('id, created_by, amount, status, created_at, paid_at, lead_id').neq('status', 'error');
    if (from) q = q.gte('created_at', from);
    if (to) q = q.lte('created_at', to);
    const { data } = await q.order('id').range(off, off + 999);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const by = new Map<string, any>();
  const tot = { issued: 0, issued_sum: 0, paid: 0, paid_sum: 0, pending: 0, pending_sum: 0, lost: 0 };
  for (const r of rows) {
    const k = r.created_by ?? 'none';
    const m = by.get(k) ?? { user_id: r.created_by, issued: 0, issued_sum: 0, paid: 0, paid_sum: 0, pending: 0, pending_sum: 0, lost: 0 };
    m.issued++; m.issued_sum += r.amount; tot.issued++; tot.issued_sum += r.amount;
    if (r.status === 'paid' || r.status === 'partially_refunded' || r.status === 'refunded') { m.paid++; m.paid_sum += r.amount; tot.paid++; tot.paid_sum += r.amount; }
    else if (['cancelled', 'expired', 'failed'].includes(r.status)) { m.lost++; tot.lost++; }
    else { m.pending++; m.pending_sum += r.amount; tot.pending++; tot.pending_sum += r.amount; }
    by.set(k, m);
  }
  const managers = [...by.values()].sort((a, b) => b.paid_sum - a.paid_sum || b.issued - a.issued);
  const recent = rows.sort((a, b) => b.id - a.id).slice(0, 50);
  return json({ total: tot, managers, recent });
}
