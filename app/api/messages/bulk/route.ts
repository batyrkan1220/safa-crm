import { currentUser, json } from '@/lib/server/auth';
import { sendToConversation } from '@/lib/server/channels';
import { tdb } from '@/lib/server/tenant';
import { visibleIds } from '@/lib/server/access';

/** «Написать в мессенджеры» — массалық жіберу (сделка/контакттың соңғы беседасына) */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return json({ error: 'Не авторизован' }, 401);
  const { entity, ids, text } = await req.json();
  if (!text || !Array.isArray(ids)) return json({ error: 'Нет текста' }, 400);
  const admin = tdb(user.tenant_id);
  const col = entity === 'lead' ? 'lead_id' : 'contact_id';
  // Тек пайдаланушы көре алатын жазбалар
  const allowed = [...(await visibleIds(entity === 'lead' ? 'lead' : 'contact', ids.map(Number)))];
  const { data: convs } = await admin.from('conversations').select('id,' + col + ',last_message_at').in(col, allowed.length ? allowed : [0]).order('last_message_at', { ascending: false });
  const seen = new Set<number>();
  let sent = 0;
  for (const c of (convs ?? []) as unknown as Record<string, number>[]) {
    if (seen.has(c[col])) continue;
    seen.add(c[col]);
    const r = await sendToConversation(c.id, text, { id: user.id, name: user.full_name });
    if (r.ok) sent++;
  }
  return json({ ok: true, sent, skipped: ids.length - seen.size });
}
