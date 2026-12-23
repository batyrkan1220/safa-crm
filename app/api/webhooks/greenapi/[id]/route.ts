/* eslint-disable @typescript-eslint/no-explicit-any */
import { timingSafeEqual } from 'crypto';
import { sbAdmin } from '@/lib/supabase/admin';
import { tdb, tkey } from '@/lib/server/tenant';
import { handleInbound } from '@/lib/server/inbound';
import { storeRemoteFile } from '@/lib/server/channels';
import { gaContent, gaPhone } from '@/lib/server/greenapi';
import { logServerError } from '@/lib/server/errors';

const STATUS: Record<string, string> = { sent: 'sent', delivered: 'delivered', read: 'read', failed: 'error', noAccount: 'error', notInGroup: 'error', yellowCard: 'error' };
const STATUS_TEXT: Record<string, string> = {
  noAccount: 'У номера нет WhatsApp',
  notInGroup: 'Номер не в группе',
  yellowCard: 'Отправка ограничена WhatsApp (жёлтая карточка) — снизьте частоту рассылки',
  failed: 'WhatsApp не доставил сообщение',
};

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** GREEN-API вебхуктары: кіріс хабарлар, телефоннан жіберілгендер, статустар, инстанс күйі */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new Response('ok');
  const { data: ch } = await sbAdmin().from('channels').select('*').eq('id', Number(id)).eq('kind', 'green_api').maybeSingle();
  if (!ch) return new Response('ok');
  // Тексеру: Authorization: Bearer <secret> (webhookUrlToken) немесе ?s=<secret>
  const secret = String(ch.config?.secret ?? '');
  const auth = (req.headers.get('authorization') ?? '').replace(/^(Bearer|Basic)\s+/i, '').trim();
  const q = new URL(req.url).searchParams.get('s') ?? '';
  if (!secret || !(same(auth, secret) || same(q, secret))) return new Response('forbidden', { status: 403 });

  const b = await req.json().catch(() => null);
  if (!b?.typeWebhook) return new Response('ok');
  // Басқа инстанстың хабары бұл арнаға келмесін
  if (b.instanceData?.idInstance && String(b.instanceData.idInstance) !== String(ch.config?.id_instance)) return new Response('ok');
  const admin = tdb(ch.tenant_id);

  try {
    switch (b.typeWebhook) {
      case 'stateInstanceChanged': {
        await admin.from('channels').update({ config: { ...ch.config, state: b.stateInstance, state_at: new Date().toISOString() } }).eq('id', ch.id);
        if (b.stateInstance && b.stateInstance !== 'authorized') await logServerError('greenapi', `Green API «${ch.name}»: состояние ${b.stateInstance}`, { tenant_id: ch.tenant_id, channel_id: ch.id });
        return new Response('ok');
      }
      case 'outgoingMessageStatus': {
        if (!b.idMessage) return new Response('ok');
        const st = STATUS[b.status] ?? null;
        if (!st) return new Response('ok');
        const err = st === 'error' ? (b.description || STATUS_TEXT[b.status] || b.status) : null;
        // Статус артқа кетпесін (read → delivered емес)
        const order = ['sent', 'delivered', 'read'];
        const { data: m } = await admin.from('messages').select('id, status').eq('external_id', b.idMessage).maybeSingle();
        if (!m) return new Response('ok');
        if (st !== 'error' && order.indexOf(m.status) >= order.indexOf(st)) return new Response('ok');
        await admin.from('messages').update({ status: st, ...(err ? { error: String(err).slice(0, 300) } : {}) }).eq('id', m.id);
        if (err) await logServerError('greenapi', `Сообщение не доставлено: ${err}`, { tenant_id: ch.tenant_id, channel_id: ch.id, chat: b.chatId });
        return new Response('ok');
      }
      case 'outgoingAPIMessageReceived':
        // CRM-нің өзі жіберген хабар — бізде бар
        return new Response('ok');
      case 'outgoingMessageReceived': {
        // Менеджер телефоннан жазды — тарихқа қосамыз (беседа бар болса)
        const chatId = b.senderData?.chatId as string | undefined;
        if (!chatId || !/@c\.us$/.test(chatId) || !b.idMessage) return new Response('ok');
        const { data: ex } = await admin.from('messages').select('id').eq('external_id', b.idMessage).maybeSingle();
        if (ex) return new Response('ok');
        const { data: conv } = await admin.from('conversations').select('id').eq('channel_id', ch.id).eq('external_chat_id', chatId).maybeSingle();
        if (!conv) return new Response('ok');
        const c = gaContent(b.messageData);
        const attachments: any[] = [];
        if (c.file) attachments.push(await storeRemoteFile(admin, c.file.url, c.file.name));
        if (!c.text && !attachments.length) return new Response('ok');
        await admin.from('messages').insert({ conversation_id: conv.id, direction: 'out', author_name: 'С телефона', body: c.text, attachments, status: 'sent', external_id: b.idMessage });
        return new Response('ok');
      }
      case 'incomingCall':
      case 'incomingMessageReceived': {
        const chatId = (b.senderData?.chatId ?? b.from) as string | undefined;
        // Тек жеке чаттар (топтар, статустар, каналдар — жоқ)
        if (!chatId || !/@c\.us$/.test(chatId)) return new Response('ok');
        const isCall = b.typeWebhook === 'incomingCall';
        if (isCall && b.status && b.status !== 'offer') return new Response('ok');
        const md = b.messageData;
        if (!isCall && (md?.typeMessage === 'reactionMessage' || md?.typeMessage === 'deletedMessage' || md?.typeMessage === 'editedMessage')) return new Response('ok');
        const extId = String(b.idMessage ?? `call-${chatId}-${b.timestamp}`);
        // Қайталанған вебхук (GREEN-API 24 сағат бойы қайта жібереді)
        const { data: dup } = await admin.from('messages').select('id').eq('external_id', extId).maybeSingle();
        if (dup) return new Response('ok');
        const c = isCall ? { text: '📞 Входящий звонок WhatsApp' } : gaContent(md);
        const attachments: any[] = [];
        const file = (c as any).file as { url: string; name: string } | undefined;
        if (file) attachments.push(await storeRemoteFile(admin, file.url, file.name));
        if (!c.text && !attachments.length) return new Response('ok');
        const phone = gaPhone(chatId) ?? undefined;
        await admin.from('system_state').upsert({ key: tkey(ch.tenant_id, 'greenapi_last_in'), value: { at: new Date().toISOString(), channel_id: ch.id } });
        await handleInbound({
          channel: ch,
          chatId,
          userName: b.senderData?.senderContactName || b.senderData?.senderName || b.senderData?.chatName || phone,
          phone,
          text: c.text,
          attachments,
          externalId: extId,
          messengerKey: 'whatsapp',
          messengerId: phone ?? chatId,
          channelLabel: ch.config?.phone ? `+${ch.config.phone}` : ch.name,
          avatarUrl: null,
          pipelineId: ch.pipeline_id ?? null,
          responsiblePool: ch.config?.responsible_ids ?? [],
          rrKey: `rr_ga_${ch.id}`,
        });
        return new Response('ok');
      }
      default:
        return new Response('ok');
    }
  } catch (e) {
    // 500 — GREEN-API минут сайын қайта жібереді; қайталанған хабар external_id бойынша өткізіледі
    await logServerError('greenapi', e, { tenant_id: ch.tenant_id, channel_id: ch.id, type: b.typeWebhook, id: b.idMessage });
    return new Response('retry', { status: 500 });
  }
}
