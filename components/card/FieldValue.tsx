'use client';
import { DatePicker } from '../DateRangePicker';
import { useEffect, useState } from 'react';
import type { CustomField } from '@/lib/types';
import { d, dt, money } from '@/lib/format';

/** Қосымша өрістің мәнін көрсету/өңдеу (amo-дағы «...» басып өзгерту) */
export function FieldValue({
  field,
  value,
  onSave,
  readOnly,
}: {
  field: CustomField;
  value: unknown;
  onSave: (v: unknown) => void;
  readOnly?: boolean;
}) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState<unknown>(value);
  useEffect(() => setV(value), [value]);
  const ro = readOnly || field.is_api_only;

  const commit = (nv: unknown = v) => {
    setEdit(false);
    if (JSON.stringify(nv ?? '') !== JSON.stringify(value ?? '')) onSave(nv);
  };

  const display = () => {
    if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) {
      // amo-дағыдай: бос күн — күнтізбе белгісі, басқасы — «...»
      if (['date', 'birthday', 'date_time'].includes(field.type))
        return (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-amo-muted">
            <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" />
          </svg>
        );
      return <span className="text-amo-muted">...</span>;
    }
    switch (field.type) {
      case 'checkbox':
        return value ? 'Да' : 'Нет';
      case 'price':
        return money(Number(value));
      case 'date':
      case 'birthday':
        return d(String(value));
      case 'date_time':
        return dt(String(value));
      case 'multiselect':
        return (value as string[]).join(', ');
      case 'url':
        return (
          <a href={String(value)} target="_blank" rel="noreferrer" className="link">
            {String(value)}
          </a>
        );
      default:
        return String(value);
    }
  };

  const cls = 'w-full rounded border border-amo-blue px-1.5 py-0.5 text-sm outline-none';

  if (field.type === 'checkbox')
    return <input type="checkbox" disabled={ro} checked={!!value} onChange={(e) => onSave(e.target.checked)} />;

  if (field.type === 'select' || field.type === 'radiobutton')
    return (
      <div className="relative flex w-full items-center">
        <select
          disabled={ro}
          value={String(value ?? '')}
          onChange={(e) => onSave(e.target.value)}
          className={'w-full cursor-pointer appearance-none truncate bg-transparent pr-5 text-sm outline-none ' + (value ? '' : 'text-amo-muted')}
        >
          <option value="">Выбрать</option>
        {field.options.map((o) => (
          <option key={o}>{o}</option>
        ))}
        </select>
        <span className="pointer-events-none absolute right-0.5 text-[10px] text-amo-muted">⌄</span>
      </div>
    );

  if (field.type === 'multiselect') {
    const arr = Array.isArray(value) ? (value as string[]) : [];
    return (
      <div className="flex flex-wrap gap-1">
        {field.options.map((o) => (
          <label key={o} className="flex items-center gap-1 text-xs">
            <input type="checkbox" disabled={ro} checked={arr.includes(o)} onChange={() => onSave(arr.includes(o) ? arr.filter((x) => x !== o) : [...arr, o])} />
            {o}
          </label>
        ))}
      </div>
    );
  }

  if (!edit || ro)
    return (
      <div onClick={() => !ro && setEdit(true)} className={ro ? 'text-amo-muted' : 'cursor-text truncate hover:bg-gray-50'}>
        {display()}
      </div>
    );

  const common = {
    autoFocus: true,
    className: cls,
    onBlur: () => commit(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && field.type !== 'textarea') commit();
      if (e.key === 'Escape') {
        setV(value);
        setEdit(false);
      }
    },
  };

  switch (field.type) {
    case 'number':
    case 'price':
      return <input {...common} type="number" value={String(v ?? '')} onChange={(e) => setV(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'date':
    case 'birthday':
      return <DatePicker autoOpen value={String(v ?? '').slice(0, 10)} onChange={(x) => { setV(x || null); commit(x || null); }} onClose={() => setEdit(false)} />;
    case 'date_time':
      return <DatePicker autoOpen withTime value={String(v ?? '').slice(0, 16)} onChange={(x) => setV(x || null)} onClose={() => commit()} />;
    case 'textarea':
    case 'address':
    case 'legal_entity':
      return <textarea {...common} rows={3} value={String(v ?? '')} onChange={(e) => setV(e.target.value)} />;
    default:
      return <input {...common} value={String(v ?? '')} onChange={(e) => setV(e.target.value)} />;
  }
}
