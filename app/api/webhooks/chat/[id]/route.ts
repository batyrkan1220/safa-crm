/* eslint-disable @typescript-eslint/no-explicit-any */
import { sbAdmin } from '@/lib/supabase/admin';
import { tdb } from '@/lib/server/tenant';
import { handleInbound } from '@/lib/server/inbound';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
const out = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json', ...cors } });

async function channel(id: string, key: string | null) {
  const { data } = await sbAdmin().from('channels').select('*').eq('id', Number(id)).in('kind', ['web_chat', 'custom']).maybeSingle();
  return data && data.is_active && data.config?.public_key === key ? data : null;
}

export async function OPTIONS() {
  return new Response(null, { headers: cors });
}

/** Сайттағы чат / өз арнамыз: кіріс хабар */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  const ch = await channel(id, b.key);
  if (!ch) return out({ error: 'forbidden' }, 403);
  if (!b.chat_id || !b.text) return out({ error: 'chat_id и text обязательны' }, 400);
  const r = await handleInbound({ channel: ch, chatId: String(b.chat_id), userName: b.name, phone: b.phone, email: b.email, text: String(b.text), externalId: b.message_id, messengerKey: 'web', messengerId: String(b.chat_id) });
  return out({ ok: true, conversation: r.conversation?.number });
}

/** Клиент жағы менеджер жауаптарын алады */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const ch = await channel(id, url.searchParams.get('key'));
  if (!ch) return out({ error: 'forbidden' }, 403);
  const admin = tdb(ch.tenant_id);
  const { data: conv } = await admin.from('conversations').select('id').eq('channel_id', ch.id).eq('external_chat_id', url.searchParams.get('chat_id') ?? '').maybeSingle();
  if (!conv) return out({ messages: [] });
  const after = url.searchParams.get('after') ?? '1970-01-01';
  const { data } = await admin.from('messages').select('id, direction, body, author_name, attachments, created_at').eq('conversation_id', conv.id).gt('created_at', after).order('created_at');
  return out({ messages: data ?? [] });
}
