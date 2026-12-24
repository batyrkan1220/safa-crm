'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { startJob } from '@/lib/progress';
import { normalizePhone } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { Button, Card, Select, TopBar } from '../ui';

/* ───────────── CSV оқу: кодировка (UTF-8 / Windows-1251), бөлгіш (; , таб), көпжолды ұяшықтар ───────────── */
function decode(buf: ArrayBuffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder('windows-1251').decode(buf); // Битрикс24 / Excel экспорты
  }
  return text.replace(/^\uFEFF/, '');
}
function parseCsv(text: string): string[][] {
  const first = text.slice(0, text.indexOf('\n') > 0 ? text.indexOf('\n') : text.length);
  const cnt = (c: string) => first.split(c).length;
  const sep = [';', ',', '\t'].sort((a, b) => cnt(b) - cnt(a))[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

/* ───────────── Мән түрлендіргіштер ───────────── */
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9әғқңөұүһі]+/gi, ' ').trim();
function parseDate(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const dt = new Date(y, Number(m[2]) - 1, Number(m[1]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
    return isNaN(dt.getTime()) ? null : dt.toISOString();
  }
  const dt = new Date(s);
  return isNaN(dt.getTime()) ? null : dt.toISOString();
}
const parseMoney = (v: string) => Number(v.replace(/[^\d,.-]/g, '').replace(/\s/g, '').replace(',', '.')) || 0;
const splitList = (v: string) => v.split(/[,;\n|]+/).map((x) => x.trim()).filter(Boolean);

/* ───────────── Мақсат өрістері ───────────── */
type Target = { key: string; label: string; group: string; multi?: boolean; syn?: string[] };
const BASE: Target[] = [
  { key: 'lead.name', label: 'Название сделки', group: 'Сделка', syn: ['название сделки', 'название', 'сделка', 'title', 'наименование'] },
  { key: 'lead.price', label: 'Бюджет', group: 'Сделка', syn: ['бюджет', 'сумма', 'сумма сделки', 'opportunity', 'price', 'стоимость'] },
  { key: 'lead.responsible', label: 'Ответственный', group: 'Сделка', syn: ['ответственный', 'ответственный за сделку', 'responsible', 'менеджер', 'ответственный пользователь'] },
  { key: 'lead.pipeline', label: 'Воронка', group: 'Сделка', syn: ['воронка', 'направление', 'pipeline', 'категория'] },
  { key: 'lead.stage', label: 'Этап', group: 'Сделка', syn: ['этап', 'стадия', 'статус', 'stage', 'стадия сделки', 'этап сделки'] },
  { key: 'lead.created_at', label: 'Дата создания', group: 'Сделка', syn: ['дата создания', 'создано', 'created', 'date create', 'создана'] },
  { key: 'lead.closed_at', label: 'Дата закрытия', group: 'Сделка', syn: ['дата закрытия', 'закрыта', 'closedate', 'дата завершения'] },
  { key: 'lead.source', label: 'Источник', group: 'Сделка', syn: ['источник', 'source', 'канал'] },
  { key: 'lead.tags', label: 'Теги сделки', group: 'Сделка', syn: ['теги', 'тег', 'tags'] },
  { key: 'lead.note', label: 'Примечание (в ленту)', group: 'Сделка', multi: true, syn: ['комментарий', 'примечание', 'комментарии', 'comments', 'описание'] },
  ...['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].map((u) => ({ key: `lead.utm.${u}`, label: u.toUpperCase(), group: 'Сделка', syn: [u, u.replace('_', ' ')] })),
  { key: 'contact.name', label: 'Контакт: ФИО', group: 'Контакт', syn: ['контакт', 'фио', 'имя контакта', 'основной контакт', 'контакт фио', 'клиент', 'полное имя'] },
  { key: 'contact.first_name', label: 'Контакт: Имя', group: 'Контакт', syn: ['имя', 'first name'] },
  { key: 'contact.last_name', label: 'Контакт: Фамилия', group: 'Контакт', syn: ['фамилия', 'last name'] },
  { key: 'contact.phone', label: 'Телефон', group: 'Контакт', multi: true, syn: ['телефон', 'рабочий телефон', 'мобильный телефон', 'phone', 'тел', 'номер телефона', 'контакт телефон', 'домашний телефон', 'другой телефон'] },
  { key: 'contact.email', label: 'Email', group: 'Контакт', multi: true, syn: ['email', 'e mail', 'почта', 'рабочий e mail', 'контакт e mail', 'электронная почта'] },
  { key: 'contact.position', label: 'Должность', group: 'Контакт', syn: ['должность', 'position'] },
  { key: 'contact.tags', label: 'Теги контакта', group: 'Контакт' },
  { key: 'company.name', label: 'Компания', group: 'Компания', syn: ['компания', 'название компании', 'company', 'организация'] },
];

type Mode = 'leads' | 'contacts';
type ErrRow = { row: number; reason: string };

export function ImportView() {
  const refs = useRefs();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<string[][]>([]);
  const [mode, setMode] = useState<Mode>('leads');
  const [map, setMap] = useState<Record<number, string>>({}); // колонка индексі → мақсат кілті
  const [pipelineId, setPipelineId] = useState<number>(refs.pipelines[0]?.id ?? 0);
  const [defStage, setDefStage] = useState<number>(0);
  const [defResp, setDefResp] = useState<string>(refs.me.id);
  const [respMap, setRespMap] = useState<Record<string, string>>({});
  const [stageMap, setStageMap] = useState<Record<string, number>>({});
  const [tag, setTag] = useState(`импорт_${new Date().toISOString().slice(0, 10)}`);
  const [dedupe, setDedupe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: number; fail: number; errors: ErrRow[]; contacts: number; reused: number } | null>(null);
  const [progress, setProgress] = useState(0);

  const header = rows[0] ?? [];
  const data = useMemo(() => rows.slice(1), [rows]);
  const [extraUsers, setExtraUsers] = useState<any[]>([]); // импорт кезінде жасалған қызметкерлер
  const [creating, setCreating] = useState(false);
  const allUsers = useMemo(() => [...(refs.profiles as any[]), ...extraUsers.filter((x) => !(refs.profiles as any[]).some((p) => p.id === x.id))], [refs.profiles, extraUsers]);
  const users = allUsers.filter((p: any) => p.is_active !== false);

  // CRM қосымша өрістері — мақсат ретінде
  const targets: Target[] = useMemo(() => {
    const custom = (refs.fields as any[]).filter((f) => !f.formula && f.type !== 'file').map((f) => ({
      key: `${f.entity}.custom.${f.code ?? f.id}`,
      label: f.name,
      group: f.entity === 'lead' ? 'Поля сделки' : f.entity === 'contact' ? 'Поля контакта' : 'Поля компании',
      syn: [f.name],
    }));
    const all = [...BASE, ...custom];
    return mode === 'contacts' ? all.filter((t) => !t.key.startsWith('lead.')) : all;
  }, [refs.fields, mode]);
  const fieldOf = (key: string) => {
    const m = key.match(/^(lead|contact|company)\.custom\.(.+)$/);
    return m ? (refs.fields as any[]).find((f) => f.entity === m[1] && String(f.code ?? f.id) === m[2]) : null;
  };

  // Колонкалар тақырыбы бойынша автоматты сәйкестендіру
  function autoMap(h: string[], m: Mode) {
    const out: Record<number, string> = {};
    const used = new Set<string>();
    const list = m === 'contacts' ? targets.filter((t) => !t.key.startsWith('lead.')) : targets;
    h.forEach((raw, i) => {
      const n = norm(raw);
      if (!n) return;
      const free = (t: Target) => t.multi || !used.has(t.key);
      const exact = list.find((t) => free(t) && ((t.syn ?? []).some((s) => norm(s) === n) || norm(t.label) === n));
      // Ең ұзын сәйкес синоним жеңеді: «Контакт: Рабочий телефон» → Телефон (Контакт емес)
      let best: Target | undefined;
      let bestLen = 0;
      for (const t of list) {
        if (!free(t)) continue;
        for (const syn of t.syn ?? []) {
          const sn = norm(syn);
          if (sn.length > 3 && sn.length > bestLen && n.includes(sn)) { best = t; bestLen = sn.length; }
        }
      }
      const hit = exact ?? best;
      if (hit) { out[i] = hit.key; used.add(hit.key); }
    });
    return out;
  }

  async function onFile(f: File) {
    setResult(null);
    setFileName(f.name);
    const r = parseCsv(decode(await f.arrayBuffer()));
    setRows(r);
    setMap(autoMap(r[0] ?? [], mode));
    setRespMap({});
    setStageMap({});
  }

  const colOf = (key: string) => Object.entries(map).filter(([, k]) => k === key).map(([i]) => Number(i));
  const cell = (r: string[], key: string) => colOf(key).map((i) => (r[i] ?? '').trim()).filter(Boolean);
  const one = (r: string[], key: string) => cell(r, key)[0] ?? '';

  // Жауаптылар: файлдағы бірегей мәндер → CRM қызметкері (атымен/email-мен автоматты)
  const respValues = useMemo(() => [...new Set(data.map((r) => one(r, 'lead.responsible')).filter(Boolean))].slice(0, 300), [data, map]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoUser = (v: string) => {
    const n = norm(v);
    const rev = n.split(' ').reverse().join(' ');
    return allUsers.find((u: any) => [norm(u.full_name ?? ''), norm(u.email ?? '')].some((x) => x && (x === n || x === rev)))?.id
      ?? allUsers.find((u: any) => { const x = norm(u.full_name ?? ''); return x && n.length > 3 && (x.includes(n) || n.includes(x)); })?.id ?? '';
  };
  const respOf = (v: string) => (v ? respMap[v] ?? autoUser(v) : '') || defResp;

  // Этаптар: «воронка|этап» мәндері → CRM этапы
  const pipeOpen = refs.stages.filter((s: any) => s.pipeline_id === pipelineId && s.kind !== 'unsorted');
  const firstStage = defStage || pipeOpen.find((s: any) => s.kind === 'open')?.id || pipeOpen[0]?.id || 0;
  const stageKey = (r: string[]) => [one(r, 'lead.pipeline'), one(r, 'lead.stage')].filter(Boolean).join(' → ');
  const stageValues = useMemo(() => [...new Set(data.map(stageKey).filter(Boolean))].slice(0, 300), [data, map]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoStage = (k: string) => {
    const [p, st] = k.includes(' → ') ? k.split(' → ') : ['', k];
    const pipe = p ? refs.pipelines.find((x: any) => norm(x.name) === norm(p)) : null;
    const pool = refs.stages.filter((s: any) => s.kind !== 'unsorted' && (pipe ? s.pipeline_id === pipe.id : s.pipeline_id === pipelineId));
    const n = norm(st);
    return pool.find((s: any) => norm(s.name) === n)?.id
      ?? (/(успешн|выигр|won|реализован)/.test(n) && !/не реализ/.test(n) ? pool.find((s: any) => s.kind === 'won')?.id : undefined)
      ?? (/(провал|проигр|lost|отказ|не реализ|закрыто и не)/.test(n) ? pool.find((s: any) => s.kind === 'lost')?.id : undefined)
      ?? 0;
  };
  const stageOf = (r: string[]) => { const k = stageKey(r); return (k ? stageMap[k] ?? autoStage(k) : 0) || firstStage; };

  // Бір жолды CRM объектісіне түрлендіру (алдын ала көру және импорт үшін)
  function build(r: string[]) {
    const custom: Record<string, Record<string, any>> = { lead: {}, contact: {}, company: {} };
    for (const [i, key] of Object.entries(map)) {
      const f = fieldOf(key);
      const v = (r[Number(i)] ?? '').trim();
      if (!f || !v) continue;
      const k = String(f.code ?? f.id);
      custom[f.entity][k] =
        f.type === 'number' || f.type === 'price' ? parseMoney(v)
        : f.type === 'checkbox' ? /^(1|да|yes|true|y|\+)$/i.test(v)
        : f.type === 'date' || f.type === 'birthday' ? (parseDate(v) ?? v).slice(0, 10)
        : f.type === 'date_time' ? parseDate(v) ?? v
        : f.type === 'multiselect' ? splitList(v)
        : v;
    }
    const first = one(r, 'contact.first_name');
    const last = one(r, 'contact.last_name');
    const cname = one(r, 'contact.name') || [first, last].filter(Boolean).join(' ');
    const phones = [...new Set(cell(r, 'contact.phone').flatMap(splitList).map(normalizePhone).filter((p) => p.length >= 10))];
    const emails = [...new Set(cell(r, 'contact.email').flatMap(splitList).filter((e) => e.includes('@')).map((e) => e.toLowerCase()))];
    const utm: Record<string, string> = {};
    for (const u of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) { const v = one(r, `lead.utm.${u}`); if (v) utm[u] = v; }
    const srcName = one(r, 'lead.source');
    return {
      lead: {
        name: one(r, 'lead.name') || (cname ? `Сделка с ${cname}` : ''),
        price: parseMoney(one(r, 'lead.price')),
        responsible_id: respOf(one(r, 'lead.responsible')),
        stage_id: stageOf(r),
        created_at: parseDate(one(r, 'lead.created_at')),
        closed_at: parseDate(one(r, 'lead.closed_at')),
        source_id: srcName ? (refs.sources as any[]).find((s) => norm(s.name) === norm(srcName))?.id ?? null : (refs.sources as any[]).find((s) => s.kind === 'import')?.id ?? null,
        tags: [...cell(r, 'lead.tags').flatMap(splitList), ...(tag ? [tag] : [])],
        notes: cell(r, 'lead.note'),
        custom: custom.lead,
        utm,
      },
      contact: (cname || phones.length || emails.length) ? {
        name: cname || (phones[0] ? `Контакт ${phones[0]}` : emails[0]),
        first_name: first || null, last_name: last || null,
        position: one(r, 'contact.position') || null,
        phones, emails, custom: custom.contact,
        tags: [...cell(r, 'contact.tags').flatMap(splitList), ...(tag && mode === 'contacts' ? [tag] : [])],
      } : null,
      company: one(r, 'company.name') ? { name: one(r, 'company.name'), custom: custom.company } : null,
    };
  }

  /* ───────────── Импорт ───────────── */
  async function run() {
    const supabase = sb();
    setBusy(true);
    setResult(null);
    setProgress(0);
    const errors: ErrRow[] = [];
    let ok = 0, contacts = 0, reused = 0;
    const job = startJob(`Импорт ${mode === 'leads' ? 'сделок' : 'контактов'} · ${data.length}`, data.length);
    const companyCache = new Map<string, number>();
    const contactCache = new Map<string, number>(); // телефон/email → id (файл ішіндегі дубльдер үшін)
    const tagCache = new Map<string, number>();
    const pipeOfStage = new Map(refs.stages.map((s: any) => [s.id, s.pipeline_id]));

    const tagId = async (entity: string, name: string) => {
      const k = `${entity}|${name}`;
      if (tagCache.has(k)) return tagCache.get(k)!;
      let { data: t } = await supabase.from('tags').select('id').eq('entity', entity).eq('name', name).maybeSingle();
      if (!t) ({ data: t } = await supabase.from('tags').insert({ entity, name }).select('id').single());
      if (t) tagCache.set(k, t.id);
      return t?.id as number | undefined;
    };
    const addTags = async (entity: string, id: number, names: string[]) => {
      const ids = (await Promise.all([...new Set(names)].map((n) => tagId(entity, n)))).filter(Boolean) as number[];
      if (ids.length) await supabase.from('entity_tags').upsert(ids.map((tag_id) => ({ entity, entity_id: id, tag_id })), { ignoreDuplicates: true });
    };

    const handle = async (r: string[], idx: number) => {
      try {
        const o = build(r);
        if (mode === 'leads' && !o.lead.stage_id) throw new Error('Не выбран этап');
        if (mode === 'contacts' && !o.contact) throw new Error('Нет имени, телефона и email');
        // Компания
        let company_id: number | null = null;
        if (o.company) {
          const key = norm(o.company.name);
          if (companyCache.has(key)) company_id = companyCache.get(key)!;
          else {
            const { data: ex } = await supabase.from('companies').select('id').ilike('name', o.company.name).is('deleted_at', null).limit(1).maybeSingle();
            company_id = ex?.id ?? null;
            if (!company_id) {
              const { data: c, error } = await supabase.from('companies').insert({ name: o.company.name, responsible_id: o.lead.responsible_id, custom: o.company.custom }).select('id').single();
              if (error) throw error;
              company_id = c.id;
            }
            companyCache.set(key, company_id!);
          }
        }
        // Контакт (дубльдер: телефон, сосын email бойынша)
        let contact_id: number | null = null;
        if (o.contact) {
          const keys = [...o.contact.phones, ...o.contact.emails];
          for (const k of keys) if (contactCache.has(k)) { contact_id = contactCache.get(k)!; break; }
          if (!contact_id && dedupe) {
            for (const p of o.contact.phones) {
              const { data: ex } = await supabase.from('contacts').select('id').contains('phones', [p]).is('deleted_at', null).limit(1).maybeSingle();
              if (ex) { contact_id = ex.id; break; }
            }
            if (!contact_id) for (const e of o.contact.emails) {
              const { data: ex } = await supabase.from('contacts').select('id').contains('emails', [e]).is('deleted_at', null).limit(1).maybeSingle();
              if (ex) { contact_id = ex.id; break; }
            }
            if (contact_id) reused++;
          }
          if (!contact_id) {
            const { data: c, error } = await supabase.from('contacts').insert({
              name: o.contact.name, first_name: o.contact.first_name, last_name: o.contact.last_name, position: o.contact.position,
              phones: o.contact.phones, emails: o.contact.emails, company_id, responsible_id: o.lead.responsible_id, custom: o.contact.custom,
              ...(mode === 'contacts' && o.lead.created_at ? { created_at: o.lead.created_at } : {}),
            }).select('id').single();
            if (error) throw error;
            contact_id = c.id;
            contacts++;
          }
          keys.forEach((k) => contactCache.set(k, contact_id!));
          if (o.contact.tags.length) await addTags('contact', contact_id!, o.contact.tags);
        }
        if (mode === 'leads') {
          const won = refs.stages.find((s: any) => s.id === o.lead.stage_id)?.kind;
          const { data: lead, error } = await supabase.from('leads').insert({
            name: o.lead.name, price: o.lead.price, stage_id: o.lead.stage_id, pipeline_id: pipeOfStage.get(o.lead.stage_id) ?? pipelineId,
            responsible_id: o.lead.responsible_id, created_by: refs.me.id, company_id, source_id: o.lead.source_id,
            custom: o.lead.custom, utm: o.lead.utm,
            ...(o.lead.created_at ? { created_at: o.lead.created_at, stage_changed_at: o.lead.created_at } : {}),
            ...(won === 'won' || won === 'lost' ? { closed_at: o.lead.closed_at ?? o.lead.created_at ?? new Date().toISOString() } : {}),
          }).select('id').single();
          if (error) throw error;
          if (contact_id) await supabase.from('lead_contacts').insert({ lead_id: lead.id, contact_id, is_main: true });
          if (o.lead.tags.length) await addTags('lead', lead.id, o.lead.tags);
          for (const n of o.lead.notes) await supabase.from('notes').insert({ entity: 'lead', entity_id: lead.id, body: n, created_by: refs.me.id, params: {} });
        }
        ok++;
      } catch (e) {
        errors.push({ row: idx + 2, reason: (e as any)?.message ?? String(e) });
      }
      job.add(1);
      setProgress((p) => p + 1);
    };

    let i = 0;
    await Promise.all(Array.from({ length: Math.min(6, data.length) }, async () => {
      while (i < data.length) { const k = i++; await handle(data[k], k); }
    }));
    job.finish(`Импортировано ${ok} из ${data.length}${errors.length ? ` · ошибок ${errors.length}` : ''}`);
    setResult({ ok, fail: errors.length, errors, contacts, reused });
    setBusy(false);
  }

  function downloadErrors() {
    if (!result) return;
    const csv = ['Строка;Причина;' + header.join(';'), ...result.errors.map((e) => `${e.row};"${e.reason.replace(/"/g, '""')}";` + (rows[e.row - 1] ?? []).map((c) => `"${c.replace(/"/g, '""')}"`).join(';'))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'oshibki_importa.csv';
    a.click();
  }

  const preview = data.slice(0, 5).map(build);
  const sample = (i: number) => [...new Set(data.slice(0, 40).map((r) => (r[i] ?? '').trim()).filter(Boolean))].slice(0, 3);
  const groups = [...new Set(targets.map((t) => t.group))];
  const mapped = Object.values(map).filter(Boolean).length;
  const userName = (id: string) => allUsers.find((u: any) => u.id === id)?.full_name ?? '—';
  const unmatched = respValues.filter((v) => !(respMap[v] ?? autoUser(v)));

  /** Табылмаған жауаптыларды uCRM-ге қызметкер етіп қосу (кіру рұқсатысыз) */
  async function createUnmatched() {
    if (!unmatched.length) return;
    setCreating(true);
    try {
      const res = await fetch('/api/admin/users/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ names: unmatched }) });
      const j = await res.json();
      if (!res.ok) return alert(j.error ?? 'Ошибка');
      const created: { name: string; id: string }[] = j.created ?? [];
      setExtraUsers((x) => [...x, ...created.map((c) => ({ id: c.id, full_name: c.name, is_active: false }))]);
      setRespMap((m) => ({ ...m, ...Object.fromEntries(created.map((c) => [c.name, c.id])) }));
      if (j.errors?.length) alert(`Не удалось создать: ${j.errors.map((e: any) => `${e.name} (${e.error})`).join(', ')}`);
    } finally {
      setCreating(false);
    }
  }
  const stageName = (id: number) => { const s = refs.stages.find((x: any) => x.id === id); return s ? `${refs.pipeline(s.pipeline_id)?.name} → ${s.name}` : '—'; };

  return (
    <div>
      <TopBar><h1 className="page-title">Импорт из CSV</h1></TopBar>
      <div className="max-w-6xl space-y-5 p-6">
        <Card title="1. Что импортируем и файл">
          <div className="flex flex-wrap items-center gap-2">
            {([['leads', 'Сделки с контактами'], ['contacts', 'Только контакты']] as const).map(([k, l]) => (
              <button key={k} onClick={() => { setMode(k); if (header.length) setMap(autoMap(header, k)); }}
                className={clsx('rounded-lg border px-4 py-2 text-sm font-medium transition', mode === k ? 'border-amo-blue bg-amo-blue/10 text-amo-link' : 'border-amo-border hover:border-amo-blue/50')}>{l}</button>
            ))}
          </div>
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}
            onClick={() => fileRef.current?.click()}
            className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-amo-border bg-amo-text/[0.02] px-6 py-8 text-center transition hover:border-amo-blue/60 hover:bg-amo-blue/[0.03]"
          >
            <div className="text-3xl">📄</div>
            <div className="mt-2 font-semibold">{fileName || 'Перетащите CSV-файл сюда или нажмите, чтобы выбрать'}</div>
            <div className="mt-1 text-sm text-amo-muted">
              {rows.length ? `Строк: ${data.length} · колонок: ${header.length} · сопоставлено: ${mapped}` : 'Экспорт из Битрикс24, amoCRM, Excel (Сохранить как → CSV). Кодировка и разделитель определяются автоматически.'}
            </div>
            <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </div>
        </Card>

        {rows.length > 0 && (
          <>
            <Card title="2. Сопоставление колонок" description="Слева — колонка из файла и примеры значений, справа — поле uCRM. Мы сопоставили автоматически по названиям, проверьте и поправьте.">
              <div className="divide-y divide-amo-border rounded-xl border border-amo-border">
                {header.map((h, i) => {
                  const ex = sample(i);
                  const key = map[i] ?? '';
                  return (
                    <div key={i} className={clsx('grid items-center gap-3 px-4 py-2.5 md:grid-cols-[1fr_24px_1fr]', key ? '' : 'opacity-70')}>
                      <div className="min-w-0">
                        <div className="truncate font-semibold" title={h}>{h || `Колонка ${i + 1}`}</div>
                        <div className="truncate text-[12.5px] text-amo-muted" title={ex.join(' · ')}>
                          {ex.length ? ex.map((v, j) => <span key={j} className="mr-1.5 inline-block max-w-[220px] truncate rounded bg-amo-text/[0.06] px-1.5 align-middle">{v}</span>) : <i>пусто</i>}
                        </div>
                      </div>
                      <div className="hidden text-center text-amo-muted md:block">→</div>
                      <select
                        value={key}
                        onChange={(e) => setMap((m) => { const n = { ...m }; if (e.target.value) n[i] = e.target.value; else delete n[i]; return n; })}
                        className={clsx('h-9 w-full rounded-lg border bg-transparent px-2.5 text-sm outline-none focus:border-amo-blue', key ? 'border-amo-blue/50 font-medium' : 'border-amo-border text-amo-muted')}
                      >
                        <option value="">— не импортировать —</option>
                        {groups.map((g) => (
                          <optgroup key={g} label={g}>
                            {targets.filter((t) => t.group === g).map((t) => {
                              const taken = !t.multi && Object.entries(map).some(([j, k]) => k === t.key && Number(j) !== i);
                              return <option key={t.key} value={t.key} disabled={taken}>{t.label}{taken ? ' (уже выбрано)' : ''}</option>;
                            })}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card title="3. Ответственные, этапы и настройки">
              <div className="grid gap-4 md:grid-cols-3">
                {mode === 'leads' && (
                  <>
                    <label className="text-sm">Воронка (по умолчанию)
                      <Select value={pipelineId} onChange={(e) => { setPipelineId(Number(e.target.value)); setDefStage(0); }} options={refs.pipelines.map((p: any) => [p.id, p.name])} />
                    </label>
                    <label className="text-sm">Этап, если в файле не указан
                      <Select value={firstStage} onChange={(e) => setDefStage(Number(e.target.value))} options={pipeOpen.map((s: any) => [s.id, s.name])} />
                    </label>
                  </>
                )}
                <label className="text-sm">Ответственный, если не найден
                  <Select value={defResp} onChange={(e) => setDefResp(e.target.value)} options={users.map((u: any) => [u.id, u.full_name])} />
                </label>
                <label className="text-sm">Тег для всех записей
                  <input className="mt-1 h-9 w-full rounded-lg border border-amo-border bg-transparent px-3" value={tag} onChange={(e) => setTag(e.target.value)} />
                </label>
                <label className="flex items-center gap-2 text-sm md:col-span-2">
                  <input type="checkbox" checked={dedupe} onChange={(e) => setDedupe(e.target.checked)} />
                  Не создавать дубли: если контакт с таким телефоном или email уже есть — привязать к нему
                </label>
              </div>

              {respValues.length > 0 && (
                <div className="mt-5">
                  <div className="mb-2 flex flex-wrap items-center gap-3">
                    <span className="text-sm font-semibold">Ответственные из файла → сотрудники uCRM</span>
                    <span className="text-xs text-amo-muted">{respValues.length - unmatched.length} из {respValues.length} найдено</span>
                    {unmatched.length > 0 && (
                      <button type="button" disabled={creating} onClick={createUnmatched} className="ml-auto rounded-lg bg-amo-blue px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60">
                        {creating ? 'Создаём…' : `＋ Создать ненайденных сотрудников (${unmatched.length})`}
                      </button>
                    )}
                  </div>
                  {unmatched.length > 0 && (
                    <div className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-400/10 dark:text-amber-300">
                      Эти сотрудники будут добавлены в uCRM <b>без доступа</b> (не входят в лимит тарифа), и сделки лягут точно на них.
                      Чтобы сотрудник мог входить — Настройки → Пользователи: укажите e-mail, пароль и включите его.
                    </div>
                  )}
                  <div className="grid gap-2 md:grid-cols-2">
                    {respValues.map((v) => {
                      const auto = autoUser(v);
                      const cur = respMap[v] ?? auto;
                      return (
                        <div key={v} className="flex items-center gap-2 rounded-lg border border-amo-border px-3 py-1.5 text-sm">
                          <span className="min-w-0 flex-1 truncate" title={v}>{v}</span>
                          <span className="text-amo-muted">→</span>
                          <select value={cur} onChange={(e) => setRespMap((m) => ({ ...m, [v]: e.target.value }))} className={clsx('h-8 w-52 rounded-md border bg-transparent px-2 text-sm', cur ? 'border-emerald-400/60' : 'border-amber-400 text-amber-700')}>
                            <option value="">⚠ не найден — {userName(defResp)}</option>
                            {allUsers.map((u: any) => <option key={u.id} value={u.id}>{u.full_name}{u.is_active === false ? ' (без доступа)' : ''}</option>)}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {mode === 'leads' && stageValues.length > 0 && (
                <div className="mt-5">
                  <div className="mb-2 text-sm font-semibold">Этапы из файла → этапы uCRM</div>
                  <div className="grid gap-2 md:grid-cols-2">
                    {stageValues.map((v) => {
                      const cur = stageMap[v] ?? autoStage(v);
                      return (
                        <div key={v} className="flex items-center gap-2 rounded-lg border border-amo-border px-3 py-1.5 text-sm">
                          <span className="min-w-0 flex-1 truncate" title={v}>{v}</span>
                          <span className="text-amo-muted">→</span>
                          <select value={cur} onChange={(e) => setStageMap((m) => ({ ...m, [v]: Number(e.target.value) }))} className={clsx('h-8 w-56 rounded-md border bg-transparent px-2 text-sm', cur ? 'border-emerald-400/60' : 'border-amber-400 text-amber-700')}>
                            <option value={0}>⚠ не найден — {stageName(firstStage)}</option>
                            {refs.pipelines.map((p: any) => (
                              <optgroup key={p.id} label={p.name}>
                                {refs.stages.filter((s: any) => s.pipeline_id === p.id && s.kind !== 'unsorted').map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
                              </optgroup>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </Card>

            <Card title="4. Проверка: первые 5 записей">
              <div className="overflow-x-auto">
                <table className="amo-table">
                  <thead>
                    <tr>{mode === 'leads' && <><th>Сделка</th><th className="text-right">Бюджет</th><th>Этап</th></>}<th>Ответственный</th><th>Контакт</th><th>Телефоны</th><th>Email</th><th>Компания</th><th>Доп. поля</th></tr>
                  </thead>
                  <tbody>
                    {preview.map((o, k) => (
                      <tr key={k}>
                        {mode === 'leads' && <><td className="font-medium">{o.lead.name || <i className="text-amo-muted">без названия</i>}</td><td className="text-right tabular-nums">{o.lead.price ? o.lead.price.toLocaleString('ru-RU') : '—'}</td><td className="whitespace-nowrap text-[13px]">{stageName(o.lead.stage_id)}</td></>}
                        <td className="whitespace-nowrap">{userName(o.lead.responsible_id)}</td>
                        <td>{o.contact?.name ?? '—'}</td>
                        <td className="text-[13px] tabular-nums">{o.contact?.phones.join(', ') || '—'}</td>
                        <td className="text-[13px]">{o.contact?.emails.join(', ') || '—'}</td>
                        <td>{o.company?.name ?? '—'}</td>
                        <td className="text-[12px] text-amo-muted">{Object.keys({ ...o.lead.custom, ...(o.contact?.custom ?? {}) }).length || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-4">
                <Button variant="primary" disabled={busy || !data.length} onClick={run}>
                  {busy ? `Импорт… ${progress} / ${data.length}` : `Импортировать ${data.length} ${mode === 'leads' ? 'сделок' : 'контактов'}`}
                </Button>
                {busy && (
                  <div className="h-2 min-w-[200px] flex-1 overflow-hidden rounded-full bg-amo-text/[0.08]">
                    <div className="h-full rounded-full bg-amo-blue transition-all" style={{ width: `${Math.round((progress / Math.max(1, data.length)) * 100)}%` }} />
                  </div>
                )}
              </div>
              {result && (
                <div className={clsx('mt-4 rounded-xl px-4 py-3 text-sm', result.fail ? 'bg-amber-500/10' : 'bg-emerald-500/10')}>
                  <b>Готово:</b> импортировано {result.ok} из {data.length}
                  {mode === 'leads' && <> · новых контактов {result.contacts}</>}
                  {result.reused > 0 && <> · привязано к существующим {result.reused}</>}
                  {result.fail > 0 && (
                    <>
                      {' '}· ошибок <b className="text-red-600">{result.fail}</b>
                      <div className="mt-2 max-h-40 overflow-y-auto text-[12.5px] text-amo-muted">
                        {result.errors.slice(0, 20).map((e) => <div key={e.row}>Строка {e.row}: {e.reason}</div>)}
                      </div>
                      <button onClick={downloadErrors} className="mt-2 text-sm font-medium text-amo-link hover:underline">⬇ Скачать строки с ошибками (CSV)</button>
                    </>
                  )}
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
