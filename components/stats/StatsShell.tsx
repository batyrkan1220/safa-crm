'use client';
import { DateRangePicker } from '../DateRangePicker';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';

const ITEMS: [string, string][] = [
  ['/stats/pipeline', 'Анализ продаж'],
  ['/stats/consolidated', 'Сводный отчет'],
  ['/stats/employees', 'Отчет по сотрудникам'],
  ['/stats/events', 'Список событий'],
  ['/stats/calls', 'Звонки'],
  ['/stats/goals', 'Цели'],
  ['/stats/invoices', 'Счета Kaspi'],
];

export function StatsShell({ title, actions, children, filter, filterCount }: { title: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; filter?: React.ReactNode; filterCount?: number }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [fOpen, setFOpen] = useState(false);
  const fRef = useRef<HTMLDivElement>(null);
  // amo-дағыдай: сүзгі сол жақтан шығады, сыртқа басқанда жабылады
  useEffect(() => {
    if (!fOpen) return;
    const h = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (fRef.current?.contains(t) || t.closest?.('[data-filter-btn]') || t.closest?.('.ms-pop')) return;
      setFOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setFOpen(false);
    document.addEventListener('pointerdown', h, true);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', h, true); document.removeEventListener('keydown', esc); };
  }, [fOpen]);
  return (
    <div>
      <div className="page-head sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-amo-border bg-white px-4">
        <div className="relative">
          <button onClick={() => setOpen((o) => !o)} title="Отчёты" className="flex h-9 w-9 items-center justify-center rounded-lg text-xl text-amo-text/80 transition hover:bg-gray-100">☰</button>
          {open && (
            <div className="modal-pop absolute left-0 top-11 z-50 w-64 overflow-hidden rounded-xl border border-amo-border bg-white py-1 shadow-xl">
              <div className="px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-amo-muted">Аналитика</div>
              {ITEMS.map(([h, l]) => (
                <Link key={h} href={h} onClick={() => setOpen(false)} className={clsx('block border-t border-amo-border/60 px-5 py-3 text-sm transition hover:bg-gray-50', path === h && 'font-semibold text-amo-link')}>
                  {l}
                </Link>
              ))}
            </div>
          )}
        </div>
        {filter && (
          <button data-filter-btn onClick={() => setFOpen((o) => !o)} className={clsx('flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold transition', fOpen ? 'border-amo-blue bg-amo-blue/10 text-amo-link' : 'border-amo-border hover:bg-gray-50')}>
            <span className="text-[13px]">⛛</span> Фильтр
            {filterCount ? <span className="rounded-full bg-amo-blue px-1.5 text-[11px] text-white">{filterCount}</span> : null}
            <span className="text-amo-muted">›</span>
          </button>
        )}
        <div className={clsx('min-w-0 flex-1 text-[15px] font-semibold uppercase tracking-wider', typeof title === 'string' && 'truncate')}>{title}</div>
        {actions}
      </div>
      {filter && fOpen && (
        <div ref={fRef} className="slide-in fixed bottom-0 left-[65px] top-0 z-40 flex w-[290px] flex-col border-r border-amo-border bg-white shadow-2xl">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-amo-border px-5">
            <span className="text-[13px] font-semibold uppercase tracking-wider">Фильтр</span>
            <button onClick={() => setFOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-lg text-xl text-amo-muted hover:bg-gray-100">×</button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">{filter}</div>
          <div className="border-t border-amo-border p-3">
            <button onClick={() => setFOpen(false)} className="h-9 w-full rounded-lg bg-amo-blue text-sm font-semibold text-white hover:brightness-110">Применить</button>
          </div>
        </div>
      )}
      <div className="p-4 sm:p-6">{children}</div>
    </div>
  );
}

/** amo-дағыдай кезең таңдау: «Созданы / Закрыты», дайын кезеңдер және өз аралығы */
export function PeriodPicker({ value, onChange, by, onBy }: {
  value: { p: string; from?: string; to?: string };
  onChange: (v: { p: string; from?: string; to?: string }) => void;
  by?: 'created' | 'closed';
  onBy?: (v: 'created' | 'closed') => void;
}) {
  return (
    <DateRangePicker
      clearable={false}
      period={value.p}
      from={value.from}
      to={value.to}
      field={by}
      fields={['created', 'closed']}
      onField={onBy ? (f) => onBy(f === 'closed' ? 'closed' : 'created') : undefined}
      onChange={(v) => onChange({ p: v.period ?? 'week', from: v.from, to: v.to })}
    />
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
