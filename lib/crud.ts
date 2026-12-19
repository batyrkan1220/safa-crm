/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { sb } from './supabase/client';
import { normalizePhone } from './format';

export async function createLead(input: {
  name?: string;
  price?: number;
  stage_id: number;
  responsible_id?: string | null;
  contactName?: string;
  phone?: string;
  email?: string;
  companyName?: string;
  source_id?: number | null;
}) {
  const supabase = sb();
  let company_id: number | null = null;
  if (input.companyName) {
    const { data: ex } = await supabase.from('companies').select('id').eq('name', input.companyName).is('deleted_at', null).maybeSingle();
    if (ex) company_id = ex.id;
    else {
      const { data, error } = await supabase
        .from('companies')
        .insert({ name: input.companyName, responsible_id: input.responsible_id })
        .select('id')
        .single();
      if (error) throw error;
      company_id = data.id;
    }
  }
  let contact_id: number | null = null;
  const phone = input.phone ? normalizePhone(input.phone) : '';
  if (phone) {
    const { data: ex } = await supabase.from('contacts').select('id').contains('phones', [phone]).is('deleted_at', null).limit(1).maybeSingle();
    if (ex) contact_id = ex.id;
  }
  if (!contact_id && (input.contactName || phone || input.email)) {
    const { data, error } = await supabase
      .from('contacts')
      .insert({
        name: input.contactName || (phone ? `Контакт ${phone}` : input.email),
        phones: phone ? [phone] : [],
        emails: input.email ? [input.email] : [],
        company_id,
        responsible_id: input.responsible_id,
      })
      .select('id')
      .single();
    if (error) throw error;
    contact_id = data.id;
  }
  const { data: lead, error } = await supabase
    .from('leads')
    .insert({
      name: input.name ?? '',
      price: input.price ?? 0,
      stage_id: input.stage_id,
      pipeline_id: 0, // триггер stage арқылы толтырады
      responsible_id: input.responsible_id,
      company_id,
      source_id: input.source_id ?? null,
    })
    .select('*')
    .single();
  if (error) throw error;
  if (contact_id) await supabase.from('lead_contacts').insert({ lead_id: lead.id, contact_id, is_main: true });
  // «Сделка создана в этапе» триггері бар боттар бірден іске қосылсын
  import('./bots/kick').then((m) => m.kickBots());
  return lead;
}

export async function setTags(entity: string, entityId: number, names: string[]) {
  const supabase = sb();
  const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  const { data: existing } = await supabase.from('tags').select('*').eq('entity', entity).in('name', clean.length ? clean : ['']);
  const have = new Map((existing ?? []).map((t: any) => [t.name, t.id]));
  for (const n of clean) {
    if (!have.has(n)) {
      const { data } = await supabase.from('tags').insert({ entity, name: n }).select('id').single();
      if (data) have.set(n, data.id);
    }
  }
  const ids = clean.map((n) => have.get(n)).filter(Boolean) as number[];
  const { data: cur } = await supabase.from('entity_tags').select('tag_id').eq('entity', entity).eq('entity_id', entityId);
  const curIds = (cur ?? []).map((r: any) => r.tag_id);
  const toDel = curIds.filter((x: number) => !ids.includes(x));
  const toAdd = ids.filter((x) => !curIds.includes(x));
  if (toDel.length) await supabase.from('entity_tags').delete().eq('entity', entity).eq('entity_id', entityId).in('tag_id', toDel);
  if (toAdd.length) await supabase.from('entity_tags').insert(toAdd.map((tag_id) => ({ entity, entity_id: entityId, tag_id })));
}

export async function addTagsBulk(entity: string, ids: number[], names: string[], remove = false) {
  const supabase = sb();
  for (const name of names.map((n) => n.trim()).filter(Boolean)) {
    let { data: tag } = await supabase.from('tags').select('id').eq('entity', entity).eq('name', name).maybeSingle();
    if (!tag && !remove) ({ data: tag } = await supabase.from('tags').insert({ entity, name }).select('id').single());
    if (!tag) continue;
    if (remove) await supabase.from('entity_tags').delete().eq('entity', entity).in('entity_id', ids).eq('tag_id', tag.id);
    else await supabase.from('entity_tags').upsert(ids.map((entity_id) => ({ entity, entity_id, tag_id: tag!.id })), { ignoreDuplicates: true });
  }
}

export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[";\n,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '\ufeff' + rows.map((r) => r.map(esc).join(';')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Компанияның файл папкасы (crm-files/<slug>/...) — бір рет сұралып, кэштеледі */
let slugP: Promise<string> | null = null;
export function tenantFolder(): Promise<string> {
  slugP ??= sb().rpc('current_tenant_slug').then(({ data, error }: any) => {
    if (error || !data) { slugP = null; throw new Error('Компания не определена'); }
    return String(data);
  });
  return slugP!;
}
export async function tenantFile(path: string) {
  return `${await tenantFolder()}/${path.replace(/^\/+/, '')}`;
}

export async function uploadFile(file: File, entity: string | null, entityId: number | null, source = 'upload') {
  const supabase = sb();
  const { data: auth } = await supabase.auth.getUser();
  const safe = file.name.replace(/[^\w.\-а-яА-ЯёЁәіңғүұқөһӘІҢҒҮҰҚӨҺ ]/g, '_');
  const path = await tenantFile(`${entity ?? 'common'}/${entityId ?? 0}/${Date.now()}_${safe}`);
  const { error } = await supabase.storage.from('crm-files').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  const { data, error: e2 } = await supabase
    .from('files')
    .insert({ name: file.name, storage_path: path, mime: file.type, size: file.size, source, entity, entity_id: entityId, owner_id: auth.user?.id })
    .select('*')
    .single();
  if (e2) throw e2;
  return data;
}

export async function fileUrl(path: string) {
  const { data } = await sb().storage.from('crm-files').createSignedUrl(path, 3600);
  return data?.signedUrl ?? '#';
}

/** Жаңарту үшін жүйелік бағандарды алып тастау (id / created_at / updated_at — «can only be updated to DEFAULT») */
export function editable<T extends Record<string, any>>(row: T): Omit<T, 'id' | 'created_at' | 'updated_at' | 'number'> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, created_at, updated_at, number, ...rest } = row;
  return rest;
}
