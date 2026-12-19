/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from 'crypto';
import { sbAdmin } from '../supabase/admin';

/** Қатені журналға жазу (Настройки → Ошибки и мониторинг). Өзі ешқашан қате лақтырмайды. */
export async function logServerError(area: string, err: unknown, context: Record<string, unknown> = {}, userId: string | null = null, url: string | null = null) {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err));
    const msg = e.message || 'Unknown error';
    // Сандар мен id-ларды алып тастап, бірдей қатені біріктіреміз
    const fp = createHash('sha1').update(`server|${area}|${msg.replace(/\d+/g, '#').slice(0, 300)}`).digest('hex');
    await sbAdmin().rpc('log_error', {
      p_fp: fp, p_source: 'server', p_area: area, p_message: msg, p_stack: e.stack ?? null, p_url: url, p_user: userId, p_context: context,
    });
  } catch (x) {
    console.error('[logServerError] failed', x);
  }
  console.error(`[${area}]`, err);
}
