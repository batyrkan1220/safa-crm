/* eslint-disable @typescript-eslint/no-explicit-any */
import { currentUser, json } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { binotelCall, binotelCreds, binotelNumber } from '@/lib/server/binotel';
import { logServerError } from '@/lib/server/errors';
import { sipuniCall } from '@/lib/server/sipuni';

/**
 * CRM-нен Binotel арқылы қоңырау: алдымен менеджердің Binotel телефоны шырылдайды, ол көтергенде клиентке қосылады.
 * Body: { phone }
 */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return json({ error: 'Требуется вход' }, 401);
  const { phone } = await req.json().catch(() => ({}));
  const ext = binotelNumber(String(phone ?? ''));
  if (ext.length < 5) return json({ error: 'Неверный номер' }, 400);
  const creds = await binotelCreds(me.tenant_id);
  if (!creds) return json({ error: 'Телефония не настроена — обратитесь к администратору' }, 400);
  const db = tdb(me.tenant_id);
  const { data: ps } = await db.from('pbx_settings').select('provider').maybeSingle();
  const provider = ps?.provider === 'sipuni' ? 'sipuni' : 'binotel';
  const { data: line } = await db.from('binotel_employees').select('internal_number').eq('user_id', me.id).eq('provider', provider).not('internal_number', 'is', null).limit(1).maybeSingle();
  if (!line?.internal_number) return json({ error: 'Вам не назначен внутренний номер телефонии (Настройки → Телефония)' }, 400);
  try {
    if (provider === 'sipuni') {
      const r = await sipuniCall(creds, line.internal_number, ext);
      return json({ ok: true, internal: line.internal_number, id: r?.id ?? null });
    }
    const r = await binotelCall(creds, 'calls/internal-number-to-external-number', {
      internalNumber: line.internal_number,
      externalNumber: ext,
    });
    return json({ ok: true, internal: line.internal_number, generalCallID: r.generalCallID ?? null });
  } catch (e: any) {
    if (!e.code) await logServerError('binotel-call', e, { tenant_id: me.tenant_id });
    return json({ error: e.message }, 502);
  }
}
