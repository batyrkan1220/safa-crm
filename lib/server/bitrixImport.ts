/**
 * Битрикс24 → SAFA CRM толық көшіру.
 *
 * Қадамдар (әрқайсысы бөліп-бөліп орындалады, кез келген жерден жалғасады):
 *   init → users → structure → companies → contacts → deals → deal_contacts → comments → activities → tasks → chats → verify → finish
 *
 * Сенімділік:
 *  - Әр жазбаның Битрикс ID-і import_map-та: қайта іске қосқанда екі рет түспейді, тек жаңартылады.
 *  - Импорт кезінде автоматтандыру, Salesbot, хабарламалар, тарих триггерлері өшеді (import_upsert ішінде app.importing).
 *  - Соңында «verify»: Битрикстегі әр ID SAFA-да бар ма — жоғы қайта тартылады. Пайыз = расталған / Битрикстегі саны.
 */
import { sbAdmin } from '@/lib/supabase/admin';
import { type Db, tdb } from './tenant';
import { Bitrix, BitrixError } from './bitrix';

const SRC = 'bitrix24';
type Admin = Db;
type Dict<T = any> = Record<string, T>;

import { STEPS, STEP_LABEL, accuracy, type Step } from '@/lib/importProgress';
export { progress, accuracy } from '@/lib/importProgress';

const PALETTE = ['#7dd3fc', '#fcd34d', '#c4b5fd', '#bef264', '#fda4af', '#5eead4', '#fdba74', '#a5b4fc', '#6ee7b7', '#f0abfc', '#fde047', '#93c5fd', '#f9a8d4', '#67e8f9', '#d8b4fe', '#86efac'];

interface Job {
  id: number;
  status: string;
  step: string | null;
  state: Dict;
  totals: Dict<number>;
  done: Dict<number>;
  log: { at: string; msg: string }[];
  errors_count: number;
  created_by: string | null;
}

interface Ctx {
  b: Bitrix;
  admin: Admin;
  job: Job;
  deadline: number;
  log: (msg: string) => void;
  err: (entity: string, ext: string | null, msg: string) => Promise<void>;
  save: () => Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const timeLeft = (c: Ctx, need = 8000) => Date.now() < c.deadline - need;
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const iso = (v: any) => (v ? new Date(v).toISOString() : null);
const digits = (s: any) => String(s ?? '').replace(/\D/g, '');
const empty = (v: any) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

/** BB-код / HTML-ді таза мәтінге */
function plain(s: any): string {
  return String(s ?? '')
    .replace(/\[br\]/gi, '\n')
    .replace(/\[url=([^\]]+)\]([^[]*)\[\/url\]/gi, '$2 ($1)')
    .replace(/\[\/?[a-z]+(=[^\]]*)?\]/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ───────────────────────── import_map көмекшілері ─────────────────────────

async function mapGet(admin: Admin, entity: string, ext: (string | number)[]): Promise<Dict<string>> {
  const out: Dict<string> = {};
  const uniq = [...new Set(ext.filter((x) => !empty(x)).map(String))];
  for (const part of chunks(uniq, 300)) {
    const { data } = await admin.from('import_map').select('ext_id, local_id').eq('source', SRC).eq('entity', entity).in('ext_id', part);
    (data ?? []).forEach((r: any) => (out[r.ext_id] = r.local_id));
  }
  return out;
}

async function mapSet(admin: Admin, entity: string, pairs: [string, string][]) {
  for (const part of chunks(pairs, 500)) {
    const { error } = await admin.from('import_map').upsert(part.map(([ext_id, local_id]) => ({ source: SRC, entity, ext_id, local_id })), { onConflict: 'tenant_id,source,entity,ext_id' });
    if (error) throw new Error(`import_map: ${error.message}`);
  }
}

async function mapCount(admin: Admin, entity: string) {
  const { count } = await admin.from('import_map').select('ext_id', { count: 'exact', head: true }).eq('source', SRC).eq('entity', entity);
  return count ?? 0;
}

/**
 * import_upsert RPC: жолдар 150-ден бөлініп жіберіледі. Қате жолдар журналға.
 * Сервердің 8 секундтық шегіне (statement timeout) тірелсе — бөлік автоматты кішірейеді (150 → 30 → 5 → 1);
 * бір жолдың өзі сыймаса, сол жол ғана журналға түседі, импорт тоқтамайды.
 */
async function upsert(c: Ctx, entity: string, table: string, rows: Dict[], update = true): Promise<Dict<string>> {
  const out: Dict<string> = {};
  const send = async (part: Dict[]): Promise<void> => {
    const { data, error } = await c.admin.rpc('import_upsert', { p_tenant: c.admin.tenantId, p_source: SRC, p_entity: entity, p_table: table, p_rows: part, p_update: update });
    if (error) {
      const timeout = /statement timeout|canceling statement|timeout/i.test(error.message);
      if (timeout && part.length > 1) {
        const size = part.length > 30 ? 30 : part.length > 5 ? 5 : 1;
        for (const sub of chunks(part, size)) await send(sub);
        return;
      }
      if (timeout) {
        await c.err(entity, String(part[0]?._ext ?? '?'), `${table}: слишком большая запись (таймаут)`);
        return;
      }
      throw new Error(`${table}: ${error.message}`);
    }
    const res = (data ?? {}) as Dict;
    for (const [k, v] of Object.entries(res)) if (k !== '_errors') out[k] = String(v);
    for (const [ext, msg] of Object.entries((res._errors ?? {}) as Dict<string>)) await c.err(entity, ext, msg);
  };
  for (const part of chunks(rows, 150)) await send(part);
  return out;
}

/**
 * Ескертпелерді (дела, комментарий) бір сұраныспен жазу — әр жолға жеке субтранзакциясыз, бірнеше есе жылдам.
 * Қате болса — ескі, жолма-жол жолға (upsert) қайтамыз.
 */
async function bulkNotes(c: Ctx, entity: string, rows: Dict[]): Promise<Dict<string>> {
  const out: Dict<string> = {};
  for (const part of chunks(rows, 100)) {
    const { data, error } = await c.admin.rpc('import_notes_bulk', { p_tenant: c.admin.tenantId, p_source: SRC, p_entity: entity, p_rows: part });
    if (error) Object.assign(out, await upsert(c, entity, 'notes', part, false));
    else for (const [k, v] of Object.entries((data ?? {}) as Dict)) out[k] = String(v);
  }
  return out;
}

/** Өте ұзын мәтінді қысқарту (Битрикс хаттарында HTML-ден мегабайттық мәтін болуы мүмкін) */
const MAX_TEXT = 20000;
const cap = (t: string) => (t.length > MAX_TEXT ? t.slice(0, MAX_TEXT) + '\n…(текст сокращён при импорте)' : t);

// ───────────────────────── Өрістерді түрлендіру ─────────────────────────

const CORE: Dict<RegExp> = {
  deal: /^(ID|TITLE|STAGE_ID|CATEGORY_ID|OPPORTUNITY|ASSIGNED_BY_ID|CREATED_BY_ID|MODIFY_BY_ID|DATE_CREATE|DATE_MODIFY|CLOSED|MOVED_TIME|MOVED_BY_ID|CONTACT_ID|CONTACT_IDS|COMPANY_ID|SOURCE_ID|COMMENTS|UTM_\w+|STAGE_SEMANTIC_ID|IS_\w+|HAS_\w+|OPENED|ORIGIN\w*|LAST_\w+|LEAD_ID|QUOTE_ID|EXPORT)$/,
  contact: /^(ID|NAME|SECOND_NAME|LAST_NAME|POST|PHONE|EMAIL|IM|ASSIGNED_BY_ID|CREATED_BY_ID|MODIFY_BY_ID|DATE_CREATE|DATE_MODIFY|COMPANY_ID|COMPANY_IDS|COMMENTS|UTM_\w+|IS_\w+|HAS_\w+|OPENED|EXPORT|ORIGIN\w*|LAST_\w+|LEAD_ID|FACE_ID|PHOTO)$/,
  company: /^(ID|TITLE|PHONE|EMAIL|WEB|ADDRESS|ASSIGNED_BY_ID|CREATED_BY_ID|MODIFY_BY_ID|DATE_CREATE|DATE_MODIFY|COMMENTS|UTM_\w+|IS_\w+|HAS_\w+|OPENED|EXPORT|ORIGIN\w*|LAST_\w+|LEAD_ID|LOGO)$/,
};
const OUR_ENTITY: Dict<string> = { deal: 'lead', contact: 'contact', company: 'company' };

interface FieldMeta { code: string; t: string; multi: boolean; items?: Dict<string> }

function fieldType(f: any): string {
  const t = String(f.type ?? '');
  if (t === 'enumeration' || t === 'crm_status') return f.isMultiple ? 'multiselect' : 'select';
  if (t === 'integer' || t === 'double') return f.isMultiple ? 'textarea' : 'number';
  if (t === 'boolean' || t === 'char') return 'checkbox';
  if (t === 'date') return f.isMultiple ? 'textarea' : 'date';
  if (t === 'datetime') return f.isMultiple ? 'textarea' : 'date_time';
  if (t === 'url') return f.isMultiple ? 'textarea' : 'url';
  if (t === 'address') return 'address';
  return f.isMultiple || t === 'crm_multifield' || t === 'file' ? 'textarea' : 'text';
}

function convValue(m: FieldMeta, v: any, c: { origin: string; userNames: Dict<string> }): any {
  if (empty(v) || v === false) return undefined;
  const one = (x: any): any => {
    if (empty(x)) return undefined;
    switch (m.t) {
      case 'enumeration':
      case 'crm_status':
        return m.items?.[String(x)] ?? String(x);
      case 'employee':
      case 'user':
        return c.userNames[String(x)] ?? `ID ${x}`;
      case 'money': {
        const [a, cur] = String(x).split('|');
        return cur ? `${a} ${cur}` : a;
      }
      case 'date':
        return String(x).slice(0, 10);
      case 'datetime':
        return iso(x);
      case 'integer':
      case 'double':
        return Number(x);
      case 'boolean':
      case 'char':
        return x === true || x === 1 || x === '1' || x === 'Y';
      case 'crm_multifield':
        return x?.VALUE ?? String(x);
      case 'file': {
        const u = x?.downloadUrl ?? x?.showUrl ?? '';
        return u ? `${x?.name ?? 'файл'} — ${u.startsWith('http') ? u : c.origin + u}` : JSON.stringify(x);
      }
      default:
        return typeof x === 'object' ? JSON.stringify(x) : String(x);
    }
  };
  if (Array.isArray(v)) {
    const arr = v.map(one).filter((x) => !empty(x));
    if (!arr.length) return undefined;
    if (m.t === 'enumeration' || m.t === 'crm_status') return m.multi ? arr : arr[0];
    return m.multi || arr.length > 1 ? arr.join('\n') : arr[0];
  }
  const r = one(v);
  if ((m.t === 'enumeration' || m.t === 'crm_status') && m.multi && r !== undefined) return [r];
  if ((m.t === 'boolean' || m.t === 'char') && r === false) return undefined;
  return r;
}

function customOf(c: Ctx, entity: 'deal' | 'contact' | 'company', row: Dict) {
  const meta = (c.job.state.meta?.[entity] ?? {}) as Dict<FieldMeta>;
  const cx = { origin: c.b.origin, userNames: c.job.state.userNames ?? {} };
  const out: Dict = {};
  for (const [k, m] of Object.entries(meta)) {
    if (!(k in row)) continue;
    const v = convValue(m, row[k], cx);
    if (v !== undefined) out[m.code] = v;
  }
  return out;
}

const multi = (arr: any) => (Array.isArray(arr) ? arr.map((x) => String(x?.VALUE ?? '').trim()).filter(Boolean) : []);
const utmOf = (r: Dict) => {
  const u: Dict = {};
  for (const k of ['UTM_SOURCE', 'UTM_MEDIUM', 'UTM_CAMPAIGN', 'UTM_CONTENT', 'UTM_TERM']) if (!empty(r[k])) u[k.toLowerCase()] = r[k];
  return u;
};

// ───────────────────────── Қадамдар ─────────────────────────

const REQUIRED_SCOPES = ['crm', 'user', 'department', 'imopenlines', 'task'];

async function stepInit(c: Ctx) {
  const scopes: string[] = await c.b.call('scope');
  const missing = REQUIRED_SCOPES.filter((s) => !scopes.includes(s) && !(s === 'user' && scopes.includes('user_basic')));
  if (missing.length) throw new BitrixError('SCOPE', `У вебхука нет прав: ${missing.join(', ')}. Добавьте их в настройках вебхука в Битрикс24.`);
  const t = c.job.totals;
  t.companies = await c.b.total('crm.company.list', { select: ['ID'] });
  t.contacts = await c.b.total('crm.contact.list', { select: ['ID'] });
  t.deals = await c.b.total('crm.deal.list', { select: ['ID'] });
  t.deal_contacts = t.deals;
  t.comments = t.deals + t.contacts + t.companies;
  t.activities = await c.b.total('crm.activity.list', { select: ['ID'], filter: { '@OWNER_TYPE_ID': [2, 3, 4] } });
  t.tasks = await c.b.total('tasks.task.list', { select: ['ID'] });
  c.log(`Битрикс24: ${t.deals} сделок, ${t.contacts} контактов, ${t.companies} компаний, ${t.activities} дел, ${t.tasks} задач`);
  return true;
}

async function stepUsers(c: Ctx) {
  const depts: any[] = [];
  for (let start = 0; ; start += 50) {
    const j = await c.b.raw('department.get', { start });
    depts.push(...(j.result ?? []));
    if (!j.next) break;
  }
  const users = new Map<string, any>();
  for (const active of [true, false]) {
    for (let start = 0; ; start += 50) {
      const j = await c.b.raw('user.get', { FILTER: { ACTIVE: active }, start });
      for (const u of j.result ?? []) users.set(String(u.ID), u);
      if (!j.next) break;
    }
  }
  // Тек сотрудники (экстранет пен боттарды емес — олар да сақталады, бірақ белсенді емес)
  c.job.totals.users = users.size;
  const names: Dict<string> = {};
  users.forEach((u, id) => (names[id] = [u.NAME, u.LAST_NAME].filter(Boolean).join(' ').trim() || u.EMAIL || `ID ${id}`));
  c.job.state.userNames = names;

  // Бөлімдер → топтар (қызметкері бар бөлімдер ғана)
  const used = new Set<string>();
  users.forEach((u) => (u.UF_DEPARTMENT ?? []).forEach((d: any) => used.add(String(d))));
  const deptRows = depts.filter((d) => used.has(String(d.ID))).map((d, i) => ({ _ext: String(d.ID), name: String(d.NAME ?? `Отдел ${d.ID}`), sort: i }));
  const groupMap = await upsert(c, 'dept', 'user_groups', deptRows);
  const heads = new Set(depts.map((d) => String(d.UF_HEAD ?? '')).filter(Boolean));

  const { data: roles } = await c.admin.from('roles').select('id, name');
  const roleId = (n: string) => (roles ?? []).find((r: any) => r.name === n)?.id ?? null;
  const known = await mapGet(c.admin, 'user', [...users.keys()]);
  const { data: profs } = await c.admin.from('profiles').select('id, email, role');
  const byEmail = new Map((profs ?? []).filter((p: any) => p.email).map((p: any) => [String(p.email).toLowerCase(), p]));
  const pairs: [string, string][] = [];
  let created = 0;
  for (const [id, u] of users) {
    if (!timeLeft(c, 5000)) break;
    const email = String(u.EMAIL ?? '').trim().toLowerCase() || `b24-user-${id}@import.local`;
    let pid = known[id] ?? (byEmail.get(email) as any)?.id;
    if (!pid) {
      const meta = { email_confirm: true, user_metadata: { full_name: names[id], real_email: email }, app_metadata: { tenant_id: c.admin.tenantId, role: heads.has(id) ? 'rop' : 'manager' } };
      let res = await c.admin.auth.admin.createUser({ email, ...meta });
      // Email басқа компанияда тіркелген (сол адам екі порталда) → осы компанияға бөлек логин
      if (res.error && /already been registered|already exists/i.test(res.error.message)) {
        res = await c.admin.auth.admin.createUser({ email: `b24-t${c.admin.tenantId}-u${id}@import.local`, ...meta });
      }
      const { data, error } = res;
      if (error || !data.user) { await c.err('user', id, `${email}: ${error?.message ?? 'не создан'}`); continue; }
      pid = data.user.id;
      created++;
    }
    const prof = byEmail.get(email) as any;
    const dep = String((u.UF_DEPARTMENT ?? [])[0] ?? '');
    const isHead = heads.has(id);
    const active = u.ACTIVE === true || u.ACTIVE === 'Y' || u.ACTIVE === '1';
    const patch: Dict = {
      full_name: names[id],
      email,
      phone: u.PERSONAL_MOBILE || u.WORK_PHONE || null,
      group_id: groupMap[dep] ? Number(groupMap[dep]) : null,
      is_active: active,
      deactivated_at: active ? null : new Date().toISOString(),
      note: u.WORK_POSITION || null,
    };
    if (prof?.role !== 'admin') {
      patch.role = isHead ? 'rop' : 'manager';
      patch.role_id = roleId(isHead ? 'РОП' : 'Менеджер');
    }
    const { error } = await c.admin.from('profiles').upsert({ id: pid, ...patch });
    if (error) { await c.err('user', id, error.message); continue; }
    pairs.push([id, pid]);
  }
  await mapSet(c.admin, 'user', pairs);
  if (pairs.length) {
    // Бұрын қате болып, енді өткендер — қатесін жабамыз
    const ok = pairs.map(([id]) => id);
    const { count } = await c.admin.from('import_errors').update({ resolved: true }, { count: 'exact' }).eq('job_id', c.job.id).eq('entity', 'user').eq('resolved', false).in('ext_id', ok);
    if (count) c.job.errors_count = Math.max(0, c.job.errors_count - count);
  }
  c.job.done.users = await mapCount(c.admin, 'user');
  if (created) c.log(`Созданы аккаунты сотрудников: ${created}`);
  // Барлығы өтпесе — келесі айналымда жалғасады
  return c.job.done.users + (await errCount(c, 'user')) >= users.size;
}

async function errCount(c: Ctx, entity: string) {
  const { count } = await c.admin.from('import_errors').select('id', { count: 'exact', head: true }).eq('job_id', c.job.id).eq('entity', entity).eq('resolved', false);
  return count ?? 0;
}

async function stepStructure(c: Ctx) {
  // Воронкалар
  let cats: any[] = [];
  try {
    const r = await c.b.call('crm.category.list', { entityTypeId: 2 });
    cats = r?.categories ?? [];
  } catch {
    const old = await c.b.call<any[]>('crm.dealcategory.list', {});
    cats = [{ id: 0, name: 'Общая', sort: 0, isDefault: 'Y' }, ...(old ?? []).map((x: any) => ({ id: x.ID, name: x.NAME, sort: x.SORT }))];
  }
  if (!cats.some((x) => Number(x.id) === 0)) cats.unshift({ id: 0, name: 'Общая', sort: 0, isDefault: 'Y' });
  const { data: existingPipes } = await c.admin.from('pipelines').select('name');
  const taken = new Set((existingPipes ?? []).map((p: any) => p.name));
  const known = await mapGet(c.admin, 'pipeline', cats.map((x) => String(x.id)));
  const pipeRows = cats.map((x, i) => {
    let name = String(x.name || 'Воронка');
    if (!known[String(x.id)] && taken.has(name)) name += ' (Битрикс24)';
    return { _ext: String(x.id), name, sort: 100 + i };
  });
  const pipes = await upsert(c, 'pipeline', 'pipelines', pipeRows);

  // Себептер: «провал» этаптары бізде бір «Закрыто и не реализовано» + причина отказа
  const { data: lr } = await c.admin.from('loss_reasons').select('id, name');
  const reasons = new Map((lr ?? []).map((r: any) => [r.name, r.id]));
  const stagePairs: [string, string][] = [];
  for (const cat of cats) {
    const pid = pipes[String(cat.id)];
    if (!pid) continue;
    const list: any[] = await c.b.call('crm.status.list', { order: { SORT: 'ASC' }, filter: { ENTITY_ID: Number(cat.id) === 0 ? 'DEAL_STAGE' : `DEAL_STAGE_${cat.id}` } });
    const sem = (s: any) => String(s.SEMANTICS ?? s.EXTRA?.SEMANTICS ?? '').toLowerCase();
    const open = list.filter((s) => !['s', 'success', 'f', 'failure'].includes(sem(s)));
    const won = list.filter((s) => ['s', 'success'].includes(sem(s)));
    const lost = list.filter((s) => ['f', 'failure'].includes(sem(s)));
    const rows: Dict[] = open.map((s, i) => ({ _ext: `${cat.id}|${s.STATUS_ID}`, pipeline_id: Number(pid), name: String(s.NAME), sort: i + 1, kind: 'open', color: PALETTE[i % PALETTE.length] }));
    rows.push({ _ext: `${cat.id}|${won[0]?.STATUS_ID ?? '__WON'}`, pipeline_id: Number(pid), name: won[0]?.NAME ?? 'Успешно реализовано', sort: 100, kind: 'won', color: '#4ade80' });
    rows.push({ _ext: `${cat.id}|${lost[0]?.STATUS_ID ?? '__LOSE'}`, pipeline_id: Number(pid), name: 'Закрыто и не реализовано', sort: 101, kind: 'lost', color: '#f87171' });
    const st = await upsert(c, 'stage', 'stages', rows);
    const wonId = st[`${cat.id}|${won[0]?.STATUS_ID ?? '__WON'}`];
    const lostId = st[`${cat.id}|${lost[0]?.STATUS_ID ?? '__LOSE'}`];
    for (const s of won.slice(1)) stagePairs.push([`${cat.id}|${s.STATUS_ID}`, wonId]);
    for (const s of lost) {
      // Әр провал-этаптың аты → причина отказа
      let rid = reasons.get(s.NAME);
      if (!rid) {
        const { data } = await c.admin.from('loss_reasons').insert({ name: String(s.NAME), sort: reasons.size }).select('id').single();
        rid = data?.id;
        if (rid) reasons.set(s.NAME, rid);
      }
      stagePairs.push([`${cat.id}|${s.STATUS_ID}`, `${lostId}|${rid ?? ''}`]);
    }
  }
  await mapSet(c.admin, 'stage', stagePairs);

  // Көздер
  const sources: any[] = await c.b.call('crm.status.list', { filter: { ENTITY_ID: 'SOURCE' } });
  await upsert(c, 'source', 'lead_sources', sources.map((s) => ({ _ext: String(s.STATUS_ID), name: String(s.NAME), kind: 'manual' })));

  // Өрістер: негізгі бағанға сәйкес келмейтіннің бәрі — қосымша өріс (ештеңе жоғалмайды)
  const meta: Dict<Dict<FieldMeta>> = { deal: {}, contact: {}, company: {} };
  const statusCache: Dict<Dict<string>> = {};
  for (const e of ['deal', 'contact', 'company'] as const) {
    const fields: Dict = await c.b.call(`crm.${e}.fields`);
    const rows: Dict[] = [];
    let sort = 0;
    for (const [code, f] of Object.entries<any>(fields)) {
      if (CORE[e].test(code)) continue;
      if (e === 'company' && code === 'IM') { /* мессенджерлер — мәтін */ }
      const m: FieldMeta = { code: `b24_${code}`, t: String(f.type ?? 'string'), multi: !!f.isMultiple };
      if (f.type === 'enumeration') m.items = Object.fromEntries((f.items ?? []).map((x: any) => [String(x.ID), String(x.VALUE)]));
      if (f.type === 'crm_status' && f.statusType) {
        if (!statusCache[f.statusType]) {
          const l: any[] = await c.b.call('crm.status.list', { filter: { ENTITY_ID: f.statusType } });
          statusCache[f.statusType] = Object.fromEntries(l.map((x) => [String(x.STATUS_ID), String(x.NAME)]));
        }
        m.items = statusCache[f.statusType];
      }
      meta[e][code] = m;
      const type = fieldType(f);
      rows.push({
        _ext: `${e}|${code}`,
        entity: OUR_ENTITY[e],
        name: String(f.listLabel || f.formLabel || f.title || code),
        code: m.code,
        type,
        options: type === 'select' || type === 'multiselect' ? [...new Set(Object.values(m.items ?? {}))] : [],
        sort: 500 + sort++,
      });
    }
    // Компания атауы контакт пен сделкада көрінсін (бізде «Компании» бөлімі жоқ)
    if (e !== 'company') rows.push({ _ext: `${e}|__COMPANY`, entity: OUR_ENTITY[e], name: 'Компания', code: 'b24_COMPANY', type: 'text', options: [], sort: 499 });
    await upsert(c, 'field', 'custom_fields', rows);
  }
  c.job.state.meta = meta;
  c.log('Воронки, этапы, источники и поля созданы');
  return true;
}

/** Тізім қадамдары үшін жалпы цикл: offset бойынша 1000 жолдан */
async function listStep(c: Ctx, key: string, method: string, params: Dict, handle: (rows: any[]) => Promise<void>, pick?: (r: any) => any[]) {
  const cur = c.job.state.cursor ?? (c.job.state.cursor = {});
  while (timeLeft(c, 15000)) {
    const from = Number(cur[key] ?? 0);
    // Ауыр қадамдарда (дела, комментарии) бір айналымда аз бет: әр 100 жазбадан кейін прогресс сақталады
    const pages = key === 'activities' || key === 'comments' ? 2 : 20;
    const { rows, next } = await c.b.listPages(method, params, from, pages, pick);
    if (rows.length) await handle(rows);
    cur[key] = next ?? from + rows.length;
    await c.save();
    if (next === null) return true;
  }
  return false;
}

/**
 * Keyset-қадам: соңғы өңделген Битрикс ID-ден кейінгілерін оқиды (offset-сіз — көп жазбада бірнеше есе жылдам).
 * Бұрын offset-пен басталған импорт жалғасса — соңғы ID import_map-тан анықталады.
 */
async function keysetStep(c: Ctx, key: string, entity: string, method: string, params: Dict, handle: (rows: any[]) => Promise<void>) {
  const cur = c.job.state.cursor ?? (c.job.state.cursor = {});
  const idKey = `${key}_id`;
  if (cur[`${key}_offset`]) return listStep(c, key, method, { ...params, order: { ID: 'ASC' } }, handle);
  if (cur[idKey] === undefined) {
    // Offset-тен көшу: импортталған ең үлкен ID (ID өсу ретімен оқылған, сондықтан одан кішілері түгел өткен)
    const { data } = await c.admin.rpc('import_max_ext', { p_tenant: c.admin.tenantId, p_source: SRC, p_entity: entity });
    cur[idKey] = Number(data ?? 0) || 0;
  }
  while (timeLeft(c, 15000)) {
    const { rows, last, end, refsOk } = await c.b.listAfterId(method, params, Number(cur[idKey]), cur[`${key}_single`] ? 1 : 10);
    if (!refsOk && cur[`${key}_single`]) {
      // «>ID» сүзгісі мүлде істемейді — ескі offset тәсіліне қайтамыз (деректер жоғалмайды)
      cur[`${key}_offset`] = true;
      await c.save();
      return listStep(c, key, method, { ...params, order: { ID: 'ASC' } }, handle);
    }
    if (!refsOk) cur[`${key}_single`] = true; // Битрикс batch-сілтемесін қолдамаса — бір-бір беттен (бәрібір offset-сіз, жылдам)
    if (!rows.length && !end) { await c.save(); continue; }
    if (rows.length) await handle(rows);
    cur[idKey] = last;
    cur[key] = Number(cur[key] ?? 0) + rows.length;
    await c.save();
    if (end) return true;
  }
  return false;
}

async function importCompanies(c: Ctx, rows: any[]) {
  const users = await mapGet(c.admin, 'user', rows.flatMap((r) => [r.ASSIGNED_BY_ID, r.CREATED_BY_ID]));
  const data = rows.map((r) => ({
    _ext: String(r.ID),
    name: String(r.TITLE || 'Название не указано'),
    phones: multi(r.PHONE),
    emails: multi(r.EMAIL),
    web: multi(r.WEB)[0] ?? null,
    address: r.ADDRESS || null,
    responsible_id: users[r.ASSIGNED_BY_ID] ?? null,
    created_by: users[r.CREATED_BY_ID] ?? null,
    custom: customOf(c, 'company', r),
    created_at: iso(r.DATE_CREATE) ?? new Date().toISOString(),
  }));
  const ids = await upsert(c, 'company', 'companies', data);
  await commentNotes(c, 'company', rows, ids);
  c.job.done.companies = (c.job.done.companies ?? 0) + Object.keys(ids).length;
}

async function importContacts(c: Ctx, rows: any[]) {
  const users = await mapGet(c.admin, 'user', rows.flatMap((r) => [r.ASSIGNED_BY_ID, r.CREATED_BY_ID]));
  const comps = await mapGet(c.admin, 'company', rows.map((r) => r.COMPANY_ID).filter((x) => Number(x) > 0));
  const compNames = await companyNames(c, Object.values(comps));
  const data = rows.map((r) => {
    const custom = customOf(c, 'contact', r);
    const comp = comps[String(r.COMPANY_ID)];
    if (comp && compNames[comp]) custom.b24_COMPANY = compNames[comp];
    const ims = Array.isArray(r.IM) ? r.IM : [];
    const messenger: Dict = {};
    for (const im of ims) if (im?.VALUE) messenger[String(im.VALUE_TYPE ?? 'im').toLowerCase()] = String(im.VALUE);
    const phones = multi(r.PHONE);
    const wa = phones.map(digits).find((d) => d.length >= 10);
    if (wa && !messenger.whatsapp) messenger.whatsapp = wa;
    return {
      _ext: String(r.ID),
      name: [r.NAME, r.SECOND_NAME, r.LAST_NAME].filter((x) => !empty(x)).join(' ').trim() || phones[0] || `Контакт #${r.ID}`,
      first_name: r.NAME || null,
      last_name: r.LAST_NAME || null,
      phones,
      emails: multi(r.EMAIL),
      position: r.POST || null,
      company_id: comp ? Number(comp) : null,
      responsible_id: users[r.ASSIGNED_BY_ID] ?? null,
      created_by: users[r.CREATED_BY_ID] ?? null,
      messenger_ids: messenger,
      custom,
      created_at: iso(r.DATE_CREATE) ?? new Date().toISOString(),
    };
  });
  const ids = await upsert(c, 'contact', 'contacts', data);
  await commentNotes(c, 'contact', rows, ids);
  c.job.done.contacts = (c.job.done.contacts ?? 0) + Object.keys(ids).length;
}

async function companyNames(c: Ctx, ids: string[]) {
  const out: Dict<string> = {};
  for (const part of chunks([...new Set(ids)], 300)) {
    const { data } = await c.admin.from('companies').select('id, name').in('id', part.map(Number));
    (data ?? []).forEach((x: any) => (out[String(x.id)] = x.name));
  }
  return out;
}

/** Битрикстегі «Комментарий» өрісі → примечание */
async function commentNotes(c: Ctx, e: 'deal' | 'contact' | 'company', rows: any[], ids: Dict<string>) {
  const users = await mapGet(c.admin, 'user', rows.map((r) => r.CREATED_BY_ID));
  const notes = rows
    .filter((r) => ids[String(r.ID)] && plain(r.COMMENTS))
    .map((r) => ({
      _ext: `${e}|${r.ID}`,
      entity: OUR_ENTITY[e],
      entity_id: Number(ids[String(r.ID)]),
      kind: 'common',
      body: `Комментарий (Битрикс24):\n${plain(r.COMMENTS)}`,
      created_by: users[r.CREATED_BY_ID] ?? null,
      created_at: iso(r.DATE_CREATE) ?? new Date().toISOString(),
    }));
  if (notes.length) await upsert(c, 'field_comment', 'notes', notes);
}

async function importDeals(c: Ctx, rows: any[]) {
  const users = await mapGet(c.admin, 'user', rows.flatMap((r) => [r.ASSIGNED_BY_ID, r.CREATED_BY_ID]));
  const stages = await mapGet(c.admin, 'stage', rows.map((r) => `${r.CATEGORY_ID ?? 0}|${r.STAGE_ID}`));
  const sources = await mapGet(c.admin, 'source', rows.map((r) => r.SOURCE_ID));
  const comps = await mapGet(c.admin, 'company', rows.map((r) => r.COMPANY_ID).filter((x) => Number(x) > 0));
  const contacts = await mapGet(c.admin, 'contact', rows.map((r) => r.CONTACT_ID).filter((x) => Number(x) > 0));
  const compNames = await companyNames(c, Object.values(comps));
  const data: Dict[] = [];
  for (const r of rows) {
    const st = stages[`${r.CATEGORY_ID ?? 0}|${r.STAGE_ID}`];
    if (!st) { await c.err('deal', String(r.ID), `Этап ${r.STAGE_ID} (воронка ${r.CATEGORY_ID}) не найден`); continue; }
    const [stageId, lossReason] = st.split('|');
    const closed = r.CLOSED === 'Y';
    const custom = customOf(c, 'deal', r);
    const comp = comps[String(r.COMPANY_ID)];
    if (comp && compNames[comp]) custom.b24_COMPANY = compNames[comp];
    data.push({
      _ext: String(r.ID),
      name: String(r.TITLE || `Сделка #${r.ID}`),
      price: Number(r.OPPORTUNITY) || 0,
      stage_id: Number(stageId),
      loss_reason_id: lossReason ? Number(lossReason) : null,
      responsible_id: users[r.ASSIGNED_BY_ID] ?? null,
      created_by: users[r.CREATED_BY_ID] ?? null,
      company_id: comp ? Number(comp) : null,
      source_id: sources[String(r.SOURCE_ID)] ? Number(sources[String(r.SOURCE_ID)]) : null,
      custom,
      utm: utmOf(r),
      created_at: iso(r.DATE_CREATE) ?? new Date().toISOString(),
      stage_changed_at: iso(r.MOVED_TIME) ?? iso(r.DATE_MODIFY) ?? iso(r.DATE_CREATE),
      closed_at: closed ? iso(r.CLOSEDATE) ?? iso(r.MOVED_TIME) ?? iso(r.DATE_MODIFY) : null,
    });
  }
  const ids = await upsert(c, 'deal', 'leads', data);
  // Негізгі контакт бірден байланысады (қосымшалары — келесі қадамда)
  const links = rows
    .filter((r) => ids[String(r.ID)] && contacts[String(r.CONTACT_ID)])
    .map((r) => ({ lead_id: Number(ids[String(r.ID)]), contact_id: Number(contacts[String(r.CONTACT_ID)]), is_main: true }));
  if (links.length) {
    const { error } = await c.admin.rpc('import_links', { p_rows: links });
    if (error) throw new Error(`lead_contacts: ${error.message}`);
  }
  await commentNotes(c, 'deal', rows, ids);
  c.job.done.deals = (c.job.done.deals ?? 0) + Object.keys(ids).length;
}

/** import_map ішіндегі ext ID-лерді ретімен оқу (сделкалар/контакттар бойынша жүру үшін) */
async function mappedSlice(c: Ctx, entity: string, from: number, n: number): Promise<{ ext: string; local: string }[]> {
  const { data } = await c.admin.from('import_map').select('ext_id, local_id').eq('source', SRC).eq('entity', entity).order('ext_id').range(from, from + n - 1);
  return (data ?? []).map((r: any) => ({ ext: r.ext_id, local: r.local_id }));
}

async function stepDealContacts(c: Ctx) {
  const cur = c.job.state.cursor ?? (c.job.state.cursor = {});
  while (timeLeft(c, 10000)) {
    const from = Number(cur.deal_contacts ?? 0);
    const deals = await mappedSlice(c, 'deal', from, 250);
    if (!deals.length) return true;
    for (const part of chunks(deals, 50)) {
      const b = await c.b.batch(Object.fromEntries(part.map((d) => [`d${d.ext}`, ['crm.deal.contact.items.get', { id: d.ext }] as [string, Dict]])));
      const all: { deal: string; contact: string; main: boolean }[] = [];
      for (const d of part) for (const it of b.result[`d${d.ext}`] ?? []) all.push({ deal: d.local, contact: String(it.CONTACT_ID), main: it.IS_PRIMARY === 'Y' });
      const cm = await mapGet(c.admin, 'contact', all.map((x) => x.contact));
      const links = all.filter((x) => cm[x.contact]).map((x) => ({ lead_id: Number(x.deal), contact_id: Number(cm[x.contact]), is_main: x.main }));
      if (links.length) {
        const { error } = await c.admin.rpc('import_links', { p_rows: links });
        if (error) throw new Error(`lead_contacts: ${error.message}`);
      }
    }
    cur.deal_contacts = from + deals.length;
    c.job.done.deal_contacts = cur.deal_contacts;
    await c.save();
    if (deals.length < 250) return true;
  }
  return false;
}

/** Timeline комментарийлері: сделка → контакт → компания */
async function stepComments(c: Ctx) {
  const cur = c.job.state.cursor ?? (c.job.state.cursor = {});
  const phases: [string, string, string][] = [['deal', 'deal', 'lead'], ['contact', 'contact', 'contact'], ['company', 'company', 'company']];
  cur.comments ??= { phase: 0, offset: 0, more: [] as [number, string, string, number][] };
  const st = cur.comments;
  while (timeLeft(c, 10000)) {
    // Алдымен 50-ден көп комментарийі барлардың жалғасы
    let jobs: { phase: number; ext: string; local: string; start: number }[] = [];
    if (st.more.length) {
      jobs = st.more.splice(0, 50).map(([phase, ext, local, start]: [number, string, string, number]) => ({ phase, ext, local, start }));
    } else {
      if (st.phase >= phases.length) return true;
      const items = await mappedSlice(c, phases[st.phase][0], st.offset, 50);
      if (!items.length) { st.phase++; st.offset = 0; continue; }
      jobs = items.map((x) => ({ phase: st.phase, ext: x.ext, local: x.local, start: 0 }));
      st.offset += items.length;
      c.job.done.comments = (c.job.done.comments ?? 0) + items.length;
    }
    const b = await c.b.batch(Object.fromEntries(jobs.map((j, i) => [`c${i}`, ['crm.timeline.comment.list', {
      filter: { ENTITY_ID: j.ext, ENTITY_TYPE: phases[j.phase][1] },
      select: ['ID', 'CREATED', 'ENTITY_ID', 'ENTITY_TYPE', 'AUTHOR_ID', 'COMMENT', 'FILES'],
      order: { ID: 'ASC' },
      start: j.start,
    }] as [string, Dict]])));
    const rows: { j: (typeof jobs)[0]; r: any }[] = [];
    jobs.forEach((j, i) => {
      const list: any[] = b.result[`c${i}`] ?? [];
      list.forEach((r) => rows.push({ j, r }));
      if (list.length === 50) st.more.push([j.phase, j.ext, j.local, j.start + 50]);
    });
    const users = await mapGet(c.admin, 'user', rows.map((x) => x.r.AUTHOR_ID));
    const notes = rows.map(({ j, r }) => {
      const files = r.FILES && typeof r.FILES === 'object' ? Object.values<any>(r.FILES) : [];
      const fl = files.map((f) => `📎 ${f.name ?? 'файл'}: ${String(f.urlDownload ?? f.downloadUrl ?? '').startsWith('http') ? f.urlDownload ?? f.downloadUrl : c.b.origin + (f.urlDownload ?? f.downloadUrl ?? '')}`);
      return {
        _ext: String(r.ID),
        entity: phases[j.phase][2],
        entity_id: Number(j.local),
        kind: 'common',
        body: [plain(r.COMMENT), ...fl].filter(Boolean).join('\n') || '—',
        created_by: users[r.AUTHOR_ID] ?? null,
        created_at: iso(r.CREATED) ?? new Date().toISOString(),
      };
    });
    if (notes.length) await bulkNotes(c, 'comment', notes);
    await c.save();
  }
  return false;
}

const OWNER: Dict<[string, string]> = { '2': ['deal', 'lead'], '3': ['contact', 'contact'], '4': ['company', 'company'] };

async function importActivities(c: Ctx, rows: any[]) {
  const byOwner: Dict<string[]> = { deal: [], contact: [], company: [] };
  for (const r of rows) if (OWNER[String(r.OWNER_TYPE_ID)]) byOwner[OWNER[String(r.OWNER_TYPE_ID)][0]].push(String(r.OWNER_ID));
  const owners: Dict<Dict<string>> = {
    deal: await mapGet(c.admin, 'deal', byOwner.deal),
    contact: await mapGet(c.admin, 'contact', byOwner.contact),
    company: await mapGet(c.admin, 'company', byOwner.company),
  };
  const users = await mapGet(c.admin, 'user', rows.flatMap((r) => [r.RESPONSIBLE_ID, r.AUTHOR_ID]));
  const notes: Dict[] = [];
  const tasks: Dict[] = [];
  const skips: [string, string][] = [];
  const sessions: [string, string][] = [];
  for (const r of rows) {
    const ow = OWNER[String(r.OWNER_TYPE_ID)];
    const local = ow ? owners[ow[0]][String(r.OWNER_ID)] : null;
    const id = String(r.ID);
    const provider = String(r.PROVIDER_ID ?? '');
    if (!ow || !local) { skips.push([id, 'skip:no-owner']); continue; }
    if (provider.startsWith('TASKS')) { skips.push([id, 'skip:task-module']); continue; } // задачалар «tasks» қадамында
    if (provider === 'IMOPENLINES_SESSION') {
      if (r.ASSOCIATED_ENTITY_ID) sessions.push([String(r.ASSOCIATED_ENTITY_ID), `${ow[1]}:${local}|${ow[0]}:${r.OWNER_ID}`]);
      skips.push([id, `session:${r.ASSOCIATED_ENTITY_ID ?? ''}`]);
      continue;
    }
    const subject = cap(plain(r.SUBJECT));
    const desc = cap(plain(r.DESCRIPTION));
    const completed = r.COMPLETED === 'Y';
    const type = String(r.TYPE_ID);
    const author = users[r.AUTHOR_ID] ?? users[r.RESPONSIBLE_ID] ?? null;
    const isPlan = !completed && (r.DEADLINE || r.END_TIME);
    if (type === '2' && completed) {
      const dur = r.START_TIME && r.END_TIME ? Math.max(0, Math.round((+new Date(r.END_TIME) - +new Date(r.START_TIME)) / 1000)) : 0;
      notes.push({
        _ext: id, entity: ow[1], entity_id: Number(local), kind: String(r.DIRECTION) === '1' ? 'call_in' : 'call_out',
        body: [subject, desc, dur ? `Длительность: ${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')}` : ''].filter(Boolean).join('\n'),
        params: { b24: true, duration: dur }, created_by: author, created_at: iso(r.CREATED) ?? iso(r.START_TIME) ?? new Date().toISOString(),
      });
    } else if (type === '4') {
      notes.push({
        _ext: id, entity: ow[1], entity_id: Number(local), kind: 'email',
        body: [`${String(r.DIRECTION) === '1' ? '✉ Входящее письмо' : '✉ Исходящее письмо'}: ${subject}`, desc].filter(Boolean).join('\n'),
        params: { b24: true }, created_by: author, created_at: iso(r.CREATED) ?? new Date().toISOString(),
      });
    } else if (isPlan || ['1', '3', '6'].includes(type)) {
      tasks.push({
        _ext: id, entity: ow[1], entity_id: Number(local), text: [subject, desc].filter(Boolean).join('\n') || 'Дело',
        responsible_id: users[r.RESPONSIBLE_ID] ?? null, created_by: author,
        due_at: iso(r.DEADLINE) ?? iso(r.END_TIME) ?? iso(r.START_TIME) ?? iso(r.CREATED) ?? new Date().toISOString(),
        is_completed: completed, completed_at: completed ? iso(r.LAST_UPDATED) ?? iso(r.END_TIME) : null,
        created_at: iso(r.CREATED) ?? new Date().toISOString(),
      });
    } else {
      notes.push({
        _ext: id, entity: ow[1], entity_id: Number(local), kind: 'common',
        body: [`${provider || 'Дело'}: ${subject}`, desc].filter(Boolean).join('\n'),
        params: { b24: true }, created_by: author, created_at: iso(r.CREATED) ?? new Date().toISOString(),
      });
    }
  }
  const a = notes.length ? await bulkNotes(c, 'activity', notes) : {};
  const t = tasks.length ? await upsert(c, 'activity', 'tasks', tasks) : {};
  await mapSet(c.admin, 'activity', skips);
  await mapSet(c.admin, 'ol_session', sessions);
  c.job.done.activities = (c.job.done.activities ?? 0) + Object.keys(a).length + Object.keys(t).length + skips.length;
}

async function importTasks(c: Ctx, rows: any[]) {
  const link = (r: any) => {
    const arr: string[] = r.ufCrmTask ?? r.UF_CRM_TASK ?? [];
    const pick = (p: string) => arr.find((x) => x.startsWith(p + '_'))?.slice(p.length + 1);
    if (pick('D')) return ['deal', 'lead', pick('D')!] as const;
    if (pick('C')) return ['contact', 'contact', pick('C')!] as const;
    if (pick('CO')) return ['company', 'company', pick('CO')!] as const;
    return null;
  };
  const want: Dict<string[]> = { deal: [], contact: [], company: [] };
  rows.forEach((r) => { const l = link(r); if (l) want[l[0]].push(l[2]); });
  const owners: Dict<Dict<string>> = {
    deal: await mapGet(c.admin, 'deal', want.deal), contact: await mapGet(c.admin, 'contact', want.contact), company: await mapGet(c.admin, 'company', want.company),
  };
  const users = await mapGet(c.admin, 'user', rows.flatMap((r) => [r.responsibleId, r.createdBy]));
  const data: Dict[] = [];
  const skips: [string, string][] = [];
  for (const r of rows) {
    const l = link(r);
    const local = l ? owners[l[0]][l[2]] : null;
    if (!l || !local) { skips.push([String(r.id), l ? 'skip:no-owner' : 'skip:not-crm']); continue; }
    const done = String(r.status) === '5';
    data.push({
      _ext: String(r.id), entity: l[1], entity_id: Number(local),
      text: [plain(r.title), plain(r.description)].filter(Boolean).join('\n') || 'Задача',
      responsible_id: users[String(r.responsibleId)] ?? null, created_by: users[String(r.createdBy)] ?? null,
      due_at: iso(r.deadline) ?? iso(r.createdDate) ?? new Date().toISOString(),
      is_completed: done, completed_at: done ? iso(r.closedDate) : null, created_at: iso(r.createdDate) ?? new Date().toISOString(),
    });
  }
  const ids = data.length ? await upsert(c, 'task', 'tasks', data) : {};
  await mapSet(c.admin, 'task', skips);
  c.job.done.tasks = (c.job.done.tasks ?? 0) + Object.keys(ids).length + skips.length;
}

function messengerOf(connector: string) {
  const s = connector.toLowerCase();
  if (s.includes('whatsapp') || s.startsWith('wz')) return 'whatsapp';
  if (s.includes('telegram')) return 'telegram';
  if (s.includes('instagram') || s.includes('fbinstagram')) return 'instagram';
  if (s.includes('viber')) return 'viber';
  if (s.includes('facebook')) return 'facebook';
  if (s.includes('vk')) return 'vk';
  if (s.includes('livechat')) return 'web';
  return s.split(/[_|]/)[0] || 'chat';
}

const CH_NAME: Dict<string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', viber: 'Viber', facebook: 'Facebook', vk: 'VK', web: 'Онлайн-чат' };
function channelLabel(m: string) {
  return `Битрикс24 · ${CH_NAME[m] ?? (m.charAt(0).toUpperCase() + m.slice(1))}`;
}

/** Ашық линиялар: әр сессияның хабарлары → чат (беседа) */
async function stepChats(c: Ctx) {
  const cur = c.job.state.cursor ?? (c.job.state.cursor = {});
  if (cur.chats === undefined) {
    cur.chats = 0;
    c.job.totals.chats = await mapCount(c.admin, 'ol_session');
  }
  const users = await mapGet(c.admin, 'user', Object.keys(c.job.state.userNames ?? {}));
  while (timeLeft(c, 12000)) {
    const sessions = await mappedSlice(c, 'ol_session', Number(cur.chats), 10);
    if (!sessions.length) return true;
    for (const s of sessions) {
      if (!timeLeft(c, 6000)) { await c.save(); return false; }
      try {
        await importSession(c, { SESSION_ID: Number(s.ext) }, s.local, users);
      } catch (e) {
        // Желі/лимит қатесі — қайталанады; Битрикстің басқа жауабы — CRM объектісінің чаттары арқылы алып көру
        if (!(e instanceof BitrixError) || e.code === 'NETWORK' || e.code.startsWith('HTTP_5')) throw e;
        const [, b24] = s.local.split('|');
        const [type, id] = (b24 ?? '').split(':');
        let ok = false;
        if (type && id) {
          try {
            const chats: any[] = await c.b.call('imopenlines.crm.chat.get', { CRM_ENTITY_TYPE: type, CRM_ENTITY: Number(id), ACTIVE_ONLY: 'N' });
            for (const ch of chats ?? []) await importSession(c, { CHAT_ID: Number(ch.CHAT_ID ?? ch.chatId) }, s.local, users);
            ok = (chats ?? []).length > 0;
          } catch (e2) {
            if (!(e2 instanceof BitrixError) || e2.code === 'NETWORK') throw e2;
          }
        }
        if (!ok) await c.err('chat', s.ext, e.message);
      }
      cur.chats = Number(cur.chats) + 1;
      c.job.done.chats = cur.chats;
    }
    await c.save();
  }
  return false;
}

async function importSession(c: Ctx, by: { SESSION_ID?: number; CHAT_ID?: number }, owner: string, users: Dict<string>) {
  const [ownerType, ownerId] = owner.split('|')[0].split(':');
  let lastId: number | null = null;
  let lastDate: number | null = null;
  let convId: string | null = null;
  for (let page = 0; page < 200; page++) {
    const p: Dict = { ...by, LIMIT: 200 };
    if (lastId) { p.LAST_ID = lastId; p.LAST_DATE = lastDate; }
    const h: any = await c.b.call('imopenlines.session.history.get', p);
    const chatId = String(h?.chatId ?? '');
    const chat = h?.chat?.[chatId] ?? Object.values<any>(h?.chat ?? {})[0] ?? {};
    const entityId = String(chat.entityId ?? '');
    const connector = entityId.split('|')[0] ?? '';
    const hUsers: Dict = h?.users ?? {};
    if (!convId) {
      const known = await mapGet(c.admin, 'ol_chat', [chatId]);
      convId = known[chatId] ?? null;
      if (!convId) {
        // Клиент нөмірі — болашақта Wazzup хабары осы чатқа жалғансын
        let leadId: number | null = null;
        let contactId: number | null = null;
        if (ownerType === 'lead') {
          leadId = Number(ownerId);
          const { data } = await c.admin.from('lead_contacts').select('contact_id, is_main').eq('lead_id', leadId).order('is_main', { ascending: false }).limit(1);
          contactId = data?.[0]?.contact_id ?? null;
        } else if (ownerType === 'contact') contactId = Number(ownerId);
        let phone = '';
        if (contactId) {
          const { data } = await c.admin.from('contacts').select('phones').eq('id', contactId).maybeSingle();
          phone = digits((data?.phones ?? [])[0]);
        }
        const client = Object.values<any>(hUsers).find((u) => u.connector || u.type === 'guest' || u.extranet);
        const ids = await upsert(c, 'ol_chat', 'conversations', [{
          _ext: chatId,
          lead_id: leadId,
          contact_id: contactId,
          external_chat_id: phone || entityId.split('|')[2] || `b24-${chatId}`,
          external_user_name: client?.name ?? null,
          messenger: messengerOf(connector),
          channel_label: channelLabel(messengerOf(connector)), // арна = мессенджер, клиенттің аты емес
          created_at: iso(chat.dateCreate) ?? new Date().toISOString(),
        }], false);
        convId = ids[chatId] ?? null;
        if (!convId) return;
      }
    }
    const files: Dict = h?.files ?? {};
    const msgs = Object.values<any>(h?.message ?? {});
    const rows = msgs.map((m) => {
      const sender = String(m.senderid ?? m.senderId ?? '0');
      const u = hUsers[sender];
      const isClient = !!(u && (u.connector || u.type === 'guest' || u.extranet));
      const fIds: any[] = m.params?.FILE_ID ?? m.params?.fileId ?? [];
      const atts = (Array.isArray(fIds) ? fIds : [fIds]).map((fid) => files[String(fid)]).filter(Boolean).map((f: any) => {
        const url = String(f.urldownload ?? f.urlDownload ?? f.urlShow ?? '');
        return { name: f.name ?? 'файл', url: url.startsWith('http') ? url : c.b.origin + url, mime: f.type === 'image' ? 'image/*' : undefined, external: true };
      });
      return {
        _ext: String(m.id),
        conversation_id: Number(convId),
        direction: sender === '0' ? 'internal' : isClient ? 'in' : 'out',
        author_id: !isClient && users[sender] ? users[sender] : null,
        author_name: sender === '0' ? 'Битрикс24' : u?.name ?? null,
        body: plain(m.text) || (atts.length ? '' : '—'),
        attachments: atts,
        status: 'read',
        external_id: `b24:${m.id}`,
        created_at: iso(m.date) ?? new Date().toISOString(),
      };
    });
    if (rows.length) await upsert(c, 'ol_msg', 'messages', rows, false);
    if (!h?.hasNextPage || !h?.nextId) break;
    lastId = Number(h.nextId);
    lastDate = Number(h.nextDate) || null;
  }
  if (convId) await c.admin.rpc('import_finish_conversations', { p_ids: [Number(convId)] });
}

/** Сверка: Битрикстегі әр ID SAFA-да бар ма; жоқ болса — қайта тартып көшіру */
const VERIFY: { key: string; entity: string; method: string; params: Dict; pick?: (r: any) => any[]; id: (r: any) => string; fetch: (ids: string[]) => [string, Dict]; run: (c: Ctx, rows: any[]) => Promise<void> }[] = [
  { key: 'companies', entity: 'company', method: 'crm.company.list', params: { order: { ID: 'ASC' }, select: ['ID'] }, id: (r) => String(r.ID),
    fetch: (ids) => ['crm.company.list', { filter: { '@ID': ids }, select: ['*', 'UF_*', 'PHONE', 'EMAIL', 'WEB', 'IM'] }], run: importCompanies },
  { key: 'contacts', entity: 'contact', method: 'crm.contact.list', params: { order: { ID: 'ASC' }, select: ['ID'] }, id: (r) => String(r.ID),
    fetch: (ids) => ['crm.contact.list', { filter: { '@ID': ids }, select: ['*', 'UF_*', 'PHONE', 'EMAIL', 'IM', 'WEB'] }], run: importContacts },
  { key: 'deals', entity: 'deal', method: 'crm.deal.list', params: { order: { ID: 'ASC' }, select: ['ID'] }, id: (r) => String(r.ID),
    fetch: (ids) => ['crm.deal.list', { filter: { '@ID': ids }, select: ['*', 'UF_*'] }], run: importDeals },
  { key: 'activities', entity: 'activity', method: 'crm.activity.list', params: { order: { ID: 'ASC' }, select: ['ID'], filter: { '@OWNER_TYPE_ID': [2, 3, 4] } }, id: (r) => String(r.ID),
    fetch: (ids) => ['crm.activity.list', { filter: { '@ID': ids }, select: ['*'] }], run: importActivities },
  { key: 'tasks', entity: 'task', method: 'tasks.task.list', params: { order: { ID: 'ASC' }, select: ['ID'] }, pick: (r) => r?.tasks ?? [], id: (r) => String(r.id ?? r.ID),
    fetch: (ids) => ['tasks.task.list', { filter: { ID: ids }, select: ['ID', 'TITLE', 'DESCRIPTION', 'DEADLINE', 'RESPONSIBLE_ID', 'CREATED_BY', 'STATUS', 'CLOSED_DATE', 'CREATED_DATE', 'UF_CRM_TASK'] }], run: importTasks },
];

async function stepVerify(c: Ctx) {
  const cur = c.job.state.cursor ?? (c.job.state.cursor = {});
  cur.verify ??= { i: 0, offset: 0, seen: 0, ok: 0, fixed: 0 };
  const v = cur.verify;
  const report = (c.job.state.verify ??= {});
  while (timeLeft(c, 15000)) {
    const spec = VERIFY[v.i];
    if (!spec) return true;
    // CRM тізімдері — keyset бойынша (терең offset баяу); тапсырмалар — бұрынғыдай offset
    let rows: any[];
    let next: number | null;
    if (spec.key !== 'tasks') {
      if (v.lastId === undefined) { v.lastId = 0; v.offset = 0; v.seen = 0; v.ok = 0; v.fixed = 0; }
      const { order: _o, ...rest } = spec.params; // eslint-disable-line @typescript-eslint/no-unused-vars
      const r = await c.b.listAfterId(spec.method, rest, Number(v.lastId), v.single ? 1 : 50);
      if (!r.refsOk) v.single = true;
      rows = r.rows;
      v.lastId = r.last;
      next = r.end ? null : v.offset + rows.length;
    } else {
      ({ rows, next } = await c.b.listPages(spec.method, spec.params, v.offset, 50, spec.pick));
    }
    const ids = rows.map(spec.id);
    const have = await mapGet(c.admin, spec.entity, ids);
    const missing = ids.filter((x) => !have[x]);
    // Жоғын қайта тартып көшіру (50-ден)
    for (const part of chunks(missing, 50)) {
      const [m, p] = spec.fetch(part);
      const j = await c.b.raw(m, p);
      const full = spec.pick ? spec.pick(j.result) : j.result ?? [];
      if (full.length) await spec.run(c, full);
    }
    const after = missing.length ? await mapGet(c.admin, spec.entity, missing) : {};
    const fixed = Object.keys(after).length;
    v.seen += ids.length;
    v.ok += ids.length - missing.length + fixed;
    v.fixed += fixed;
    v.offset = next ?? v.offset + rows.length;
    report[spec.key] = { bitrix: v.seen, safa: v.ok, fixed: v.fixed };
    if (next === null) {
      c.job.totals[spec.key] = v.seen;
      c.job.done[spec.key] = v.ok;
      if (missing.length - fixed > 0) c.log(`Сверка ${STEP_LABEL[spec.key]}: не перенесено ${missing.length - fixed}`);
      v.i++;
      v.offset = 0; v.seen = 0; v.ok = 0; v.fixed = 0; v.lastId = undefined; v.single = undefined;
    }
    await c.save();
  }
  return false;
}

// ───────────────────────── Іске қосу ─────────────────────────

/** Құлыптың қоры: бір бөлікті өңдеу ұзаққа созылса да, құлып ешқашан мерзімінен бұрын босамайды */
const LOCK_MS = 180000;

export async function runImport(jobId: number, budgetMs = 40000) {
  const root = sbAdmin();
  // Бір уақытта бір ғана өңдеуші (PATCH+фильтр жаңартылған жолды қайтармайды — сондықтан RPC)
  const { data: locked } = await root.rpc('import_lock', { p_id: jobId, p_seconds: Math.ceil((budgetMs + LOCK_MS) / 1000) });
  const job = locked?.[0] as (Job & { tenant_id: number }) | undefined;
  if (!job) return null;
  // Барлық жазу — тек осы импорттың компаниясында
  const admin = tdb(job.tenant_id);
  const { data: sec } = await admin.from('import_secrets').select('webhook').eq('job_id', jobId).maybeSingle();
  if (!sec?.webhook) {
    await admin.from('import_jobs').update({ status: 'error', locked_until: null, log: [...(job.log ?? []), { at: new Date().toISOString(), msg: 'Нет вебхука' }] }).eq('id', jobId);
    return null;
  }
  job.state ??= {};
  job.totals ??= {};
  job.done ??= {};
  job.log ??= [];
  const ctx: Ctx = {
    b: new Bitrix(sec.webhook),
    admin,
    job,
    deadline: Date.now() + budgetMs,
    log: (msg) => { job.log = [...job.log, { at: new Date().toISOString(), msg }].slice(-60); },
    err: async (entity, ext, msg) => {
      job.errors_count++;
      await admin.from('import_errors').insert({ job_id: jobId, entity, ext_id: ext, message: msg.slice(0, 1000) });
    },
    save: async () => {
      // Құлыпты ұзарту (heartbeat): ұзақ бөлік өңделіп жатқанда екінші өңдеуші (cron/бет) сол деректерді қатар өңдемеуі үшін
      await admin.from('import_jobs').update({
        step: job.step, state: job.state, totals: job.totals, done: job.done, log: job.log, errors_count: job.errors_count,
        updated_at: new Date().toISOString(), locked_until: new Date(Date.now() + LOCK_MS).toISOString(),
      }).eq('id', jobId);
    },
  };
  const RUN: Record<Step, (c: Ctx) => Promise<boolean>> = {
    init: stepInit,
    users: stepUsers,
    structure: stepStructure,
    companies: (c) => listStep(c, 'companies', 'crm.company.list', { order: { ID: 'ASC' }, select: ['*', 'UF_*', 'PHONE', 'EMAIL', 'WEB', 'IM'] }, (r) => importCompanies(c, r)),
    contacts: (c) => listStep(c, 'contacts', 'crm.contact.list', { order: { ID: 'ASC' }, select: ['*', 'UF_*', 'PHONE', 'EMAIL', 'IM', 'WEB'] }, (r) => importContacts(c, r)),
    deals: (c) => listStep(c, 'deals', 'crm.deal.list', { order: { ID: 'ASC' }, select: ['*', 'UF_*'] }, (r) => importDeals(c, r)),
    deal_contacts: stepDealContacts,
    comments: stepComments,
    activities: (c) => keysetStep(c, 'activities', 'activity', 'crm.activity.list', { select: ['*'], filter: { '@OWNER_TYPE_ID': [2, 3, 4] } }, (r) => importActivities(c, r)),
    tasks: (c) => listStep(c, 'tasks', 'tasks.task.list', { order: { ID: 'ASC' }, select: ['ID', 'TITLE', 'DESCRIPTION', 'DEADLINE', 'RESPONSIBLE_ID', 'CREATED_BY', 'STATUS', 'CLOSED_DATE', 'CREATED_DATE', 'UF_CRM_TASK'] }, (r) => importTasks(c, r), (r) => r?.tasks ?? []),
    chats: stepChats,
    verify: stepVerify,
    finish: async (c) => {
      c.job.done.users = await mapCount(c.admin, 'user');
      c.log(`Готово. Точность переноса: ${accuracy(c.job)}%`);
      return true;
    },
  };
  let status = 'running';
  try {
    while (timeLeft(ctx, 5000)) {
      const step = (job.step ?? 'init') as Step;
      // Сотрудниктер қатемен өтсе (email басқа компанияда бар) — бір рет қайталап, кейінгі қадамдарға жауаптыны дұрыс береміз
      if (STEPS.indexOf(step) > STEPS.indexOf('users') && !job.state.usersRetried && (await errCount(ctx, 'user')) > 0) {
        if (!(await stepUsers(ctx))) break;
        job.state.usersRetried = true;
        ctx.log('Повторно перенесены сотрудники с занятым email');
        await ctx.save();
        continue;
      }
      const finished = await RUN[step](ctx);
      job.state.fails = 0; // алға жылжыды — қате санағышы нөлденеді
      if (!finished) break;
      const next = STEPS[STEPS.indexOf(step) + 1];
      if (!next) { status = 'done'; break; }
      ctx.log(`✓ ${STEP_LABEL[step]}`);
      job.step = next;
      job.state.fails = 0;
      await ctx.save();
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    job.state.fails = Number(job.state.fails ?? 0) + 1;
    ctx.log(`Ошибка (${STEP_LABEL[job.step ?? 'init']}): ${msg}`);
    // Желі/лимит қатесі — келесі айналымда қайталанады; 5 рет қатарынан болса — тоқтайды
    if (e instanceof BitrixError && e.code === 'SCOPE') status = 'error';
    else if (job.state.fails >= 5) status = 'error';
    await sleep(200);
  }
  await admin
    .from('import_jobs')
    .update({
      step: job.step, state: job.state, totals: job.totals, done: job.done, log: job.log, errors_count: job.errors_count,
      status, locked_until: null, updated_at: new Date().toISOString(), finished_at: status === 'done' ? new Date().toISOString() : null,
    })
    .eq('id', jobId);
  return { ...job, status };
}

/** Cron: белсенді импорт болса — жалғастыру */
export async function runActiveImports(budgetMs = 40000) {
  const { data } = await sbAdmin().from('import_jobs').select('id').eq('status', 'running').limit(1);
  for (const j of data ?? []) await runImport(j.id, budgetMs);
}
