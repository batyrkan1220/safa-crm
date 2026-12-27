import { json, currentUser } from '@/lib/server/auth';
import { sbServer } from '@/lib/supabase/server';
import { tdb } from '@/lib/server/tenant';
import { publicInvoice, reconcileInvoice } from '@/lib/server/payments';

/** POST — шоттың күйін Kaspi/Tole-дан қайта тексеру (мутация қайталанбайды) */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return json({ error: 'unauthorized' }, 401);
  const { id } = await ctx.params;
  const { data: row } = await tdb(me.tenant_id).from('payment_invoices').select('*').eq('id', Number(id)).maybeSingle();
  if (!row) return json({ error: 'not found' }, 404);
  if (row.lead_id) {
    const sb = await sbServer();
    const { data } = await sb.from('leads').select('id').eq('id', row.lead_id).maybeSingle();
    if (!data) return json({ error: 'forbidden' }, 403);
  }
  const r = await reconcileInvoice(me.tenant_id, row);
  return json({ ok: true, invoice: publicInvoice(r) });
}
