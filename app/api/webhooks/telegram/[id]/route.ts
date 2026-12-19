/* eslint-disable @typescript-eslint/no-explicit-any */
import { sbAdmin } from '@/lib/supabase/admin';
import { tdb } from '@/lib/server/tenant';
import { handleInbound } from '@/lib/server/inbound';
import { storeRemoteFile } from '@/lib/server/channels';

/** Telegram бот webhook */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { data: ch } = await sbAdmin().from('channels').select('*').eq('id', Number(id)).eq('kind', 'telegram_bot').maybeSingle();
  if (!ch || !ch.is_active) return new Response('ok');
  if (ch.config?.secret && req.headers.get('x-telegram-bot-api-secret-token') !== ch.config.secret) return new Response('forbidden', { status: 403 });
  const u = await req.json();
  const m = u.message ?? u.edited_message ?? u.business_message;
  if (!m) return new Response('ok');
  const api = `https://api.telegram.org/bot${ch.config.bot_token}`;
  const attachments: any[] = [];
  const fileId = m.document?.file_id ?? m.photo?.[m.photo.length - 1]?.file_id ?? m.voice?.file_id ?? m.video?.file_id ?? m.audio?.file_id;
  if (fileId) {
    const info = await fetch(`${api}/getFile?file_id=${fileId}`).then((r) => r.json()).catch(() => null);
    if (info?.ok) {
      const f = await storeRemoteFile(tdb(ch.tenant_id), `https://api.telegram.org/file/bot${ch.config.bot_token}/${info.result.file_path}`, m.document?.file_name ?? info.result.file_path.split('/').pop());
      if (f) attachments.push(f);
    }
  }
  const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || m.from?.username || String(m.chat.id);
  await handleInbound({
    channel: ch,
    chatId: String(m.chat.id),
    userName: name,
    phone: m.contact?.phone_number,
    text: m.text ?? m.caption ?? (m.contact ? `📞 ${m.contact.phone_number}` : m.sticker ? m.sticker.emoji ?? '[sticker]' : '[файл]'),
    attachments,
    externalId: String(m.message_id),
    messengerKey: 'telegram',
    messengerId: String(m.from?.id ?? m.chat.id),
  });
  return new Response('ok');
}
