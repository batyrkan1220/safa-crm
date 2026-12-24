import { sbAdmin } from '@/lib/supabase/admin';

/**
 * Caddy on-demand TLS үшін «ask» тексерісі: SSL сертификат тек біздің
 * домендерге беріледі — негізгі домен, www, db және бар компаниялардың субдомені.
 * Басқа (жалған) атауларға 404 — Let's Encrypt лимиті босқа жұмсалмайды.
 */
export async function GET(req: Request) {
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? '').toLowerCase();
  const domain = String(new URL(req.url).searchParams.get('domain') ?? '').trim().toLowerCase();
  if (!root || !domain) return new Response('no', { status: 404 });
  if (domain === root || domain === `www.${root}` || domain === `db.${root}`) return new Response('ok');
  if (!domain.endsWith('.' + root)) return new Response('no', { status: 404 });
  const slug = domain.slice(0, -root.length - 1);
  if (!/^[a-z0-9-]{2,63}$/.test(slug)) return new Response('no', { status: 404 });
  const { data } = await sbAdmin().from('tenants').select('id').eq('slug', slug).maybeSingle();
  return data ? new Response('ok') : new Response('no', { status: 404 });
}
