'use client';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';

export function MultiSelect<T extends string | number>({
  options,
  value,
  onChange,
  placeholder,
  colors,
}: {
  options: [T, string][];
  value: T[];
  onChange: (v: T[]) => void;
  placeholder: string;
  colors?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const all = value.length === options.length && options.length > 0;
  const label =
    value.length === 0
      ? placeholder
      : value.length <= 2
        ? options.filter(([v]) => value.includes(v)).map(([, l]) => l).join(', ')
        : `${placeholder}: ${value.length}`;
  const shown = options.filter(([, l]) => l.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          'flex w-full items-center gap-2 truncate rounded border border-amo-border bg-white px-2 py-1.5 text-left text-sm',
          value.length ? 'text-amo-text' : 'text-amo-muted',
        )}
      >
        <span className="truncate">{label}</span>
      </button>
      {open && (
        <div className="absolute z-50 mt-1 max-h-72 w-full overflow-y-auto rounded border border-amo-border bg-white shadow-lg">
          {options.length > 8 && (
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Поиск"
              className="w-full border-b px-2 py-1.5 text-sm outline-none"
            />
          )}
          <label className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm text-amo-muted hover:bg-gray-50">
            <input type="checkbox" checked={all} onChange={() => onChange(all ? [] : options.map(([v]) => v))} />
            {all ? 'Снять выделение' : 'Выбрать всё'}
          </label>
          {shown.map(([v, l]) => (
            <label
              key={String(v)}
              className={clsx('flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm hover:brightness-95', colors?.[String(v)] && 'stage-chip')}
              style={{ background: colors?.[String(v)] }}
            >
              <input
                type="checkbox"
                checked={value.includes(v)}
                onChange={() => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])}
              />
              {l}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
