/* eslint-disable @typescript-eslint/no-explicit-any */
import { periodRange } from './format';

export interface EntityFilter {
  preset?: string;              // open | mine | won | lost | no_tasks | overdue | deleted | all
  q?: string;
  dateField?: 'created' | 'closed' | 'updated';
  period?: string;
  from?: string;
  to?: string;
  pipelineId?: number;
  stageIds?: number[];
  unsorted?: string[];
  sourceIds?: number[];
  responsible?: string[];
  createdBy?: string[];
  updatedBy?: string[];
  tasks?: string[];             // today | tomorrow | week | month | quarter | none | overdue
  priceFrom?: string;
  priceTo?: string;
  custom?: Record<string, string>;
  customRange?: Record<string, [string, string]>;
  utm?: Record<string, string>;
  tagIds?: number[];
  contact?: { name?: string; phone?: string; email?: string; position?: string };
  conversationNumber?: string;
  lossReasonIds?: number[];
}

export const LEAD_PRESETS: [string, string][] = [
  ['open', 'Открытые сделки'],
  ['mine', 'Только мои сделки'],
  ['won', 'Успешно завершенные'],
  ['lost', 'Нереализованные сделки'],
  ['deleted', 'Удаленные'],
];

export const CONTACT_PRESETS: [string, string][] = [
  ['all', 'Полный список'],
  ['mine', 'Мои контакты'],
  ['deleted', 'Удаленные'],
];


export const UNSORTED_CATS: [string, string][] = [
  ['phone', 'Тел.'],
  ['chat', 'Чат'],
  ['form', 'Форма'],
  ['email', 'Почта'],
];

export function isFilterEmpty(f: EntityFilter) {
  return Object.entries(f).every(([k, v]) =>
    ['pipelineId', 'preset'].includes(k) || v === undefined || v === '' || (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((x) => !x || (Array.isArray(x) && x.every((y) => !y)))),
  );
}


/**
 * Алдын ала сұраныстардың нәтижесін қысқа уақытқа сақтау: канбанда әр этап applyFilter-ді шақырады,
 * бірақ тег/контакт/іздеу сұраныстары бір-ақ рет жүреді (бұрын этап санынша қайталанатын).
 */
const MEMO = new Map<string, { at: number; p: Promise<any> }>();
function memo<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = MEMO.get(key);
  if (hit && now - hit.at < 20000) return hit.p;
  const p = fn().catch((e) => { MEMO.delete(key); throw e; });
  MEMO.set(key, { at: now, p });
  if (MEMO.size > 50) MEMO.delete(MEMO.keys().next().value as string);
  return p;
}

/** Алдын ала есептелетін id жиындары (тегтер, тапсырмалар, контактілер) */
function preIds(supabase: any, entity: 'lead' | 'contact' | 'company', f: EntityFilter): Promise<{ include?: number[]; exclude?: number[] }> {
  if (!f.tagIds?.length && !(entity === 'lead' && f.contact && Object.values(f.contact).some(Boolean)) && !(entity === 'lead' && f.conversationNumber)) return Promise.resolve({});
  return memo(`pre:${entity}:${JSON.stringify([f.tagIds, f.contact, f.conversationNumber])}`, () => preIdsRaw(supabase, entity, f));
}
async function preIdsRaw(supabase: any, entity: 'lead' | 'contact' | 'company', f: EntityFilter): Promise<{ include?: number[]; exclude?: number[] }> {
  let include: number[] | undefined;
  const exclude: number[] | undefined = undefined;
  const intersect = (ids: number[]) => {
    if (!include) { include = ids; return; }
    const set = new Set(ids);
    include = include.filter((x) => set.has(x));
  };

  if (f.tagIds?.length) {
    const { data } = await supabase.from('entity_tags').select('entity_id').eq('entity', entity).in('tag_id', f.tagIds).limit(20000);
    intersect([...new Set<number>((data ?? []).map((r: any) => r.entity_id))]);
  }

  if (entity === 'lead' && f.contact && Object.values(f.contact).some(Boolean)) {
    let q = supabase.from('contacts').select('id').is('deleted_at', null);
    if (f.contact.name) q = q.ilike('name', `%${f.contact.name}%`);
    if (f.contact.phone) q = q.contains('phones', [f.contact.phone.replace(/\D/g, '')]);
    if (f.contact.email) q = q.contains('emails', [f.contact.email]);
    if (f.contact.position) q = q.ilike('position', `%${f.contact.position}%`);
    const { data: cs } = await q.limit(5000);
    const cids = (cs ?? []).map((r: any) => r.id);
    const { data: links } = await supabase.from('lead_contacts').select('lead_id').in('contact_id', cids.length ? cids : [0]);
    intersect([...new Set<number>((links ?? []).map((r: any) => r.lead_id))]);
  }

  if (entity === 'lead' && f.conversationNumber) {
    const num = f.conversationNumber.replace(/\D/g, '');
    const { data } = await supabase.from('conversations').select('lead_id').eq('id', Number(num) || 0);
    intersect((data ?? []).map((r: any) => r.lead_id).filter(Boolean));
  }

  return { include, exclude };
}

/** Supabase сұранысына сүзгіні қолдану. Кейбір сүзгілер stages тізімін талап етеді. */
export async function applyFilter(
  supabase: any,
  query: any,
  entity: 'lead' | 'contact' | 'company',
  f: EntityFilter,
  ctx: { meId: string; stages: { id: number; kind: string; pipeline_id: number }[] },
) {
  let q = query;
  if (f.preset === 'deleted') q = q.not('deleted_at', 'is', null);
  else q = q.is('deleted_at', null);

  if (entity === 'lead') {
    if (f.pipelineId) q = q.eq('pipeline_id', f.pipelineId);
    const kinds = (k: string[]) =>
      ctx.stages.filter((s) => k.includes(s.kind) && (!f.pipelineId || s.pipeline_id === f.pipelineId)).map((s) => s.id);
    if (f.stageIds?.length) q = q.in('stage_id', f.stageIds);
    else if (f.preset === 'won') q = q.in('stage_id', kinds(['won']));
    else if (f.preset === 'lost') q = q.in('stage_id', kinds(['lost']));
    else if (f.preset !== 'deleted' && f.preset !== 'all') q = q.in('stage_id', kinds(['open', 'unsorted']));
    if (f.unsorted?.length) q = q.in('unsorted_category', f.unsorted);
    if (f.sourceIds?.length) q = q.in('source_id', f.sourceIds);
    if (f.lossReasonIds?.length) q = q.in('loss_reason_id', f.lossReasonIds);
    if (f.priceFrom) q = q.gte('price', Number(f.priceFrom));
    if (f.priceTo) q = q.lte('price', Number(f.priceTo));
    for (const [k, v] of Object.entries(f.utm ?? {})) if (v) q = q.ilike(`utm->>${k}`, `%${v}%`);
  }

  if (f.preset === 'mine') q = q.eq('responsible_id', ctx.meId);
  if (f.responsible?.length) q = q.in('responsible_id', f.responsible);
  if (f.createdBy?.length) q = q.in('created_by', f.createdBy);
  if (f.updatedBy?.length) q = q.in('updated_by', f.updatedBy);

  if (f.q) {
    // Іздеу: атау + барлық қосымша өріс мәндері (search_text); сделкада — байланысты контактінің аты/телефоны да
    const raw = f.q.trim().toLowerCase().replace(/[,()"\\]/g, ' ').trim();
    const digits = raw.replace(/\D/g, '');
    const term = digits.length >= 5 && /^[\d+\s()-]+$/.test(f.q.trim()) ? digits : raw;
    const conds = [`search_text.ilike."%${term}%"`];
    if (entity === 'lead') {
      if (/^\d+$/.test(raw)) conds.push(`id.eq.${raw}`);
      const lids: number[] = await memo(`q:${term}`, async () => {
        const { data: cs } = await supabase.from('contacts').select('id').ilike('search_text', `%${term}%`).is('deleted_at', null).limit(500);
        const cids = (cs ?? []).map((r: any) => r.id);
        if (!cids.length) return [];
        const { data: lc } = await supabase.from('lead_contacts').select('lead_id').in('contact_id', cids).limit(2000);
        return Array.from(new Set<number>((lc ?? []).map((r: any) => r.lead_id)));
      });
      {
        if (lids.length) conds.push(`id.in.(${lids.join(',')})`);
      }
    }
    q = q.or(conds.join(','));
  }

  if (f.period) {
    const [a, b] = periodRange(f.period, f.from, f.to);
    const col = f.dateField === 'closed' ? 'closed_at' : f.dateField === 'updated' ? 'updated_at' : 'created_at';
    q = q.gte(col, a.toISOString()).lte(col, b.toISOString());
  }

  // Қосымша өрістер: түріне қарай дәл сүзгі
  for (const [k, v] of Object.entries(f.custom ?? {})) {
    if (!v) continue;
    if (v.startsWith('=')) q = q.eq(`custom->>${k}`, v.slice(1)); // тізім / флаг — дәл мән
    else if (v.startsWith('∋')) q = q.filter(`custom->${k}`, 'cs', JSON.stringify([v.slice(1)])); // мультисписок
    else if (v === '∅') q = q.or(`custom->>${k}.is.null,custom->>${k}.eq.`); // бос
    else if (v === '∗') q = q.not(`custom->>${k}`, 'is', null).neq(`custom->>${k}`, ''); // толтырылған
    else q = q.ilike(`custom->>${k}`, `%${v}%`);
  }
  for (const [k, [a, b]] of Object.entries(f.customRange ?? {})) {
    // Сандар jsonb ретінде салыстырылады («100» > «20»), күндер — мәтін ретінде (ISO)
    const num = (x: string) => x !== '' && !isNaN(Number(x));
    if (a) q = num(a) ? q.gte(`custom->${k}`, Number(a)) : q.gte(`custom->>${k}`, a);
    if (b) q = num(b) ? q.lte(`custom->${k}`, Number(b)) : q.lte(`custom->>${k}`, b);
  }

  const { include, exclude } = await preIds(supabase, entity, f);
  if (include) q = q.in('id', include.length ? include.slice(0, 5000) : [0]);
  if (exclude?.length) q = q.not('id', 'in', `(${exclude.slice(0, 5000).join(',')})`);
  // Builder-ді тікелей қайтармаймыз: async функция thenable-ді орындап жібереді
  return { q };
}

/** Іздеу жолынан термин (телефон болса — тек цифрлар) */
function searchTerm(q: string) {
  const raw = q.trim().toLowerCase().replace(/[,()"\\]/g, ' ').trim();
  const digits = raw.replace(/\D/g, '');
  return { raw, term: digits.length >= 5 && /^[\d+\s()-]+$/.test(q.trim()) ? digits : raw };
}

/**
 * Канбан сүзгісін kanban_filtered RPC параметріне айналдыру (бір сұраныс — бүкіл тақта + санауыштар).
 * Қосымша өрістер / UTM сүзгісі болса — null (ескі жолмен жүреді).
 */
export async function kanbanRpcFilter(
  supabase: any,
  f: EntityFilter,
  ctx: { meId: string },
  targetStageIds: number[],
): Promise<Record<string, unknown> | null> {
  const has = (o?: Record<string, any>) => !!o && Object.values(o).some((v) => (Array.isArray(v) ? v.some(Boolean) : !!v));
  if (has(f.custom) || has(f.customRange) || has(f.utm)) return null;
  const p: Record<string, unknown> = {
    stages: f.stageIds?.length ? targetStageIds.filter((id) => f.stageIds!.includes(id)) : targetStageIds,
  };
  if (f.preset === 'deleted') p.deleted = true;
  let resp = f.responsible?.length ? f.responsible : undefined;
  if (f.preset === 'mine') resp = resp ? resp.filter((x) => x === ctx.meId) : [ctx.meId];
  if (resp) p.resp = resp.length ? resp : ['00000000-0000-0000-0000-000000000000'];
  if (f.createdBy?.length) p.created_by = f.createdBy;
  if (f.updatedBy?.length) p.updated_by = f.updatedBy;
  if (f.sourceIds?.length) p.sources = f.sourceIds;
  if (f.lossReasonIds?.length) p.loss = f.lossReasonIds;
  if (f.unsorted?.length) p.unsorted = f.unsorted;
  if (f.priceFrom) p.price_from = Number(f.priceFrom);
  if (f.priceTo) p.price_to = Number(f.priceTo);
  if (f.period) {
    const [a, b] = periodRange(f.period, f.from, f.to);
    p.date_col = f.dateField === 'closed' ? 'closed_at' : f.dateField === 'updated' ? 'updated_at' : 'created_at';
    p.date_from = a.toISOString();
    p.date_to = b.toISOString();
  }
  if (f.q?.trim()) {
    const { raw, term } = searchTerm(f.q);
    p.q = term;
    if (/^\d+$/.test(raw)) p.q_id = Number(raw);
    const lids: number[] = await memo(`q:${term}`, async () => {
      const { data: cs } = await supabase.from('contacts').select('id').ilike('search_text', `%${term}%`).is('deleted_at', null).limit(500);
      const cids = (cs ?? []).map((r: any) => r.id);
      if (!cids.length) return [];
      const { data: lc } = await supabase.from('lead_contacts').select('lead_id').in('contact_id', cids).limit(2000);
      return Array.from(new Set<number>((lc ?? []).map((r: any) => r.lead_id)));
    });
    if (lids.length) p.q_ids = lids;
  }
  const { include } = await preIds(supabase, 'lead', f);
  if (include) p.ids = include.slice(0, 20000);
  return p;
}
