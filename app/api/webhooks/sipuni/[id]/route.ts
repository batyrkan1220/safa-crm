/* eslint-disable @typescript-eslint/no-explicit-any */
import { timingSafeEqual } from 'crypto';
import { json } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { logCall } from '@/lib/server/calls';
import { logServerError } from '@/lib/server/errors';

/**
 * Сипуни «События на АТС»: АТС әр оқиғаны (басталу, жауап, аяқталу) осы адреске жібереді.
 * Адрес: /api/webhooks/sipuni/<tenant>?s=<hook_secret>. CRM-ге тек аяқталған қоңырау жазылады.
 * Өрістер: event (1 — қоңырау, 2 — аяқталды, 3 — жауап берді, 4 — екінші аяқталу), call_id, src_num, src_type (1 сыртқы, 2 ішкі),
 * dst_num, dst_type, status, timestamp, call_start_timestamp, call_answer_timestamp, call_record_link, short_src_num, short_dst_num.
 */
async function handle(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const tid = Number((await ctx.params).id);
  if (!tid) return json({ error: 'bad tenant' }, 404);
  const url = new URL(req.url);
  const db = tdb(tid);
  const { data: st } = await db.from('binotel_settings').select('hook_secret, create_leads').maybeSingle();
  const got = url.searchParams.get('s') ?? '';
  const want = st?.hook_secret ?? '';
  if (!want || want.length !== got.length || !timingSafeEqual(Buffer.from(want), Buffer.from(got))) return json({ error: 'forbidden' }, 403);

  const b: any = Object.fromEntries(url.searchParams);
  if (req.method === 'POST') {
    const text = await req.text();
    try { Object.assign(b, JSON.parse(text)); } catch { for (const [k, v] of new URLSearchParams(text)) b[k] = v; }
  }
  try {
    const ev = String(b.event ?? '');
    if (ev !== '2' && ev !== 'hangup' && ev !== 'call_end') return json({ ok: true });
    const srcExternal = String(b.src_type ?? '') === '1';
    const dstExternal = String(b.dst_type ?? '') === '1';
    if (!srcExternal && !dstExternal) return json({ ok: true }); // ішкі қоңырау
    const dir = srcExternal ? 'in' : 'out';
    const phone = String(dir === 'in' ? b.src_num : b.dst_num ?? '').replace(/\D/g, '');
    if (!phone) return json({ ok: true });
    const internal = String((dir === 'in' ? b.short_dst_num ?? b.dst_num : b.short_src_num ?? b.src_num) ?? '').replace(/\D/g, '');
    const ans = Number(b.call_answer_timestamp) || 0;
    const end = Number(b.timestamp) || Math.floor(Date.now() / 1000);
    const duration = ans ? Math.max(0, end - ans) : 0;
    const status = String(b.status ?? '').toUpperCase();
    let user_id: string | null = null;
    if (internal) user_id = (await db.from('binotel_employees').select('user_id').eq('provider', 'sipuni').eq('internal_number', internal).not('user_id', 'is', null).limit(1).maybeSingle()).data?.user_id ?? null;
    const r = await logCall(tid, {
      direction: dir,
      phone,
      duration,
      status: status === 'ANSWER' || duration > 0 ? 'answered' : status === 'BUSY' ? 'busy' : status === 'CONGESTION' || status === 'CHANUNAVAIL' ? 'failed' : 'missed',
      recording_url: b.call_record_link || null,
      user_id,
      external_id: b.call_id ? `sipuni-${b.call_id}` : undefined,
      create_lead: st?.create_leads !== false,
    });
    if ('error' in r) throw new Error(String(r.error));
    return json({ ok: true });
  } catch (e) {
    await logServerError('sipuni-webhook', e, { tenant_id: tid, event: b?.event });
    return json({ ok: false }, 500);
  }
}

export const GET = handle;
export const POST = handle;
