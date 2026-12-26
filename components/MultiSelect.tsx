'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { groupUserOptions } from '@/lib/userGroups';

/**
 * Бірнеше мәнді таңдау (сүзгілердің бәрінде).
 * Жеңіл: іздеу, таңдалғандар жоғарыда, «только» — тек осыны, × — тазалау, Esc — жабу, Enter — бірінші табылғанды белгілеу.
 */
export function MultiSelect<T extends string | number>({
  options,
  value,
  onChange,
  placeholder,
  colors,
  closeOnSelect,
}: {
  options: [T, string][];
  value: T[];
  onChange: (v: T[]) => void;
  placeholder: string;
  colors?: Record<string, string>;
  /** Мән таңдалған соң тізім жабылады (баптауларда ыңғайлы) */
  closeOnSelect?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k, true);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k, true); };
  }, [open]);
  useEffect(() => { if (!open) setQ(''); }, [open]);

  const sel = useMemo(() => new Set(value), [value]);
  const names = options.filter(([v]) => sel.has(v)).map(([, l]) => l);
  const label = !names.length ? placeholder : names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
  const ql = q.trim().toLowerCase();
  // Таңдалғандар — жоғарыда, қалғаны — өз ретімен
  const shown = options
    .filter(([, l]) => !ql || l.toLowerCase().includes(ql))
    .sort((a, b) => (ql ? 0 : Number(sel.has(b[0])) - Number(sel.has(a[0]))));
  const allShown = shown.length > 0 && shown.every(([v]) => sel.has(v));
  // Менеджерлер болса — отдел бойынша топтаймыз (amoCRM-дегідей «ВЕСЬ ОТДЕЛ»)
  const grouped = useMemo(() => groupUserOptions(options), [options]);
  const groupedShown = grouped
    ? grouped.map((g) => ({ ...g, items: g.items.filter(([, l]) => !ql || l.toLowerCase().includes(ql)) })).filter((g) => g.items.length)
    : null;
  const toggleGroup = (items: [T, string][]) => {
    const ids = items.map(([v]) => v);
    const all = ids.every((v) => sel.has(v));
    onChange(all ? value.filter((x) => !ids.includes(x)) : Array.from(new Set([...value, ...ids])));
  };
  const toggle = (v: T) => {
    onChange(sel.has(v) ? value.filter((x) => x !== v) : [...value, v]);
    if (closeOnSelect) setOpen(false);
  };
  const toggleShown = () => {
    const ids = shown.map(([v]) => v);
    onChange(allShown ? value.filter((x) => !ids.includes(x)) : Array.from(new Set([...value, ...ids])));
  };

  return (
    <div className="relative" ref={ref}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpen(true))}
        title={names.length ? `${placeholder}: ${names.join(', ')}` : undefined}
        className={clsx(
          'flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border bg-white px-2.5 text-left text-sm transition',
          open ? 'border-amo-blue' : 'border-amo-border hover:border-amo-text/25',
          value.length ? 'text-amo-text' : 'text-amo-muted',
        )}
      >
        {value.length > 0 && <span className="shrink-0 rounded-full bg-amo-blue px-1.5 text-[11px] font-semibold leading-[18px] text-white">{value.length}</span>}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {value.length > 0 ? (
          <button type="button" onClick={(e) => { e.stopPropagation(); onChange([]); }} className="shrink-0 px-0.5 text-amo-blue hover:opacity-70" title="Очистить">×</button>
        ) : (
          <span className="shrink-0 text-[10px] text-amo-muted">▾</span>
        )}
      </div>
      {open && (
        <div className="ms-pop modal-pop absolute z-50 mt-1 w-full min-w-[220px] overflow-hidden rounded-lg border border-amo-border bg-white shadow-xl">
          {options.length > 6 && (
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); toggle(shown[0][0]); setQ(''); } }}
              placeholder="Поиск"
              className="w-full border-b border-amo-border bg-transparent px-3 py-2 text-sm outline-none"
            />
          )}
          <div className="flex items-center justify-between border-b border-amo-border/60 px-3 py-1.5 text-xs">
            <button type="button" onClick={toggleShown} className="text-amo-link hover:underline" disabled={!shown.length}>
              {allShown ? 'Снять выделение' : ql ? 'Выбрать найденные' : 'Выбрать всё'}
            </button>
            {value.length > 0 && (
              <button type="button" onClick={() => onChange([])} className="text-amo-muted hover:text-amo-text">
                Очистить · {value.length}
              </button>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            {groupedShown
              ? groupedShown.map((g, gi) => (
                  <div key={gi}>
                    {g.name && (
                      <div className="sticky top-0 z-[1] flex items-center gap-2 bg-[#EEF4FF] px-3 py-1.5">
                        <span className="min-w-0 flex-1 truncate text-[11px] font-bold uppercase tracking-wide text-amo-text">{g.name}</span>
                        <button type="button" onClick={() => toggleGroup(g.items)} className={clsx('shrink-0 rounded border px-1.5 text-[10px] font-semibold uppercase tracking-wide', g.items.every(([v]) => sel.has(v)) ? 'border-amo-blue bg-amo-blue text-white' : 'border-amo-blue/40 text-amo-blue hover:bg-amo-blue/10')}>
                          Весь отдел
                        </button>
                      </div>
                    )}
                    {g.items.map(([v, l]) => (
              <label
                key={String(v)}
                className={clsx('group flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:brightness-95', colors?.[String(v)] ? 'stage-chip' : 'hover:bg-gray-50')}
                style={{ background: colors?.[String(v)] }}
              >
                <input type="checkbox" checked={sel.has(v)} onChange={() => toggle(v)} className="accent-amo-blue" />
                <span className="min-w-0 flex-1 truncate">{l}</span>
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); onChange([v]); if (closeOnSelect) setOpen(false); }}
                  className="hidden shrink-0 text-[11px] text-amo-link group-hover:block"
                  title="Выбрать только это"
                >
                  только
                </button>
              </label>
                    ))}
                  </div>
                ))
              : shown.map(([v, l]) => (
              <label
                key={String(v)}
                className={clsx('group flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:brightness-95', colors?.[String(v)] ? 'stage-chip' : 'hover:bg-gray-50')}
                style={{ background: colors?.[String(v)] }}
              >
                <input type="checkbox" checked={sel.has(v)} onChange={() => toggle(v)} className="accent-amo-blue" />
                <span className="min-w-0 flex-1 truncate">{l}</span>
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); onChange([v]); if (closeOnSelect) setOpen(false); }}
                  className="hidden shrink-0 text-[11px] text-amo-link group-hover:block"
                  title="Выбрать только это"
                >
                  только
                </button>
              </label>
            ))}
            {!shown.length && <div className="px-3 py-3 text-center text-xs text-amo-muted">Ничего не найдено</div>}
          </div>
        </div>
      )}
    </div>
  );
}
