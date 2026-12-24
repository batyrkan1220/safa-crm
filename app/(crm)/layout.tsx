import { Softphone } from '@/components/phone/Softphone';
import { ErrorCatcher } from '@/components/ErrorCatcher';
import { Suspense } from 'react';
import { ProgressHost, RouteProgress } from '@/components/ProgressHost';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { requireUser } from '@/lib/supabase/server';
import { loadBoot } from '@/lib/refs';
import { RefsProvider } from '@/components/RefsProvider';
import { Sidebar } from '@/components/Sidebar';

export const dynamic = 'force-dynamic';

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  if (!user) redirect('/login');
  // Барлық анықтамалық + мәзір + санауыш — бір сұраныспен
  const { refs, menu: menuItems, imboxCount, sec } = await loadBoot(supabase, user.id);
  if (!refs.me.is_active || !refs.tenant.id) redirect('/login?blocked=1');

  // Домен қосылғанда: әр компания тек өз субдоменінде (safa.domain.com)
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
  if (root) {
    const h = await headers();
    const host = (h.get('host') ?? '').split(':')[0];
    if (host !== `${refs.tenant.slug}.${root}` && (host === root || host.endsWith('.' + root))) {
      const proto = h.get('x-forwarded-proto') ?? 'https';
      redirect(`${proto}://${refs.tenant.slug}.${root}${h.get('x-invoke-path') ?? '/dashboard'}`);
    }
  }

  // Тегін мерзім біткен немесе бұғатталған компания
  const trialLeft = refs.tenant.plan === 'trial' && refs.tenant.trial_ends_at ? Math.ceil((new Date(refs.tenant.trial_ends_at).getTime() - Date.now()) / 864e5) : null;
  // Ақылы тариф: төленген мерзім өткен соң 3 күн жеңілдік, содан кейін кіру жабылады (деректер сақталады)
  const paidOver = !['trial', 'unlimited'].includes(refs.tenant.plan) && refs.tenant.paid_until ? Date.now() - new Date(refs.tenant.paid_until).getTime() > 3 * 864e5 : false;
  if (refs.tenant.status === 'blocked' || (trialLeft !== null && trialLeft <= 0) || paidOver) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div className="max-w-md">
          <div className="mb-3 text-4xl">⏳</div>
          <div className="mb-2 text-xl font-semibold">{refs.tenant.status === 'blocked' ? 'Аккаунт приостановлен' : paidOver ? 'Оплаченный период закончился' : 'Пробный период закончился'}</div>
          <div className="text-amo-muted">
            Все данные компании «{refs.tenant.name}» сохранены. Чтобы продолжить работу, свяжитесь с нами для подключения тарифа.
          </div>
          <a href="/login" className="mt-5 inline-block text-sm text-amo-blue hover:underline">Выйти</a>
        </div>
      </div>
    );
  }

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
  const menu: string[] = (menuItems ?? ['dashboard', 'leads', 'imbox', 'lists', 'stats', 'settings']).filter((k: string) => k !== 'tasks');
  if (refs.me.role === 'admin' && !menu.includes('settings')) menu.push('settings');

  return (
    <RefsProvider value={refs}>
      <Sidebar menu={menu} counters={{ imbox: imboxCount }} />
      <Suspense fallback={null}><RouteProgress /></Suspense>
      <ProgressHost />
      <ErrorCatcher />
      <Softphone />
      <main className="ml-[65px] min-h-screen min-w-0 overflow-x-clip">
        {trialLeft !== null && trialLeft <= 7 && refs.me.role === 'admin' && (
          <div className="bg-amber-500/15 px-4 py-1.5 text-center text-xs text-amber-700">
            Пробный период: осталось {trialLeft} {trialLeft === 1 ? 'день' : trialLeft < 5 ? 'дня' : 'дней'}. Все данные сохранятся после подключения тарифа.
          </div>
        )}
        {children}
      </main>
    </RefsProvider>
  );
}
