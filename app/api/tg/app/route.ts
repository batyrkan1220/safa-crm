/* eslint-disable @typescript-eslint/no-explicit-any */
import { json } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { tgBotName, tgProfile } from '@/lib/server/tg';
import { sbAdmin } from '@/lib/supabase/admin';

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
      return json({ ok: true, leads: leads ?? [], stages: stages ?? [] });
    }
    case 'lead': {
      const id = Number(b.id);
      if (!(await canLead(id))) return json({ ok: false, error: 'Нет доступа' }, 403);
      const [{ data: lead }, { data: lc }, { data: notes }] = await Promise.all([
        db.from('leads').select('id, name, price, stage_id, pipeline_id, responsible_id, created_at').eq('id', id).single(),
        db.from('lead_contacts').select('is_main, contacts(id, name, phones, emails)').eq('lead_id', id),
        db.from('notes').select('id, kind, body, params, created_at, created_by').eq('entity', 'lead').eq('entity_id', id).is('deleted_at', null).order('created_at', { ascending: false }).limit(30),
      ]);
      const { data: stages } = await db.from('stages').select('id, name, color, kind, sort').eq('pipeline_id', lead!.pipeline_id).order('sort');
      const { data: pipe } = await db.from('pipelines').select('name').eq('id', lead!.pipeline_id).maybeSingle();
      const uids = [...new Set([lead!.responsible_id, ...(notes ?? []).map((n: any) => n.created_by)].filter(Boolean))];
      const { data: users } = uids.length ? await db.from('profiles').select('id, full_name').in('id', uids) : { data: [] };
      const contacts = (lc ?? []).sort((a: any, c: any) => Number(c.is_main) - Number(a.is_main)).map((r: any) => r.contacts).filter(Boolean);
      return json({ ok: true, lead, pipeline: pipe?.name, stages: (stages ?? []).filter((s: any) => s.kind !== 'unsorted'), contacts, notes: notes ?? [], users: users ?? [] });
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
    default:
      return json({ ok: false, error: 'Неизвестное действие' }, 400);
  }
}
