import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { Bitrix } from '@/lib/server/bitrix';
import { runImport } from '@/lib/server/bitrixImport';
import { logServerError } from '@/lib/server/errors';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * Битрикс24 импорты (тек әкімші):
 *  start  {webhook}  — тексеріп, жаңа импорт бастайды (вебхук тек серверде сақталады)
 *  run    {id}       — ~40 сек жұмыс істеп, күйін қайтарады (бет ашық тұрғанда қайта-қайта шақырылады)
 *  pause / resume {id}
 */
export async function POST(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const b = await req.json().catch(() => ({}));
  const admin = tdb(me.tenant_id);
  try {
    if (b.action === 'start') {
      const url = String(b.webhook ?? '').trim();
      if (!Bitrix.valid(url)) return json({ error: 'Неверная ссылка. Формат: https://ваш-портал.bitrix24.kz/rest/1/xxxxxxxx/' }, 400);
      const { data: active } = await admin.from('import_jobs').select('id').in('status', ['running', 'paused']).limit(1);
      if (active?.length) return json({ error: 'Импорт уже идёт. Поставьте его на паузу или дождитесь окончания.' }, 400);
      const bx = new Bitrix(url);
      try {
        await bx.call('scope');
      } catch (e) {
        return json({ error: `Битрикс24 не отвечает по этой ссылке: ${(e as Error).message}` }, 400);
      }
      const { data: job, error } = await admin
        .from('import_jobs')
        .insert({ source: 'bitrix24', portal: new URL(url).host, status: 'running', step: 'init', created_by: me.id, log: [{ at: new Date().toISOString(), msg: 'Импорт запущен' }] })
        .select('id')
        .single();
      if (error || !job) return json({ error: error?.message ?? 'Не создан' }, 500);
      await admin.from('import_secrets').insert({ job_id: job.id, webhook: url });
      return json({ ok: true, id: job.id });
    }
    const id = Number(b.id);
    if (!id) return json({ error: 'id' }, 400);
    // Импорт тек өз компаниясынікі
    const { data: own } = await admin.from('import_jobs').select('id').eq('id', id).maybeSingle();
    if (!own) return json({ error: 'Импорт не найден' }, 404);
    if (b.action === 'run') {
      const r = await runImport(id, 40000);
      return json({ ok: true, busy: !r });
    }
    if (b.action === 'pause' || b.action === 'resume') {
      await admin.from('import_jobs').update({ status: b.action === 'pause' ? 'paused' : 'running', locked_until: null }).eq('id', id).in('status', b.action === 'pause' ? ['running'] : ['paused', 'error']);
      return json({ ok: true });
    }
    return json({ error: 'action' }, 400);
  } catch (e) {
    await logServerError('import-bitrix', e);
    return json({ error: (e as Error).message }, 500);
  }
}
