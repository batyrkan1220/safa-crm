/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Kaspi счёт: CRM домені ↔ Tole адаптері.
 * Жергілікті жазба алдымен сақталады (тұрақты Idempotency-Key = ucrm.invoice.<id>), сосын Tole-ға бір рет жіберіледі.
 * Белгісіз нәтиже (outcome_unknown) ешқашан қайта жіберілмейді — тек command/payment-intent арқылы тексеріледі.
 */
import { sbAdmin } from '../supabase/admin';
import { tdb } from './tenant';
import {
  awaitCommand, createInvoice, getCommand, getInvoiceIntent, idempotencyKey, normalizeStatus, statusFromEvent,
  toleConfigFromEnv, toTolePhone, type ToleConfig, type TolePaymentIntent, type ToleResult,
} from './tole';

export const TERMINAL = new Set(['paid', 'cancelled', 'expired', 'failed', 'refunded', 'error']);
const log = (e: Record<string, unknown>) => console.log(JSON.stringify({ svc: 'payments', ...e }));

export interface PaySettings { enabled: boolean; connectionId: string | null }

/** Компанияның баптауы: платформа әкімшісі қосқан + серверде TOLE_API_KEY бар */
export async function paySettings(tenantId: number): Promise<PaySettings & { configured: boolean; sandbox: boolean }> {
  const cfg = toleConfigFromEnv();
  const { data } = await tdb(tenantId).from('payment_settings').select('enabled, tole_connection_id').maybeSingle();
  const connectionId = (data?.tole_connection_id as string | null) ?? (process.env.TOLE_CONNECTION_ID || null);
  return { enabled: !!data?.enabled && !!cfg && !!connectionId, connectionId, configured: !!cfg, sandbox: !!cfg?.sandbox };
}

/** Шоттың клиентке көрсетілетін өрістері (телефонның соңғы 4 саны ғана) */
export function publicInvoice(r: any) {
  return {
    id: r.id, lead_id: r.lead_id, created_by: r.created_by, amount: r.amount, comment: r.comment, items: r.items,
    status: r.status, phone_last4: String(r.phone ?? '').slice(-4), receipt_url: r.receipt_url, error_message: r.error_message,
    environment: r.environment, paid_at: r.paid_at, created_at: r.created_at, updated_at: r.updated_at,
  };
}

async function addEvent(tenantId: number, row: any, type: string, value: unknown, authorId: string | null) {
  if (!row.lead_id) return;
  const db = tdb(tenantId);
  const { data: lead } = await db.from('leads').select('name').eq('id', row.lead_id).maybeSingle();
  await db.from('events').insert({ entity: 'lead', entity_id: row.lead_id, entity_name: lead?.name ?? null, type, value_after: value, author_id: authorId, meta: { invoice_id: row.id } });
}

/** Tole жауабын жергілікті жазбаға қолдану */
async function applyResult(tenantId: number, row: any, res: ToleResult<TolePaymentIntent>, cfg: ToleConfig) {
  const db = tdb(tenantId);
  const now = new Date().toISOString();
  let patch: Record<string, unknown> = { updated_at: now, last_checked_at: now };
  if (res.kind === 'done') {
    const d = res.data ?? ({} as TolePaymentIntent);
    patch = {
      ...patch, status: normalizeStatus(d.status), tole_id: d.id ?? row.tole_id, command_id: res.commandId ?? row.command_id,
      receipt_url: d.receiptUrl ?? row.receipt_url ?? null, environment: d.environment ?? (cfg.sandbox ? 'sandbox' : 'live'),
      paid_at: d.paidAt ?? row.paid_at ?? null, error_code: null, error_message: null,
    };
  } else if (res.kind === 'in_progress') {
    patch = { ...patch, status: 'in_progress', command_id: res.commandId };
  } else if (res.kind === 'outcome_unknown') {
    patch = { ...patch, status: 'outcome_unknown', command_id: res.commandId };
  } else {
    // Желі/уақыт қатесі — нәтиже белгісіз: қайта жібермейміз, тексеруге қалдырамыз
    const unknown = res.status === 0 || res.status >= 500;
    patch = { ...patch, status: unknown ? 'outcome_unknown' : 'error', error_code: res.code, error_message: res.message };
  }
  const { data } = await db.from('payment_invoices').update(patch).eq('id', row.id).select('*').maybeSingle();
  return data ?? { ...row, ...patch };
}

/** Төлем болды → оқиға + менеджерге хабарлама (бір рет) */
async function onStatusChange(tenantId: number, before: any, after: any) {
  if (before.status === after.status) return;
  if (after.status === 'paid') {
    await addEvent(tenantId, after, 'invoice_paid', after.amount, null);
    if (after.created_by) {
      await sbAdmin().from('notifications').insert({ user_id: after.created_by, title: `💸 Счёт оплачен: ${after.amount.toLocaleString('ru-RU')} ₸`, body: 'Kaspi', link: after.lead_id ? `/leads/${after.lead_id}` : null });
    }
  }
}

/** Жаңа шот: сделка ішінен */
export async function createLeadInvoice(tenantId: number, userId: string, input: { lead_id: number; phone: string; amount: number; comment?: string; items?: { name: string; price: number; quantity: number }[] }) {
  const cfg = toleConfigFromEnv();
  const st = await paySettings(tenantId);
  if (!cfg || !st.enabled) return { ok: false as const, status: 403, error: 'Kaspi счета не подключены — обратитесь к администратору uCRM' };
  const phone = toTolePhone(input.phone);
  if (!phone) return { ok: false as const, status: 400, error: 'Номер должен быть казахстанским: +7 XXX XXX XX XX' };
  const items = (input.items ?? []).filter((i) => i.name?.trim() && i.price > 0 && i.quantity > 0).slice(0, 100)
    .map((i) => ({ name: i.name.trim().slice(0, 100), price: Math.round(i.price), quantity: Math.round(i.quantity) }));
  const amount = items.length ? items.reduce((s, i) => s + i.price * i.quantity, 0) : Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > 100_000_000) return { ok: false as const, status: 400, error: 'Сумма от 1 до 100 000 000 ₸' };
  const comment = (input.comment ?? '').trim().slice(0, 200) || undefined;

  const db = tdb(tenantId);
  // 1) Жергілікті жазба — тұрақты Idempotency-Key-пен (қайталанған сұраныс сол кілтті қолданады)
  const tmpKey = `pending.${tenantId}.${userId}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  const { data: row, error } = await db.from('payment_invoices')
    .insert({ lead_id: input.lead_id, created_by: userId, phone, amount, comment: comment ?? null, items: items.length ? items : null, status: 'creating', idempotency_key: tmpKey })
    .select('*').single();
  if (error || !row) return { ok: false as const, status: 500, error: error?.message ?? 'Не удалось сохранить счёт' };
  const key = idempotencyKey('invoice', row.id);
  await db.from('payment_invoices').update({ idempotency_key: key }).eq('id', row.id);
  row.idempotency_key = key;

  // 2) Tole — бір рет
  const first = await createInvoice(cfg, st.connectionId, key, {
    phoneNumber: phone,
    ...(items.length ? { cartItems: items } : { amount }),
    ...(comment ? { comment } : {}),
    externalOrderId: `ucrm-${tenantId}-${row.id}`,
  });
  const res = first.kind === 'in_progress' ? await awaitCommand(cfg, st.connectionId, first) : first;
  const saved = await applyResult(tenantId, row, res, cfg);
  log({ op: 'create_invoice', tenant: tenantId, invoice: row.id, result: res.kind, status: saved.status, code: res.kind === 'error' ? res.code : undefined });
  if (saved.status !== 'error') await addEvent(tenantId, saved, 'invoice_created', amount, userId);
  if (res.kind === 'error' && saved.status === 'error') return { ok: false as const, status: res.status === 409 ? 409 : 400, error: friendly(res.code, res.message), invoice: publicInvoice(saved) };
  return { ok: true as const, invoice: publicInvoice(saved) };
}

/** Қате кодтарын түсінікті мәтінге */
function friendly(code: string, msg: string) {
  if (/PHONE|CLIENT/i.test(code)) return 'Этот номер не найден в Kaspi или не может получить счёт';
  if (/UNAUTHORIZED|FORBIDDEN|401|403/i.test(code)) return 'Платёжное подключение не настроено — обратитесь к администратору uCRM';
  if (/IDEMPOTENCY|CONFLICT|409/i.test(code)) return 'Этот счёт уже отправлен — обновите страницу';
  if (/402|BILLING|SUBSCRIPTION/i.test(code)) return 'Платёжное подключение приостановлено (оплата сервиса)';
  return msg || 'Kaspi не принял счёт';
}

/** Күйін тексеру: payment intent (бар болса) немесе command арқылы. Мутацияны қайталамайды. */
export async function reconcileInvoice(tenantId: number, row: any) {
  const cfg = toleConfigFromEnv();
  if (!cfg || TERMINAL.has(row.status)) return row;
  const st = await paySettings(tenantId);
  let res: ToleResult<TolePaymentIntent> | null = null;
  if (row.tole_id) res = await getInvoiceIntent(cfg, st.connectionId, row.tole_id);
  else if (row.command_id) {
    const c = await getCommand(cfg, st.connectionId, row.command_id);
    if (c.kind === 'done') {
      const s = String(c.data?.status || '');
      const rs = Number(c.data?.responseStatus ?? 0);
      if (s === 'succeeded' && c.data.result?.data) res = { kind: 'done', status: rs || 201, data: c.data.result.data, commandId: row.command_id };
      else if (rs >= 400) res = { kind: 'error', status: rs, code: String((c.data.result as any)?.code || `HTTP_${rs}`), message: String((c.data.result as any)?.message || 'Счёт не создан') };
    }
  }
  if (!res || (res.kind === 'error' && (res.status === 0 || res.status === 429 || res.status >= 500))) {
    await tdb(tenantId).from('payment_invoices').update({ last_checked_at: new Date().toISOString() }).eq('id', row.id);
    return row;
  }
  const saved = await applyResult(tenantId, row, res, cfg);
  await onStatusChange(tenantId, row, saved);
  return saved;
}

/** Вебхук: оқиға сақталғаннан кейін шақырылады. Күйді Tole-дан қайта оқып растаймыз. */
export async function processWebhookEvent(ev: { type: string; paymentIntentId: string | null; connectionId: string | null; externalOrderId: string | null }) {
  const target = statusFromEvent(ev.type);
  if (!target && !ev.type.startsWith('operation.')) return 'ignored';
  const admin = sbAdmin();
  let row: any = null;
  if (ev.paymentIntentId) row = (await admin.from('payment_invoices').select('*').eq('tole_id', ev.paymentIntentId).maybeSingle()).data;
  if (!row && ev.externalOrderId) {
    const m = /^ucrm-(\d+)-(\d+)$/.exec(ev.externalOrderId);
    if (m) row = (await admin.from('payment_invoices').select('*').eq('tenant_id', Number(m[1])).eq('id', Number(m[2])).maybeSingle()).data;
  }
  if (!row) return 'unknown_invoice';
  // Компанияның қосылымы сәйкес келуі керек (басқа компанияның оқиғасы емес)
  const st = await paySettings(row.tenant_id);
  if (ev.connectionId && st.connectionId && ev.connectionId !== st.connectionId) return 'connection_mismatch';
  if (!row.tole_id && ev.paymentIntentId) {
    await tdb(row.tenant_id).from('payment_invoices').update({ tole_id: ev.paymentIntentId }).eq('id', row.id);
    row.tole_id = ev.paymentIntentId;
  }
  const before = { ...row };
  let after = row.tole_id ? await reconcileInvoice(row.tenant_id, row) : row;
  // Tole-дан оқу сәтсіз болса — оқиғадағы күйді қолданамыз (тек алға қарай: төленген шот қайта «pending» болмайды)
  if (after.status === before.status && target && !TERMINAL.has(before.status)) {
    const patch: any = { status: target, updated_at: new Date().toISOString() };
    if (target === 'paid') patch.paid_at = new Date().toISOString();
    after = (await tdb(row.tenant_id).from('payment_invoices').update(patch).eq('id', row.id).select('*').maybeSingle()).data ?? { ...row, ...patch };
    await onStatusChange(row.tenant_id, before, after);
  }
  return 'processed';
}
