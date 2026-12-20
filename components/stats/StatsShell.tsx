'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { PERIOD_OPTIONS } from '@/lib/format';
import clsx from 'clsx';

const ITEMS: [string, string][] = [
  ['/stats/pipeline', 'Анализ продаж'],
  ['/stats/consolidated', 'Сводный отчет'],
  ['/stats/employees', 'Отчет по сотрудникам'],
  ['/stats/events', 'Список событий'],
  ['/stats/calls', 'Звонки'],
  ['/stats/goals', 'Цели'],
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
  const [open, setOpen] = useState(false);
  const label = value.p === 'custom' ? `${value.from ?? '…'} — ${value.to ?? '…'}` : PERIOD_OPTIONS.find(([k]) => k === value.p)?.[1] ?? 'Период';
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex h-9 w-full items-center gap-2 rounded-lg border border-amo-border bg-white px-3 text-left text-sm transition hover:border-amo-text/25">
        <span className="text-amo-muted">📅</span><span className="flex-1 truncate">{label}</span><span className="text-[10px] text-amo-muted">▾</span>
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-10 z-50 overflow-hidden rounded-lg border border-amo-border bg-white shadow-xl">
          {onBy && (
            <div className="grid grid-cols-2 gap-1 border-b border-amo-border bg-gray-50 p-1.5">
              {([['created', 'Созданы'], ['closed', 'Закрыты']] as const).map(([k, l]) => (
                <button key={k} onClick={() => onBy(k)} className={clsx('rounded-md py-1.5 text-[13px] font-semibold transition', by === k ? 'bg-white shadow-sm' : 'text-amo-muted hover:text-amo-text')}>{l}</button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1 border-b border-amo-border p-2">
            <input type="date" className="h-8 min-w-0 flex-1 rounded-md border border-amo-border px-1.5 text-xs" value={value.from ?? ''} onChange={(e) => onChange({ p: 'custom', from: e.target.value, to: value.to })} />
            <span className="text-amo-muted">—</span>
            <input type="date" className="h-8 min-w-0 flex-1 rounded-md border border-amo-border px-1.5 text-xs" value={value.to ?? ''} onChange={(e) => onChange({ p: 'custom', from: value.from, to: e.target.value })} />
          </div>
          {PERIOD_OPTIONS.map(([k, l]) => (
            <button key={k} onClick={() => { onChange({ p: k }); setOpen(false); }} className={clsx('block w-full border-b border-amo-border/50 px-3 py-2 text-left text-sm transition last:border-b-0 hover:bg-gray-50', value.p === k && 'font-semibold text-amo-link')}>{l}</button>
          ))}
        </div>
      )}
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
