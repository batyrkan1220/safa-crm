/* eslint-disable @typescript-eslint/no-explicit-any */
import { storeRemoteFile } from '@/lib/server/channels';
import { checkApiKey, json } from '@/lib/server/auth';
import { findOrCreateContact, findOrCreateLead } from '@/lib/server/inbound';
import { tdb } from '@/lib/server/tenant';
import { normalizePhone } from '@/lib/format';

/**
 * Телефония: кез келген АТС (Сипуни, Asterisk, UIS…) қоңырауды осында жібереді.
 * POST /api/v1/calls { direction, phone, duration, status, recording_url, user_email, external_id, create_lead }
 */
export async function POST(req: Request) {
  const tid = await checkApiKey(req);
  if (!tid) return json({ error: 'Неверный API ключ' }, 401);
  const b: any = await req.json();
  if (!b.phone) return json({ error: 'phone обязателен' }, 400);
  const admin = tdb(tid);
  const phone = normalizePhone(String(b.phone));
  const contact = await findOrCreateContact(admin, { phone });
  let user_id: string | null = null;
  if (b.user_email) user_id = (await admin.from('profiles').select('id').eq('email', b.user_email).maybeSingle()).data?.id ?? null;
  if (!user_id && b.user_phone) user_id = (await admin.from('profiles').select('id').eq('phone', b.user_phone).maybeSingle()).data?.id ?? null;

  let lead_id: number | null = null;
  const { data: links } = await admin.from('lead_contacts').select('lead_id, leads(deleted_at, stage_id, created_at)').eq('contact_id', contact.id);
  const open = (links ?? []).filter((l: any) => l.leads && !l.leads.deleted_at).sort((a: any, z: any) => z.leads.created_at.localeCompare(a.leads.created_at));
  lead_id = open[0]?.lead_id ?? null;
  if (!lead_id && b.direction === 'in' && b.create_lead !== false) {
    const { lead } = await findOrCreateLead(admin, { contactId: contact.id, pipelineId: b.pipeline_id ?? null, name: `Звонок от ${phone}`, sourceKind: 'phone', unsortedCategory: 'phone', responsibleId: user_id });
    lead_id = lead?.id ?? null;
  }
  // Қоңырау жазбасы Supabase Storage-қа көшіріледі (АТС сілтемелері уақытша болуы мүмкін)
  let recording: string | null = b.recording_url ?? null;
  if (recording) {
    const f = await storeRemoteFile(admin, recording, `call_${b.external_id ?? Date.now()}.mp3`, {}, lead_id ? { entity: 'lead', entity_id: lead_id } : { entity: 'contact', entity_id: contact.id });
    if (f?.url) recording = f.url;
  }
  const { data, error } = await admin
    .from('calls')
    .upsert(
      {
        direction: b.direction === 'out' ? 'out' : 'in',
        phone,
        duration_sec: Number(b.duration) || 0,
        status: b.status ?? (Number(b.duration) > 0 ? 'answered' : 'missed'),
        recording_url: recording,
        user_id,
        contact_id: contact.id,
        lead_id,
        external_id: b.external_id ?? null,
      },
      { onConflict: 'tenant_id,external_id' },
    )
    .select()
    .single();
  if (error) return json({ error: error.message }, 400);
  return json({ ok: true, call_id: data.id, lead_id, contact_id: contact.id });
}
