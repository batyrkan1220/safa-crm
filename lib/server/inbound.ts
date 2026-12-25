/* eslint-disable @typescript-eslint/no-explicit-any */
import { type Db, tdb, tkey } from './tenant';
import { normalizePhone } from '../format';
import { storeAvatar } from './channels';

export interface InboundMessage {
  channel: any;
  chatId: string;
  userName?: string;
  phone?: string;
  email?: string;
  text: string;
  attachments?: any[];
  externalId?: string;
  messengerKey?: string;     // whatsapp / telegram / web
  messengerId?: string;
  channelLabel?: string;
  /** Клиенттің мессенджердегі фотосы */
  avatarUrl?: string | null;     // imBox-та көрсетілетін арна: "[WABA] 7700..."
  pipelineId?: number | null;   // нөмірге бекітілген воронка (Wazzup баптауы)
  stageId?: number | null;      // нөмірге бекітілген этап (Wazzup баптауы)
  responsiblePool?: string[];   // осы нөмірдің жаңа клиенттерін кезекпен алатын менеджерлер
  rrKey?: string;               // кезек есептегішінің кілті
  /** Тарихты импорттау: боттар мен автоматтар іске қосылмайды */
  silent?: boolean;
  /** Хабардың нақты уақыты (импортта) */
  at?: string;
}

/** Хабар үшін этап: нөмірдің этапы, болмаса (сол воронкада болса) арнаның этапы */
const msgStage = (m: { stageId?: number | null; pipelineId?: number | null; channel: any }) =>
  m.stageId ?? (!m.pipelineId || m.pipelineId === m.channel?.pipeline_id ? m.channel?.config?.stage_id ?? null : null);

/** Бірінші ашық этап (немесе «Неразобранное»); баптауда этап таңдалса — сол этап */
async function entryStage(admin: Db, pipelineId: number | null, stageId?: number | null) {
  if (stageId) {
    const { data: st } = await admin.from('stages').select('id,pipeline_id,kind').eq('id', stageId).maybeSingle();
    if (st && (!pipelineId || st.pipeline_id === pipelineId) && st.kind !== 'won' && st.kind !== 'lost') return st.id as number;
  }
  let pid = pipelineId;
  if (!pid) {
    const { data } = await admin.from('pipelines').select('id').eq('is_archive', false).order('is_main', { ascending: false }).order('sort').limit(1).single();
    pid = data?.id;
  }
  const { data: pipe } = await admin.from('pipelines').select('unsorted_enabled').eq('id', pid).single();
  const { data: stages } = await admin.from('stages').select('id,kind,sort').eq('pipeline_id', pid).order('sort');
  const unsorted = stages?.find((s: any) => s.kind === 'unsorted');
  const firstOpen = stages?.find((s: any) => s.kind === 'open');
  return (pipe?.unsorted_enabled && unsorted ? unsorted : firstOpen)?.id as number;
}

/** Контакт табу/құру (телефон, email, мессенджер id бойынша) */
export async function findOrCreateContact(admin: Db, opts: { name?: string; phone?: string; email?: string; messengerKey?: string; messengerId?: string; companyName?: string }) {
  const phone = opts.phone ? normalizePhone(opts.phone) : '';
  let contact: any = null;
  if (phone) contact = (await admin.from('contacts').select('*').contains('phones', [phone]).is('deleted_at', null).limit(1).maybeSingle()).data;
  if (!contact && opts.email) contact = (await admin.from('contacts').select('*').contains('emails', [opts.email]).is('deleted_at', null).limit(1).maybeSingle()).data;
  if (!contact && opts.messengerKey && opts.messengerId)
    contact = (await admin.from('contacts').select('*').contains('messenger_ids', { [opts.messengerKey]: opts.messengerId }).is('deleted_at', null).limit(1).maybeSingle()).data;
  if (contact) {
    const patch: any = {};
    if (phone && !contact.phones.includes(phone)) patch.phones = [...contact.phones, phone];
    if (opts.messengerKey && opts.messengerId && contact.messenger_ids?.[opts.messengerKey] !== opts.messengerId)
      patch.messenger_ids = { ...contact.messenger_ids, [opts.messengerKey]: opts.messengerId };
    if (Object.keys(patch).length) await admin.from('contacts').update(patch).eq('id', contact.id);
    return contact;
  }
  let company_id: number | null = null;
  if (opts.companyName) {
    const { data } = await admin.from('companies').insert({ name: opts.companyName }).select('id').single();
    company_id = data?.id ?? null;
  }
  const { data } = await admin
    .from('contacts')
    .insert({
      name: opts.name || (phone ? `Контакт ${phone}` : opts.email || 'Без имени'),
      phones: phone ? [phone] : [],
      emails: opts.email ? [opts.email] : [],
      messenger_ids: opts.messengerKey && opts.messengerId ? { [opts.messengerKey]: opts.messengerId } : {},
      company_id,
    })
    .select()
    .single();
  return data;
}

const MSG_NAMES: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', viber: 'Viber', vk: 'VK', avito: 'Avito', facebook: 'Facebook' };
/** Чат дереккөзінің атауы — DB-дағы chat_source_name() функциясымен бірдей */
export function chatSourceName(channelKind: string, messenger?: string | null, label?: string | null) {
  const m = (messenger ?? '').toLowerCase();
  return [channelKind === 'wazzup' ? 'Wazzup' : channelKind === 'green_api' ? 'Green API' : null, m ? MSG_NAMES[m] ?? m[0].toUpperCase() + m.slice(1) : null, label?.trim() || null].filter(Boolean).join(' · ');
}

/** Дереккөзді аты бойынша табу, жоқ болса жасау */
async function sourceIdByName(admin: Db, name: string, channelId?: number | null): Promise<number | null> {
  if (!name) return null;
  const { data } = await admin.from('lead_sources').select('id').eq('name', name).limit(1).maybeSingle();
  if (data) return data.id;
  const { data: created } = await admin.from('lead_sources').insert({ name, kind: 'chat', channel_id: channelId ?? null }).select('id').single();
  return created?.id ?? null;
}

/** Дубль бақылауымен сделка табу немесе жасау */
export async function findOrCreateLead(admin: Db, opts: {
  contactId: number;
  pipelineId: number | null;
  /** Жаңа сделка түсетін этап (бос болса — воронканың бірінші этапы) */
  stageId?: number | null;
  name: string;
  channelId?: number | null;
  sourceKind?: string;
  /** Нақты дереккөз атауы (мысалы «Wazzup · WhatsApp · 7747...»): жоқ болса жасалады */
  sourceName?: string;
  unsortedCategory?: 'phone' | 'chat' | 'form' | 'email';
  price?: number;
  custom?: Record<string, unknown>;
  utm?: Record<string, string>;
  responsibleId?: string | null;
  /** Жаңа сделка шынымен жасалғанда ғана шақырылады (кезек бекер жылжымауы үшін) */
  pickResp?: () => Promise<string | null>;
  forceNew?: boolean;
}) {
  const { data: dup } = await admin.from('duplicate_settings').select('*').maybeSingle();
  const openStages = (await admin.from('stages').select('id,pipeline_id').in('kind', ['open', 'unsorted'])).data ?? [];
  const useDup = !opts.forceNew && (!dup?.enabled || !opts.channelId || dup.channel_ids.includes(opts.channelId));
  if (useDup) {
    const { data: links } = await admin.from('lead_contacts').select('lead_id').eq('contact_id', opts.contactId);
    const ids = (links ?? []).map((l: any) => l.lead_id);
    if (ids.length) {
      let q = admin.from('leads').select('*').in('id', ids).is('deleted_at', null).in('stage_id', openStages.map((s: any) => s.id));
      if (dup?.pipeline_ids?.length) q = q.in('pipeline_id', dup.pipeline_ids);
      const { data: open } = await q.order('created_at', { ascending: dup?.multi_dupes === 'update_oldest' });
      if (open?.length && dup?.multi_dupes !== 'create_new') {
        const lead = open[0];
        if (dup?.enabled && dup.on_conflict === 'update_from_incoming' && (opts.custom || opts.utm || opts.price)) {
          await admin
            .from('leads')
            .update({ custom: { ...lead.custom, ...(opts.custom ?? {}) }, utm: { ...lead.utm, ...(opts.utm ?? {}) }, ...(opts.price ? { price: opts.price } : {}) })
            .eq('id', lead.id);
        }
        // Бұрынғы сделкада дереккөз бос болса — толтырамыз
        if (!lead.source_id && opts.sourceName) {
          const sid = await sourceIdByName(admin, opts.sourceName, opts.channelId);
          if (sid) await admin.from('leads').update({ source_id: sid }).eq('id', lead.id);
        }
        return { lead, created: false };
      }
    }
  }
  const stageId = await entryStage(admin, opts.pipelineId, opts.stageId);
  const named = opts.sourceName ? await sourceIdByName(admin, opts.sourceName, opts.channelId) : null;
  const { data: src } = named ? { data: { id: named } } : opts.sourceKind ? await admin.from('lead_sources').select('id').eq('kind', opts.sourceKind).limit(1).maybeSingle() : { data: null };
  const responsible = opts.responsibleId ?? (opts.pickResp ? await opts.pickResp() : await pickResponsible(admin));
  const { data: lead } = await admin
    .from('leads')
    .insert({
      name: opts.name,
      price: opts.price ?? 0,
      stage_id: stageId,
      pipeline_id: 0,
      source_id: src?.id ?? null,
      unsorted_category: opts.unsortedCategory ?? null,
      responsible_id: responsible,
      custom: opts.custom ?? {},
      utm: opts.utm ?? {},
    })
    .select()
    .single();
  if (lead) await admin.from('lead_contacts').insert({ lead_id: lead.id, contact_id: opts.contactId, is_main: true });
  if (lead && responsible) {
    await admin.from('notifications').insert({ user_id: responsible, title: 'Новая заявка', body: opts.name, link: `/leads/${lead.id}` });
    // Telegram (@ucrmkz_bot) — менеджерге бірден, «Открыть сделку» батырмасымен
    import('./tg').then(({ tgNotify }) => tgNotify(responsible, `🆕 Новая заявка\n${opts.name}`, lead.id)).catch(() => {});
  }
  return { lead, created: true };
}

/** Жауаптыны кезекпен таңдау (round-robin) — тек белсенді, «Отсутствую» емес менеджерлер */
export async function pickResponsible(admin: Db, pool?: string[], rrKey0 = 'rr_index'): Promise<string | null> {
  // Кезек санағышы әр компанияда бөлек
  const rrKey = tkey(admin.tenantId, rrKey0);
  let users: { id: string }[] | null = null;
  if (pool?.length) {
    // Нөмірге бекітілген менеджерлер: алдымен «Работаю» күйіндегілер, бәрі «Отсутствую» болса — бәрібір солардың ішінен
    const { data: act } = await admin.from('profiles').select('id, is_away').in('id', pool).eq('is_active', true).order('created_at');
    const working = (act ?? []).filter((u: any) => !u.is_away);
    users = working.length ? working : act ?? [];
  }
  if (!users?.length) ({ data: users } = await admin.from('profiles').select('id').eq('is_active', true).eq('is_away', false).in('role', ['manager', 'rop']).order('created_at'));
  if (!users?.length) {
    const { data: a } = await admin.from('profiles').select('id').eq('role', 'admin').limit(1).maybeSingle();
    return a?.id ?? null;
  }
  const { data: st } = await admin.from('system_state').select('value').eq('key', rrKey).maybeSingle();
  const idx = ((st?.value as any)?.i ?? -1) + 1;
  await admin.from('system_state').upsert({ key: rrKey, value: { i: idx } });
  return users[idx % users.length].id;
}

/** Кіріс хабарды өңдеу: контакт → беседа → сделка → хабар */
export async function handleInbound(m: InboundMessage) {
  if (!m.channel?.tenant_id) throw new Error('handleInbound: у канала нет компании');
  const admin = tdb(m.channel.tenant_id);
  let { data: conv } = await admin.from('conversations').select('*').eq('channel_id', m.channel.id).eq('external_chat_id', m.chatId).maybeSingle();
  // Битрикс24-тен көшірілген чат (арнасыз, клиент нөмірімен) — жаңа хабар сол тарихтың жалғасы болады
  if (!conv) {
    const key = String(m.phone ?? m.chatId ?? '').replace(/\D/g, '');
    if (key.length >= 10) {
      const { data: imp } = await admin.from('conversations').select('*').is('channel_id', null).eq('external_chat_id', key).order('last_message_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
      if (imp) {
        const patch = { channel_id: m.channel.id, external_chat_id: m.chatId, messenger: m.messengerKey ?? imp.messenger, channel_label: m.channelLabel ?? imp.channel_label };
        await admin.from('conversations').update(patch).eq('id', imp.id);
        conv = { ...imp, ...patch };
      }
    }
  }
  let isNew = false;
  if (!conv) {
    const contact = await findOrCreateContact(admin, { name: m.userName, phone: m.phone, email: m.email, messengerKey: m.messengerKey, messengerId: m.messengerId ?? m.chatId });
    const { lead } = await findOrCreateLead(admin, {
      contactId: contact.id,
      pipelineId: m.pipelineId ?? m.channel.pipeline_id,
      stageId: msgStage(m),
      pickResp: m.responsiblePool?.length ? () => pickResponsible(admin, m.responsiblePool, m.rrKey) : undefined,
      name: `Заявка от (${m.userName || m.phone || m.chatId})`,
      channelId: m.channel.id,
      sourceKind: 'chat',
      sourceName: chatSourceName(String(m.channel.kind), m.messengerKey, m.channelLabel) || m.channel.name, 
      unsortedCategory: 'chat',
    });
    const { data } = await admin
      .from('conversations')
      .insert({
        channel_id: m.channel.id, external_chat_id: m.chatId, external_user_name: m.userName, contact_id: contact.id, lead_id: lead?.id ?? null,
        messenger: m.messengerKey ?? null, channel_label: m.channelLabel ?? null,
      })
      .select()
      .single();
    conv = data;
    isNew = true;
  } else {
    // Беседаны қолмен жабу жоқ: сделка жабық (Успешно / Отказ) немесе өшірілген болса — клиенттің жаңа хабары жаңа сделка ашады
    const { data: lead } = conv.lead_id ? await admin.from('leads').select('stage_id, deleted_at').eq('id', conv.lead_id).single() : { data: null };
    const { data: st } = lead ? await admin.from('stages').select('kind').eq('id', lead.stage_id).single() : { data: null };
    if (!lead || lead.deleted_at || st?.kind === 'won' || st?.kind === 'lost') {
      const { lead: nl } = await findOrCreateLead(admin, {
        contactId: conv.contact_id, pipelineId: m.pipelineId ?? m.channel.pipeline_id, stageId: msgStage(m), name: `Заявка от (${m.userName || m.chatId})`, channelId: m.channel.id, sourceKind: 'chat', sourceName: chatSourceName(String(m.channel.kind), m.messengerKey, m.channelLabel) || m.channel.name, unsortedCategory: 'chat',
        pickResp: m.responsiblePool?.length ? () => pickResponsible(admin, m.responsiblePool, m.rrKey) : undefined,
      });
      if (nl) await admin.from('conversations').update({ lead_id: nl.id }).eq('id', conv.id);
      conv.lead_id = nl?.id;
    }
  }
  // Фото Supabase-ке көшіріледі: Wazzup-та өзгерсе немесе 180 күннен ескі болса жаңартылады
  if (m.avatarUrl && (conv.avatar_src !== m.avatarUrl || !conv.avatar_at || Date.now() - new Date(conv.avatar_at).getTime() > 180 * 864e5)) {
    const stored = await storeAvatar(admin, conv.id, m.avatarUrl);
    await admin.from('conversations').update({ avatar_url: stored ?? m.avatarUrl, avatar_src: m.avatarUrl, avatar_at: new Date().toISOString() }).eq('id', conv.id);
  }
  if (!isNew && m.channelLabel && conv.channel_label !== m.channelLabel) {
    await admin.from('conversations').update({ channel_label: m.channelLabel, messenger: m.messengerKey ?? conv.messenger }).eq('id', conv.id);
  }
  if (m.externalId) {
    const { data: ex } = await admin.from('messages').select('id').eq('conversation_id', conv.id).eq('external_id', m.externalId).maybeSingle();
    if (ex) return { conversation: conv, duplicate: true };
  }
  const { error: msgErr } = await admin.from('messages').insert({
    conversation_id: conv.id,
    direction: 'in',
    author_name: m.userName ?? null,
    body: m.text,
    attachments: m.attachments ?? [],
    external_id: m.externalId ?? null,
    ...(m.at ? { created_at: m.at } : {}),
  });
  // Хабар сақталмаса — Render журналына жазылады және вебхук қате қайтарады (Wazzup қайта жібереді)
  if (msgErr) {
    console.error('[inbound] message insert failed', conv.id, msgErr.message);
    throw new Error('message insert failed: ' + msgErr.message);
  }
  // Чаттағы файлдар сделканың (болмаса контактінің) «Файлы» бөліміне байланады
  const paths = (m.attachments ?? []).map((a: any) => a?.path).filter(Boolean);
  if (paths.length) {
    const target = conv.lead_id ? { entity: 'lead', entity_id: conv.lead_id } : conv.contact_id ? { entity: 'contact', entity_id: conv.contact_id } : null;
    if (target) await admin.from('files').update(target).in('storage_path', paths);
  }
  if (m.silent) return { conversation: conv, created: isNew };
  await triggerConversationAutomations(admin, conv, isNew);
  // Salesbot: жауап күтіп тұрған бот жалғасады / беседа триггерлері. Бот қатесі хабарды қабылдауды бұзбайды.
  try {
    const { botsOnIncoming } = await import('./salesbot');
    await botsOnIncoming(admin, conv, isNew, m.text ?? '');
  } catch (e) {
    const { logServerError } = await import('./errors');
    await logServerError('salesbot', e, { conversation_id: conv.id, tenant_id: admin.tenantId });
  }
  return { conversation: conv, created: isNew };
}

/** Беседа триггерлері: conversation_created, first_incoming */
async function triggerConversationAutomations(admin: Db, conv: any, isNew: boolean) {
  if (!conv.lead_id) return;
  const { data: lead } = await admin.from('leads').select('pipeline_id, stage_id').eq('id', conv.lead_id).single();
  if (!lead) return;
  const triggers = isNew ? ['conversation_created', 'first_incoming'] : [];
  if (!triggers.length) return;
  const { data: autos } = await admin
    .from('automations')
    .select('*')
    .eq('is_active', true)
    .eq('pipeline_id', lead.pipeline_id)
    .in('trigger', triggers);
  for (const a of autos ?? []) {
    if (a.stage_id && a.stage_id !== lead.stage_id) continue;
    await admin.from('automation_jobs').insert({ automation_id: a.id, lead_id: conv.lead_id, run_at: new Date(Date.now() + a.delay_minutes * 60e3).toISOString() });
  }
}
