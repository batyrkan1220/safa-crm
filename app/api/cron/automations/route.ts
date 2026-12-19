import { cronAllowed, json } from '@/lib/server/auth';
import { applyFileRules, dispatchWebhooks, runPendingJobs, scanTimeTriggers } from '@/lib/server/automation';
import { logServerError } from '@/lib/server/errors';
import { sbAdmin } from '@/lib/supabase/admin';

/** Render Cron Job әр 1–5 минут сайын шақырады: Authorization: Bearer CRON_SECRET */
async function run(req: Request) {
  if (!(await cronAllowed(req))) return json({ error: 'forbidden' }, 403);
  try {
    const queued = await scanTimeTriggers();
    const done = await runPendingJobs(200);
    const hooks = await dispatchWebhooks();
    const minute = new Date().getMinutes();
    if (minute < 5) await applyFileRules();
    // Мониторинг: cron соңғы рет қашан жұмыс істегені
    await sbAdmin().from('system_state').upsert({ key: 'cron_last_run', value: { at: new Date().toISOString(), queued, done } });
    return json({ ok: true, queued, done, hooks });
  } catch (e) {
    await logServerError('cron', e);
    return json({ ok: false }, 500);
  }
}

export const GET = run;
export const POST = run;
export const dynamic = 'force-dynamic';
