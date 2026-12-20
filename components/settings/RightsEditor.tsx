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
  ['company', 'Компании'],
  ['task', 'Задачи'],
];
/** Задачаларда amo-дағыдай тек «Правка» мен «Удаление» (көру — жауаптыға қарай) */
const ACTIONS_OF: Record<string, string[]> = { task: ['view', 'edit', 'delete'] };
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
export const ACCESS_RIGHTS: [string, string, string?][] = [
  ['imbox_all', 'Доступ ко всем чатам', 'иначе — только чаты своих сделок'],
  ['mail', 'Доступ к почте', 'отключите, чтобы у пользователя не было доступа к разделу почта'],
  ['files', 'Доступ к файлам'],
  ['import', 'Доступ к импорту'],
  ['analytics', 'Доступ к аналитике'],
];
export const BULK_RIGHTS: [string, string][] = [
  ['bulk_responsible', 'сменить ответственного'],
  ['bulk_stage', 'изменить этап'],
  ['bulk_field', 'изменить поле'],
  ['bulk_delete', 'удалить'],
  ['bulk_tags', 'редактировать теги'],
  ['bulk_message', 'написать в мессенджеры'],
  ['bulk_merge', 'объединить'],
];
export const EXTRA_RIGHTS: [string, string][] = [...ACCESS_RIGHTS.map(([k, l]) => [k, l] as [string, string]), ...BULK_RIGHTS.map(([k, l]) => [k, 'Массовое действие: ' + l] as [string, string])];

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
      <div className="absolute inset-y-1.5 w-2 rounded-full border border-amo-border bg-amo-panel" />
      {levels.map(([k, l, c], i) => (
        <button
          key={k}
          type="button"
          title={l}
          onClick={() => onChange(k)}
          className="relative z-10 rounded-full transition hover:scale-125"
          style={{
            position: 'absolute', top: i * 14, left: 2, width: 12, height: 12,
            background: i === idx ? c : 'rgb(var(--amo-panel))',
            border: `1px solid ${i === idx ? c : 'rgb(var(--amo-text) / 0.25)'}`,
            boxShadow: i === idx ? `0 0 0 3px ${c}33` : undefined,
          }}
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

  const legend4 = (
    <td className="px-3 text-[11px] leading-[14px] text-amo-muted">
      {LEVELS.map(([k, l, c]) => (
        <div key={k} className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />{l}</div>
      ))}
    </td>
  );
  const legend2 = (
    <td className="px-3 text-[11px] leading-[14px] text-amo-muted">
      <div className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full" style={{ background: LEVELS[0][2] }} />Запрещено</div>
      <div className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full" style={{ background: LEVELS[3][2] }} />Разрешено</div>
    </td>
  );

  return (
    <div className="space-y-4">
    <div className="overflow-hidden rounded-xl border border-amo-border bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-amo-border text-[11px] font-semibold uppercase tracking-wider text-amo-muted">
            <th className="w-48" />
            {RIGHT_ACTIONS.map(([k, l]) => <th key={k} className="border-l border-amo-border py-3">{l}</th>)}
            <th className="w-44" />
          </tr>
        </thead>
        <tbody>
          {RIGHT_ENTITIES.map(([e, el]) => (
            <tr key={e} className="border-b border-amo-border transition hover:bg-gray-50">
              <td className="px-4 py-3 font-medium">{el}</td>
              {RIGHT_ACTIONS.map(([a]) => (
                <td key={a} className="border-l border-amo-border py-3">
                  {(ACTIONS_OF[e] ?? RIGHT_ACTIONS.map(([x]) => x)).includes(a) ? (
                    <Slider value={get(e, a)} two={a === 'add'} onChange={(v) => set(e, a, v)} />
                  ) : null}
                </td>
              ))}
              {legend4}
            </tr>
          ))}
          <tr className="border-b border-amo-border transition hover:bg-gray-50">
            <td className="px-4 py-3 font-medium">Товары</td>
            {RIGHT_ACTIONS.map(([a]) => (
              <td key={a} className="border-l border-amo-border py-3">
                <Slider two value={(get('product', a) === 'none' ? 'none' : 'all') as Scope} onChange={(v) => set('product', a, v)} />
              </td>
            ))}
            {legend2}
          </tr>
          {rows.map((id) => {
            const s = refs.stage(id);
            if (!s) return null;
            const isSpecial = special.includes(id);
            return (
              <tr key={id} className="border-b border-amo-border transition hover:bg-gray-50">
                <td className="px-4 py-2">
                  <div className="text-[11px] text-amo-muted">{refs.pipeline(s.pipeline_id)?.name}</div>
                  <div className="flex items-center gap-1">
                    <span className={clsx('truncate rounded-md px-1.5', isSpecial && 'stage-chip')} style={{ background: isSpecial ? s.color : undefined }}>{s.name}</span>
                    {isSpecial && (
                      <button className="text-xs text-red-500" title="Убрать особые права" onClick={() => { const n = { ...stageRights }; delete n[String(id)]; onStageChange(n); }}>×</button>
                    )}
                  </div>
                </td>
                <td className="border-l border-amo-border" />
                {(['view', 'edit', 'delete'] as const).map((k) => (
                  <td key={k} className="border-l border-amo-border py-2">
                    <Slider two value={sr(id)[k] ? 'all' : 'none'} onChange={(v) => setSr(id, k, v === 'all')} />
                  </td>
                ))}
                <td className="border-l border-amo-border" />
                {legend2}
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
    </div>
    {/* Доступ */}
    <div className="overflow-hidden rounded-xl border border-amo-border bg-white">
      {ACCESS_RIGHTS.map(([k, l, hint]) => (
        <label key={k} className="flex cursor-pointer items-center gap-3 border-b border-amo-border px-4 py-3 text-sm transition last:border-b-0 hover:bg-gray-50">
          <input type="checkbox" className="h-4 w-4 accent-amo-blue" checked={extra[k] ?? (k === 'mail' || k === 'files')} onChange={(e) => onChange({ ...rights, extra: { ...extra, [k]: e.target.checked } as any })} />
          <span>{l}</span>
          {hint && <span className="text-amo-muted">({hint})</span>}
        </label>
      ))}
    </div>
    {/* Массовые действия — әр бөлім үшін (amo-дағыдай) */}
    <div className="overflow-hidden rounded-xl border border-amo-border bg-white">
      <div className="border-b border-amo-border px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-amo-muted">Массовые действия</div>
      <div className="grid sm:grid-cols-2">
        {BULK_RIGHTS.map(([k, l]) => (
          <label key={k} className="flex cursor-pointer items-center gap-3 border-b border-amo-border px-4 py-2.5 text-sm transition hover:bg-gray-50">
            <input type="checkbox" className="h-4 w-4 accent-amo-blue" checked={extra[k] ?? true} onChange={(e) => onChange({ ...rights, extra: { ...extra, [k]: e.target.checked } as any })} />
            Доступ к массовому действию «{l}»
          </label>
        ))}
      </div>
    </div>
    </div>
  );
}
