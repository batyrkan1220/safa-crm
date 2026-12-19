/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from 'crypto';
import { currentUser, json } from '@/lib/server/auth';
import { sbAdmin } from '@/lib/supabase/admin';

/** Браузердегі қателер осында жіберіледі (тек кірген пайдаланушылардан) */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return json({ ok: false }, 401);
  let b: any = {};
  try {
    b = await req.json();
  } catch {
    return json({ ok: false }, 400);
  }
  const message = String(b.message ?? '').slice(0, 2000);
  if (!message) return json({ ok: false }, 400);
  const area = String(b.area ?? 'browser').slice(0, 60);
  const path = String(b.url ?? '').replace(/\/\d+/g, '/#').slice(0, 200);
  const fp = createHash('sha1').update(`client|${area}|${path}|${message.replace(/\d+/g, '#').slice(0, 300)}`).digest('hex');
  await sbAdmin().rpc('log_error', {
    p_fp: fp, p_source: 'client', p_area: area, p_message: message, p_stack: b.stack ? String(b.stack) : null,
    p_url: String(b.url ?? '').slice(0, 500), p_user: user.id, p_context: { ua: req.headers.get('user-agent')?.slice(0, 200) ?? null, ...(typeof b.context === 'object' ? b.context : {}) },
  });
  return json({ ok: true });
}
