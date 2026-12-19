/* eslint-disable @typescript-eslint/no-explicit-any */
import { sbAdmin } from '../supabase/admin';
import { sendToConversation } from './channels';
import { pickResponsible } from './inbound';
import { logServerError } from './errors';
import { type Db, tdb } from './tenant';

type Admin = Db;

function inWorkHours() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: process.env.CRM_TIMEZONE ?? 'Asia/Almaty' }).format(new Date()));
  return h >= 9 && h < 18;
}

async function leadSnapshot(admin: Admin, leadId: number) {
  const { data: lead } = await admin.from('leads').select('*').eq('id', leadId).single();
  if (!lead) return null;
  const { data: links } = await admin.from('lead_contacts').select('contacts(*)').eq('lead_id', leadId);
  const { data: tags } = await admin.from('entity_tags').select('tags(name)').eq('entity', 'lead').eq('entity_id', leadId);
  return { ...lead, contacts: (links ?? []).map((l: any) => l.contacts), tags: (tags ?? []).map((t: any) => t.tags?.name) };
}

function checkConditions(lead: any, conditions: { field: string; op: string; value: string }[]) {
  return (conditions ?? []).every((c) => {
    let v: any;
    if (c.field === 'tag') v = lead.tags;
    else if (c.field.startsWith('custom.')) v = lead.custom?.[c.field.slice(7)];
    else v = lead[c.field];
    const s = Array.isArray(v) ? v.join(',') : String(v ?? '');
    switch (c.op) {
      case 'eq': return Array.isArray(v) ? v.includes(c.value) : s === c.value;
      case 'neq': return Array.isArray(v) ? !v.includes(c.value) : s !== c.value;
      case 'gt': return Number(v) > Number(c.value);
      case 'lt': return Number(v) < Number(c.value);
      case 'contains': return s.toLowerCase().includes(c.value.toLowerCase());
      case 'empty': return !s;
      case 'not_empty': return !!s;
      default: return true;
    }
  });
}

async function addTag(admin: Admin, leadId: number, name: string) {
  let { data: tag } = await admin.from('tags').select('id').eq('entity', 'lead').eq('name', name).maybeSingle();
  if (!tag) ({ data: tag } = await admin.from('tags').insert({ entity: 'lead', name }).select('id').single());
  if (tag) await admin.from('entity_tags').upsert({ entity: 'lead', entity_id: leadId, tag_id: tag.id }, { ignoreDuplicates: true });
}

async function sendToLead(admin: Admin, leadId: number, text: string, botName: string) {
  const { data: conv } = await admin.from('conversations').select('id').eq('lead_id', leadId).order('last_message_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  if (!conv) return;
  const lead = await leadSnapshot(admin, leadId);
  const body = text
    .replace(/\{\{\s*contact\.name\s*\}\}/g, lead?.contacts?.[0]?.name ?? '')
    .replace(/\{\{\s*lead\.name\s*\}\}/g, lead?.name ?? '')
    .replace(/\{\{\s*lead\.id\s*\}\}/g, String(leadId));
  await sendToConversation(conv.id, body, { id: null, name: `SalesBot (${botName})` });
}

/** Бір әрекетті орындау (триггер немесе salesbot қадамы) */
async function runAction(admin: Admin, kind: string, p: any, leadId: number, label: string) {
  const lead = await leadSnapshot(admin, leadId);
  if (!lead || lead.deleted_at) return;
  switch (kind) {
    case 'send_message':
      await sendToLead(admin, leadId, p.text ?? '', label);
      break;
    case 'create_task':
      // «Задачи» бөлімі алынып тасталды — тапсырма енді жасалмайды
      break;
    case 'change_stage':
      if (p.stage_id) await admin.from('leads').update({ stage_id: p.stage_id }).eq('id', leadId);
      break;
    case 'change_responsible': {
      const uid = p.user_id === 'round_robin' ? await pickResponsible(admin) : p.user_id;
      if (uid) await admin.from('leads').update({ responsible_id: uid }).eq('id', leadId);
      break;
    }
    case 'add_tag':
      if (p.tag) await addTag(admin, leadId, p.tag);
      break;
    case 'close_conversation':
      await admin.from('conversations').update({ is_closed: true, closed_at: new Date().toISOString(), needs_reply: false }).eq('lead_id', leadId).eq('is_closed', false);
      break;
    case 'webhook':
      if (p.url) {
        await fetch(p.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: 'automation', lead }) }).catch(() => null);
      }
      break;
  }
  await admin.from('events').insert({ entity: 'lead', entity_id: leadId, entity_name: lead.name, type: 'automation_run', value_after: kind, meta: { bot: label, params: p } });
}

/** Кезектегі job-тарды орындау */
export async function runPendingJobs(limit = 100, tenantId?: number) {
  const root = sbAdmin();
  let jq = root
    .from('automation_jobs')
    .select('*, automation:automations(*), salesbot:salesbots(*)')
    .eq('status', 'pending')
    .lte('run_at', new Date().toISOString())
    .order('run_at')
    .limit(limit);
  // Пайдаланушы шақырса — тек өз компаниясының кезегі
  if (tenantId) jq = jq.eq('tenant_id', tenantId);
  const { data: jobs } = await jq;
  let done = 0;
  for (const job of jobs ?? []) {
    const admin = tdb(job.tenant_id);
    const { data: claimed } = await admin.from('automation_jobs').update({ status: 'running', attempts: job.attempts + 1 }).eq('id', job.id).eq('status', 'pending').select('id');
    if (!claimed?.length) continue;
    try {
      if (job.salesbot_id && job.salesbot) {
        // Жаңа Salesbot (блок-схема): триггер / «/Бот» / автоматтандыру арқылы іске қосу
        if (job.step_index === -1 || job.salesbot.graph?.start) {
          const { startRun } = await import('./salesbot');
          await startRun({ botId: job.salesbot_id, leadId: job.lead_id, trigger: job.automation_id ? 'automation' : 'trigger', triggerId: job.bot_trigger ?? null });
        } else await runSalesbot(admin, job);
      } else if (job.automation) {
        const a = job.automation;
        if (a.works === 'work_hours' && !inWorkHours()) {
          const next = new Date(Date.now() + 30 * 60e3).toISOString();
          await admin.from('automation_jobs').update({ status: 'pending', run_at: next }).eq('id', job.id);
          continue;
        }
        const lead = await leadSnapshot(admin, job.lead_id);
        if (lead && checkConditions(lead, a.conditions)) {
          // Этаптан шығып кетсе — орындамаймыз
          if (!a.stage_id || lead.stage_id === a.stage_id || ['on_responsible_change'].includes(a.trigger)) {
            if (a.action === 'salesbot') {
              // Бот бірден іске қосылады (екінші кезексіз)
              const { data: sbot } = await admin.from('salesbots').select('graph').eq('id', a.params.salesbot_id).maybeSingle();
              if ((sbot as any)?.graph?.start) {
                const { startRun } = await import('./salesbot');
                await startRun({ botId: Number(a.params.salesbot_id), leadId: job.lead_id, trigger: 'automation' });
              } else await admin.from('automation_jobs').insert({ salesbot_id: a.params.salesbot_id, lead_id: job.lead_id, step_index: 0 });
            } else {
              await runAction(admin, a.action, a.params, job.lead_id, actionName(a.action));
            }
          }
        }
      }
      await admin.from('automation_jobs').update({ status: 'done' }).eq('id', job.id);
      done++;
    } catch (e: any) {
      await admin.from('automation_jobs').update({ status: job.attempts >= 2 ? 'error' : 'pending', last_error: String(e?.message ?? e), run_at: new Date(Date.now() + 5 * 60e3).toISOString() }).eq('id', job.id);
      if (job.attempts >= 2) await logServerError('automation', e, { job_id: job.id, lead_id: job.lead_id, automation_id: job.automation_id, salesbot_id: job.salesbot_id });
    }
  }
  return done;
}

const actionName = (a: string) => ({ create_task: 'Создать задачу', webhook: 'Webhook', change_stage: 'Смена статуса', change_responsible: 'Смена ответственного', send_message: 'Сообщение', add_tag: 'Тег' } as Record<string, string>)[a] ?? a;

/** Salesbot қадамдарын орындау; wait — job-ты кейінге қалдырады */
async function runSalesbot(admin: Admin, job: any) {
  const bot = job.salesbot;
  const steps: any[] = bot.steps ?? [];
  for (let i = job.step_index; i < steps.length; i++) {
    const s = steps[i];
    if (s.type === 'wait') {
      await admin.from('automation_jobs').insert({ salesbot_id: bot.id, lead_id: job.lead_id, step_index: i + 1, run_at: new Date(Date.now() + (Number(s.minutes) || 1) * 60e3).toISOString() });
      return;
    }
    await runAction(admin, s.type, s, job.lead_id, `SalesBot (${bot.name})`);
  }
}

/** Уақытқа байланысты триггерлер (cron әр 5 минут сайын) */
export async function scanTimeTriggers() {
  const { data: autos } = await sbAdmin()
    .from('automations')
    .select('*')
    .eq('is_active', true)
    .in('trigger', ['no_reply_hours', 'daily', 'exact_time', 'time_before_field', 'after_conversation_closed']);
  const now = new Date();
  let queued = 0;
  for (const a of autos ?? []) {
    const admin = tdb(a.tenant_id);
    let q = admin.from('leads').select('id, custom, stage_changed_at').eq('pipeline_id', a.pipeline_id).is('deleted_at', null).limit(2000);
    if (a.stage_id) q = q.eq('stage_id', a.stage_id);
    const { data: leads } = await q;
    if (!leads?.length) continue;
    const ids = leads.map((l: any) => l.id);
    const { data: prev } = await admin.from('automation_jobs').select('lead_id, created_at').eq('automation_id', a.id).in('lead_id', ids);
    const lastRun = new Map<number, string>();
    (prev ?? []).forEach((j: any) => {
      if (!lastRun.has(j.lead_id) || lastRun.get(j.lead_id)! < j.created_at) lastRun.set(j.lead_id, j.created_at);
    });
    const due: number[] = [];

    if (a.trigger === 'no_reply_hours' || a.trigger === 'after_conversation_closed') {
      const { data: convs } = await admin.from('conversations').select('lead_id, needs_reply, is_closed, last_message_at, closed_at').in('lead_id', ids);
      for (const c of convs ?? []) {
        if (a.trigger === 'no_reply_hours') {
          const hours = Number(a.params?.hours) || 1;
          if (c.needs_reply && c.last_message_at && now.getTime() - new Date(c.last_message_at).getTime() >= hours * 3600e3) {
            if (!lastRun.has(c.lead_id) || lastRun.get(c.lead_id)! < c.last_message_at) due.push(c.lead_id);
          }
        } else if (c.is_closed && c.closed_at && (!lastRun.has(c.lead_id) || lastRun.get(c.lead_id)! < c.closed_at)) {
          due.push(c.lead_id);
        }
      }
    } else if (a.trigger === 'daily') {
      const [hh, mm] = String(a.params?.time ?? '10:00').split(':').map(Number);
      const local = new Date(now.toLocaleString('en-US', { timeZone: process.env.CRM_TIMEZONE ?? 'Asia/Almaty' }));
      const todayKey = local.toISOString().slice(0, 10);
      if (local.getHours() * 60 + local.getMinutes() >= hh * 60 + mm) {
        for (const l of leads) if (!lastRun.get(l.id)?.startsWith(todayKey)) due.push(l.id);
      }
    } else if (a.trigger === 'exact_time') {
      if (a.params?.at && new Date(a.params.at) <= now) for (const l of leads) if (!lastRun.has(l.id)) due.push(l.id);
    } else if (a.trigger === 'time_before_field') {
      const hours = Number(a.params?.hours) || 0;
      for (const l of leads) {
        const v = l.custom?.[a.params?.date_field];
        if (!v) continue;
        const fireAt = new Date(v).getTime() - hours * 3600e3;
        if (fireAt <= now.getTime() && (!lastRun.has(l.id) || new Date(lastRun.get(l.id)!).getTime() < fireAt)) due.push(l.id);
      }
    }
    if (due.length) {
      await admin.from('automation_jobs').insert([...new Set(due)].map((lead_id) => ({ automation_id: a.id, lead_id, run_at: now.toISOString() })));
      queued += due.length;
    }
  }
  return queued;
}

const EVENT_MAP: Record<string, string> = {
  'lead.created': 'lead.created',
  'lead.stage_changed': 'lead.stage_changed',
  'lead.field_changed': 'lead.updated',
  'lead.responsible_changed': 'lead.updated',
  'lead.deleted': 'lead.deleted',
  'contact.created': 'contact.created',
  'contact.field_changed': 'contact.updated',
  'task.created': 'task.created',
  'task.task_completed': 'task.completed',
  'conversation.incoming_message': 'message.incoming',
  'conversation.outgoing_message': 'message.outgoing',
  'lead.incoming_call': 'call.created',
  'lead.outgoing_call': 'call.created',
  'contact.incoming_call': 'call.created',
  'contact.outgoing_call': 'call.created',
};

/** Шығыс вебхуктар: events кестесінен курсор бойынша */
export async function dispatchWebhooks() {
  const admin = sbAdmin();
  const { data: hooks } = await admin.from('webhooks').select('*').eq('is_active', true);
  const { data: st } = await admin.from('system_state').select('value').eq('key', 'webhook_cursor').maybeSingle();
  let cursor = Number((st?.value as any)?.id ?? 0);
  if (!cursor) {
    const { data: last } = await admin.from('events').select('id').order('id', { ascending: false }).limit(1).maybeSingle();
    await admin.from('system_state').upsert({ key: 'webhook_cursor', value: { id: last?.id ?? 0 } });
    return 0;
  }
  if (!hooks?.length) return 0;
  const { data: events } = await admin.from('events').select('*').gt('id', cursor).order('id').limit(500);
  let sent = 0;
  for (const e of events ?? []) {
    const name = EVENT_MAP[`${e.entity}.${e.type}`];
    if (name) {
      // Компанияның вебхугына тек өз оқиғалары
      for (const h of hooks.filter((x: any) => x.events.includes(name) && x.tenant_id === e.tenant_id)) {
        await fetch(h.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: name, data: e }) }).catch(() => null);
        sent++;
      }
    }
    cursor = e.id;
  }
  await admin.from('system_state').upsert({ key: 'webhook_cursor', value: { id: cursor } });
  return sent;
}

/** Файлдарды өшіру ережелері + 30 күннен асқан өшірілгендерді Storage-тан тазалау */
export async function applyFileRules() {
  const admin = sbAdmin();
  const { data: rules } = await admin.from('file_delete_rules').select('*').eq('is_active', true);
  for (const r of rules ?? []) {
    let q = admin.from('files').update({ deleted_at: new Date().toISOString() }).eq('tenant_id', r.tenant_id).is('deleted_at', null).lt('created_at', new Date(Date.now() - r.after_days * 86400e3).toISOString());
    if (r.min_size_mb) q = q.gte('size', r.min_size_mb * 1024 * 1024);
    if (r.mime_group && r.mime_group !== 'any') q = q.ilike('mime', `${r.mime_group}%`);
    if (r.created_by === 'integration') q = q.is('owner_id', null);
    if (r.created_by === 'user') q = q.not('owner_id', 'is', null);
    await q;
  }
  const { data: old } = await admin.from('files').select('id, storage_path').lt('deleted_at', new Date(Date.now() - 30 * 86400e3).toISOString()).limit(500);
  if (old?.length) {
    await admin.storage.from('crm-files').remove(old.map((f: any) => f.storage_path));
    await admin.from('files').delete().in('id', old.map((f: any) => f.id));
  }
}
