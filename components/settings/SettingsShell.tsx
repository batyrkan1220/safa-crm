'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import clsx from 'clsx';
import { useRefs } from '../RefsProvider';

// amoCRM-дегі ретпен
const ITEMS: [string, string, boolean][] = [
  ['/settings', 'Общие настройки', true],
  ['/settings/users', 'Пользователи', true],
  ['/settings/communications', 'Чаты и мессенджеры', true],
  ['/settings/security', 'Безопасность', true],
  ['/settings/pipelines', 'Воронки и автоматизация', true],
  ['/settings/fields', 'Поля и группы', true],
  ['/settings/dictionaries', 'Справочники', true],
  ['/settings/tags', 'Теги', true],
  ['/settings/api', 'API и вебхуки', true],
  ['/settings/profile', 'Профиль', false],
];

/** amo-дағыдай баптау беті: ☰ — сол жақтан шығатын «НАСТРОЙКИ» панелі, оң жақта «Сохранить» */
export function SettingsShell({ title, actions, children }: { title: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname();
  const { me } = useRefs();
  // /settings басты бетіне келгенде мәзір ашық тұрады (amo-дағыдай)
  const [open, setOpen] = useState(path === '/settings');
  const items = ITEMS.filter(([, , admin]) => !admin || me.role === 'admin');
  return (
    <div>
      <div className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-amo-border bg-amo-bg px-6">
        <button onClick={() => setOpen((o) => !o)} title="Меню настроек" className="text-xl text-amo-text/80 hover:text-amo-text">☰</button>
        <div className="flex-1 truncate text-base text-amo-muted">{title}</div>
        {actions}
      </div>
      {open && (
        <>
          <div className="fixed inset-0 left-[65px] z-40 bg-black/40" onClick={() => setOpen(false)} />
          <nav className="fixed inset-y-0 left-[65px] z-50 w-[255px] overflow-y-auto bg-side text-white shadow-2xl">
            <div className="flex h-16 items-center justify-between px-6">
              <span className="text-sm font-bold uppercase tracking-wide">Настройки</span>
              <button onClick={() => setOpen(false)} className="text-white/50 hover:text-white">☰</button>
            </div>
            {items.map(([h, l]) => (
              <Link
                key={h}
                href={h}
                onClick={() => setOpen(false)}
                className={clsx(
                  'block border-b border-white/10 px-6 py-4 text-[15px] hover:bg-white/5',
                  (path === h || (h !== '/settings' && path.startsWith(h))) ? 'text-[#4a9be6]' : 'text-white/90',
                )}
              >
                {l}
              </Link>
            ))}
          </nav>
        </>
      )}
      <div className="mx-auto max-w-6xl space-y-5 p-6">{children}</div>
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
