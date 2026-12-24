import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { requireUser } from '@/lib/supabase/server';
import { sbAdmin } from '@/lib/supabase/admin';
import { Landing } from '@/components/Landing';

export const dynamic = 'force-dynamic';

/** Басты бет: кірген — CRM-ге; компания субдоменінде — кіру беті; негізгі доменде — uCRM сату беті (тарифтермен) */
export default async function Home() {
  const { user } = await requireUser();
  if (user) redirect('/dashboard');
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
  const host = ((await headers()).get('host') ?? '').split(':')[0];
  if (root && host.endsWith('.' + root)) redirect('/login');
  const { data } = await sbAdmin().from('plans').select('code, name, price, max_users, max_storage_mb, description').eq('is_active', true).order('sort');
  return <Landing plans={data ?? []} />;
}
