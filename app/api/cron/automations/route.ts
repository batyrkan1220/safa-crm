import { cronAllowed, json } from '@/lib/server/auth';
import { applyFileRules, dispatchWebhooks, runPendingJobs, scanTimeTriggers } from '@/lib/server/automation';

/** Render Cron Job әр 1–5 минут сайын шақырады: Authorization: Bearer CRON_SECRET */
async function run(req: Request) {
  if (!(await cronAllowed(req))) return json({ error: 'forbidden' }, 403);
  const queued = await scanTimeTriggers();
  const done = await runPendingJobs(200);
  const hooks = await dispatchWebhooks();
  const minute = new Date().getMinutes();
  if (minute < 5) await applyFileRules();
  return json({ ok: true, queued, done, hooks });
}

export const GET = run;
export const POST = run;
export const dynamic = 'force-dynamic';
