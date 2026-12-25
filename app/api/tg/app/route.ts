/* eslint-disable @typescript-eslint/no-explicit-any */
import { json } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { tgBotName, tgProfile } from '@/lib/server/tg';
import { sbAdmin } from '@/lib/supabase/admin';
import { sendToConversation } from '@/lib/server/channels';
import { findOrCreateContact, findOrCreateLead } from '@/lib/server/inbound';
import { normalizePhone } from '@/lib/format';

/**
 * Telegram Mini App API. Әр сұраныста заголовок x-tg-init (Telegram initData) тексеріледі,
 * сосын байланған uCRM қызметкерінің атынан әрекет етеді. Менеджер — тек өз сделкалары, әкімші/РОП — бәрі.
 */
export async function POST(req: Request) {
  const { tg, profile: me } = await tgProfile(req);
  if (!tg) return json({ error: 'Откройте приложение из Telegram' }, 401);
  if (!me) return json({ ok: false, linked: false, bot: tgBotName() });
  const b = await req.json().catch(() => ({}));
  const db = tdb(me.tenant_id);
  const all = me.role === 'admin' || me.role === 'rop';
  const canLead = async (id: number) => {
    const { data } = await db.from('leads').select('id, responsible_id').eq('id', id).is('deleted_at', null).maybeSingle();
    return data && (all || data.responsible_id === me.id) ? data : null;
  };

  switch (b.action) {
    case 'me': {
      const { data: t } = await sbAdmin().from('tenants').select('name, slug').eq('id', me.tenant_id).maybeSingle();
      return json({ ok: true, linked: true, me: { name: me.full_name, role: me.role }, company: t });
    }
    case 'leads': {
      const q = String(b.q ?? '').trim();
      let qq = db.from('leads').select('id, name, price, stage_id, pipeline_id, responsible_id, updated_at').is('deleted_at', null).order('updated_at', { ascending: false }).limit(60);
      if (!all || b.mine) qq = qq.eq('responsible_id', me.id);
      if (Number(b.stage_id)) qq = qq.eq('stage_id', Number(b.stage_id));
      if (q) {
        const digits = q.replace(/\D/g, '');
        if (digits.length >= 5) {
          const { data: cs } = await db.from('contacts').select('id').contains('phones', [digits.length === 11 && digits.startsWith('8') ? '7' + digits.slice(1) : digits]).limit(20);
          const ids = (cs ?? []).map((c: any) => c.id);
          const { data: lc } = ids.length ? await db.from('lead_contacts').select('lead_id').in('contact_id', ids) : { data: [] as any[] };
          const lids = (lc ?? []).map((x: any) => x.lead_id);
          if (!lids.length) return json({ ok: true, leads: [], stages: [] });
          qq = qq.in('id', lids);
        } else qq = qq.ilike('name', `%${q}%`);
      }
      const { data: leads } = await qq;
      const stIds = [...new Set((leads ?? []).map((l: any) => l.stage_id))];
      const { data: stages } = stIds.length ? await db.from('stages').select('id, name, color, kind').in('id', stIds) : { data: [] };
      // Сүзгі чиптері: негізгі воронканың этаптары
      const { data: pipe } = await db.from('pipelines').select('id').eq('is_archive', false).order('is_main', { ascending: false }).order('sort').limit(1).maybeSingle();
      const { data: chips } = pipe ? await db.from('stages').select('id, name, color, kind').eq('pipeline_id', pipe.id).neq('kind', 'unsorted').order('sort') : { data: [] };
      return json({ ok: true, leads: leads ?? [], stages: stages ?? [], chips: chips ?? [] });
    }
    case 'lead': {
      const id = Number(b.id);
      if (!(await canLead(id))) return json({ ok: false, error: 'Нет доступа' }, 403);
      const [{ data: lead }, { data: lc }, { data: notes }] = await Promise.all([
        db.from('leads').select('id, name, price, stage_id, pipeline_id, responsible_id, created_at, custom').eq('id', id).single(),
        db.from('lead_contacts').select('is_main, contacts(id, name, phones, emails, custom)').eq('lead_id', id),
        db.from('notes').select('id, kind, body, params, created_at, created_by').eq('entity', 'lead').eq('entity_id', id).is('deleted_at', null).order('created_at', { ascending: false }).limit(30),
      ]);
      const { data: stages } = await db.from('stages').select('id, name, color, kind, sort').eq('pipeline_id', lead!.pipeline_id).order('sort');
      const { data: pipe } = await db.from('pipelines').select('name').eq('id', lead!.pipeline_id).maybeSingle();
      const uids = [...new Set([lead!.responsible_id, ...(notes ?? []).map((n: any) => n.created_by)].filter(Boolean))];
      const { data: users } = uids.length ? await db.from('profiles').select('id, full_name').in('id', uids) : { data: [] };
      const contacts = (lc ?? []).sort((a: any, c: any) => Number(c.is_main) - Number(a.is_main)).map((r: any) => r.contacts).filter(Boolean);
      // Формалар: сделка мен контакт өрістері (API/статистика/формула/файл өрістерінен басқа)
      const [{ data: fields }, { data: team }, { data: calls }] = await Promise.all([
        db.from('custom_fields').select('id, entity, name, code, type, options, sort, is_required').in('entity', ['lead', 'contact']).eq('is_api_only', false).eq('is_stats', false).is('formula', null).neq('type', 'file').order('sort'),
        db.from('profiles').select('id, full_name').eq('is_active', true).order('full_name'),
        db.from('calls').select('id, direction, phone, duration_sec, status, recording_url, user_id, created_at').eq('lead_id', id).order('created_at', { ascending: false }).limit(30),
      ]);
      const allUsers = [...(users ?? []), ...(team ?? []).filter((t: any) => !(users ?? []).some((u: any) => u.id === t.id))];
      return json({ ok: true, lead, pipeline: pipe?.name, stages: (stages ?? []).filter((s: any) => s.kind !== 'unsorted'), contacts, notes: notes ?? [], users: allUsers, team: team ?? [], fields: fields ?? [], calls: calls ?? [] });
    }
    case 'save_lead': {
      const id = Number(b.id);
      const lead = await canLead(id);
      if (!lead) return json({ ok: false, error: 'Нет доступа' }, 403);
      const { data: cur } = await db.from('leads').select('custom').eq('id', id).single();
      const patch: Record<string, unknown> = { updated_by: me.id };
      if (typeof b.name === 'string' && b.name.trim()) patch.name = b.name.trim().slice(0, 300);
      if (b.price !== undefined) patch.price = Math.max(0, Number(String(b.price).replace(/[^\d.]/g, '')) || 0);
      if (b.responsible_id && (all || b.responsible_id === me.id)) patch.responsible_id = String(b.responsible_id);
      if (b.custom && typeof b.custom === 'object') patch.custom = { ...((cur as any)?.custom ?? {}), ...b.custom };
      const { error } = await db.from('leads').update(patch).eq('id', id);
      return json(error ? { ok: false, error: error.message } : { ok: true });
    }
    case 'save_contact': {
      const lid = Number(b.lead_id), cid = Number(b.id);
      if (!(await canLead(lid))) return json({ ok: false, error: 'Нет доступа' }, 403);
      const { data: link } = await db.from('lead_contacts').select('contact_id').eq('lead_id', lid).eq('contact_id', cid).maybeSingle();
      if (!link) return json({ ok: false, error: 'Контакт не найден' }, 404);
      const { data: cur } = await db.from('contacts').select('custom').eq('id', cid).single();
      const patch: Record<string, unknown> = {};
      if (typeof b.name === 'string') patch.name = b.name.trim().slice(0, 300) || null;
      if (Array.isArray(b.phones)) patch.phones = [...new Set(b.phones.map((x: string) => normalizePhone(String(x))).filter(Boolean))];
      if (Array.isArray(b.emails)) patch.emails = [...new Set(b.emails.map((x: string) => String(x).trim().toLowerCase()).filter((x: string) => x.includes('@')))];
      if (b.custom && typeof b.custom === 'object') patch.custom = { ...((cur as any)?.custom ?? {}), ...b.custom };
      const { error } = await db.from('contacts').update(patch).eq('id', cid);
      return json(error ? { ok: false, error: error.message } : { ok: true });
    }
    case 'contacts': {
      // uCall «Контакты»: аты немесе телефоны бойынша
      const q = String(b.q ?? '').trim();
      const d0 = q.replace(/\D/g, '');
      const d = d0.startsWith('8') ? `7${d0.slice(1)}` : d0;
      const byPhone = d.length >= 3 && d0.length === q.replace(/[\s+()-]/g, '').length;
      let qq = db.from('contacts').select('id, name, phones').is('deleted_at', null).not('phones', 'eq', '{}').order('updated_at', { ascending: false }).limit(byPhone ? 1000 : 40);
      if (q && !byPhone) qq = qq.ilike('name', `%${q}%`);
      const { data, error } = await qq;
      const list = byPhone ? (data ?? []).filter((c: any) => (c.phones ?? []).some((p: string) => p.includes(d))).slice(0, 40) : data ?? [];
      return json(error ? { ok: false, error: error.message, contacts: [] } : { ok: true, contacts: list });
    }
    case 'note': {
      const id = Number(b.id);
      const text = String(b.text ?? '').trim();
      if (!text || !(await canLead(id))) return json({ ok: false, error: 'Нет доступа' }, 400);
      await db.from('notes').insert({ entity: 'lead', entity_id: id, body: text.slice(0, 5000), created_by: me.id, params: { via: 'telegram' } });
      return json({ ok: true });
    }
    case 'stage': {
      const id = Number(b.id);
      const lead = await canLead(id);
      if (!lead) return json({ ok: false, error: 'Нет доступа' }, 403);
      const { data: st } = await db.from('stages').select('id, pipeline_id').eq('id', Number(b.stage_id)).maybeSingle();
      if (!st) return json({ ok: false, error: 'Этап не найден' }, 400);
      const { error } = await db.from('leads').update({ stage_id: st.id, pipeline_id: st.pipeline_id, updated_by: me.id }).eq('id', id);
      return json(error ? { ok: false, error: error.message } : { ok: true });
    }
    case 'call_log': {
      // Телефоннан шалынды — сделкаға белгі (кім, қай нөмір)
      const id = Number(b.id);
      if (!(await canLead(id))) return json({ ok: false }, 403);
      await db.from('notes').insert({ entity: 'lead', entity_id: id, body: `📱 Звонок с мобильного на ${String(b.phone ?? '').slice(0, 20)}`, created_by: me.id, params: { via: 'telegram', phone: b.phone } });
      return json({ ok: true });
    }
    case 'tasks': {
      const end = new Date(); end.setHours(23, 59, 59, 999);
      const { data: tasks } = await db.from('tasks').select('id, text, due_at, entity, entity_id, is_completed').eq('responsible_id', me.id).eq('is_completed', false).lte('due_at', end.toISOString()).order('due_at').limit(50);
      const lids = (tasks ?? []).filter((t: any) => t.entity === 'lead').map((t: any) => t.entity_id);
      const { data: leads } = lids.length ? await db.from('leads').select('id, name').in('id', lids) : { data: [] };
      return json({ ok: true, tasks: tasks ?? [], leads: leads ?? [] });
    }
    case 'task_done': {
      const { error } = await db.from('tasks').update({ is_completed: true, completed_at: new Date().toISOString(), result: String(b.result ?? '').slice(0, 1000) || null }).eq('id', Number(b.id)).eq('responsible_id', me.id);
      return json(error ? { ok: false, error: error.message } : { ok: true });
    }
    case 'home': {
      const end = new Date(); end.setHours(23, 59, 59, 999);
      const { data: open } = await db.from('stages').select('id').in('kind', ['open', 'unsorted']);
      const openIds = (open ?? []).map((x: any) => x.id);
      const [l, t, o, n] = await Promise.all([
        db.from('leads').select('id', { count: 'exact', head: true }).eq('responsible_id', me.id).is('deleted_at', null).in('stage_id', openIds.length ? openIds : [0]),
        db.from('tasks').select('id', { count: 'exact', head: true }).eq('responsible_id', me.id).eq('is_completed', false).lte('due_at', end.toISOString()),
        db.from('tasks').select('id', { count: 'exact', head: true }).eq('responsible_id', me.id).eq('is_completed', false).lt('due_at', new Date().toISOString()),
        db.from('leads').select('id', { count: 'exact', head: true }).eq('responsible_id', me.id).is('deleted_at', null).gte('created_at', new Date(Date.now() - 864e5).toISOString()),
      ]);
      return json({ ok: true, leads: l.count ?? 0, tasks: t.count ?? 0, overdue: o.count ?? 0, fresh: n.count ?? 0 });
    }
    case 'chat': {
      const id = Number(b.id);
      if (!(await canLead(id))) return json({ ok: false, error: 'Нет доступа' }, 403);
      const { data: convs } = await db.from('conversations').select('id, messenger, channel_label, last_message_at').eq('lead_id', id).order('last_message_at', { ascending: false, nullsFirst: false }).limit(3);
      const conv = (convs ?? [])[0];
      if (!conv) return json({ ok: true, conversation: null, messages: [] });
      const { data: msgs } = await db.from('messages').select('id, direction, body, attachments, created_at, status').eq('conversation_id', conv.id).order('created_at', { ascending: false }).limit(40);
      return json({ ok: true, conversation: conv, messages: (msgs ?? []).reverse().map((m: any) => ({ ...m, attachments: (m.attachments ?? []).map((a: any) => ({ name: a?.name, url: a?.url })) })) });
    }
    case 'send': {
      const text = String(b.text ?? '').trim();
      const { data: conv } = await db.from('conversations').select('id, lead_id').eq('id', Number(b.conversation_id)).maybeSingle();
      if (!text || !conv?.lead_id || !(await canLead(conv.lead_id))) return json({ ok: false, error: 'Нет доступа' }, 403);
      const r: any = await sendToConversation(conv.id, text.slice(0, 4000), { id: me.id, name: me.full_name });
      return json(r?.ok === false ? { ok: false, error: r.error } : { ok: true });
    }
    case 'create_lead': {
      const phone = normalizePhone(String(b.phone ?? ''));
      const cname = String(b.contact ?? '').trim();
      const lname = String(b.name ?? '').trim() || (cname ? `Сделка с ${cname}` : phone ? `Сделка +${phone}` : 'Новая сделка');
      if (!phone && !cname) return json({ ok: false, error: 'Укажите телефон или имя клиента' }, 400);
      const contact = await findOrCreateContact(db, { name: cname || undefined, phone: phone || undefined });
      const { data: pipe } = await db.from('pipelines').select('id').eq('is_archive', false).order('is_main', { ascending: false }).order('sort').limit(1).maybeSingle();
      const { lead } = await findOrCreateLead(db, { contactId: contact.id, pipelineId: pipe?.id ?? null, name: lname, price: Number(b.price) || 0, responsibleId: me.id, forceNew: true, sourceKind: 'manual' });
      if (!lead) return json({ ok: false, error: 'Не удалось создать сделку' }, 500);
      if (Number(b.stage_id)) {
        const { data: st } = await db.from('stages').select('id, pipeline_id').eq('id', Number(b.stage_id)).maybeSingle();
        if (st) await db.from('leads').update({ stage_id: st.id, pipeline_id: st.pipeline_id }).eq('id', lead.id);
      }
      return json({ ok: true, id: lead.id });
    }
    case 'chats': {
      // Сделкаларға байланған чаттар: менеджер — өз сделкалары, әкімші — бәрі
      let q = db.from('conversations').select('id, lead_id, contact_id, external_user_name, messenger, channel_label, last_message_at, avatar_url, leads!inner(id, name, responsible_id, deleted_at)').not('lead_id', 'is', null).is('leads.deleted_at', null).order('last_message_at', { ascending: false, nullsFirst: false }).limit(50);
      if (!all) q = q.eq('leads.responsible_id', me.id);
      const { data: convs, error } = await q;
      if (error) return json({ ok: false, error: error.message });
      const ids = (convs ?? []).map((c: any) => c.id);
      const last = new Map<number, any>();
      if (ids.length) {
        const { data: msgs } = await db.from('messages').select('conversation_id, direction, body, attachments, created_at').in('conversation_id', ids).order('created_at', { ascending: false }).limit(400);
        for (const m of msgs ?? []) if (!last.has(m.conversation_id)) last.set(m.conversation_id, m);
      }
      return json({ ok: true, chats: (convs ?? []).map((c: any) => ({ id: c.id, lead_id: c.lead_id, name: c.external_user_name || c.leads?.name, lead_name: c.leads?.name, messenger: c.messenger, at: c.last_message_at, avatar: c.avatar_url, last: last.get(c.id) ? { dir: last.get(c.id).direction, text: last.get(c.id).body || ((last.get(c.id).attachments ?? []).length ? '📎 Файл' : '') } : null })) });
    }
    case 'calls': {
      const { data: calls } = await db.from('calls').select('id, direction, phone, duration_sec, status, lead_id, contact_id, created_at').eq('user_id', me.id).order('created_at', { ascending: false }).limit(40);
      const cids = [...new Set((calls ?? []).map((c: any) => c.contact_id).filter(Boolean))];
      const { data: cs } = cids.length ? await db.from('contacts').select('id, name').in('id', cids) : { data: [] };
      const nm = new Map((cs ?? []).map((c: any) => [c.id, c.name]));
      return json({ ok: true, calls: (calls ?? []).map((c: any) => ({ ...c, name: nm.get(c.contact_id) ?? null })) });
    }
    case 'lookup': {
      const d = normalizePhone(String(b.phone ?? ''));
      if (d.length < 10) return json({ ok: true, contact: null });
      const { data: c } = await db.from('contacts').select('id, name').contains('phones', [d]).is('deleted_at', null).limit(1).maybeSingle();
      if (!c) return json({ ok: true, contact: null });
      const { data: lc } = await db.from('lead_contacts').select('lead_id, leads(id, name, deleted_at)').eq('contact_id', c.id).limit(5);
      const lead = (lc ?? []).map((x: any) => x.leads).find((l: any) => l && !l.deleted_at);
      return json({ ok: true, contact: c, lead: lead ? { id: lead.id, name: lead.name } : null });
    }
    case 'sip': {
      // Mini App ішіндегі uCall (WebRTC) үшін менің ішкі нөмірім — сайттағы uCall-мен бірдей
      const ad = sbAdmin();
      const { data: ps } = await ad.from('pbx_settings').select('enabled').eq('tenant_id', me.tenant_id).maybeSingle();
      if (!ps?.enabled) return json({ ok: false, error: 'Телефония не подключена (Настройки → Телефония)' });
      await ad.from('pbx_extensions').upsert({ tenant_id: me.tenant_id, user_id: me.id }, { onConflict: 'user_id', ignoreDuplicates: true });
      const { data: ex } = await ad.from('pbx_extensions').select('ext, secret, enabled').eq('user_id', me.id).eq('tenant_id', me.tenant_id).maybeSingle();
      if (!ex?.ext || !ex.enabled) return json({ ok: false, error: 'Внутренний номер отключён' });
      return json({ ok: true, ext: ex.ext, secret: ex.secret });
    }
    case 'phone_call': {
      // uCall (Mini App): телефоннан шалынды — сделкаға (болса) белгі
      const lid = Number(b.lead_id) || 0;
      if (lid && (await canLead(lid))) await db.from('notes').insert({ entity: 'lead', entity_id: lid, body: `📱 Звонок с мобильного на ${String(b.phone ?? '').slice(0, 20)}`, created_by: me.id, params: { via: 'telegram', phone: b.phone } });
      return json({ ok: true });
    }
    default:
      return json({ ok: false, error: 'Неизвестное действие' }, 400);
  }
}
