/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomBytes } from 'crypto';
import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { wzChannels, wzSetWebhook } from '@/lib/server/wazzup';

/** Wazzup-ты қосу: кілтті тексеру, арналар тізімін алу, вебхукты тіркеу (тек әкімші) */
export async function POST(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const { channel_id } = await req.json();
  const admin = tdb(me.tenant_id);
  const { data: ch } = await admin.from('channels').select('*').eq('id', channel_id).eq('kind', 'wazzup').single();
  if (!ch?.config?.api_key) return json({ error: 'Укажите ключ API Wazzup' }, 400);
  try {
    // Нөмірлердің баптауларын (жауаптылар, воронка) сақтап қаламыз
    const prev: any[] = ch.config.wz_channels ?? [];
    const list = (await wzChannels(ch.config.api_key)).map((c: any) => {
      const p = prev.find((x) => x.channelId === c.channelId);
      return { ...c, responsible_ids: p?.responsible_ids ?? [], pipeline_id: p?.pipeline_id ?? null, stage_id: p?.stage_id ?? null };
    });
    const secret = ch.config.secret ?? randomBytes(16).toString('hex');
    const base = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;
    const uri = `${base}/api/webhooks/wazzup/${ch.id}?s=${secret}`;
    // Алдымен secret-ті сақтаймыз — Wazzup тест сұранысы бірден келеді
    await admin.from('channels').update({ config: { ...ch.config, secret, wz_channels: list, connected_at: new Date().toISOString() } }).eq('id', ch.id);
    await wzSetWebhook(ch.config.api_key, uri);
    return json({ ok: true, channels: list });
  } catch (e: any) {
    return json({ error: e.message }, 502);
  }
}
