import { json } from '@/lib/server/auth';
import { sbAdmin } from '@/lib/supabase/admin';

/** Кіру беті үшін: субдомен бойынша компания атауы (тек атауы, басқа ештеңе) */
export async function GET(req: Request) {
  const slug = String(new URL(req.url).searchParams.get('slug') ?? '').trim().toLowerCase();
  if (!slug) return json({ name: null });
  const { data } = await sbAdmin().from('tenants').select('name').eq('slug', slug).maybeSingle();
  return json({ name: data?.name ?? null });
}
