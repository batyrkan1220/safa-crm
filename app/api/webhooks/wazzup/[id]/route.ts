/* eslint-disable @typescript-eslint/no-explicit-any */
import { sbAdmin } from '@/lib/supabase/admin';
import { tdb, tkey } from '@/lib/server/tenant';
import { handleInbound } from '@/lib/server/inbound';
import { storeRemoteFile } from '@/lib/server/channels';
import { wzChatKey } from '@/lib/server/wazzup';
import { logServerError } from '@/lib/server/errors';

const STATUS: Record<string, string> = { sent: 'sent', delivered: 'delivered', read: 'read', error: 'error', edited: 'sent' };
const MESSENGER: Record<string, string> = { whatsapp: 'whatsapp', whatsgroup: 'whatsapp', telegram: 'telegram', telegroup: 'telegram', instagram: 'instagram', vk: 'vk', avito: 'avito', viber: 'viber', max: 'max', maxgroup: 'max' };

/** Wazzup вебхуктары: жаңа хабарлар, шығыс хабар статустары, арна күйі */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { data: ch } = await sbAdmin().from('channels').select('*').eq('id', Number(id)).eq('kind', 'wazzup').maybeSingle();
  if (!ch) return new Response('ok');
  // Осы арнаның компаниясы — барлық әрекет тек соның ішінде
  const admin = tdb(ch.tenant_id);
  const secret = new URL(req.url).searchParams.get('s');
  if (!ch.config?.secret || secret !== ch.config.secret) return new Response('forbidden', { status: 403 });

  const body = await req.json().catch(() => ({}));
  if (body.test) return Response.json({ ok: true }); // тіркеу кезіндегі тексеру
  if (!ch.is_active) return new Response('ok');

  // Шығыс хабарлардың статусы
  for (const st of body.statuses ?? []) {
    if (!st.messageId) continue;
    await admin
      .from('messages')
      .update({ status: STATUS[st.status] ?? st.status, ...(st.status === 'error' ? { error: wzErrorText(st) } : {}) })
      .eq('external_id', st.messageId);
    // Жеткізілмеген хабар — толық мәлімет журналға (себебін анықтау үшін)
    if (st.status === 'error') await logServerError('wazzup', `Сообщение не доставлено: ${wzErrorText(st)}`, { status: st, tenant_id: ch.tenant_id });
  }

  // Арна күйі (QR, телефон қолжетімсіз т.б.) — баптауда көрсету үшін
  if (body.channelsUpdates?.length) {
    const list = (ch.config.wz_channels ?? []).map((c: any) => {
      const u = body.channelsUpdates.find((x: any) => x.channelId === c.channelId);
      return u ? { ...c, state: u.state } : c;
    });
    await admin.from('channels').update({ config: { ...ch.config, wz_channels: list } }).eq('id', ch.id);
  }

  let failed = 0;
  // Мониторинг: Wazzup-тан соңғы хабар қашан келді
  if (body.messages?.length) await admin.from('system_state').upsert({ key: tkey(ch.tenant_id, 'wazzup_last_in'), value: { at: new Date().toISOString() } });

  for (const m of body.messages ?? []) {
    if (m.isDeleted || m.type === 'system') continue;
    const chatKey = wzChatKey(m.channelId, m.chatType, m.chatId);
    const attachments: any[] = [];
    if (m.contentUri) {
      const f = await storeRemoteFile(admin, m.contentUri, m.contentUri.split('/').pop()?.split('?')[0] || `${m.type}`);
      if (f) attachments.push(f);
    }
    const text = m.text ?? (m.type === 'missing_call' ? '📞 Пропущенный звонок' : m.contentUri ? '' : `[${m.type}]`);

    if (m.isEcho) {
      // Wazzup-тың өзі «error» деп белгілеген шығыс хабар
      if (m.status === 'error') await logServerError('wazzup', `Исходящее не доставлено: ${wzErrorText(m)}`, { message: { id: m.messageId, status: m.status, error: m.error, chatType: m.chatType }, tenant_id: ch.tenant_id });
      // Менеджер телефоннан/Wazzup-тан жазды — CRM-де бізден жіберілмесе, тарихқа қосамыз
      const { data: ex } = await admin.from('messages').select('id').eq('external_id', m.messageId).maybeSingle();
      if (ex) continue;
      const { data: conv } = await admin.from('conversations').select('id').eq('channel_id', ch.id).eq('external_chat_id', chatKey).maybeSingle();
      if (!conv) continue;
      await admin.from('messages').insert({
        conversation_id: conv.id, direction: 'out', author_name: m.authorName ?? 'Wazzup', body: text, attachments,
        status: STATUS[m.status] ?? 'sent', external_id: m.messageId, ...(m.status === 'error' ? { error: wzErrorText(m) } : {}),
      });
      continue;
    }

    const phone = ['whatsapp', 'viber'].includes(m.chatType) ? m.chatId : m.contact?.phone;
    const wz = (ch.config.wz_channels ?? []).find((c: any) => c.channelId === m.channelId);
    const label = wz ? `${wz.transport === 'wapi' ? '[WABA] ' : ''}${wz.plainId || wz.name || ''}`.trim() : undefined;
    try {
    await handleInbound({
      channel: ch,
      chatId: chatKey,
      userName: m.contact?.name || m.contact?.username || phone || m.chatId,
      phone: phone ?? undefined,
      text,
      attachments,
      externalId: m.messageId,
      messengerKey: MESSENGER[m.chatType] ?? m.chatType,
      messengerId: m.chatId,
      channelLabel: label,
      avatarUrl: m.contact?.avatarUri || null,
      pipelineId: wz?.pipeline_id ?? null,
      stageId: wz?.stage_id ?? null,
      responsiblePool: wz?.responsible_ids ?? [],
      rrKey: `rr_wz_${m.channelId}`,
    });
    } catch (e) {
      // Бір хабардағы қате қалғандарын тоқтатпайды; соңында 500 — Wazzup қайта жібереді (қайталанғаны external_id бойынша өткізіледі)
      await logServerError('wazzup', e, { message_id: m.messageId, channel_id: m.channelId, tenant_id: ch.tenant_id });
      failed++;
    }
  }
  if (failed) return new Response('retry', { status: 500 });
  return new Response('ok');
}

/** Wazzup қатесінің мәтіні: description / error / code — қайсысы бар болса */
function wzErrorText(x: any): string {
  const e = x?.error;
  if (!e) return 'Wazzup не указал причину';
  if (typeof e === 'string') return e;
  return String(e.description ?? e.message ?? e.error ?? e.code ?? JSON.stringify(e)).slice(0, 300);
}
