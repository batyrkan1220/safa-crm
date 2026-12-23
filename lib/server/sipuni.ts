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
  if (!r.ok || /^\s*<!DOCTYPE|^\s*<html/i.test(text)) {
    // Статистика API қате болса HTML «Что-то пошло не так» қайтарады — нақты себебін зиянсыз сұраныспен анықтаймыз
    throw new Error(await explain(creds));
  }
  return text;
}

/** Нақты себеп: жоқ ішкі нөмірге (0) жалған қоңырау — ешкімге шалынбайды, бірақ Сипуни кілт қатесін айтады */
async function explain(creds: SipuniCreds) {
  try {
    const hash = createHash('md5').update(['0', '0', '0', '0', creds.api_key, creds.api_secret].join('+')).digest('hex');
    const r = await fetch(`${BASE}/callback/call_number`, { method: 'POST', body: new URLSearchParams({ antiaon: '0', phone: '0', reverse: '0', sipnumber: '0', user: creds.api_key, hash }), signal: AbortSignal.timeout(15000) });
    const j: any = await r.json().catch(() => null);
    const m = String(j?.message ?? '');
    if (/secret key not defined/i.test(m)) return 'Сипуни: ключ интеграции не сохранён в кабинете. Откройте Сипуни → Интеграции → Интеграция по API, нажмите «Сгенерировать», затем «Сохранить», и введите этот ключ здесь.';
    if (/hash|sign/i.test(m)) return 'Сипуни: неверный ключ интеграции — скопируйте его заново из кабинета Сипуни.';
    if (/user|account|not found/i.test(m)) return 'Сипуни: неверный номер аккаунта (user).';
    if (m) return `Сипуни: ${m}`;
  } catch { /* */ }
  return 'Сипуни отклонил запрос — проверьте номер аккаунта и ключ интеграции (ключ должен быть сохранён в кабинете Сипуни).';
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
