/* eslint-disable @typescript-eslint/no-explicit-any */
import { type Db, tdb, tenantOf, tenantPath } from './tenant';

const GRAPH = 'https://graph.facebook.com/v21.0';

/** Арна арқылы клиентке хабар жіберу. Нәтиже: external_id немесе қате. */
export async function deliver(channel: any, chatId: string, text: string, attachments: { url: string; name: string; mime?: string }[] = []) {
  const cfg = channel?.config ?? {};
  try {
    if (channel.kind === 'whatsapp_cloud') {
      const send = async (payload: any) => {
        const r = await fetch(`${GRAPH}/${cfg.phone_number_id}/messages`, {
          method: 'POST',
          headers: { authorization: `Bearer ${cfg.access_token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', to: chatId, ...payload }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error?.message ?? 'WhatsApp error');
        return j.messages?.[0]?.id as string;
      };
      let id = '';
      if (text) id = await send({ type: 'text', text: { body: text, preview_url: true } });
      for (const a of attachments) {
        const type = a.mime?.startsWith('image') ? 'image' : a.mime?.startsWith('video') ? 'video' : a.mime?.startsWith('audio') ? 'audio' : 'document';
        id = await send({ type, [type]: { link: a.url, ...(type === 'document' ? { filename: a.name } : {}) } });
      }
      return { ok: true, external_id: id };
    }
    if (channel.kind === 'telegram_bot') {
      const api = `https://api.telegram.org/bot${cfg.bot_token}`;
      let id = '';
      if (text) {
        const r = await fetch(`${api}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text }) });
        const j = await r.json();
        if (!j.ok) throw new Error(j.description);
        id = String(j.result.message_id);
      }
      for (const a of attachments) {
        const r = await fetch(`${api}/sendDocument`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, document: a.url, caption: a.name }) });
        const j = await r.json();
        if (!j.ok) throw new Error(j.description);
        id = String(j.result.message_id);
      }
      return { ok: true, external_id: id };
    }
    if (channel.kind === 'wazzup') {
      if (!cfg.api_key) throw new Error('Wazzup: не указан ключ API');
      const { wzSend } = await import('./wazzup');
      const id = await wzSend(cfg.api_key, chatId, text, attachments);
      return { ok: true, external_id: id };
    }
    if (channel.kind === 'green_api') {
      const { gaSend } = await import('./greenapi');
      const id = await gaSend(cfg, chatId, text, attachments);
      return { ok: true, external_id: id };
    }
    // web_chat / custom: клиент GET арқылы сұрап алады (polling)
    return { ok: true, external_id: null };
  } catch (e: any) {
    return { ok: false, error: e.message as string };
  }
}

/** Беседаға хабар жіберу + Supabase-қа сақтау */
export async function sendToConversation(conversationId: number, text: string, author: { id: string | null; name: string | null }, attachments: any[] = []) {
  const tid = await tenantOf('conversations', conversationId);
  if (!tid) return { ok: false, error: 'Беседа не найдена' };
  const admin = tdb(tid);
  const { data: conv } = await admin.from('conversations').select('*, channel:channels(*)').eq('id', conversationId).single();
  if (!conv) return { ok: false, error: 'Беседа не найдена' };
  const res = await deliver(conv.channel, conv.external_chat_id, text, attachments);
  const { data: msg } = await admin
    .from('messages')
    .insert({
      conversation_id: conversationId,
      direction: 'out',
      author_id: author.id,
      author_name: author.name,
      body: text,
      attachments,
      status: res.ok ? 'sent' : 'error',
      error: res.ok ? null : res.error,
      external_id: res.ok ? res.external_id : null,
    })
    .select()
    .single();
  if (author.id) await admin.from('conversation_participants').upsert({ conversation_id: conversationId, user_id: author.id }, { ignoreDuplicates: true });
  return { ...res, message: msg };
}

/** Сыртқы файлды Supabase Storage-қа көшіру */
export async function storeRemoteFile(admin: Db, url: string, name: string, headers: Record<string, string> = {}, entity: { entity: string; entity_id: number } | null = null) {
  // Көшіру сәтсіз болса да файл жоғалмайды — бастапқы сілтеме сақталады
  const fallback = { name, url, mime: undefined as string | undefined, external: true };
  let r: Response;
  try {
    r = await fetch(url, { headers });
  } catch {
    return fallback;
  }
  if (!r.ok) return fallback;
  const buf = Buffer.from(await r.arrayBuffer());
  const mime = r.headers.get('content-type') ?? 'application/octet-stream';
  const path = await tenantPath(admin.tenantId, `chat/${Date.now()}_${name.replace(/[^\w.\-]/g, '_')}`);
  const { error } = await admin.storage.from('crm-files').upload(path, buf, { contentType: mime });
  if (error) return { ...fallback, mime };
  await admin.from('files').insert({ name, storage_path: path, mime, size: buf.length, source: 'chat', entity: entity?.entity ?? null, entity_id: entity?.entity_id ?? null });
  const { data } = await admin.storage.from('crm-files').createSignedUrl(path, 60 * 60 * 24 * 365);
  return { name, path, mime, url: data?.signedUrl };
}

/** Клиент фотосын Supabase Storage-қа көшіру (беседа бойынша бір файл, жаңарғанда үстінен жазылады) */
export async function storeAvatar(admin: Db, conversationId: number, url: string) {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    const mime = r.headers.get('content-type') ?? 'image/jpeg';
    const path = await tenantPath(admin.tenantId, `avatars/conv_${conversationId}`);
    const { error } = await admin.storage.from('crm-files').upload(path, buf, { contentType: mime, upsert: true });
    if (error) return null;
    const { data } = await admin.storage.from('crm-files').createSignedUrl(path, 60 * 60 * 24 * 365);
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}
