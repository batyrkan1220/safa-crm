'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { downloadCsv } from '@/lib/crud';
import { dt, periodRange, PERIOD_OPTIONS } from '@/lib/format';
import { ENTITY_LABELS, EVENT_LABELS, type CrmEvent } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { Button, Input, Select, StagePill } from '../ui';
import { StatsShell } from './StatsShell';

const PAGE = 100;
const PRESETS: [string, string][] = [
  ['all', 'Все события'],
  ['mine', 'Мои события'],
  ['today', 'События за сегодня'],
  ['yesterday', 'События за вчера'],
  ['month', 'События за месяц'],
];

/** Список событий — barlyq audit-журнал (Supabase events кестесі) */
export function EventsReport() {
  const refs = useRefs();
  const [preset, setPreset] = useState('all');
  const [period, setPeriod] = useState('');
  const [users, setUsers] = useState<string[]>([]);
  const [entities, setEntities] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState('');
  const [rows, setRows] = useState<CrmEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [panel, setPanel] = useState(false);

  const load = useCallback(
    async (p = 0) => {
      let q = sb().from('events').select('*', { count: 'exact' });
      const per = preset === 'today' || preset === 'yesterday' || preset === 'month' ? preset : period;
      if (per) {
        const [a, b] = periodRange(per);
        q = q.gte('created_at', a.toISOString()).lte('created_at', b.toISOString());
      }
      if (preset === 'mine') q = q.eq('author_id', refs.me.id);
      if (users.length) q = q.in('author_id', users);
      if (entities.length) q = q.in('entity', entities);
      if (types.length) q = q.in('type', types);
      if (before) q = q.ilike('before_text', `%${before}%`);
      if (after) q = q.ilike('after_text', `%${after}%`);
      const { data, count } = await q.order('created_at', { ascending: false }).range(p * PAGE, p * PAGE + PAGE - 1);
      setRows((r) => (p === 0 ? data ?? [] : [...r, ...(data ?? [])]));
      setTotal(count ?? 0);
      setPage(p);
    },
    [preset, period, users, entities, types, before, after, refs.me.id],
  );

  useEffect(() => {
    load(0);
  }, [load]);

  const val = (e: CrmEvent, v: unknown) => {
    if (v === null || v === undefined) return '';
    if (e.type === 'stage_changed') {
      const s = refs.stage(Number(v));
      return s ? (
        <span className="inline-flex gap-1">
          <StagePill name={refs.pipeline(s.pipeline_id)?.name ?? ''} color="#fff" />
          <StagePill name={s.name} color={s.color} />
        </span>
      ) : String(v);
    }
    if (e.type === 'responsible_changed') return refs.userName(String(v));
    if (e.type === 'created' && typeof v === 'object') return '';
    return typeof v === 'object' ? JSON.stringify(v).slice(0, 80) : String(v);
  };
  const link = (e: CrmEvent) =>
    e.entity === 'lead' ? `/leads/${e.entity_id}` : e.entity === 'contact' ? `/contacts/${e.entity_id}` : e.entity === 'company' ? `/companies/${e.entity_id}` : e.entity === 'conversation' ? `/imbox` : null;
  const fieldName = (f: string | null) => {
    if (!f) return '';
    const code = f.split('.')[1];
    return code ? refs.fields.find((x) => (x.code ?? String(x.id)) === code)?.name ?? code : f;
  };

  function exportCsv() {
    downloadCsv('events.csv', [
      ['Дата', 'Автор', 'Объект', 'Название', 'Событие', 'Поле', 'Значение до', 'Значение после'],
      ...rows.map((e) => [dt(e.created_at), e.author_id ? refs.userName(e.author_id) : 'Robot', ENTITY_LABELS[e.entity] ?? e.entity, e.entity_name, EVENT_LABELS[e.type] ?? e.type, fieldName(e.field), JSON.stringify(e.value_before ?? ''), JSON.stringify(e.value_after ?? '')]),
    ]);
  }

  return (
    <StatsShell
      title={
        <button onClick={() => setPanel((p) => !p)} className="normal-case">
          🔍 Фильтр: {PRESETS.find(([k]) => k === preset)?.[1]} <span className="ml-4 text-sm font-normal text-amo-muted">{total} событий</span>
        </button>
      }
      actions={<Button onClick={exportCsv}>Экспорт</Button>}
    >
      {panel && (
        <div className="mb-4 flex rounded border bg-white">
          <div className="w-56 border-r py-2">
            {PRESETS.map(([k, l]) => (
              <button key={k} onClick={() => setPreset(k)} className={clsx('block w-full px-5 py-2 text-left text-sm hover:bg-gray-50', preset === k && 'font-semibold text-amo-blue')}>
                {l}
              </button>
            ))}
          </div>
          <div className="grid flex-1 grid-cols-2 gap-2 p-4">
            <Select value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="За все время" options={PERIOD_OPTIONS} />
            <MultiSelect placeholder="Менеджеры" options={refs.profiles.map((p) => [p.id, p.full_name])} value={users} onChange={setUsers} />
            <MultiSelect placeholder="Все сущности" options={[['lead', 'Сделки'], ['contact', 'Контакты'], ['company', 'Компании'], ['task', 'Задачи'], ['conversation', 'Беседы'], ['file', 'Файлы'], ['user', 'Пользователи'], ['pipeline', 'Воронки'], ['stage', 'Этапы'], ['automation', 'Триггеры']]} value={entities} onChange={setEntities} />
            <MultiSelect placeholder="Типы событий" options={Object.entries(EVENT_LABELS)} value={types} onChange={setTypes} />
            <Input placeholder="Значение до" value={before} onChange={(e) => setBefore(e.target.value)} />
            <Input placeholder="Значение после" value={after} onChange={(e) => setAfter(e.target.value)} />
          </div>
        </div>
      )}
      <table className="amo-table">
        <thead>
          <tr>
            <th>Дата</th><th>Автор</th><th>Объект</th><th>Название</th><th>Событие</th><th>Значение до</th><th>Значение после</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap">{dt(e.created_at)}</td>
              <td>{e.author_id ? refs.userName(e.author_id) : 'Robot'}</td>
              <td>{link(e) ? <Link href={link(e)!} className="link">{ENTITY_LABELS[e.entity] ?? e.entity}</Link> : ENTITY_LABELS[e.entity] ?? e.entity}</td>
              <td className="max-w-[200px] truncate">{e.entity_name}</td>
              <td>{EVENT_LABELS[e.type] ?? e.type}{e.field ? ` «${fieldName(e.field)}»` : ''}</td>
              <td className="max-w-[220px] truncate">{val(e, e.value_before)}</td>
              <td className="max-w-[220px] truncate">{val(e, e.value_after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length < total && (
        <div className="py-4 text-center">
          <Button onClick={() => load(page + 1)}>Показать ещё</Button>
        </div>
      )}
    </StatsShell>
  );
}
