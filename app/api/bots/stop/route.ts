import { currentUser, json } from '@/lib/server/auth';
import { visibleIds } from '@/lib/server/access';
import { stopRuns } from '@/lib/server/salesbot';

/** Сделкадағы ботты тоқтату */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return json({ error: 'Не авторизован' }, 401);
  const { lead_id, run_id } = await req.json();
  if (!lead_id) return json({ error: 'Не указана сделка' }, 400);
  if (!(await visibleIds('lead', [Number(lead_id)])).has(Number(lead_id))) return json({ error: 'Нет доступа к этой сделке' }, 403);
  await stopRuns(Number(lead_id), `Остановлен: ${user.full_name ?? 'менеджер'}`, run_id ? Number(run_id) : undefined);
  return json({ ok: true });
}
