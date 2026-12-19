import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { runPendingJobs } from '@/lib/server/automation';

/** «Применить триггер ко всем сделкам в текущей стадии воронки»: этаптағы барлық сделкада ботты іске қосу */
export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return json({ error: 'Только для администратора' }, 403);
  const { bot_id, stage_id, trigger_id } = await req.json();
  if (!bot_id || !stage_id) return json({ error: 'Не указан бот или этап' }, 400);
  const db = tdb(admin.tenant_id);
  // Бот пен этап өз компаниясынан
  const { data: okBot } = await db.from('salesbots').select('id').eq('id', Number(bot_id)).maybeSingle();
  const { data: okStage } = await db.from('stages').select('id').eq('id', Number(stage_id)).maybeSingle();
  if (!okBot || !okStage) return json({ error: 'Бот или этап не найден' }, 404);
  const { data: leads } = await db.from('leads').select('id').eq('stage_id', Number(stage_id)).is('deleted_at', null).limit(5000);
  const ids = (leads ?? []).map((l: { id: number }) => l.id);
  for (let i = 0; i < ids.length; i += 500) {
    const { error } = await db.from('automation_jobs').insert(ids.slice(i, i + 500).map((lead_id) => ({ salesbot_id: Number(bot_id), lead_id, step_index: -1, bot_trigger: trigger_id ?? null })));
    if (error) return json({ error: error.message }, 500);
  }
  await runPendingJobs(50, admin.tenant_id);
  return json({ ok: true, count: ids.length });
}
