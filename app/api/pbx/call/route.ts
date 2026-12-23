import { timingSafeEqual } from 'crypto';
import { json } from '@/lib/server/auth';
import { logCall } from '@/lib/server/calls';
import { logServerError } from '@/lib/server/errors';

/**
 * Өз Asterisk серверіміз (сол машинада) қоңырау біткенде шақырады.
 * Тексеру: x-pbx-token = PBX_TOKEN (тек серверде, /etc/safa-crm.env).
 * Body: { tenant_id, direction, phone, duration, status, recording_url, user_id, external_id }
 */
export async function POST(req: Request) {
  const want = process.env.PBX_TOKEN ?? '';
  const got = req.headers.get('x-pbx-token') ?? '';
  if (!want || want.length !== got.length || !timingSafeEqual(Buffer.from(want), Buffer.from(got))) return json({ error: 'forbidden' }, 403);
  const b = await req.json().catch(() => null);
  const tid = Number(b?.tenant_id);
  if (!tid) return json({ error: 'tenant_id обязателен' }, 400);
  try {
    const r = await logCall(tid, b);
    if ('error' in r) return json({ error: r.error }, r.status);
    return json(r);
  } catch (e) {
    await logServerError('pbx', e, { tenant_id: tid, external_id: b?.external_id });
    return json({ error: 'internal' }, 500);
  }
}
