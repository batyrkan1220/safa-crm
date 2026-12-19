/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Salesbot серверде: жүрісті бастау, клиент жауабымен жалғастыру,
 * таймер / «Нет ответа» уақыты біткенде ояту. Логика — lib/bots/engine.ts.
 */
import { sbAdmin } from '../supabase/admin';
import { type Db, tdb, tenantOf } from './tenant';
import { sendToConversation } from './channels';
import { pickResponsible } from './inbound';
import { logServerError } from './errors';
import { advance, checkCond, fillVars, inHours, trigStages, ACTION_LABEL, type BotEvent, type BotIO, type Graph, type LeadCtx, type Trigger } from '../bots/engine';

type Admin = Db;
const ACTIVE = ['running', 'waiting', 'sleeping'];

async function timezone(admin: Admin) {
  const { data } = await admin.from('account_settings').select('timezone').limit(1).maybeSingle();
  return (data as any)?.timezone || process.env.CRM_TIMEZONE || 'Asia/Almaty';
}

async function leadCtx(admin: Admin, leadId: number, convId: number | null): Promise<LeadCtx> {
  const [{ data: lead }, { data: links }, { data: tags }, { data: conv }] = await Promise.all([
    admin.from('leads').select('*').eq('id', leadId).maybeSingle(),
    admin.from('lead_contacts').select('is_main, contacts(name, phones, emails)').eq('lead_id', leadId),
    admin.from('entity_tags').select('tags(name)').eq('entity', 'lead').eq('entity_id', leadId),
    convId ? admin.from('conversations').select('channel_label, messenger').eq('id', convId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!lead) return {};
  const main = (links ?? []).sort((a: any, b: any) => Number(b.is_main) - Number(a.is_main))[0] as any;
  const { data: mgr } = lead.responsible_id ? await admin.from('profiles').select('full_name').eq('id', lead.responsible_id).maybeSingle() : { data: null };
  return {
    id: lead.id, name: lead.name, price: Number(lead.price ?? 0), stage_id: lead.stage_id, pipeline_id: lead.pipeline_id,
    responsible_id: lead.responsible_id, source_id: lead.source_id, custom: lead.custom ?? {},
    tags: (tags ?? []).map((t: any) => t.tags?.name).filter(Boolean),
    contact: main?.contacts ?? null,
    channel_label: (conv as any)?.channel_label ?? null, messenger: (conv as any)?.messenger ?? null,
    manager_name: (mgr as any)?.full_name ?? null,
  };
}

async function tagId(admin: Admin, name: string) {
  let { data: tag } = await admin.from('tags').select('id').eq('entity', 'lead').eq('name', name).maybeSingle();
  if (!tag) ({ data: tag } = await admin.from('tags').insert({ entity: 'lead', name }).select('id').single());
  return (tag as any)?.id as number | undefined;
}

async function leadEvent(admin: Admin, leadId: number, text: string, meta: Record<string, any> = {}) {
  const { data: l } = await admin.from('leads').select('name').eq('id', leadId).maybeSingle();
  await admin.from('events').insert({ entity: 'lead', entity_id: leadId, entity_name: (l as any)?.name ?? null, type: 'automation_run', value_after: text, meta });
}

/** Сервердегі шын әрекеттер */
function serverIO(admin: Admin, bot: any, run: any, log: { at: string; text: string }[]): BotIO {
  const leadId: number = run.lead_id;
  const convOf = async () => {
    if (run.conversation_id) return run.conversation_id as number;
    const { data } = await admin.from('conversations').select('id').eq('lead_id', leadId).order('last_message_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    if (data) run.conversation_id = (data as any).id;
    return run.conversation_id as number | null;
  };
  const push = (text: string) => log.push({ at: new Date().toISOString(), text });
  return {
    lead: async () => leadCtx(admin, leadId, run.conversation_id ?? null),
    async send(text) {
      const cid = await convOf();
      if (!cid) return { ok: false, error: 'У сделки нет чата с клиентом' };
      const r: any = await sendToConversation(cid, text, { id: null, name: `Salesbot · ${bot.name}` });
      if (r.ok && bot.keep_unread) await admin.from('conversations').update({ needs_reply: true }).eq('id', cid);
      push(r.ok ? 'Отправлено сообщение' : 'Ошибка отправки: ' + (r.error ?? ''));
      return { ok: !!r.ok, error: r.error };
    },
    async internal(text, to) {
      const { data: lead } = await admin.from('leads').select('name, responsible_id').eq('id', leadId).maybeSingle();
      let users: string[] = [];
      if (to === 'admins' || !(lead as any)?.responsible_id) {
        const { data } = await admin.from('profiles').select('id').eq('role', 'admin').eq('is_active', true);
        users = (data ?? []).map((p: any) => p.id);
      } else users = [(lead as any).responsible_id];
      if (users.length) await admin.from('notifications').insert(users.map((u) => ({ user_id: u, title: `🤖 ${bot.name}: ${(lead as any)?.name ?? 'сделка'}`, body: text, link: `/leads/${leadId}` })));
      await admin.from('notes').insert({ entity: 'lead', entity_id: leadId, body: `🤖 Salesbot «${bot.name}»: ${text}`, created_by: null });
      push('Внутреннее сообщение');
    },
    async action(kind, p, reply) {
      const ctx = await leadCtx(admin, leadId, run.conversation_id ?? null);
      const val = (v: any) => fillVars(String(v ?? ''), ctx, reply);
      switch (kind) {
        case 'add_note':
          await admin.from('notes').insert({ entity: 'lead', entity_id: leadId, body: val(p.text), created_by: null });
          break;
        case 'change_stage':
          if (p.stage_id) {
            const { data: st } = await admin.from('stages').select('pipeline_id').eq('id', p.stage_id).maybeSingle();
            await admin.from('leads').update({ stage_id: p.stage_id, ...(st ? { pipeline_id: (st as any).pipeline_id } : {}) }).eq('id', leadId);
          }
          break;
        case 'change_responsible': {
          const uidv = p.user_id === 'round_robin' ? await pickResponsible(admin) : p.user_id;
          if (uidv) await admin.from('leads').update({ responsible_id: uidv }).eq('id', leadId);
          break;
        }
        case 'add_tag': {
          const id = p.tag ? await tagId(admin, String(p.tag).trim()) : undefined;
          if (id) await admin.from('entity_tags').upsert({ entity: 'lead', entity_id: leadId, tag_id: id }, { ignoreDuplicates: true });
          break;
        }
        case 'remove_tag': {
          const { data: t } = await admin.from('tags').select('id').eq('entity', 'lead').eq('name', String(p.tag ?? '').trim()).maybeSingle();
          if (t) await admin.from('entity_tags').delete().eq('entity', 'lead').eq('entity_id', leadId).eq('tag_id', (t as any).id);
          break;
        }
        case 'set_field': {
          const f = String(p.field ?? '');
          const v = val(p.value);
          if (f === 'name') await admin.from('leads').update({ name: v }).eq('id', leadId);
          else if (f === 'price') await admin.from('leads').update({ price: Number(v.replace(/[^\d.]/g, '')) || 0 }).eq('id', leadId);
          else if (f.startsWith('custom.')) {
            const { data: l } = await admin.from('leads').select('custom').eq('id', leadId).maybeSingle();
            await admin.from('leads').update({ custom: { ...((l as any)?.custom ?? {}), [f.slice(7)]: v } }).eq('id', leadId);
          } else if (f.startsWith('contact.')) {
            const { data: lc } = await admin.from('lead_contacts').select('contact_id').eq('lead_id', leadId).order('is_main', { ascending: false }).limit(1).maybeSingle();
            const cid = (lc as any)?.contact_id;
            if (cid) {
              if (f === 'contact.name') await admin.from('contacts').update({ name: v }).eq('id', cid);
              else {
                const col = f === 'contact.email' ? 'emails' : 'phones';
                const norm = col === 'phones' ? v.replace(/\D/g, '').replace(/^8(\d{10})$/, '7$1') : v.trim();
                const { data: c } = await admin.from('contacts').select(col).eq('id', cid).maybeSingle();
                const arr: string[] = ((c as any)?.[col] ?? []) as string[];
                if (norm && !arr.includes(norm)) await admin.from('contacts').update({ [col]: [...arr, norm] }).eq('id', cid);
              }
            }
          }
          break;
        }
        case 'webhook':
          if (/^https?:\/\//.test(p.url ?? '')) {
            await fetch(p.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: 'salesbot', bot: { id: bot.id, name: bot.name }, lead: ctx, reply: reply ?? null }), signal: AbortSignal.timeout(10000) }).catch(() => null);
          }
          break;
      }
      push(ACTION_LABEL[kind]);
      await leadEvent(admin, leadId, `Salesbot «${bot.name}»: ${ACTION_LABEL[kind]}`, { bot: bot.id });
    },
    async startBot(botId) {
      push('Запуск другого бота');
      await startRun({ botId, leadId, convId: run.conversation_id ?? null, trigger: 'bot', ignoreHours: true, chained: true });
    },
    log: push,
  };
}

/** Жүрісті бір оқиғамен алға жылжыту және нәтижесін сақтау (жүріс алдын ала «running» күйінде алынған) */
async function step(admin: Admin, run: any, bot: any, ev: BotEvent) {
  const log: { at: string; text: string }[] = [];
  try {
    const res = await advance(bot.graph as Graph, run.state ?? { step: run.step }, ev, serverIO(admin, bot, run, log));
    const status = res.status === 'done' ? 'done' : res.status;
    await admin
      .from('salesbot_runs')
      .update({
        status,
        step: res.state.step,
        state: res.state,
        conversation_id: run.conversation_id ?? null,
        wake_at: res.wakeIn ? new Date(Date.now() + res.wakeIn * 1000).toISOString() : null,
        log: [...(run.log ?? []), ...log].slice(-100),
        updated_at: new Date().toISOString(),
      })
      .eq('id', run.id);
    if (status === 'done') await leadEvent(admin, run.lead_id, `Salesbot «${bot.name}» завершён`, { bot: bot.id });
  } catch (e: any) {
    await admin
      .from('salesbot_runs')
      .update({ status: 'error', stop_reason: String(e?.message ?? e).slice(0, 300), log: [...(run.log ?? []), ...log, { at: new Date().toISOString(), text: 'Ошибка: ' + (e?.message ?? e) }].slice(-100), updated_at: new Date().toISOString() })
      .eq('id', run.id);
    await logServerError('salesbot', e, { run_id: run.id, bot_id: bot.id, lead_id: run.lead_id, tenant_id: admin.tenantId });
  }
}

/** Ботты сделкада іске қосу */
export async function startRun(o: { botId: number; leadId: number; convId?: number | null; trigger: string; triggerId?: string | null; userId?: string | null; ignoreHours?: boolean; chained?: boolean }) {
  // Бот пен сделка бір компанияда болуы шарт (бот сделка компаниясының ішінен ізделеді)
  const tid = await tenantOf('leads', o.leadId);
  if (!tid) return { ok: false, error: 'Сделка не найдена' };
  const admin = tdb(tid);
  const { data: bot } = await admin.from('salesbots').select('*').eq('id', o.botId).maybeSingle();
  if (!bot) return { ok: false, error: 'Бот не найден' };
  if (!(bot as any).is_active && o.trigger !== 'manual') return { ok: false, error: 'Бот выключен' };
  const graph = (bot as any).graph as Graph;
  if (!graph?.start) return { ok: false, error: 'У бота нет шагов' };
  const { data: lead } = await admin.from('leads').select('id, deleted_at').eq('id', o.leadId).maybeSingle();
  if (!lead || (lead as any).deleted_at) return { ok: false, error: 'Сделка не найдена' };
  if (!o.ignoreHours && !inHours((bot as any).hours, new Date(), await timezone(admin))) return { ok: false, error: 'Вне рабочего времени бота' };
  // Триггер шарттары: «Для всех сделок, у которых …»
  const trig = o.triggerId ? ((bot as any).triggers ?? []).find((t: Trigger) => t.id === o.triggerId) : null;
  if (trig?.conds?.length) {
    const ctx = await leadCtx(admin, o.leadId, o.convId ?? null);
    if (!trig.conds.every((c: any) => checkCond(c, ctx))) return { ok: false, error: 'Условия триггера не выполнены' };
  }

  // Бір бот бір сделкада қатарынан екі рет іске қосылмасын (цикл қорғанысы)
  const { data: recent } = await admin
    .from('salesbot_runs')
    .select('id, status, created_at')
    .eq('bot_id', o.botId)
    .eq('lead_id', o.leadId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (recent && o.trigger !== 'manual') {
    if (ACTIVE.includes((recent as any).status)) return { ok: false, error: 'Бот уже работает в этой сделке' };
    if (Date.now() - new Date((recent as any).created_at).getTime() < 60_000) return { ok: false, error: 'Бот только что запускался' };
  }
  // Сделкадағы басқа боттар тоқтайды: клиент жауабы тек бір ботқа барсын
  await admin
    .from('salesbot_runs')
    .update({ status: 'stopped', stop_reason: o.chained ? 'Запущен следующий бот' : 'Запущен другой бот', updated_at: new Date().toISOString() })
    .eq('lead_id', o.leadId)
    .in('status', ['waiting', 'sleeping']);

  let convId = o.convId ?? null;
  if (!convId) {
    const { data: c } = await admin.from('conversations').select('id').eq('lead_id', o.leadId).order('last_message_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    convId = (c as any)?.id ?? null;
  }
  const { data: run, error } = await admin
    .from('salesbot_runs')
    .insert({ bot_id: o.botId, lead_id: o.leadId, conversation_id: convId, status: 'running', state: { step: null }, trigger: o.trigger, started_by: o.userId ?? null, log: [{ at: new Date().toISOString(), text: 'Бот запущен' }] })
    .select()
    .single();
  if (error || !run) return { ok: false, error: error?.message ?? 'Не удалось запустить' };
  await leadEvent(admin, o.leadId, `Salesbot «${(bot as any).name}» запущен`, { bot: o.botId, trigger: o.trigger });
  await step(admin, run, bot, { kind: 'start' });
  return { ok: true, run_id: (run as any).id };
}

/** Клиент жауап жазды: осы сделкада жауап күтіп тұрған бот болса — жалғастыру */
export async function resumeOnReply(leadId: number, text: string) {
  const tid = await tenantOf('leads', leadId);
  if (!tid) return false;
  const admin = tdb(tid);
  const { data: waiting } = await admin.from('salesbot_runs').select('id').eq('lead_id', leadId).eq('status', 'waiting').order('updated_at', { ascending: false }).limit(1);
  const id = (waiting ?? [])[0]?.id;
  if (!id) return false;
  const { data: claimed } = await admin.from('salesbot_runs').update({ status: 'running' }).eq('id', id).eq('status', 'waiting').select('*').maybeSingle();
  if (!claimed) return false;
  const { data: bot } = await admin.from('salesbots').select('*').eq('id', (claimed as any).bot_id).maybeSingle();
  if (!bot) return false;
  await step(admin, claimed, bot, { kind: 'reply', text });
  return true;
}

/** Уақыты келген жүрістерді ояту: пауза бітті / жауап болмады */
export async function processDueRuns(limit = 100, tenantId?: number) {
  const root = sbAdmin();
  let dq = root.from('salesbot_runs').select('id, status, tenant_id').in('status', ['waiting', 'sleeping']).lte('wake_at', new Date().toISOString()).order('wake_at').limit(limit);
  if (tenantId) dq = dq.eq('tenant_id', tenantId);
  const { data: due } = await dq;
  let n = 0;
  for (const r of due ?? []) {
    const admin = tdb((r as any).tenant_id);
    const { data: claimed } = await admin.from('salesbot_runs').update({ status: 'running' }).eq('id', (r as any).id).eq('status', (r as any).status).select('*').maybeSingle();
    if (!claimed) continue;
    const { data: bot } = await admin.from('salesbots').select('*').eq('id', (claimed as any).bot_id).maybeSingle();
    if (!bot) continue;
    await step(admin, claimed, bot, (r as any).status === 'sleeping' ? { kind: 'timer' } : { kind: 'timeout' });
    n++;
  }
  // 10 минуттан артық «running» күйінде қалғандар (сервер құлаған) — қатемен жабылады
  await root
    .from('salesbot_runs')
    .update({ status: 'error', stop_reason: 'Прервано (таймаут выполнения)' })
    .eq('status', 'running')
    .lt('updated_at', new Date(Date.now() - 10 * 60e3).toISOString());
  return n;
}

export async function stopRuns(leadId: number, reason: string, runId?: number) {
  const admin = sbAdmin();
  let q = admin.from('salesbot_runs').update({ status: 'stopped', stop_reason: reason, updated_at: new Date().toISOString() }).eq('lead_id', leadId).in('status', ACTIVE);
  if (runId) q = q.eq('id', runId);
  await q;
}

/** Wazzup-тан кіріс хабар: алдымен күтіп тұрған ботқа, кейін беседа триггерлері */
export async function botsOnIncoming(admin: Db, conv: any, isNew: boolean, text: string) {
  if (!conv?.lead_id) return;
  const consumed = await resumeOnReply(conv.lead_id, text ?? '');
  if (consumed) return;

  const { data: bots } = await admin.from('salesbots').select('id, triggers').eq('is_active', true);
  const cand = (bots ?? []).flatMap((b: any) => ((b.triggers ?? []) as Trigger[]).filter((t) => ['conversation_created', 'incoming_message', 'first_message_of_day'].includes(t.type)).map((t) => ({ bot: b.id as number, t })));
  if (!cand.length) return;
  const { data: lead } = await admin.from('leads').select('pipeline_id, stage_id').eq('id', conv.lead_id).maybeSingle();
  if (!lead) return;

  let firstToday: boolean | null = null;
  const isFirstToday = async () => {
    if (firstToday !== null) return firstToday;
    const tz = await timezone(admin);
    const { data: last2 } = await admin.from('messages').select('created_at').eq('conversation_id', conv.id).eq('direction', 'in').order('created_at', { ascending: false }).limit(2);
    const day = (d: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(d));
    const prev = (last2 ?? [])[1] as any;
    firstToday = !prev || day(prev.created_at) !== day(new Date());
    return firstToday;
  };

  for (const { bot, t } of cand) {
    if (t.pipeline_id && t.pipeline_id !== (lead as any).pipeline_id) continue;
    const sts = trigStages(t);
    if (sts.length && !sts.includes((lead as any).stage_id)) continue;
    if (t.channels?.length && !t.channels.includes(conv.channel_label ?? '')) continue;
    if (t.type === 'conversation_created' && !isNew) continue;
    if (t.type === 'first_message_of_day' && !(await isFirstToday())) continue;
    if (t.delay_min && t.delay_min > 0) {
      await admin.from('automation_jobs').insert({ salesbot_id: bot, lead_id: conv.lead_id, step_index: -1, bot_trigger: t.id, run_at: new Date(Date.now() + t.delay_min * 60e3).toISOString() });
      continue;
    }
    const r = await startRun({ botId: bot, leadId: conv.lead_id, convId: conv.id, trigger: t.type, triggerId: t.id });
    if (r.ok) break; // бір хабарға бір бот
  }
}
