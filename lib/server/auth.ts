import { createHash, randomBytes } from 'crypto';
import { NextResponse } from 'next/server';
import { sbServer } from '../supabase/server';
import { sbAdmin } from '../supabase/admin';

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

export async function currentUser() {
  const supabase = await sbServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', data.user.id).single();
  if (!profile?.is_active) return null;
  if (!profile.tenant_id) return null;
  return profile as { id: string; role: string; full_name: string; tenant_id: number };
}

export async function requireAdmin() {
  const u = await currentUser();
  return u?.role === 'admin' ? u : null;
}

export const hashKey = (k: string) => createHash('sha256').update(k).digest('hex');
export const newApiKey = () => 'sk_' + randomBytes(24).toString('hex');

/** x-api-key немесе ?api_key тексеру. Қайтарады: кілт иесі компанияның id-і (немесе null) */
export async function checkApiKey(req: Request): Promise<number | null> {
  const url = new URL(req.url);
  const key = req.headers.get('x-api-key') ?? url.searchParams.get('api_key');
  if (!key) return null;
  const admin = sbAdmin();
  const { data } = await admin.from('api_keys').select('id, tenant_id').eq('key_hash', hashKey(key)).maybeSingle();
  if (!data) return null;
  await admin.from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', data.id);
  return data.tenant_id as number;
}

/** Cron шақыруын тексеру: Render env CRON_SECRET немесе Supabase-тегі system_state.cron_secret */
export async function cronAllowed(req: Request) {
  const url = new URL(req.url);
  const given = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? url.searchParams.get('secret');
  if (!given) return false;
  if (process.env.CRON_SECRET && given === process.env.CRON_SECRET) return true;
  const { data } = await sbAdmin().from('system_state').select('value').eq('key', 'cron_secret').maybeSingle();
  const s = (data?.value as { s?: string } | null)?.s;
  return !!s && s === given;
}
