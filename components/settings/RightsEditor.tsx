'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react';
import clsx from 'clsx';
import type { RoleDef, Scope, StageRights } from '@/lib/types';
import { useRefs } from '../RefsProvider';

export type Rights = RoleDef['rights'];

export const RIGHT_ENTITIES: [string, string][] = [
  ['lead', 'Сделки'],
  ['contact', 'Контакты'],
];
export const RIGHT_ACTIONS: [string, string][] = [
  ['add', 'Создание'],
  ['view', 'Просмотр'],
  ['edit', 'Правка'],
  ['delete', 'Удаление'],
  ['export', 'Экспорт'],
];
/** amo слайдері: жоғарыдан төмен — Запрещено, Если ответственный, Для группы, Разрешено */
const LEVELS: [Scope, string, string][] = [
  ['none', 'Запрещено', '#f37575'],
  ['own', 'Если ответственный', '#ffc34d'],
  ['group', 'Для группы', '#4c8bf7'],
  ['all', 'Разрешено', '#8bc34a'],
];
export const EXTRA_RIGHTS: [string, string][] = [
  ['imbox_all', 'Доступ ко всем чатам (иначе — только чаты своих сделок)'],
  ['mail', 'Доступ к почте'],
  ['files', 'Доступ к файлам'],
  ['import', 'Доступ к импорту'],
  ['analytics', 'Доступ к аналитике'],
  ['bulk_responsible', 'Массовое действие: сменить ответственного'],
  ['bulk_stage', 'Массовое действие: изменить этап'],
  ['bulk_field', 'Массовое действие: изменить поле'],
  ['bulk_delete', 'Массовое действие: удалить'],
  ['bulk_tags', 'Массовое действие: редактировать теги'],
  ['bulk_message', 'Массовое действие: написать в мессенджеры'],
  ['bulk_merge', 'Массовое действие: объединить'],
];

export function defaultRights(level: Scope = 'own'): Rights {
  const r: any = {};
  for (const [e] of RIGHT_ENTITIES) r[e] = Object.fromEntries(RIGHT_ACTIONS.map(([a]) => [a, a === 'add' ? 'all' : a === 'delete' || a === 'export' ? 'none' : level]));
  r.extra = { files: true, mail: true };
  return r;
}

/** Бір әрекеттің 4 (немесе 2) нүктелі вертикаль слайдері */
function Slider({ value, onChange, two }: { value: Scope; onChange: (v: Scope) => void; two?: boolean }) {
  const levels = two ? LEVELS.filter(([k]) => k === 'none' || k === 'all') : LEVELS;
  const idx = Math.max(0, levels.findIndex(([k]) => k === value));
  return (
    <div className="relative mx-auto flex w-4 flex-col items-center" style={{ height: (levels.length - 1) * 14 + 12 }}>
      <div className="absolute inset-y-1.5 w-2 rounded-full border border-amo-border bg-white" />
      {levels.map(([k, l, c], i) => (
        <button
          key={k}
          title={l}
          onClick={() => onChange(k)}
          className="relative z-10 rounded-full"
          style={{ position: 'absolute', top: i * 14, left: 2, width: 12, height: 12, background: i === idx ? c : 'white', border: '1px solid #c5c9cc' }}
        />
      ))}
    </div>
  );
}

export function RightsEditor({
  rights,
  stageRights,
  onChange,
  onStageChange,
}: {
  rights: Rights;
  stageRights: StageRights;
  onChange: (r: Rights) => void;
  onStageChange: (s: StageRights) => void;
}) {
  const refs = useRefs();
  const [adding, setAdding] = useState(false);
  const get = (e: string, a: string) => ((rights?.[e] as any)?.[a] ?? 'all') as Scope;
  const set = (e: string, a: string, v: Scope) => onChange({ ...rights, [e]: { ...(rights?.[e] ?? {}), [a]: v } });
  const extra = (rights?.extra ?? {}) as Record<string, boolean>;

  // Әр воронканың «Неразобранное» жолы әрдайым көрінеді (amo-дағыдай), қалғаны — «особые права» қосылғанда
  const unsorted = refs.stages.filter((s) => s.kind === 'unsorted');
  const special = Object.keys(stageRights ?? {}).map(Number).filter((id) => !unsorted.some((s) => s.id === id));
  const rows = [...unsorted.map((s) => s.id), ...special];
  const sr = (id: number) => stageRights?.[String(id)] ?? { view: true, edit: true, delete: true };
  const setSr = (id: number, k: 'view' | 'edit' | 'delete', v: boolean) => onStageChange({ ...stageRights, [String(id)]: { ...sr(id), [k]: v } });

  return (
    <div className="rounded border border-amo-border bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-[11px] font-bold uppercase tracking-wide text-amo-muted">
            <th className="w-48" />
            {RIGHT_ACTIONS.map(([k, l]) => <th key={k} className="border-l py-3">{l}</th>)}
            <th className="w-40" />
          </tr>
        </thead>
        <tbody>
          {RIGHT_ENTITIES.map(([e, el]) => (
            <tr key={e} className="border-b">
              <td className="px-4 py-3">{el}</td>
              {RIGHT_ACTIONS.map(([a]) => (
                <td key={a} className="border-l py-3">
                  <Slider value={get(e, a)} two={a === 'add'} onChange={(v) => set(e, a, v)} />
                </td>
              ))}
              <td className="px-3 text-[11px] leading-[14px] text-amo-muted">
                Запрещено<br />Если ответственный<br />Для группы<br />Разрешено
              </td>
            </tr>
          ))}
          <tr className="border-b">
            <td className="px-4 py-3">Товары</td>
            {RIGHT_ACTIONS.map(([a]) => (
              <td key={a} className="border-l py-3">
                <Slider two value={(get('product', a) === 'none' ? 'none' : 'all') as Scope} onChange={(v) => set('product', a, v)} />
              </td>
            ))}
            <td className="px-3 text-[11px] text-amo-muted">Запрещено<br />Разрешено</td>
          </tr>
          {rows.map((id) => {
            const s = refs.stage(id);
            if (!s) return null;
            const isSpecial = special.includes(id);
            return (
              <tr key={id} className="border-b">
                <td className="px-4 py-2">
                  <div className="text-[11px] text-amo-muted">{refs.pipeline(s.pipeline_id)?.name}</div>
                  <div className="flex items-center gap-1">
                    <span className={clsx('truncate rounded px-1', isSpecial && 'stage-chip')} style={{ background: isSpecial ? s.color : undefined }}>{s.name}</span>
                    {isSpecial && (
                      <button className="text-xs text-red-500" title="Убрать особые права" onClick={() => { const n = { ...stageRights }; delete n[String(id)]; onStageChange(n); }}>×</button>
                    )}
                  </div>
                </td>
                <td className="border-l" />
                {(['view', 'edit', 'delete'] as const).map((k) => (
                  <td key={k} className="border-l py-2">
                    <Slider two value={sr(id)[k] ? 'all' : 'none'} onChange={(v) => setSr(id, k, v === 'all')} />
                  </td>
                ))}
                <td className="border-l" />
                <td className="px-3 text-[11px] text-amo-muted">Запрещено<br />Разрешено</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="relative px-4 py-3">
        <button onClick={() => setAdding((a) => !a)} className="flex items-center gap-2 text-sm text-amo-muted hover:text-amo-text">
          <span className="flex h-5 w-5 items-center justify-center rounded border">+</span> Добавить особые права на этап воронки
        </button>
        {adding && (
          <div className="absolute left-4 top-11 z-30 max-h-80 w-80 overflow-y-auto rounded border bg-white shadow-xl">
            {refs.pipelines.map((p) => (
              <div key={p.id}>
                <div className="bg-gray-100 px-3 py-1 text-xs text-amo-muted">{p.name}</div>
                {refs.stagesOf(p.id).filter((s) => s.kind !== 'unsorted' && !rows.includes(s.id)).map((s) => (
                  <button key={s.id} onClick={() => { onStageChange({ ...stageRights, [String(s.id)]: { view: true, edit: true, delete: false } }); setAdding(false); }} className="stage-chip block w-full px-3 py-1.5 text-left text-sm hover:brightness-95" style={{ background: s.color }}>
                    {s.name}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="grid gap-2 border-t p-4 md:grid-cols-2">
        {EXTRA_RIGHTS.map(([k, l]) => (
          <label key={k} className={clsx('flex items-center gap-2 text-sm')}>
            <input type="checkbox" checked={extra[k] ?? (k === 'mail' || k === 'files' || k.startsWith('bulk_'))} onChange={(e) => onChange({ ...rights, extra: { ...extra, [k]: e.target.checked } as any })} />
            {l}
          </label>
        ))}
      </div>
    </div>
  );
}
