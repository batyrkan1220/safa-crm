/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from 'crypto';

/**
 * Сипуни API (lk.sipuni.com → Интеграции → API): POST form-urlencoded,
 * hash = md5( параметрлер мәндері әліпби ретімен '+' арқылы + '+' + секрет ).
 * user — аккаунт нөмірі, secret — «Ключ интеграции». Кілттер тек серверде.
 */
const BASE = 'https://sipuni.com/api';

export type SipuniCreds = { api_key: string; api_secret: string }; // api_key = user (аккаунт нөмірі)

async function post(creds: SipuniCreds, path: string, params: Record<string, string>) {
  const all: Record<string, string> = { ...params, user: creds.api_key };
  const keys = Object.keys(all).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  const hash = createHash('md5').update([...keys.map((k) => all[k]), creds.api_secret].join('+')).digest('hex');
  const body = new URLSearchParams({ ...all, hash });
  const r = await fetch(`${BASE}/${path}`, { method: 'POST', body, signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  if (!r.ok) throw new Error(`Сипуни HTTP ${r.status}: ${text.slice(0, 150)}`);
  return text;
}

/** Қоңырау: алдымен менеджердің ішкі нөмірі, ол көтергенде — клиент */
export async function sipuniCall(creds: SipuniCreds, sipnumber: string, phone: string) {
  const text = await post(creds, 'callback/call_number', { antiaon: '0', phone, reverse: '0', sipnumber });
  let j: any = null;
  try { j = JSON.parse(text); } catch { /* */ }
  if (j && (j.success === false || j.result === 'error' || j.error)) throw new Error(j.message || j.error || 'Сипуни: ошибка вызова');
  if (!j && /error|ошибк|invalid|wrong/i.test(text)) throw new Error(`Сипуни: ${text.slice(0, 150)}`);
  return j ?? { raw: text };
}

/** Қызметкерлер мен статустары (CSV) */
export async function sipuniOperators(creds: SipuniCreds) {
  const text = await post(creds, 'statistic/operators', {});
  if (/^\s*\{/.test(text)) {
    const j = JSON.parse(text);
    throw new Error(j.message || j.error || 'Сипуни: неверный номер аккаунта или ключ');
  }
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = lines[0].includes(';') ? ';' : ',';
  const head = lines[0].split(sep).map((h) => h.trim().toLowerCase());
  const col = (...re: RegExp[]) => head.findIndex((h) => re.some((x) => x.test(h)));
  const iNum = col(/внутр/, /номер/, /number/, /sip/);
  const iName = col(/сотрудник/, /имя/, /фио/, /name/, /оператор/);
  const iStatus = col(/статус/, /status/, /присутств/);
  const iEmail = col(/mail/, /почт/);
  return lines.slice(1).map((l) => {
    const c = l.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''));
    const num = iNum >= 0 ? c[iNum] : c[0];
    return {
      employee_id: `sipuni:${num || c.join('|')}`,
      name: (iName >= 0 ? c[iName] : c[1]) ?? '',
      email: iEmail >= 0 && c[iEmail] ? c[iEmail].toLowerCase() : null,
      department: null as string | null,
      internal_number: num || null,
      line_status: iStatus >= 0 ? normStatus(c[iStatus]) : null,
      raw: Object.fromEntries(head.map((h, i) => [h, c[i]])),
    };
  }).filter((e) => e.internal_number);
}

function normStatus(s?: string) {
  const v = (s ?? '').toLowerCase();
  if (!v) return null;
  if (/разгов|talk|busy|занят/.test(v)) return 'busy';
  if (/не в сети|offline|недоступ|выкл|unavail/.test(v)) return 'offline';
  if (/в сети|online|доступ|free|свобод|available/.test(v)) return 'online';
  return v;
}
