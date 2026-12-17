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
  return profile as { id: string; role: string; full_name: string };
}

export async function requireAdmin() {
  const u = await currentUser();
  return u?.role === 'admin' ? u : null;
}

export const hashKey = (k: string) => createHash('sha256').update(k).digest('hex');
export const newApiKey = () => 'sk_' + randomBytes(24).toString('hex');

/** x-api-key немесе ?api_key тексеру */
export async function checkApiKey(req: Request) {
  const url = new URL(req.url);
  const key = req.headers.get('x-api-key') ?? url.searchParams.get('api_key');
  if (!key) return false;
  const admin = sbAdmin();
  const { data } = await admin.from('api_keys').select('id').eq('key_hash', hashKey(key)).maybeSingle();
  if (!data) return false;
  await admin.from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', data.id);
  return true;
}

export function cronAllowed(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const url = new URL(req.url);
  return req.headers.get('authorization') === `Bearer ${secret}` || url.searchParams.get('secret') === secret;
}
