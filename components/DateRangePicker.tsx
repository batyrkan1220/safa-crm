'use client';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { addMonths, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, startOfMonth, startOfWeek, eachDayOfInterval } from 'date-fns';
import { PERIOD_OPTIONS } from '@/lib/format';

const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const ymd = (d: Date) => format(d, 'yyyy-MM-dd');
const dmy = (s?: string) => (s ? s.split('-').reverse().join('.') : '');

/** Подпись выбранного периода: «За сегодня», «21.12.2026», «01.12.2026 — 21.12.2026» */
export function periodLabel(period?: string, from?: string, to?: string) {
  if (!period) return 'За все время';
  if (period === 'custom') {
    if (from && (!to || from === to)) return to ? dmy(from) : `с ${dmy(from)}`;
    if (!from && to) return `по ${dmy(to)}`;
    return `${dmy(from)} — ${dmy(to)}`;
  }
  return PERIOD_OPTIONS.find(([k]) => k === period)?.[1] ?? 'За все время';
}

/**
 * Период: быстрые варианты + календарь.
 * Один клик по дню = конкретная дата; второй клик = конец диапазона.
 */
export function DateRangePicker({
  period,
  from,
  to,
  onChange,
  inline,
}: {
  inline?: boolean;
  period?: string;
  from?: string;
  to?: string;
  onChange: (v: { period?: string; from?: string; to?: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => startOfMonth(from ? new Date(from + 'T00:00') : new Date()));
  const [a, setA] = useState<string | undefined>(from);
  const [b, setB] = useState<string | undefined>(to);
  const [hover, setHover] = useState<string | undefined>();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setA(period === 'custom' ? from : undefined);
    setB(period === 'custom' ? to : undefined);
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, [open, period, from, to]);

  const pick = (d: string) => {
    if (!a || b) { setA(d); setB(undefined); return; }
    if (d < a) { setB(a); setA(d); } else setB(d);
  };
  const commit = (x = a, y = b) => {
    if (!x) return;
    onChange({ period: 'custom', from: x, to: y ?? x });
    setOpen(false);
  };
  const preset = (p?: string) => {
    onChange({ period: p, from: undefined, to: undefined });
    setOpen(false);
  };

  const lo = a && (b ?? hover) ? (a < (b ?? hover)! ? a : (b ?? hover)!) : a;
  const hi = a && (b ?? hover) ? (a < (b ?? hover)! ? (b ?? hover)! : a) : a;
  const days = eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) });
  const today = new Date();

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          'flex h-9 w-full items-center gap-2 rounded-lg border border-amo-border bg-white px-3 text-left text-sm transition hover:border-amo-text/25',
          period ? 'text-amo-text' : 'text-amo-muted',
        )}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-amo-muted">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
        <span className="flex-1 truncate">{periodLabel(period, from, to)}</span>
        {period && (
          <span
            role="button"
            onClick={(e) => { e.stopPropagation(); preset(undefined); }}
            className="px-1 text-amo-muted hover:text-amo-text"
            title="Сбросить"
          >
            ×
          </span>
        )}
      </button>
      {open && (
        <div
          className={clsx(
            'modal-pop z-50 mt-1 flex overflow-hidden rounded-xl border border-amo-border bg-white',
            inline ? 'relative flex-col' : 'absolute left-0 w-[520px] max-w-[calc(100vw-40px)] shadow-xl',
          )}
        >
          <div className={clsx('shrink-0 border-amo-border', inline ? 'flex flex-wrap gap-1 border-b p-2' : 'w-44 border-r py-2')}>
            {([[undefined, 'За все время'], ...PERIOD_OPTIONS] as [string | undefined, string][]).map(([k, l]) => (
              <button
                key={k ?? 'all'}
                onClick={() => preset(k)}
                className={clsx(
                  'text-left text-sm transition',
                  inline ? 'rounded-full border px-2.5 py-0.5 text-xs' : 'block w-full px-4 py-1.5 hover:bg-gray-50',
                  period === k ? (inline ? 'border-amo-blue bg-amo-blue text-white' : 'font-semibold text-amo-blue') : inline && 'border-amo-border hover:border-amo-blue',
                )}
              >
                {inline ? l.replace(/^За /, '') : l}
              </button>
            ))}
          </div>
          <div className="flex-1 p-3">
            <div className="mb-2 flex items-center justify-between">
              <button onClick={() => setMonth((m) => addMonths(m, -1))} className="rounded-md px-2 py-1 text-amo-muted hover:bg-gray-100">‹</button>
              <div className="text-sm font-semibold">{MONTHS[month.getMonth()]} {month.getFullYear()}</div>
              <button onClick={() => setMonth((m) => addMonths(m, 1))} className="rounded-md px-2 py-1 text-amo-muted hover:bg-gray-100">›</button>
            </div>
            <div className="grid grid-cols-7 text-center text-[11px] text-amo-muted">
              {WD.map((w) => <div key={w} className="py-1">{w}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-y-0.5 text-center text-sm" onMouseLeave={() => setHover(undefined)}>
              {days.map((d) => {
                const s = ymd(d);
                const inR = lo && hi && s >= lo && s <= hi;
                const edge = s === lo || s === hi;
                return (
                  <button
                    key={s}
                    onClick={() => pick(s)}
                    onDoubleClick={() => commit(s, s)}
                    onMouseEnter={() => a && !b && setHover(s)}
                    className={clsx(
                      'h-8 rounded-md transition',
                      !isSameMonth(d, month) && 'text-amo-muted/50',
                      inR && !edge && 'rounded-none bg-amo-blue/10',
                      edge && 'bg-amo-blue font-semibold text-white',
                      !inR && 'hover:bg-gray-100',
                      isSameDay(d, today) && !edge && 'font-bold text-amo-blue',
                    )}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-2 border-t border-amo-border pt-3">
              <div className="flex-1 text-xs text-amo-muted">
                {a ? (b && b !== a ? `${dmy(a)} — ${dmy(b)}` : `${dmy(a)} · выберите конец или примените`) : 'Выберите дату или период'}
              </div>
              <button
                disabled={!a}
                onClick={() => commit()}
                className="rounded-lg bg-amo-blue px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                Применить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
