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
  ['no_tasks', 'Сделки без задач'],
  ['overdue', 'Сделки с просроченными задачами'],
  ['deleted', 'Удаленные'],
];

export const CONTACT_PRESETS: [string, string][] = [
  ['all', 'Полный список'],
  ['mine', 'Мои контакты'],
  ['no_tasks', 'Без задач'],
  ['deleted', 'Удаленные'],
];

export const TASK_FILTER_OPTIONS: [string, string][] = [
  ['today', 'На сегодня'],
  ['tomorrow', 'На завтра'],
  ['week', 'На этой неделе'],
  ['month', 'В этом месяце'],
  ['quarter', 'В этом квартале'],
  ['none', 'Нет задач'],
  ['overdue', 'Просрочены'],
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

function taskWindow(key: string): [Date, Date] | null {
  const now = new Date();
  const s = new Date(now);
  s.setHours(0, 0, 0, 0);
  const e = new Date(s);
  switch (key) {
    case 'today':
      e.setDate(e.getDate() + 1);
      return [s, e];
    case 'tomorrow':
      s.setDate(s.getDate() + 1);
      e.setDate(e.getDate() + 2);
      return [s, e];
    case 'week':
      e.setDate(e.getDate() + (7 - ((s.getDay() + 6) % 7)));
      return [s, e];
    case 'month':
      e.setMonth(e.getMonth() + 1, 1);
      return [s, e];
    case 'quarter':
      e.setMonth(Math.floor(e.getMonth() / 3) * 3 + 3, 1);
      return [s, e];
  }
  return null;
}

/** Алдын ала есептелетін id жиындары (тегтер, тапсырмалар, контактілер) */
async function preIds(supabase: any, entity: 'lead' | 'contact' | 'company', f: EntityFilter): Promise<{ include?: number[]; exclude?: number[] }> {
  let include: number[] | undefined;
  let exclude: number[] | undefined;
  const intersect = (ids: number[]) => {
    include = include ? include.filter((x) => ids.includes(x)) : ids;
  };

  if (f.tagIds?.length) {
    const { data } = await supabase.from('entity_tags').select('entity_id').eq('entity', entity).in('tag_id', f.tagIds).limit(20000);
    intersect([...new Set<number>((data ?? []).map((r: any) => r.entity_id))]);
  }

  const taskKeys = new Set(f.tasks ?? []);
  if (f.preset === 'no_tasks') taskKeys.add('none');
  if (f.preset === 'overdue') taskKeys.add('overdue');
  if (taskKeys.size) {
    const positive = [...taskKeys].filter((k) => k !== 'none');
    if (positive.length) {
      const ids = new Set<number>();
      for (const k of positive) {
        let q = supabase.from('tasks').select('entity_id').eq('entity', entity).eq('is_completed', false).is('deleted_at', null);
        if (k === 'overdue') q = q.lt('due_at', new Date().toISOString());
        else {
          const w = taskWindow(k);
          if (w) q = q.gte('due_at', w[0].toISOString()).lt('due_at', w[1].toISOString());
        }
        const { data } = await q.limit(20000);
        (data ?? []).forEach((r: any) => ids.add(r.entity_id));
      }
      intersect([...ids]);
    }
    if (taskKeys.has('none')) {
      const { data } = await supabase.from('tasks').select('entity_id').eq('entity', entity).eq('is_completed', false).is('deleted_at', null).limit(50000);
      exclude = [...new Set<number>((data ?? []).map((r: any) => r.entity_id))];
    }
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
      const { data: cs } = await supabase.from('contacts').select('id').ilike('search_text', `%${term}%`).is('deleted_at', null).limit(500);
      const cids = (cs ?? []).map((r: any) => r.id);
      if (cids.length) {
        const { data: lc } = await supabase.from('lead_contacts').select('lead_id').in('contact_id', cids).limit(2000);
        const lids = Array.from(new Set((lc ?? []).map((r: any) => r.lead_id)));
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
