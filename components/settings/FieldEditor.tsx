'use client';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { FIELD_TYPE_LABELS, type CustomField, type FieldGroup, type FieldType } from '@/lib/types';

/** Өріс түрлерінің белгішелері (amo-дағыдай тип таңдау тізімі) */
export const FIELD_ICONS: Record<FieldType, string> = {
  text: 'Aa', number: '#', price: '₸', checkbox: '☑', select: '▾', multiselect: '☰', radiobutton: '◉',
  date: '📅', date_time: '🕒', birthday: '🎂', url: '🔗', textarea: '¶', short_address: '📍', address: '🗺',
  legal_entity: '🏢', file: '📎',
};
const TYPE_ORDER: FieldType[] = ['text', 'number', 'price', 'textarea', 'select', 'multiselect', 'radiobutton', 'checkbox', 'date', 'date_time', 'birthday', 'url', 'short_address', 'address', 'legal_entity', 'file'];

const LAT: Record<string, string> = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sh',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya',ә:'a',ғ:'g',қ:'k',ң:'n',ө:'o',ұ:'u',ү:'u',һ:'h',і:'i' };
/** Атаудан API коды: «Способ оплаты» → sposob_oplaty_x1y2 */
export const fieldCode = (name: string) =>
  name.toLowerCase().split('').map((c) => LAT[c] ?? c).join('').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) + '_' + Date.now().toString(36).slice(-4);

/** Өрісті жасау/өңдеу формасы — баптауда да, карточкада да бірдей */
export function FieldEditor({
  entity,
  initial,
  groups,
  sortBase,
  onSaved,
  onCancel,
  onDeleted,
  compact,
}: {
  entity: string;
  initial: Partial<CustomField>;
  groups: FieldGroup[];
  sortBase: number;
  onSaved: () => void;
  onCancel: () => void;
  onDeleted?: () => void;
  compact?: boolean;
}) {
  const [f, setF] = useState<Partial<CustomField>>({ type: 'text', options: [], ...initial });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const needsOptions = ['select', 'multiselect', 'radiobutton'].includes(f.type ?? '');
  const opts = f.options?.length ? f.options : needsOptions ? [''] : [];

  async function save() {
    setErr('');
    if (!f.name?.trim()) return setErr('Введите название поля');
    const options = (f.options ?? []).map((o) => o.trim()).filter(Boolean);
    if (needsOptions && options.length === 0) return setErr('Добавьте хотя бы один вариант');
    setBusy(true);
    const row: any = {
      entity,
      name: f.name.trim(),
      type: f.type,
      options: needsOptions ? options : [],
      group_id: f.group_id ?? null,
      is_api_only: !!f.is_api_only,
      is_required: !!f.is_required,
      is_stats: !!f.is_stats,
      formula: f.type === 'number' || f.type === 'price' ? f.formula || null : null,
      code: f.code?.trim() || fieldCode(f.name),
    };
    const { error } = f.id
      ? await sb().from('custom_fields').update(row).eq('id', f.id)
      : await sb().from('custom_fields').insert({ ...row, sort: sortBase });
    setBusy(false);
    if (error) return setErr(error.message);
    onSaved();
  }

  async function remove() {
    if (!f.id) return;
    const { amoConfirm } = await import('@/lib/confirm');
    if (!(await amoConfirm(`Удалить поле «${f.name}»? Значения в записях останутся в истории.`, 'Удалить'))) return;
    await ok(sb().from('custom_fields').delete().eq('id', f.id));
    onDeleted?.();
  }

  const setOpt = (i: number, v: string) => setF((x) => ({ ...x, options: opts.map((o, j) => (j === i ? v : o)) }));

  return (
    <div className={clsx('space-y-3 rounded border border-amo-blue/40 bg-white p-3 text-sm', !compact && 'p-4')}>
      <input
        autoFocus
        value={f.name ?? ''}
        onChange={(e) => setF({ ...f, name: e.target.value })}
        onKeyDown={(e) => e.key === 'Enter' && !needsOptions && save()}
        placeholder="Название поля"
        className="w-full border-b border-amo-border py-1 text-base outline-none focus:border-amo-blue"
      />
      <div>
        <div className="mb-1 text-[11px] uppercase text-amo-muted">Тип поля</div>
        <div className={clsx('grid gap-1', compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4')}>
          {TYPE_ORDER.map((t) => (
            <button
              key={t}
              type="button"
              disabled={!!f.id && f.type !== t && ['select', 'multiselect', 'radiobutton', 'checkbox'].includes(f.type ?? '') !== ['select', 'multiselect', 'radiobutton', 'checkbox'].includes(t)}
              onClick={() => setF({ ...f, type: t })}
              className={clsx(
                'flex items-center gap-2 rounded border px-2 py-1.5 text-left disabled:opacity-30',
                f.type === t ? 'border-amo-blue bg-blue-50 text-amo-blue' : 'border-amo-border hover:border-amo-blue/60',
              )}
            >
              <span className="w-5 text-center">{FIELD_ICONS[t]}</span>
              <span className="truncate">{FIELD_TYPE_LABELS[t]}</span>
            </button>
          ))}
        </div>
      </div>
      {needsOptions && (
        <div>
          <div className="mb-1 text-[11px] uppercase text-amo-muted">Варианты</div>
          <div className="space-y-1">
            {opts.map((o, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-amo-muted">{f.type === 'radiobutton' ? '◯' : f.type === 'multiselect' ? '☐' : '•'}</span>
                <input
                  value={o}
                  onChange={(e) => setOpt(i, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      setF((x) => ({ ...x, options: [...opts, ''] }));
                    }
                  }}
                  placeholder={`Вариант ${i + 1}`}
                  className="flex-1 border-b border-amo-border py-0.5 outline-none focus:border-amo-blue"
                />
                <button type="button" title="Удалить вариант" onClick={() => setF((x) => ({ ...x, options: opts.filter((_, j) => j !== i) }))} className="text-amo-muted hover:text-red-500">
                  ✕
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setF((x) => ({ ...x, options: [...opts, ''] }))} className="text-amo-link">
              + Добавить вариант
            </button>
          </div>
        </div>
      )}
      {(f.type === 'number' || f.type === 'price') && !compact && (
        <input
          value={f.formula ?? ''}
          onChange={(e) => setF({ ...f, formula: e.target.value })}
          placeholder="Формула (необязательно), напр.: {qty} * 25000"
          className="w-full rounded border border-amo-border px-2 py-1.5 outline-none focus:border-amo-blue"
        />
      )}
      <div className={clsx('grid gap-2', compact ? 'grid-cols-1' : 'sm:grid-cols-2')}>
        <select value={f.group_id ?? ''} onChange={(e) => setF({ ...f, group_id: e.target.value ? Number(e.target.value) : null })} className="rounded border border-amo-border px-2 py-1.5">
          <option value="">Вкладка: Основное</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>Вкладка: {g.name}</option>
          ))}
        </select>
        {!compact && (
          <input value={f.code ?? ''} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="Код для API (заполнится сам)" className="rounded border border-amo-border px-2 py-1.5 outline-none focus:border-amo-blue" />
        )}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!f.is_required} onChange={(e) => setF({ ...f, is_required: e.target.checked })} /> Обязательное</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!f.is_api_only} onChange={(e) => setF({ ...f, is_api_only: e.target.checked })} /> Только из API</label>
        {!compact && <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!f.is_stats} onChange={(e) => setF({ ...f, is_stats: e.target.checked })} /> Метка статистики</label>}
      </div>
      {err && <div className="rounded bg-red-50 px-2 py-1 text-red-600">{err}</div>}
      <div className="flex items-center gap-2">
        <button type="button" disabled={busy} onClick={save} className="rounded bg-amo-blue px-4 py-1.5 font-semibold text-white disabled:opacity-50">
          {busy ? 'Сохранение…' : 'Сохранить'}
        </button>
        <button type="button" onClick={onCancel} className="px-2 py-1.5 text-amo-muted hover:text-amo-text">Отмена</button>
        {f.id && onDeleted && (
          <button type="button" onClick={remove} className="ml-auto text-red-500 hover:underline">🗑 Удалить поле</button>
        )}
      </div>
    </div>
  );
}
