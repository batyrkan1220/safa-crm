import { currentUser, json } from '@/lib/server/auth';
import { runPendingJobs } from '@/lib/server/automation';
import { processDueRuns } from '@/lib/server/salesbot';

/** Этап ауысқан соң ботты крон күтпей бірден іске қосу (кезекті өңдеу, қайталауға қауіпсіз) */
export async function POST() {
  const user = await currentUser();
  if (!user) return json({ error: 'Не авторизован' }, 401);
  const done = await runPendingJobs(30, user.tenant_id);
  const bots = await processDueRuns(30, user.tenant_id);
  return json({ ok: true, done, bots });
}
