import { checkApiKey, json } from '@/lib/server/auth';
import { logCall } from '@/lib/server/calls';

/**
 * Телефония: кез келген АТС (Сипуни, Asterisk, UIS…) қоңырауды осында жібереді.
 * POST /api/v1/calls { direction, phone, duration, status, recording_url, user_email, external_id, create_lead }
 */
export async function POST(req: Request) {
  const tid = await checkApiKey(req);
  if (!tid) return json({ error: 'Неверный API ключ' }, 401);
  const r = await logCall(tid, await req.json());
  if ('error' in r) return json({ error: r.error }, r.status);
  return json(r);
}
