/* eslint-disable @typescript-eslint/no-explicit-any */
import { checkApiKey, json } from '@/lib/server/auth';
import { findOrCreateContact, findOrCreateLead } from '@/lib/server/inbound';
import { tdb } from '@/lib/server/tenant';

/**
 * Сыртқы API: сделка жасау (сайт формасы, лендинг, Tilda, т.б.)
 * POST /api/v1/leads  (x-api-key)
 */
export async function POST(req: Request) {
  const tid = await checkApiKey(req);
  if (!tid) return json({ error: 'Неверный API ключ' }, 401);
  const ct = req.headers.get('content-type') ?? '';
  const b: any = ct.includes('application/json') ? await req.json() : Object.fromEntries((await req.formData()).entries());
  const admin = tdb(tid);
  const contactIn = b.contact ?? { name: b.contact_name ?? b.name_contact ?? b.Name, phone: b.phone ?? b.Phone, email: b.email ?? b.Email };
  const utmKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_referrer', 'gclid', 'yclid', 'fbclid', 'roistat', 'referrer', '_ym_uid', 'from'];
  const utm = { ...(b.utm ?? {}), ...Object.fromEntries(utmKeys.filter((k) => b[k]).map((k) => [k, String(b[k])])) };
  const contact = await findOrCreateContact(admin, { name: contactIn.name, phone: contactIn.phone, email: contactIn.email, companyName: b.company });

  let lead: any;
  if (b.stage_id) {
    // Этап тек өз компаниясынан
    const { data: st } = await admin.from('stages').select('id').eq('id', Number(b.stage_id)).maybeSingle();
    if (!st) return json({ error: 'stage_id не найден' }, 400);
    const { data } = await admin
      .from('leads')
      .insert({ name: b.name ?? '', price: Number(b.price) || 0, stage_id: Number(b.stage_id), pipeline_id: 0, custom: b.custom ?? {}, utm, unsorted_category: 'form' })
      .select()
      .single();
    lead = data;
    if (lead) await admin.from('lead_contacts').insert({ lead_id: lead.id, contact_id: contact.id, is_main: true });
  } else {
    ({ lead } = await findOrCreateLead(admin, {
      contactId: contact.id,
      pipelineId: b.pipeline_id ? Number(b.pipeline_id) : null,
      name: b.name ?? `Заявка с сайта (${contactIn.name ?? contactIn.phone ?? ''})`,
      sourceKind: 'form',
      unsortedCategory: 'form',
      price: Number(b.price) || 0,
      custom: b.custom ?? {},
      utm,
      forceNew: b.force_new === true,
    }));
  }
  if (!lead) return json({ error: 'Не удалось создать сделку' }, 500);
  for (const t of (b.tags ?? []) as string[]) {
    let { data: tag } = await admin.from('tags').select('id').eq('entity', 'lead').eq('name', t).maybeSingle();
    if (!tag) ({ data: tag } = await admin.from('tags').insert({ entity: 'lead', name: t }).select('id').single());
    if (tag) await admin.from('entity_tags').upsert({ entity: 'lead', entity_id: lead.id, tag_id: tag.id }, { ignoreDuplicates: true });
  }
  const note = b.note ?? b.comment ?? b.message;
  if (note) await admin.from('notes').insert({ entity: 'lead', entity_id: lead.id, body: String(note), kind: 'common' });
  return json({ ok: true, lead_id: lead.id, contact_id: contact.id });
}

/** GET /api/v1/leads?id=… немесе ?updated_since=ISO */
export async function GET(req: Request) {
  const tid = await checkApiKey(req);
  if (!tid) return json({ error: 'Неверный API ключ' }, 401);
  const url = new URL(req.url);
  const admin = tdb(tid);
  let q = admin.from('leads').select('*, lead_contacts(contact_id)').is('deleted_at', null);
  if (url.searchParams.get('id')) q = q.eq('id', Number(url.searchParams.get('id')));
  if (url.searchParams.get('updated_since')) q = q.gte('updated_at', url.searchParams.get('updated_since')!);
  if (url.searchParams.get('pipeline_id')) q = q.eq('pipeline_id', Number(url.searchParams.get('pipeline_id')));
  const { data, error } = await q.order('id', { ascending: false }).limit(Math.min(Number(url.searchParams.get('limit')) || 250, 500));
  if (error) return json({ error: error.message }, 400);
  return json({ data });
}

/** PATCH /api/v1/leads  { id, stage_id?, price?, custom?, responsible_email? } */
export async function PATCH(req: Request) {
  const tid = await checkApiKey(req);
  if (!tid) return json({ error: 'Неверный API ключ' }, 401);
  const b = await req.json();
  const admin = tdb(tid);
  const patch: any = {};
  for (const k of ['name', 'price', 'stage_id']) if (b[k] !== undefined) patch[k] = b[k];
  if (patch.stage_id) {
    const { data: st } = await admin.from('stages').select('id').eq('id', Number(patch.stage_id)).maybeSingle();
    if (!st) return json({ error: 'stage_id не найден' }, 400);
  }
  if (b.custom) {
    const { data: cur } = await admin.from('leads').select('custom').eq('id', b.id).single();
    patch.custom = { ...(cur?.custom ?? {}), ...b.custom };
  }
  if (b.responsible_email) {
    const { data: u } = await admin.from('profiles').select('id').eq('email', b.responsible_email).maybeSingle();
    if (u) patch.responsible_id = u.id;
  }
  const { data, error } = await admin.from('leads').update(patch).eq('id', b.id).select().single();
  if (error) return json({ error: error.message }, 400);
  return json({ ok: true, data });
}
