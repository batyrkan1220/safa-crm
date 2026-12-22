'use client';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { addMonths, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, startOfMonth, startOfWeek, eachDayOfInterval } from 'date-fns';
import { PERIOD_OPTIONS, periodRange } from '@/lib/format';

const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
export const ymd = (d: Date) => format(d, 'yyyy-MM-dd');
export const dmy = (s?: string) => (s ? s.split('-').reverse().join('.') : '');
/** «18.12.2026» → «2026-12-18» */
export const parseDmy = (s: string) => {
  const m = s.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : undefined;
};

/** amoCRM-дегідей жазу: «За сегодня», «18.12.2026», «15.12.2026 - Сегодня», «15.12.2026 - 23.12.2026» */
export function periodLabel(period?: string, from?: string, to?: string) {
  if (!period) return 'За все время';
  if (period === 'custom') {
    if (from && to === from) return dmy(from);
    if (from && !to) return `${dmy(from)} - Сегодня`;
    if (!from && to) return `по ${dmy(to)}`;
    return `${dmy(from)} - ${dmy(to)}`;
  }
  return PERIOD_OPTIONS.find(([k]) => k === period)?.[1] ?? 'Период';
}

export type Field = 'created' | 'closed' | 'updated';
const FIELDS: [Field, string][] = [['created', 'Созданы'], ['closed', 'Закрыты'], ['updated', 'Изменены']];

/**
 * amoCRM сияқты период таңдау:
 * өріс → ашылады: [Созданы | Закрыты | Изменены], дата енгізу жолы (календарь), тез нұсқалар.
 * Күнді бір басу — «осы күннен бүгінге дейін», екінші басу — аралықтың соңы, сол күнді қайта басу — нақты бір күн.
 */
export function DateRangePicker({
  period,
  from,
  to,
  field = 'created',
  onField,
  fields,
  onChange,
  inline,
  clearable = true,
  presets = PERIOD_OPTIONS,
}: {
  /** FilterPanel сияқты айналатын панельдің ішінде — мәзір ағында ашылады */
  inline?: boolean;
  /** «Созданы/Закрыты/…» — көрсетілетін өрістер (onField болса ғана) */
  fields?: Field[];
  clearable?: boolean;
  presets?: [string, string][];
  period?: string;
  from?: string;
  to?: string;
  field?: Field;
  onField?: (f: Field) => void;
  onChange: (v: { period?: string; from?: string; to?: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [cal, setCal] = useState(false);
  const [month, setMonth] = useState(() => startOfMonth(from ? new Date(from + 'T00:00') : new Date()));
  const [waitEnd, setWaitEnd] = useState(false);
  const [hover, setHover] = useState<string | undefined>();
  const [text, setText] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  const custom = period === 'custom';
  useEffect(() => {
    setText(custom && from ? (to ? `${dmy(from)} - ${dmy(to)}` : dmy(from)) : '');
  }, [custom, from, to]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setCal(false); }
    };
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); if (cal) setCal(false); else setOpen(false); }
    };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k, true);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k, true);
    };
  }, [open, cal]);

  const pick = (d: string) => {
    if (custom && from && waitEnd) {
      // Екінші басу — аралықтың соңы (сол күн болса — нақты бір күн)
      onChange(d < from ? { period: 'custom', from: d, to: from } : { period: 'custom', from, to: d });
      setWaitEnd(false);
    } else {
      // Бірінші басу — «осы күннен бүгінге дейін»
      onChange({ period: 'custom', from: d, to: undefined });
      setWaitEnd(true);
    }
  };
  const typed = () => {
    if (text === (custom && from ? (to ? `${dmy(from)} - ${dmy(to)}` : dmy(from)) : '')) return; // өзгермеген
    const [x, y] = text.split(/\s*[-–—]\s*/);
    const a = parseDmy(x ?? '');
    const b = y ? parseDmy(y) : undefined;
    if (a) onChange({ period: 'custom', from: b && b < a ? b : a, to: b ? (b < a ? a : b) : a });
    else if (!text.trim() && custom) onChange({ period: undefined, from: undefined, to: undefined });
  };
  const preset = (p?: string) => {
    onChange({ period: p, from: undefined, to: undefined });
    setWaitEnd(false);
    setCal(false);
    setOpen(false);
  };

  const end = custom ? (waitEnd ? hover ?? to : to) ?? (from ? ymd(new Date()) : undefined) : undefined;
  const lo = custom && from && end ? (from < end ? from : end) : undefined;
  const hi = custom && from && end ? (from < end ? end : from) : undefined;
  const days = eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) });
  const today = new Date();

  return (
    <div className="relative" ref={ref}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          'flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border bg-white px-3 text-left text-sm transition',
          open ? 'border-amo-blue' : 'border-amo-border hover:border-amo-text/25',
          period ? 'text-amo-text' : 'text-amo-muted',
        )}
      >
        <CalIcon />
        <span className="flex-1 truncate">{periodLabel(period, from, to)}</span>
        {period && clearable && (
          <button type="button" onClick={(e) => { e.stopPropagation(); preset(undefined); }} className="px-1 text-amo-blue hover:opacity-70" title="Сбросить">
            ×
          </button>
        )}
      </div>

      {open && (
        <div
          className={clsx(
            'modal-pop z-50 rounded-b-lg border border-t-0 border-amo-border bg-white shadow-lg',
            inline ? 'relative' : 'absolute left-0 min-w-full w-[300px]',
          )}
        >
          {onField && (
          <div className="flex justify-center border-b border-amo-border py-2.5">
            <div className="flex rounded-md border border-amo-border p-0.5 text-sm">
              {FIELDS.filter(([k]) => !fields || fields.includes(k)).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onField?.(k)}
                  className={clsx('rounded px-3 py-1 font-semibold transition', field === k ? 'bg-amo-blue/10 text-amo-text shadow-sm' : 'text-amo-muted hover:text-amo-text')}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          )}

          <div className="relative p-2">
            <div className={clsx('flex h-9 items-center gap-2 rounded-md border bg-white px-2.5', cal ? 'border-amo-blue' : 'border-amo-border')}>
              <CalIcon />
              <input
                value={text}
                onFocus={() => setCal(true)}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); typed(); setCal(false); } }}
                onBlur={typed}
                placeholder="дд.мм.гггг - дд.мм.гггг"
                className="flex-1 bg-transparent text-sm outline-none placeholder:text-amo-muted/60"
              />
            </div>

            {cal && (
              <div className="absolute left-2 right-2 top-[46px] z-10 rounded-md border border-amo-border bg-white p-2 shadow-lg">
                <div className="mb-1 flex items-center justify-between px-1">
                  <button type="button" onClick={() => setMonth((m) => addMonths(m, -1))} className="rounded px-2 py-0.5 text-lg leading-none text-amo-muted hover:bg-gray-100">‹</button>
                  <div className="text-sm font-semibold">{MONTHS[month.getMonth()]} {month.getFullYear()}</div>
                  <button type="button" onClick={() => setMonth((m) => addMonths(m, 1))} className="rounded px-2 py-0.5 text-lg leading-none text-amo-muted hover:bg-gray-100">›</button>
                </div>
                <div className="grid grid-cols-7 text-center text-[10px] text-amo-muted">
                  {WD.map((w) => <div key={w} className="py-1">{w}</div>)}
                </div>
                <div className="grid grid-cols-7 gap-y-0.5 text-center text-sm" onMouseLeave={() => setHover(undefined)}>
                  {days.map((d) => {
                    const s = ymd(d);
                    const inR = !!lo && !!hi && s >= lo && s <= hi;
                    const edge = s === lo || s === hi;
                    const first = s === lo || d.getDay() === 1;
                    const last = s === hi || d.getDay() === 0;
                    return (
                      <button
                        key={s}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pick(s)}
                        onMouseEnter={() => waitEnd && setHover(s)}
                        className={clsx(
                          'h-8 transition',
                          !isSameMonth(d, month) && 'text-amo-muted/50',
                          inR ? 'bg-amo-blue/15' : 'rounded-full hover:bg-gray-100',
                          inR && first && 'rounded-l-full',
                          inR && last && 'rounded-r-full',
                          edge && 'font-bold',
                          isSameDay(d, today) && 'text-amo-blue',
                        )}
                      >
                        {d.getDate()}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { setCal(false); setWaitEnd(false); }}
                  className="mt-2 rounded-md border border-amo-border px-3 py-1 text-sm font-semibold hover:bg-gray-50"
                >
                  Готово
                </button>
              </div>
            )}
          </div>

          <div className="border-t border-amo-border">
            {presets.map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => preset(k)}
                className={clsx('block w-full border-b border-amo-border/60 px-3 py-1.5 text-left text-sm last:border-b-0 hover:bg-gray-50', period === k && 'font-semibold text-amo-blue')}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CalIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-amo-muted">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  );
}

/** «с — по» жұбы үшін (күн ғана): тез нұсқа таңдалса нақты күндерге айналады */
export function DateRangeInput({
  from,
  to,
  onChange,
  inline,
}: {
  from?: string;
  to?: string;
  onChange: (v: { from: string; to: string }) => void;
  inline?: boolean;
}) {
  return (
    <DateRangePicker
      inline={inline}
      period={from || to ? 'custom' : undefined}
      from={from || undefined}
      to={to || undefined}
      onChange={(v) => {
        if (!v.period) return onChange({ from: '', to: '' });
        if (v.period === 'custom') return onChange({ from: v.from ?? '', to: v.to ?? '' });
        const [a, b] = periodRange(v.period);
        onChange({ from: ymd(a), to: ymd(b) });
      }}
    />
  );
}

/**
 * Бір күн (қажет болса уақытымен) — amo сияқты календарь.
 * value: «2026-12-18» немесе «2026-12-18T14:30»
 */
export function DatePicker({
  value,
  onChange,
  withTime,
  placeholder = 'Выберите дату',
  autoOpen,
  onClose,
  className,
}: {
  value?: string | null;
  onChange: (v: string) => void;
  withTime?: boolean;
  placeholder?: string;
  autoOpen?: boolean;
  onClose?: () => void;
  className?: string;
}) {
  const v = value ? String(value) : '';
  const day = v.slice(0, 10);
  const time = v.length >= 16 ? v.slice(11, 16) : withTime ? '12:00' : '';
  const [open, setOpen] = useState(!!autoOpen);
  const [month, setMonth] = useState(() => startOfMonth(day ? new Date(day + 'T00:00') : new Date()));
  const [text, setText] = useState(day ? dmy(day) : '');
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => setText(day ? dmy(day) : ''), [day]);

  const close = () => { setOpen(false); closeRef.current?.(); };
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k, true);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k, true); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const emit = (d: string, t = time) => onChange(d ? (withTime ? `${d}T${t || '12:00'}` : d) : '');
  const days = eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) });
  const today = new Date();
  const quick = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); emit(ymd(x)); setMonth(startOfMonth(x)); };

  return (
    <div className={clsx('relative', className)} ref={ref}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => (open ? close() : setOpen(true))}
        className={clsx(
          'flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border bg-white px-3 text-left text-sm transition',
          open ? 'border-amo-blue' : 'border-amo-border hover:border-amo-text/25',
          day ? 'text-amo-text' : 'text-amo-muted',
        )}
      >
        <CalIcon />
        <span className="flex-1 truncate">{day ? `${dmy(day)}${withTime && time ? ' ' + time : ''}` : placeholder}</span>
        {day && (
          <button type="button" onClick={(e) => { e.stopPropagation(); onChange(''); }} className="px-1 text-amo-blue hover:opacity-70" title="Очистить">×</button>
        )}
      </div>
      {open && (
        <div className="modal-pop absolute left-0 z-50 mt-1 w-[280px] rounded-lg border border-amo-border bg-white p-2 shadow-xl">
          <div className="mb-2 flex h-9 items-center gap-2 rounded-md border border-amo-border px-2.5">
            <CalIcon />
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const p = parseDmy(text); if (p) { emit(p); close(); } } }}
              onBlur={() => { const p = parseDmy(text); if (p && p !== day) emit(p); }}
              placeholder="дд.мм.гггг"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-amo-muted/60"
            />
            {withTime && (
              <input
                type="time"
                value={time}
                onChange={(e) => day && emit(day, e.target.value)}
                className="w-[84px] bg-transparent text-sm outline-none"
              />
            )}
          </div>
          <div className="mb-1 flex items-center justify-between px-1">
            <button type="button" onClick={() => setMonth((m) => addMonths(m, -1))} className="rounded px-2 py-0.5 text-lg leading-none text-amo-muted hover:bg-gray-100">‹</button>
            <div className="text-sm font-semibold">{MONTHS[month.getMonth()]} {month.getFullYear()}</div>
            <button type="button" onClick={() => setMonth((m) => addMonths(m, 1))} className="rounded px-2 py-0.5 text-lg leading-none text-amo-muted hover:bg-gray-100">›</button>
          </div>
          <div className="grid grid-cols-7 text-center text-[10px] text-amo-muted">
            {WD.map((w) => <div key={w} className="py-1">{w}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-y-0.5 text-center text-sm">
            {days.map((d) => {
              const s = ymd(d);
              return (
                <button
                  key={s}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { emit(s); if (!withTime) close(); }}
                  className={clsx(
                    'h-8 rounded-full transition',
                    !isSameMonth(d, month) && 'text-amo-muted/50',
                    s === day ? 'bg-amo-blue font-bold text-white' : 'hover:bg-gray-100',
                    isSameDay(d, today) && s !== day && 'font-bold text-amo-blue',
                  )}
                >
                  {d.getDate()}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center gap-1.5 border-t border-amo-border pt-2 text-xs">
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => quick(0)} className="rounded-md border border-amo-border px-2 py-1 hover:border-amo-blue">Сегодня</button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => quick(1)} className="rounded-md border border-amo-border px-2 py-1 hover:border-amo-blue">Завтра</button>
            <div className="flex-1" />
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={close} className="rounded-md border border-amo-border px-3 py-1 font-semibold hover:bg-gray-50">Готово</button>
          </div>
        </div>
      )}
    </div>
  );
}
