'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import clsx from 'clsx';
import { useRefs } from '../RefsProvider';

const ITEMS: [string, string, boolean][] = [
  ['/settings', 'Общие настройки', true],
  ['/settings/users', 'Пользователи', true],
  ['/settings/pipelines', 'Воронки и автоматизация', true],
  ['/settings/fields', 'Поля и группы', true],
  ['/settings/communications', 'Чаты и мессенджеры', true],
  ['/settings/dictionaries', 'Справочники', true],
  ['/settings/tags', 'Теги', true],
  ['/settings/api', 'API и вебхуки', true],
  ['/settings/profile', 'Профиль', false],
];

export function SettingsShell({ title, actions, children }: { title: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname();
  const { me } = useRefs();
  const [open, setOpen] = useState(false);
  const items = ITEMS.filter(([, , admin]) => !admin || me.role === 'admin');
  return (
    <div>
      <div className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-amo-border bg-white px-6">
        <div className="relative">
          <button onClick={() => setOpen((o) => !o)} className="text-xl">☰</button>
          {open && (
            <div className="absolute left-0 top-10 z-50 w-72 rounded border bg-white py-2 shadow-xl">
              <div className="px-5 py-2 text-xs font-bold uppercase text-amo-muted">Настройки</div>
              {items.map(([h, l]) => (
                <Link key={h} href={h} onClick={() => setOpen(false)} className={clsx('block px-5 py-2.5 text-sm hover:bg-gray-50', path === h && 'font-semibold text-amo-blue')}>
                  {l}
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="flex-1 text-lg">{title}</div>
        {actions}
      </div>
      <div className="mx-auto max-w-6xl space-y-6 p-6">{children}</div>
    </div>
  );
}

export function AdminOnly({ children }: { children: React.ReactNode }) {
  const { me } = useRefs();
  if (me.role !== 'admin') return <div className="p-10 text-center text-amo-muted">Доступно только администратору</div>;
  return <>{children}</>;
}
