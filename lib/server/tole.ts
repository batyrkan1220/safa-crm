/**
 * Tole Payments API (Kaspi счёт) — серверлік адаптер. Тек серверде қолданылады: кілттер браузерге шықпайды.
 * Келісімшарт: https://api.tolepay.kz/v1/openapi.json (Tole Payments API 1.1.0).
 *
 * Ережелер:
 *  - Authorization: Bearer <TOLE_API_KEY>, Content-Type: application/json, X-Tole-Connection-Id (компанияның қосылымы).
 *  - Әр өзгертетін сұраныста тұрақты Idempotency-Key (жергілікті операция id-нан) — қайталағанда кілт өзгермейді.
 *  - 200/201 — дайын. 202 in_progress — Retry-After бойынша GET /commands/{commandId} сұраймыз.
 *    202 outcome_unknown — мутацияны ешқашан қайталамаймыз, тек command/payment-intent күйін тексереміз.
 *  - Оқу (GET) сұраныстары ғана экспоненциалды кідіріспен қайталанады; төлем мутациялары, 4xx және белгісіз нәтиже — жоқ.
 *  - Логта кілт, құпия, телефон, төлем сілтемесі, провайдердің шикі жауабы болмайды.
 *  - tole_sk_test… кілті → /v1/sandbox/* жолдары (Kaspi-ге ештеңе бармайды).
 *
 * Бұл файл ешқандай алиас импорттамайды — `node --test` арқылы тікелей тексеріледі.
 */
import { createHmac, timingSafeEqual } from 'crypto';

// ───────────────────────── Түрлер (OpenAPI сызбаларынан) ─────────────────────────

/** CreateLiveInvoiceRequest / CreateInvoiceRequest (тек біз қолданатын өрістер) */
export interface ToleCartItem {
  name: string; // 1..100
  price: number; // бүтін теңге, 1..100 000 000
  quantity: number; // 1..1 000 000
  unitId?: number;
}
export interface ToleCreateInvoiceRequest {
  phoneNumber: string; // ^\+?7[0-9]{10}$
  amount?: number; // бүтін теңге, 1..100 000 000
  cartItems?: ToleCartItem[];
  comment?: string; // ≤200 — клиентке Kaspi-де көрінеді
  externalOrderId?: string; // ≤128 — Kaspi-ге жіберілмейді
  internalComment?: string; // ≤500
  serviceName?: string; // ≤100, cartItems-пен бірге болмайды
}

/** PaymentIntent.status */
export type ToleIntentStatus = 'pending' | 'paid' | 'cancelled' | 'expired' | 'failed' | 'partially_refunded' | 'refunded';

export interface TolePaymentIntent {
  id: string;
  kind?: 'invoice' | 'qr';
  status: string; // create жауабында «created» болуы мүмкін — normalizeStatus қараңыз
  amount?: number;
  receiptUrl?: string | null;
  receiptStatus?: string;
  externalOrderId?: string | null;
  paidAt?: string | null;
  environment?: 'live' | 'sandbox';
  revision?: number;
}

export type ToleResult<T> =
  | { kind: 'done'; status: number; data: T; commandId?: string; replayed?: boolean }
  | { kind: 'in_progress'; commandId: string; retryAfterSec: number; location?: string }
  | { kind: 'outcome_unknown'; commandId: string }
  | { kind: 'error'; status: number; code: string; message: string; retryAfterSec?: number };

export interface ToleCommand {
  commandId: string;
  status: string; // мыс. succeeded
  responseStatus?: number;
  result?: { ok?: boolean; data?: any; commandId?: string } | null; // eslint-disable-line @typescript-eslint/no-explicit-any
}

// ───────────────────────── Баптау ─────────────────────────

export interface ToleConfig {
  apiKey: string;
  baseUrl: string;
  /** tole_sk_test… → sandbox жолдары */
  sandbox: boolean;
  timeoutMs: number;
  fetch: typeof fetch;
  /** Кідіріс (тесттерде жылдам) */
  sleep: (ms: number) => Promise<void>;
  log: (entry: Record<string, unknown>) => void;
}

const defaultLog = (e: Record<string, unknown>) => console.log(JSON.stringify({ svc: 'tole', ...e }));

/** Ортадан баптау. Кілт жоқ болса — null (төлем өшірулі). */
export function toleConfigFromEnv(env: Record<string, string | undefined> = process.env): ToleConfig | null {
  const apiKey = (env.TOLE_API_KEY || '').trim();
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: (env.TOLE_API_URL || 'https://api.tolepay.kz/v1').replace(/\/+$/, ''),
    sandbox: apiKey.startsWith('tole_sk_test'),
    timeoutMs: Number(env.TOLE_TIMEOUT_MS || 20000),
    fetch: globalThis.fetch.bind(globalThis),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    log: defaultLog,
  };
}

/** Idempotency-Key: ^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$ — жергілікті операциядан тұрақты */
export function idempotencyKey(scope: string, localId: string | number): string {
  const k = `ucrm.${scope}.${localId}`.replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 100);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(k)) throw new Error('bad idempotency key');
  return k;
}

/** Телефонды Tole форматына: 7XXXXXXXXXX (8… және +7… қабылданады) */
export function toTolePhone(raw: string): string | null {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1);
  if (d.length === 10) d = '7' + d;
  return /^7[0-9]{10}$/.test(d) ? d : null;
}

/** create жауабындағы «created» → pending; белгісіз мәндер өзгеріссіз */
export function normalizeStatus(s: string | null | undefined): string {
  if (!s) return 'pending';
  if (s === 'created' || s === 'processing') return 'pending';
  return s;
}

// ───────────────────────── HTTP ─────────────────────────

const retryAfterSec = (h: Headers | null, fallback: number) => {
  const v = h?.get('retry-after');
  if (!v) return fallback;
  const n = Number(v);
  if (Number.isFinite(n)) return Math.max(0, Math.min(n, 60));
  const t = Date.parse(v);
  return Number.isFinite(t) ? Math.max(0, Math.min((t - Date.now()) / 1000, 60)) : fallback;
};

interface Req {
  method: 'GET' | 'POST';
  path: string; // /invoices …
  connectionId?: string | null;
  body?: unknown;
  idempotencyKey?: string;
}

async function rawRequest(cfg: ToleConfig, r: Req): Promise<{ status: number; json: any; headers: Headers | null; timeout?: boolean }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const headers: Record<string, string> = { Authorization: `Bearer ${cfg.apiKey}`, Accept: 'application/json' };
  if (r.body !== undefined) headers['Content-Type'] = 'application/json';
  if (r.connectionId) headers['X-Tole-Connection-Id'] = r.connectionId;
  if (r.idempotencyKey) headers['Idempotency-Key'] = r.idempotencyKey;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), cfg.timeoutMs);
  try {
    const res = await cfg.fetch(cfg.baseUrl + r.path, { method: r.method, headers, body: r.body === undefined ? undefined : JSON.stringify(r.body), signal: ac.signal });
    const text = await res.text();
    let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, json, headers: res.headers };
  } catch (e: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
    return { status: 0, json: null, headers: null, timeout: e?.name === 'AbortError' };
  } finally {
    clearTimeout(timer);
  }
}

/** Жолдың аты логқа (id-ларсыз) */
const route = (p: string) => p.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id').split('?')[0];

function toResult<T>(r: { status: number; json: any; headers: Headers | null; timeout?: boolean }): ToleResult<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (r.status === 0) return { kind: 'error', status: 0, code: r.timeout ? 'TIMEOUT' : 'NETWORK', message: r.timeout ? 'Нет ответа от платёжного сервиса' : 'Платёжный сервис недоступен' };
  const j = r.json ?? {};
  if (r.status === 202 && j && j.ok === false && (j.kind === 'in_progress' || j.kind === 'outcome_unknown')) {
    if (j.kind === 'outcome_unknown') return { kind: 'outcome_unknown', commandId: String(j.commandId) };
    return { kind: 'in_progress', commandId: String(j.commandId), retryAfterSec: retryAfterSec(r.headers, 2), location: r.headers?.get('location') ?? undefined };
  }
  if (r.status >= 200 && r.status < 300 && j && j.ok === true) return { kind: 'done', status: r.status, data: j.data as T, commandId: j.commandId, replayed: j.replayed };
  return {
    kind: 'error',
    status: r.status,
    code: String(j?.code || `HTTP_${r.status}`),
    message: String(j?.message || 'Ошибка платёжного сервиса').slice(0, 300),
    retryAfterSec: r.status === 429 || r.status === 503 ? retryAfterSec(r.headers, 2) : undefined,
  };
}

/** Қауіпсіз оқу: 429/5xx/желі қатесінде экспоненциалды кідіріспен ≤3 рет қайталау */
async function safeGet<T>(cfg: ToleConfig, path: string, connectionId?: string | null, attempts = 3): Promise<ToleResult<T>> {
  let last: ToleResult<T> = { kind: 'error', status: 0, code: 'NETWORK', message: '' };
  for (let i = 0; i < attempts; i++) {
    const t0 = Date.now();
    last = toResult<T>(await rawRequest(cfg, { method: 'GET', path, connectionId }));
    cfg.log({ op: 'GET', route: route(path), status: last.kind === 'error' ? last.status : 200, kind: last.kind, ms: Date.now() - t0, attempt: i + 1 });
    const retryable = last.kind === 'error' && (last.status === 0 || last.status === 429 || last.status >= 500);
    if (!retryable || i === attempts - 1) return last;
    const wait = last.kind === 'error' && last.retryAfterSec != null ? last.retryAfterSec * 1000 : 500 * 2 ** i;
    await cfg.sleep(Math.min(wait, 10000));
  }
  return last;
}

/** Мутация: бір рет қана, тұрақты Idempotency-Key-пен. Ешқашан автоматты қайталанбайды. */
async function mutate<T>(cfg: ToleConfig, path: string, body: unknown, idemKey: string, connectionId?: string | null): Promise<ToleResult<T>> {
  const t0 = Date.now();
  const res = toResult<T>(await rawRequest(cfg, { method: 'POST', path, body, idempotencyKey: idemKey, connectionId }));
  cfg.log({ op: 'POST', route: route(path), status: res.kind === 'error' ? res.status : res.kind === 'done' ? res.status : 202, kind: res.kind, code: res.kind === 'error' ? res.code : undefined, ms: Date.now() - t0 });
  return res;
}

const p = (cfg: ToleConfig, live: string, sandbox: string) => (cfg.sandbox ? sandbox : live);

// ───────────────────────── Операциялар ─────────────────────────

/** Kaspi счёт жасау (POST /invoices; sandbox: POST /sandbox/invoices). Синхронды (async=false). */
export function createInvoice(cfg: ToleConfig, connectionId: string | null, idemKey: string, req: ToleCreateInvoiceRequest) {
  return mutate<TolePaymentIntent>(cfg, p(cfg, '/invoices', '/sandbox/invoices'), req, idemKey, connectionId);
}

/** Идемпотентті команданың күйі (GET /commands/{commandId}) */
export function getCommand(cfg: ToleConfig, connectionId: string | null, commandId: string) {
  return safeGet<ToleCommand>(cfg, p(cfg, `/commands/${encodeURIComponent(commandId)}`, `/sandbox/commands/${encodeURIComponent(commandId)}`), connectionId);
}

/** Төлемнің тұрақты күйі (GET /payment-intents/invoices/{id}; sandbox: GET /sandbox/payment-intents/{id}) */
export function getInvoiceIntent(cfg: ToleConfig, connectionId: string | null, paymentIntentId: string) {
  const id = encodeURIComponent(paymentIntentId);
  return safeGet<TolePaymentIntent>(cfg, p(cfg, `/payment-intents/invoices/${id}`, `/sandbox/payment-intents/${id}`), connectionId);
}

/**
 * 202 in_progress болса — Retry-After бойынша команданы сұрап, нәтижені күтеміз (уақыт шегімен).
 * outcome_unknown — қайталамаймыз, сол күйінде қайтарамыз (кейін reconcile).
 */
export async function awaitCommand(cfg: ToleConfig, connectionId: string | null, first: ToleResult<TolePaymentIntent>, maxWaitMs = 25000): Promise<ToleResult<TolePaymentIntent>> {
  let cur = first;
  const deadline = Date.now() + maxWaitMs;
  while (cur.kind === 'in_progress' && Date.now() < deadline) {
    await cfg.sleep(Math.max(500, Math.min(cur.retryAfterSec * 1000, 10000)));
    const c = await getCommand(cfg, connectionId, cur.commandId);
    if (c.kind !== 'done') {
      if (c.kind === 'error' && c.status !== 0 && c.status !== 429 && c.status < 500) return c as ToleResult<TolePaymentIntent>;
      continue;
    }
    const st = String(c.data?.status || '');
    const rs = Number(c.data?.responseStatus ?? 0);
    if (st === 'succeeded' && c.data.result?.data) return { kind: 'done', status: rs || 201, data: c.data.result.data as TolePaymentIntent, commandId: cur.commandId };
    if (st === 'outcome_unknown') return { kind: 'outcome_unknown', commandId: cur.commandId };
    // Команда аяқталып, қатемен жауап сақталған (responseStatus ≥ 400) — қате ретінде қайтарамыз
    if (rs >= 400) {
      const r: any = c.data.result ?? {}; // eslint-disable-line @typescript-eslint/no-explicit-any
      return { kind: 'error', status: rs, code: String(r.code || `HTTP_${rs}`), message: String(r.message || 'Платёж не создан').slice(0, 300) };
    }
    cur = { kind: 'in_progress', commandId: cur.commandId, retryAfterSec: 2 };
  }
  return cur;
}

// ───────────────────────── Вебхук ─────────────────────────

/** Уақыт айырмасы шегі (қайталап жіберу шабуылынан) */
export const WEBHOOK_TOLERANCE_SEC = 300;

/**
 * Қолтаңбаны тексеру: v1=hex(HMAC-SHA256(secret, "<webhook-id>.<webhook-timestamp>.<exact_body>")).
 * Тақырыпта бірнеше қолтаңба болуы мүмкін (бос орын/үтір арқылы) — кез келгені сәйкес келсе жеткілікті.
 */
export function verifyWebhook(secret: string, h: { id: string | null; timestamp: string | null; signature: string | null }, rawBody: string, nowSec = Math.floor(Date.now() / 1000)): { ok: true } | { ok: false; reason: string } {
  if (!secret) return { ok: false, reason: 'no_secret' };
  if (!h.id || !h.timestamp || !h.signature) return { ok: false, reason: 'missing_headers' };
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts)) return { ok: false, reason: 'bad_timestamp' };
  if (Math.abs(nowSec - ts) > WEBHOOK_TOLERANCE_SEC) return { ok: false, reason: 'stale_timestamp' };
  const expected = createHmac('sha256', secret).update(`${h.id}.${h.timestamp}.${rawBody}`).digest();
  const sigs = h.signature.split(/[\s,]+/).map((s) => s.trim()).filter((s) => s.startsWith('v1='));
  for (const s of sigs) {
    const hex = s.slice(3);
    if (!/^[0-9a-f]+$/i.test(hex) || hex.length !== expected.length * 2) continue;
    if (timingSafeEqual(Buffer.from(hex, 'hex'), expected)) return { ok: true };
  }
  return { ok: false, reason: 'bad_signature' };
}

/** payment.* оқиғасынан жергілікті күй */
export function statusFromEvent(type: string): string | null {
  const m: Record<string, string> = {
    'payment.created': 'pending',
    'payment.paid': 'paid',
    'payment.cancelled': 'cancelled',
    'payment.expired': 'expired',
    'payment.failed': 'failed',
    'payment.partially_refunded': 'partially_refunded',
    'payment.refunded': 'refunded',
  };
  return m[type] ?? null;
}
