/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/admin';
import { verifyWebhook } from '@/lib/server/tole';
import { processWebhookEvent } from '@/lib/server/payments';

export const dynamic = 'force-dynamic';

const log = (e: Record<string, unknown>) => console.log(JSON.stringify({ svc: 'tole-webhook', ...e }));
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

/**
 * Tole вебхугы (payment.* / operation.*).
 * 1) Қолтаңба нақ шикі дене бойынша тексеріледі (JSON талдаудан бұрын), уақыт ±5 мин.
 * 2) webhook-id бойынша қайталану сүзіледі; оқиға өңдеуден БҰРЫН сақталады.
 * 3) 2xx — тек сақталғаннан кейін. Өңдеу қатесі сақталады, ал шоттың күйі кейін тексеріледі (reconcile).
 */
export async function POST(req: Request) {
  const secret = process.env.TOLE_WEBHOOK_SECRET || '';
  const raw = await req.text();
  const h = { id: req.headers.get('webhook-id'), timestamp: req.headers.get('webhook-timestamp'), signature: req.headers.get('webhook-signature') };
  const v = verifyWebhook(secret, h, raw);
  if (!v.ok) {
    log({ result: 'rejected', reason: v.reason });
    return NextResponse.json({ error: 'invalid signature' }, { status: v.reason === 'no_secret' ? 503 : 401 });
  }
  let ev: any;
  try { ev = JSON.parse(raw); } catch { return NextResponse.json({ error: 'bad json' }, { status: 400 }); }
  const d = ev?.data ?? {};
  const row = {
    webhook_id: h.id!,
    event_id: uuid(ev?.id),
    type: String(ev?.type ?? 'unknown').slice(0, 64),
    payment_intent_id: uuid(d.paymentIntentId),
    connection_id: uuid(d.connectionId),
    external_order_id: typeof d.externalOrderId === 'string' ? d.externalOrderId.slice(0, 128) : null,
    environment: d.environment === 'sandbox' ? 'sandbox' : d.environment === 'live' ? 'live' : null,
    event_created_at: typeof ev?.createdAt === 'string' ? ev.createdAt : null,
  };
  const admin = sbAdmin();
  const ins = await admin.from('tole_webhook_events').upsert(row, { onConflict: 'webhook_id', ignoreDuplicates: true }).select('webhook_id');
  if (ins.error) {
    log({ result: 'store_failed', type: row.type });
    return NextResponse.json({ error: 'not stored' }, { status: 503 }); // Tole қайта жібереді
  }
  if (!ins.data?.length) {
    log({ result: 'duplicate', type: row.type });
    return NextResponse.json({ ok: true, duplicate: true });
  }
  try {
    const r = await processWebhookEvent({ type: row.type, paymentIntentId: row.payment_intent_id, connectionId: row.connection_id, externalOrderId: row.external_order_id });
    await admin.from('tole_webhook_events').update({ processed_at: new Date().toISOString(), process_error: r === 'processed' || r === 'ignored' ? null : r }).eq('webhook_id', row.webhook_id);
    log({ result: r, type: row.type });
  } catch (e: any) {
    await admin.from('tole_webhook_events').update({ process_error: String(e?.message ?? e).slice(0, 300) }).eq('webhook_id', row.webhook_id);
    log({ result: 'process_failed', type: row.type });
  }
  return NextResponse.json({ ok: true });
}
