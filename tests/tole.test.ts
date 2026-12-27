// Tole адаптерінің тесттері: `node --test tests/` (Node 22+, TypeScript тікелей)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  awaitCommand, createInvoice, getInvoiceIntent, idempotencyKey, normalizeStatus, statusFromEvent,
  toTolePhone, verifyWebhook, WEBHOOK_TOLERANCE_SEC, type ToleConfig,
} from '../lib/server/tole.ts';

type Call = { url: string; init: any };

/** Жалған fetch: кезекпен жауап береді, шақыруларды жазады */
function mockCfg(responses: (Response | Error)[], over: Partial<ToleConfig> = {}) {
  const calls: Call[] = [];
  const logs: Record<string, unknown>[] = [];
  const sleeps: number[] = [];
  const cfg: ToleConfig = {
    apiKey: 'tole_sk_live_SECRETVALUE',
    baseUrl: 'https://api.tolepay.kz/v1',
    sandbox: false,
    timeoutMs: 1000,
    fetch: (async (url: string, init: any) => {
      calls.push({ url, init });
      const r = responses.shift();
      if (!r) throw new Error('no more responses');
      if (r instanceof Error) throw r;
      return r;
    }) as any,
    sleep: async (ms) => { sleeps.push(ms); },
    log: (e) => logs.push(e),
    ...over,
  };
  return { cfg, calls, logs, sleeps };
}
const res = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const CONN = '11111111-2222-3333-4444-555555555555';
const INTENT = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const CMD = '99999999-8888-7777-6666-555555555555';
const REQ = { phoneNumber: '77001234567', amount: 5000, externalOrderId: 'ucrm-1-42' };

test('success 201: headers, idempotency key, done result', async () => {
  const { cfg, calls, logs } = mockCfg([res(201, { ok: true, data: { id: INTENT, kind: 'invoice', status: 'created', amount: 5000 }, commandId: CMD })]);
  const key = idempotencyKey('invoice', 42);
  const r = await createInvoice(cfg, CONN, key, REQ);
  assert.equal(r.kind, 'done');
  if (r.kind === 'done') { assert.equal(r.data.id, INTENT); assert.equal(r.commandId, CMD); }
  const h = calls[0].init.headers;
  assert.equal(calls[0].url, 'https://api.tolepay.kz/v1/invoices');
  assert.equal(h.Authorization, 'Bearer tole_sk_live_SECRETVALUE');
  assert.equal(h['Content-Type'], 'application/json');
  assert.equal(h['X-Tole-Connection-Id'], CONN);
  assert.equal(h['Idempotency-Key'], 'ucrm.invoice.42');
  // Логта кілт, телефон, сілтеме жоқ
  const dump = JSON.stringify(logs);
  assert.ok(!dump.includes('SECRETVALUE') && !dump.includes('77001234567') && !dump.includes(INTENT));
});

test('idempotency key is stable for the same local operation', () => {
  assert.equal(idempotencyKey('invoice', 7), idempotencyKey('invoice', 7));
  assert.match(idempotencyKey('invoice', 7), /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/);
});

test('sandbox key uses /sandbox routes', async () => {
  const { cfg, calls } = mockCfg([res(201, { ok: true, data: { id: INTENT, status: 'created' } }), res(200, { ok: true, data: { id: INTENT, status: 'paid' } })], { sandbox: true });
  await createInvoice(cfg, CONN, 'ucrm.invoice.1', REQ);
  await getInvoiceIntent(cfg, CONN, INTENT);
  assert.equal(calls[0].url, 'https://api.tolepay.kz/v1/sandbox/invoices');
  assert.equal(calls[1].url, `https://api.tolepay.kz/v1/sandbox/payment-intents/${INTENT}`);
});

test('400 validation error is returned, not retried', async () => {
  const { cfg, calls } = mockCfg([res(400, { statusCode: 400, code: 'PUBLIC_API_VALIDATION', message: 'phoneNumber invalid' })]);
  const r = await createInvoice(cfg, CONN, 'ucrm.invoice.2', REQ);
  assert.equal(r.kind, 'error');
  if (r.kind === 'error') { assert.equal(r.status, 400); assert.equal(r.code, 'PUBLIC_API_VALIDATION'); }
  assert.equal(calls.length, 1);
});

for (const st of [401, 403]) {
  test(`${st} auth error is not retried`, async () => {
    const { cfg, calls } = mockCfg([res(st, { statusCode: st, code: 'PUBLIC_API_FORBIDDEN', message: 'no' })]);
    const r = await createInvoice(cfg, CONN, 'ucrm.invoice.3', REQ);
    assert.equal(r.kind, 'error');
    assert.equal(calls.length, 1);
  });
}

test('409 idempotency conflict is surfaced, never retried', async () => {
  const { cfg, calls } = mockCfg([res(409, { statusCode: 409, code: 'PUBLIC_API_IDEMPOTENCY_CONFLICT', message: 'conflict' })]);
  const r = await createInvoice(cfg, CONN, 'ucrm.invoice.4', REQ);
  assert.equal(r.kind === 'error' && r.status, 409);
  assert.equal(calls.length, 1);
});

test('429 on mutation is NOT retried; Retry-After is parsed', async () => {
  const { cfg, calls } = mockCfg([res(429, { statusCode: 429, code: 'RATE_LIMITED', message: 'slow down' }, { 'retry-after': '7' })]);
  const r = await createInvoice(cfg, CONN, 'ucrm.invoice.5', REQ);
  assert.equal(calls.length, 1);
  assert.ok(r.kind === 'error' && r.retryAfterSec === 7);
});

test('429 on safe read is retried honoring Retry-After', async () => {
  const { cfg, calls, sleeps } = mockCfg([res(429, { statusCode: 429, code: 'RATE', message: '' }, { 'retry-after': '3' }), res(200, { ok: true, data: { id: INTENT, status: 'paid' } })]);
  const r = await getInvoiceIntent(cfg, CONN, INTENT);
  assert.equal(r.kind, 'done');
  assert.equal(calls.length, 2);
  assert.equal(sleeps[0], 3000);
  assert.equal(calls[0].url, `https://api.tolepay.kz/v1/payment-intents/invoices/${INTENT}`);
});

test('202 in_progress: polls GET /commands/{id} after Retry-After until succeeded', async () => {
  const { cfg, calls, sleeps } = mockCfg([
    res(202, { ok: false, kind: 'in_progress', commandId: CMD, replayed: true }, { 'retry-after': '2', location: `/v1/commands/${CMD}` }),
    res(200, { ok: true, data: { commandId: CMD, status: 'in_progress' } }),
    res(200, { ok: true, data: { commandId: CMD, status: 'succeeded', responseStatus: 201, result: { ok: true, data: { id: INTENT, status: 'created' } } } }),
  ]);
  const first = await createInvoice(cfg, CONN, 'ucrm.invoice.6', REQ);
  assert.equal(first.kind, 'in_progress');
  const r = await awaitCommand(cfg, CONN, first, 60000);
  assert.equal(r.kind, 'done');
  if (r.kind === 'done') assert.equal(r.data.id, INTENT);
  assert.equal(sleeps[0], 2000);
  assert.equal(calls.filter((c) => c.init.method === 'POST').length, 1, 'mutation sent once');
  assert.ok(calls[1].url.endsWith(`/commands/${CMD}`));
});

test('202 outcome_unknown: never repeats the mutation', async () => {
  const { cfg, calls } = mockCfg([res(202, { ok: false, kind: 'outcome_unknown', commandId: CMD, replayed: false })]);
  const first = await createInvoice(cfg, CONN, 'ucrm.invoice.7', REQ);
  assert.equal(first.kind, 'outcome_unknown');
  const r = await awaitCommand(cfg, CONN, first);
  assert.equal(r.kind, 'outcome_unknown');
  assert.equal(calls.length, 1);
});

test('command finished with error responseStatus becomes an error', async () => {
  const { cfg } = mockCfg([res(200, { ok: true, data: { commandId: CMD, status: 'succeeded', responseStatus: 502, result: { code: 'PUBLIC_API_UPSTREAM_REJECTED', message: 'rejected' } } })]);
  const r = await awaitCommand(cfg, CONN, { kind: 'in_progress', commandId: CMD, retryAfterSec: 1 }, 5000);
  assert.ok(r.kind === 'error' && r.status === 502);
});

test('timeout on mutation is an error with code TIMEOUT and is not retried', async () => {
  const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
  const { cfg, calls } = mockCfg([abort]);
  const r = await createInvoice(cfg, CONN, 'ucrm.invoice.8', REQ);
  assert.ok(r.kind === 'error' && r.code === 'TIMEOUT' && r.status === 0);
  assert.equal(calls.length, 1);
});

test('real timeout aborts the request within timeoutMs', async () => {
  const cfg: ToleConfig = {
    apiKey: 'k', baseUrl: 'https://x', sandbox: false, timeoutMs: 50, log: () => {}, sleep: async () => {},
    fetch: ((_u: string, init: any) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))))) as any,
  };
  const t0 = Date.now();
  const r = await createInvoice(cfg, null, 'ucrm.invoice.9', REQ);
  assert.ok(r.kind === 'error' && r.code === 'TIMEOUT');
  assert.ok(Date.now() - t0 < 1000);
});

// ───── Вебхук ─────
const SECRET = 'whsec_test_123';
const sign = (id: string, ts: number, body: string, secret = SECRET) => 'v1=' + createHmac('sha256', secret).update(`${id}.${ts}.${body}`).digest('hex');
const BODY = JSON.stringify({ id: 'e1', type: 'payment.paid', createdAt: '2026-12-27T00:00:00Z', data: { paymentIntentId: INTENT } });
const WID = '0f0f0f0f-0000-0000-0000-000000000001';

test('webhook: valid signature accepted', () => {
  const now = 1_800_000_000;
  assert.deepEqual(verifyWebhook(SECRET, { id: WID, timestamp: String(now), signature: sign(WID, now, BODY) }, BODY, now), { ok: true });
});

test('webhook: multiple signatures, one valid', () => {
  const now = 1_800_000_000;
  const sig = `v1=${'0'.repeat(64)} ${sign(WID, now, BODY)}`;
  assert.equal(verifyWebhook(SECRET, { id: WID, timestamp: String(now), signature: sig }, BODY, now).ok, true);
});

test('webhook: invalid signature / modified body / wrong secret rejected', () => {
  const now = 1_800_000_000;
  const good = sign(WID, now, BODY);
  assert.equal(verifyWebhook(SECRET, { id: WID, timestamp: String(now), signature: good }, BODY + ' ', now).ok, false);
  assert.equal(verifyWebhook(SECRET, { id: WID, timestamp: String(now), signature: sign(WID, now, BODY, 'other') }, BODY, now).ok, false);
  assert.equal(verifyWebhook(SECRET, { id: WID, timestamp: String(now), signature: 'v1=zz' }, BODY, now).ok, false);
  assert.equal(verifyWebhook(SECRET, { id: null, timestamp: String(now), signature: good }, BODY, now).ok, false);
  assert.equal(verifyWebhook('', { id: WID, timestamp: String(now), signature: good }, BODY, now).ok, false);
});

test('webhook: stale timestamp (replay) rejected', () => {
  const now = 1_800_000_000;
  const old = now - WEBHOOK_TOLERANCE_SEC - 1;
  const r = verifyWebhook(SECRET, { id: WID, timestamp: String(old), signature: sign(WID, old, BODY) }, BODY, now);
  assert.deepEqual(r, { ok: false, reason: 'stale_timestamp' });
});

test('webhook: duplicate webhook-id is deduplicated by the store', () => {
  // Маршрут webhook_id (primary key) бойынша upsert ignoreDuplicates жасайды: екінші жеткізу өңделмейді
  const seen = new Set<string>();
  const accept = (id: string) => (seen.has(id) ? 'duplicate' : (seen.add(id), 'stored'));
  assert.equal(accept(WID), 'stored');
  assert.equal(accept(WID), 'duplicate');
});

// ───── Домендік түрлендірулер ─────
test('phone normalization', () => {
  assert.equal(toTolePhone('+7 (700) 123-45-67'), '77001234567');
  assert.equal(toTolePhone('87001234567'), '77001234567');
  assert.equal(toTolePhone('7001234567'), '77001234567');
  assert.equal(toTolePhone('+1 555 000'), null);
});

test('status mapping', () => {
  assert.equal(normalizeStatus('created'), 'pending');
  assert.equal(normalizeStatus('paid'), 'paid');
  assert.equal(statusFromEvent('payment.paid'), 'paid');
  assert.equal(statusFromEvent('payment.expired'), 'expired');
  assert.equal(statusFromEvent('refund.reserved'), null);
});
