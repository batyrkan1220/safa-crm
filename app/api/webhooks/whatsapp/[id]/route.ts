/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHmac } from 'crypto';
import { sbAdmin } from '@/lib/supabase/admin';
import { tdb } from '@/lib/server/tenant';
import { handleInbound } from '@/lib/server/inbound';
import { storeRemoteFile } from '@/lib/server/channels';

const GRAPH = 'https://graph.facebook.com/v21.0';

async function channel(id: string) {
  const { data } = await sbAdmin().from('channels').select('*').eq('id', Number(id)).eq('kind', 'whatsapp_cloud').maybeSingle();
  return data;
}

/** Meta webhook верификациясы */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ch = await channel(id);
  const url = new URL(req.url);
  if (ch && url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === ch.config?.verify_token) {
    return new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 });
  }
  return new Response('Forbidden', { status: 403 });
}

/** WhatsApp Cloud API кіріс хабарлары және статустар */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ch = await channel(id);
  if (!ch || !ch.is_active) return new Response('ok');
  const raw = await req.text();
  if (ch.config?.app_secret) {
    const sig = req.headers.get('x-hub-signature-256') ?? '';
    const exp = 'sha256=' + createHmac('sha256', ch.config.app_secret).update(raw).digest('hex');
    if (sig !== exp) return new Response('bad signature', { status: 401 });
  }
  const body = JSON.parse(raw || '{}');
  const admin = tdb(ch.tenant_id);
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {};
      const names = Object.fromEntries((v.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]));
      for (const m of v.messages ?? []) {
        let text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
        const attachments: any[] = [];
        const media = m.image ?? m.video ?? m.audio ?? m.document ?? m.sticker ?? m.voice;
        if (media?.id) {
          const meta = await fetch(`${GRAPH}/${media.id}`, { headers: { authorization: `Bearer ${ch.config.access_token}` } }).then((r) => r.json()).catch(() => null);
          if (meta?.url) {
            const f = await storeRemoteFile(admin, meta.url, media.filename ?? `${m.type}_${media.id}`, { authorization: `Bearer ${ch.config.access_token}` });
            if (f) attachments.push(f);
          }
          if (media.caption) text = media.caption;
        }
        if (m.location) text = `📍 ${m.location.latitude},${m.location.longitude} ${m.location.name ?? ''}`;
        await handleInbound({
          channel: ch,
          chatId: m.from,
          userName: names[m.from] ?? m.from,
          phone: m.from,
          text: text || `[${m.type}]`,
          attachments,
          externalId: m.id,
          messengerKey: 'whatsapp',
          messengerId: m.from,
        });
      }
      for (const s of v.statuses ?? []) {
        await admin
          .from('messages')
          .update({ status: s.status === 'failed' ? 'error' : s.status, error: s.errors?.[0]?.title ?? null })
          .eq('external_id', s.id);
      }
    }
  }
  return new Response('ok');
}
