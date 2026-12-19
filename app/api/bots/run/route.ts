import { currentUser, json } from '@/lib/server/auth';
import { visibleIds } from '@/lib/server/access';
import { startRun } from '@/lib/server/salesbot';

/** Сделка картасынан ботты қолмен іске қосу */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return json({ error: 'Не авторизован' }, 401);
  const { bot_id, lead_id } = await req.json();
  if (!bot_id || !lead_id) return json({ error: 'Не указан бот или сделка' }, 400);
  if (!(await visibleIds('lead', [Number(lead_id)])).has(Number(lead_id))) return json({ error: 'Нет доступа к этой сделке' }, 403);
  const r = await startRun({ botId: Number(bot_id), leadId: Number(lead_id), trigger: 'manual', userId: user.id, ignoreHours: true });
  return r.ok ? json(r) : json({ error: r.error }, 400);
}
