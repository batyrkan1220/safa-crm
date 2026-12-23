/* eslint-disable @typescript-eslint/no-explicit-any */
import { tdb } from './tenant';
import { sipuniOperators } from './sipuni';

/**
 * Binotel API 4.0 (developers.binotel.ua): әр әдіс — өз URL-і, POST JSON, денесінде key + secret.
 * Кілттер тек серверде (binotel_settings), браузерге шықпайды.
 */
const BASE = process.env.BINOTEL_API_URL || 'https://api.binotel.com/api/4.0';

const ERRORS: Record<number, string> = {
  102: 'Такого метода нет',
  103: 'Не хватает данных',
  104: 'Неверные данные',
  105: 'Ошибка на стороне Binotel',
  106: 'Слишком частые запросы — попробуйте через минуту',
  120: 'Компания в Binotel отключена (проверьте баланс)',
  121: 'Неверный ключ или секрет API',
  150: 'Не удалось позвонить на внутренний номер (телефон менеджера не в сети?)',
  151: 'Не удалось позвонить на внешний номер',
};

export class BinotelError extends Error {
  code?: number;
  constructor(msg: string, code?: number) { super(msg); this.code = code; }
}

export type BinotelCreds = { api_key: string; api_secret: string };

export async function binotelCall(creds: BinotelCreds, method: string, params: Record<string, unknown> = {}) {
  const r = await fetch(`${BASE}/${method}.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...params, key: creds.api_key, secret: creds.api_secret }),
    signal: AbortSignal.timeout(20000),
  });
  const text = await r.text();
  let j: any = null;
  try { j = JSON.parse(text); } catch { /* json емес */ }
  if (!j) throw new BinotelError(`Binotel HTTP ${r.status}`);
  if (j.status && j.status !== 'success') {
    const code = Number(j.code) || undefined;
    throw new BinotelError((code && ERRORS[code]) || j.message || `Binotel: ошибка ${j.code ?? r.status}`, code);
  }
  return j;
}

export async function binotelCreds(tenantId: number): Promise<(BinotelCreds & { hook_secret: string; create_leads: boolean }) | null> {
  const { data } = await tdb(tenantId).from('binotel_settings').select('api_key, api_secret, hook_secret, create_leads').maybeSingle();
  if (!data?.api_key || !data?.api_secret) return null;
  return data as any;
}

/** Binotel-дің толық қызметкерлер тізімі (ішкі нөмірі, статусы, бөлімі) */
export async function binotelEmployees(creds: BinotelCreds) {
  const j = await binotelCall(creds, 'settings/list-of-employees');
  const list: any[] = Object.values(j.listOfEmployees ?? j.employees ?? {});
  return list.map((e: any) => ({
    employee_id: String(e.employeeID ?? e.id ?? e.endpointData?.internalNumber ?? ''),
    name: String(e.name ?? ''),
    email: e.email ? String(e.email).toLowerCase() : null,
    department: e.department ? String(e.department) : null,
    internal_number: e.endpointData?.internalNumber != null ? String(e.endpointData.internalNumber) : null,
    line_status: e.endpointData?.status?.status ?? (typeof e.endpointData?.status === 'string' ? e.endpointData.status : null),
    raw: e,
  })).filter((e) => e.employee_id);
}

/** Binotel тізімін CRM-ге сақтау; жаңа қызметкерлерді email бойынша CRM пайдаланушысына автоматты байлау */
export async function syncBinotelEmployees(tenantId: number, creds: BinotelCreds, provider: 'binotel' | 'sipuni' = 'binotel') {
  const db = tdb(tenantId);
  const list = provider === 'sipuni' ? await sipuniOperators(creds) : await binotelEmployees(creds);
  const [{ data: existing }, { data: profiles }] = await Promise.all([
    db.from('binotel_employees').select('employee_id, user_id').eq('provider', provider),
    db.from('profiles').select('id, email, full_name').eq('is_active', true),
  ]);
  const prev = new Map((existing ?? []).map((x: any) => [x.employee_id, x.user_id]));
  const byEmail = new Map((profiles ?? []).filter((p: any) => p.email).map((p: any) => [String(p.email).toLowerCase(), p.id]));
  const byName = new Map((profiles ?? []).filter((p: any) => p.full_name).map((p: any) => [String(p.full_name).trim().toLowerCase(), p.id]));
  const now = new Date().toISOString();
  const rows = list.map((e) => ({
    tenant_id: tenantId,
    provider,
    ...e,
    user_id: prev.has(e.employee_id) ? prev.get(e.employee_id) : (e.email && byEmail.get(e.email)) || byName.get(e.name.trim().toLowerCase()) || null,
    synced_at: now,
  }));
  if (rows.length) {
    const { error } = await db.from('binotel_employees').upsert(rows, { onConflict: 'tenant_id,employee_id' });
    if (error) throw new Error(error.message);
  }
  // Binotel-ден өшірілгендер
  const ids = new Set(rows.map((r) => r.employee_id));
  const gone = (existing ?? []).map((x: any) => x.employee_id).filter((id: string) => !ids.has(id));
  if (gone.length) await db.from('binotel_employees').delete().in('employee_id', gone);
  await db.from('binotel_settings').update({ status: { ok: true, at: now, employees: rows.length }, updated_at: now }).eq('tenant_id', tenantId);
  return rows.length;
}

/** Binotel номер форматы: 0XXXXXXXXX (UA) немесе толық халықаралық; KZ үшін 7XXXXXXXXXX */
export const binotelNumber = (phone: string) => phone.replace(/\D/g, '').replace(/^8(?=\d{10}$)/, '7');
