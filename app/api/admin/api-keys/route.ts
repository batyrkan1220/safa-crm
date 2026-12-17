import { hashKey, json, newApiKey, requireAdmin } from '@/lib/server/auth';
import { sbAdmin } from '@/lib/supabase/admin';

export async function POST(req: Request) {
  if (!(await requireAdmin())) return json({ error: 'Только для администратора' }, 403);
  const { name } = await req.json();
  const key = newApiKey();
  const { error } = await sbAdmin().from('api_keys').insert({ name, key_hash: hashKey(key), prefix: key.slice(0, 10) });
  if (error) return json({ error: error.message }, 400);
  return json({ ok: true, key });
}
