'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import clsx from 'clsx';
import { useRefs } from '../RefsProvider';

// amoCRM-дегі ретпен
// «Профиль» — сол жақтағы «Аккаунт» мәзірінде
const ITEMS: [string, string, boolean][] = [
  ['/settings', 'Общие настройки', true],
  ['/settings/billing', 'Мой тариф', true],
  ['/settings/users', 'Пользователи', true],
  ['/settings/communications', 'Чаты и мессенджеры', true],
  ['/settings/telephony', 'Телефония', true],
  ['/settings/leaderboard', 'Лидерборд', true],
  ['/settings/salesbot', 'Salesbot', true],
  ['/settings/security', 'Безопасность', true],
  ['/settings/dictionaries', 'Справочники', true],
  ['/settings/tags', 'Теги', true],
  ['/settings/api', 'API и вебхуки', true],
  ['/settings/import', 'Импорт из Битрикс24', true],
  ['/settings/errors', 'Ошибки и мониторинг', true],
];

/** Баптау беті: сол жақта тұрақты «НАСТРОЙКИ» мәзірі (мазмұнды жаппайды), кішкентай экранда ☰ арқылы ашылады */
export function SettingsShell({ title, actions, children }: { title: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname();
  const { me } = useRefs();
  const [open, setOpen] = useState(false);
  const items = ITEMS.filter(([, , admin]) => !admin || me.role === 'admin');
  const isActive = (h: string) => path === h || (h !== '/settings' && path.startsWith(h));
  return (
    <div className="flex min-h-screen">
      {open && <div className="fixed inset-0 left-[65px] z-40 bg-black/50 md:hidden" onClick={() => setOpen(false)} />}
      <nav
        className={clsx(
          'w-[248px] shrink-0 overflow-y-auto border-r border-amo-border bg-amo-panel',
          'fixed inset-y-0 left-[65px] z-50 shadow-2xl md:sticky md:left-auto md:top-0 md:z-auto md:h-screen md:shadow-none',
          open ? 'block' : 'hidden md:block',
        )}
      >
        <div className="flex h-16 items-center gap-2 border-b border-amo-border px-5">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-amo-link/15 text-amo-link">⚙</span>
          <span className="text-sm font-bold uppercase tracking-wider text-amo-text">Настройки</span>
        </div>
        <div className="py-2">
          {items.map(([h, l]) => (
            <Link
              key={h}
              href={h}
              onClick={() => setOpen(false)}
              className={clsx(
                'block border-l-[3px] px-5 py-3 text-[14.5px] transition-colors',
                isActive(h) ? 'border-amo-link bg-amo-link/10 font-semibold text-amo-link' : 'border-transparent text-amo-text/85 hover:bg-amo-link/5 hover:text-amo-text',
              )}
            >
              {l}
            </Link>
          ))}
        </div>
      </nav>
      <div className="min-w-0 flex-1">
        <div className="page-head sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-amo-border bg-white px-6">
          <button onClick={() => setOpen((o) => !o)} title="Меню настроек" className="text-xl text-amo-text/80 hover:text-amo-text md:hidden">☰</button>
          <div className="page-title flex-1 truncate">{title}</div>
          {actions}
        </div>
        <div className="mx-auto max-w-6xl space-y-5 p-6">{children}</div>
      </div>
    </div>
  );
}

/** amo-дағыдай форма жолы: атау сол жақта, мәні оң жақта */
export function FormRow({ label, children, hint }: { label: React.ReactNode; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[180px_minmax(0,280px)_1fr] sm:gap-4">
      <div className="text-[15px] text-amo-text/90">{label}</div>
      <div>{children}</div>
      {hint ? <div className="text-xs text-amo-muted">{hint}</div> : <div className="hidden sm:block" />}
    </div>
  );
}

export function AdminOnly({ children }: { children: React.ReactNode }) {
  const { me } = useRefs();
  if (me.role !== 'admin') return <div className="p-10 text-center text-amo-muted">Доступно только администратору</div>;
  return <>{children}</>;
}
