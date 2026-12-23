/* eslint-disable @typescript-eslint/no-explicit-any */
import { timingSafeEqual } from 'crypto';
import { json } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { logCall } from '@/lib/server/calls';
import { logServerError } from '@/lib/server/errors';
import { binotelCall, binotelCreds } from '@/lib/server/binotel';
import { normalizePhone } from '@/lib/format';

/**
 * Binotel вебхуктары: API CALL SETTINGS (қоңырау басталғанда — клиент кім, кімге бағыттау)
 * және API CALL COMPLETED (қоңырау біткенде — журнал + жазба). Адрес: /api/webhooks/binotel/<tenant>?s=<hook_secret>
 */

/** a[b][c]=1 түріндегі form-дерді объектіге айналдыру (Binotel PHP стилінде жібереді) */
function setDeep(o: any, key: string, v: string) {
  const parts = key.replace(/\]/g, '').split('[');
  let cur = o;
  parts.forEach((p, i) => {
    if (i === parts.length - 1) cur[p] = v;
    else cur = cur[p] ??= {};
  });
}
async function readBody(req: Request) {
  const ct = req.headers.get('content-type') ?? '';
  const text = await req.text();
  if (ct.includes('json') || text.trim().startsWith('{')) {
    try { return JSON.parse(text); } catch { /* төменде form ретінде */ }
  }
  const o: any = {};
  for (const [k, v] of new URLSearchParams(text)) setDeep(o, k, v);
  return o;
}

const STATUS: Record<string, string> = { ANSWER: 'answered', BUSY: 'busy', NOANSWER: 'missed', CANCEL: 'missed', CONGESTION: 'failed', CHANUNAVAIL: 'failed', 'VM-SUCCESS': 'missed', VM: 'missed' };

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const tid = Number((await ctx.params).id);
  if (!tid) return json({ error: 'bad tenant' }, 404);
  const db = tdb(tid);
  const { data: st } = await db.from('binotel_settings').select('hook_secret').maybeSingle();
  const got = new URL(req.url).searchParams.get('s') ?? '';
  const want = st?.hook_secret ?? '';
  if (!want || want.length !== got.length || !timingSafeEqual(Buffer.from(want), Buffer.from(got))) return json({ error: 'forbidden' }, 403);

  const b = await readBody(req);
  try {
    if (b.requestType === 'apiCallSettings') return json(await callSettings(tid, b));
    if (b.requestType === 'apiCallCompleted') {
      await callCompleted(tid, b.callDetails ?? {});
      return json({ status: 'success' });
    }
    return json({ status: 'success' });
  } catch (e) {
    await logServerError('binotel-webhook', e, { tenant_id: tid, type: b?.requestType });
    return json({ status: 'error' }, 500);
  }
}

/** Қоңырау басталды: клиенттің аты, жауапты менеджердің Binotel нөмірі, CRM сілтемесі */
async function callSettings(tid: number, b: any) {
  const db = tdb(tid);
  const phone = normalizePhone(String(b.externalNumber ?? ''));
  if (!phone) return {};
  const { data: c } = await db.from('contacts').select('id, name, responsible_id').contains('phones', [phone]).order('id', { ascending: false }).limit(1).maybeSingle();
  if (!c) return {};
  const { data: lc } = await db.from('lead_contacts').select('lead_id, leads(name, responsible_id, deleted_at)').eq('contact_id', c.id).order('lead_id', { ascending: false }).limit(5);
  const lead: any = (lc ?? []).find((x: any) => x.leads && !x.leads.deleted_at);
  const resp = lead?.leads?.responsible_id ?? c.responsible_id ?? null;
  let respNumber: string | null = null;
  let respEmail: string | null = null;
  if (resp) {
    const { data: e } = await db.from('binotel_employees').select('internal_number, email').eq('user_id', resp).limit(1).maybeSingle();
    respNumber = e?.internal_number ?? null;
    respEmail = e?.email ?? null;
  }
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '');
  const customerData: any = {
    linkToCrmUrl: lead ? `${base}/leads/${lead.lead_id}` : `${base}/contacts/${c.id}`,
    linkToCrmTitle: lead ? `Сделка: ${lead.leads?.name ?? lead.lead_id}` : 'Контакт в CRM',
  };
  if (respNumber) customerData.assignedToEmployeeNumber = respNumber;
  if (respEmail) customerData.assignedToEmployeeEmail = respEmail;
  return { name: c.name ?? phone, description: lead ? `Сделка #${lead.lead_id}` : '', customerData };
}

/** Қоңырау біткенде: CRM журналы (контакт/сделка, менеджер) + жазба */
async function callCompleted(tid: number, d: any) {
  const db = tdb(tid);
  const phone = String(d.externalNumber ?? '').replace(/\D/g, '');
  if (!phone) return;
  const billsec = Number(d.billsec) || 0;
  const internal = String(d.internalNumber ?? d.employeeData?.internalNumber ?? '') || null;
  let user_id: string | null = null;
  if (internal) user_id = (await db.from('binotel_employees').select('user_id').eq('internal_number', internal).not('user_id', 'is', null).limit(1).maybeSingle()).data?.user_id ?? null;
  if (!user_id && d.employeeData?.email) user_id = (await db.from('binotel_employees').select('user_id').eq('email', String(d.employeeData.email).toLowerCase()).limit(1).maybeSingle()).data?.user_id ?? null;

  let recording_url: string | null = null;
  if (billsec > 0 && d.generalCallID) {
    const creds = await binotelCreds(tid);
    if (creds) {
      try {
        const r = await binotelCall(creds, 'stats/call-record', { generalCallID: String(d.generalCallID) });
        recording_url = r.url ?? r.link ?? null;
      } catch { /* жазба әлі дайын емес не жоқ */ }
    }
  }
  const { data: s } = await db.from('binotel_settings').select('create_leads').maybeSingle();
  const r = await logCall(tid, {
    direction: String(d.callType) === '1' ? 'out' : 'in',
    phone,
    duration: billsec,
    status: billsec > 0 ? 'answered' : STATUS[String(d.disposition ?? '').toUpperCase()] ?? 'missed',
    recording_url,
    user_id,
    external_id: d.generalCallID ? `binotel-${d.generalCallID}` : undefined,
    create_lead: s?.create_leads !== false,
  });
  if ('error' in r) throw new Error(String(r.error));
}
