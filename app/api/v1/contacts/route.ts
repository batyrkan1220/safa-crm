import { checkApiKey, json } from '@/lib/server/auth';
import { sbAdmin } from '@/lib/supabase/admin';
import { normalizePhone } from '@/lib/format';

/** GET /api/v1/contacts?phone=… | ?email=… | ?id=… */
export async function GET(req: Request) {
  if (!(await checkApiKey(req))) return json({ error: 'Неверный API ключ' }, 401);
  const url = new URL(req.url);
  let q = sbAdmin().from('contacts').select('*, lead_contacts(lead_id)').is('deleted_at', null);
  if (url.searchParams.get('phone')) q = q.contains('phones', [normalizePhone(url.searchParams.get('phone')!)]);
  if (url.searchParams.get('email')) q = q.contains('emails', [url.searchParams.get('email')!]);
  if (url.searchParams.get('id')) q = q.eq('id', Number(url.searchParams.get('id')));
  const { data, error } = await q.limit(100);
  if (error) return json({ error: error.message }, 400);
  return json({ data });
}
