'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import clsx from 'clsx';

const ITEMS: [string, string][] = [
  ['/stats/pipeline', 'Анализ продаж'],
  ['/stats/consolidated', 'Сводный отчет'],
  ['/stats/employees', 'Отчет по сотрудникам'],
  ['/stats/events', 'Список событий'],
  ['/stats/calls', 'Звонки'],
  ['/stats/goals', 'Цели'],
];

export function StatsShell({ title, actions, children }: { title: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-amo-border bg-white px-6">
        <div className="relative">
          <button onClick={() => setOpen((o) => !o)} title="Отчёты" className="flex h-9 w-9 items-center justify-center rounded-lg text-xl text-amo-text/80 transition hover:bg-gray-100">☰</button>
          {open && (
            <div className="absolute left-0 top-11 z-50 w-64 rounded-xl border bg-white py-2 shadow-xl">
              <div className="px-5 py-2 text-xs font-bold uppercase text-amo-muted">Аналитика</div>
              {ITEMS.map(([h, l]) => (
                <Link key={h} href={h} onClick={() => setOpen(false)} className={clsx('block px-5 py-2.5 text-sm hover:bg-gray-50', path === h && 'font-semibold text-amo-blue')}>
                  {l}
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="flex-1 font-semibold uppercase tracking-wide">{title}</div>
        {actions}
      </div>
      <div className="p-6">{children}</div>
    </div>
  );
}

export function Bars({ data, color = '#4c8bf7', format = (v: number) => String(v) }: { data: { label: string; value: number }[]; color?: string; format?: (v: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex h-56 items-end gap-1 overflow-x-auto">
      {data.map((d) => (
        <div key={d.label} className="flex min-w-[28px] flex-1 flex-col items-center justify-end" title={`${d.label}: ${format(d.value)}`}>
          <div className="text-[10px] text-amo-muted">{d.value ? format(d.value) : ''}</div>
          <div className="w-full rounded-t" style={{ height: `${(d.value / max) * 180}px`, background: color, minHeight: d.value ? 2 : 0 }} />
          <div className="mt-1 w-full truncate text-center text-[10px] text-amo-muted">{d.label}</div>
        </div>
      ))}
    </div>
  );
}
