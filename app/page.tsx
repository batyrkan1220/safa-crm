import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { requireUser } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Басты бет: кірген — CRM-ге; кірмеген — компания тіркеу (субдоменде — кіру беті) */
export default async function Home() {
  const { user } = await requireUser();
  if (user) redirect('/dashboard');
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
  const host = ((await headers()).get('host') ?? '').split(':')[0];
  if (root && host.endsWith('.' + root)) redirect('/login');
  redirect('/signup');
}
