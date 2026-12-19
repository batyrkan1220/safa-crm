import { ErrorCatcher } from '@/components/ErrorCatcher';
import { Suspense } from 'react';
import { ProgressHost, RouteProgress } from '@/components/ProgressHost';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { requireUser } from '@/lib/supabase/server';
import { loadRefs } from '@/lib/refs';
import { RefsProvider } from '@/components/RefsProvider';
import { Sidebar } from '@/components/Sidebar';

export const dynamic = 'force-dynamic';

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  if (!user) redirect('/login');
  const refs = await loadRefs(supabase, user.id);
  if (!refs.me.is_active) redirect('/login?blocked=1');

  const [{ data: menuRow }, imbox, { data: sec }] = await Promise.all([
    supabase.from('left_menu_settings').select('items').eq('role', refs.me.role).maybeSingle(),
    supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('needs_reply', true),
    supabase.from('account_settings').select('ip_whitelist_enabled, ip_whitelist').eq('id', 1).maybeSingle(),
  ]);
  // Безопасность → белый список IP: тізімде жоқ IP-ден кіру бұғатталады
  if (sec?.ip_whitelist_enabled && (sec.ip_whitelist ?? []).length) {
    const h = await headers();
    const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || '';
    if (!(sec.ip_whitelist as string[]).includes(ip)) {
      return (
        <div className="flex min-h-screen items-center justify-center p-6 text-center">
          <div>
            <div className="mb-2 text-xl">Доступ запрещен</div>
            <div className="text-amo-muted">Вход в аккаунт разрешен только с IP-адресов из белого списка. Ваш IP: {ip || 'не определен'}.</div>
          </div>
        </div>
      );
    }
  }

  // «Задачи» бөлімі алынып тасталды
  const menu: string[] = (menuRow?.items ?? ['dashboard', 'leads', 'imbox', 'lists', 'stats', 'settings']).filter((k: string) => k !== 'tasks');
  if (refs.me.role === 'admin' && !menu.includes('settings')) menu.push('settings');

  return (
    <RefsProvider value={refs}>
      <Sidebar menu={menu} counters={{ imbox: imbox.count ?? 0 }} />
      <Suspense fallback={null}><RouteProgress /></Suspense>
      <ProgressHost />
      <ErrorCatcher />
      <main className="ml-[65px] min-h-screen min-w-0 overflow-x-clip">{children}</main>
    </RefsProvider>
  );
}
