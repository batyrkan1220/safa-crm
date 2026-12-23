'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { AutoMore } from '../AutoMore';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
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
interface EF { period: string; users: string[]; entities: string[]; types: string[]; before: string; after: string }
const EMPTY_EF: EF = { period: '', users: [], entities: [], types: [], before: '', after: '' };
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
  /** Қолданылған сүзгі (тізім осы бойынша жүктеледі) */
  const [f, setF] = useState<EF>(EMPTY_EF);
  /** Панельдегі жоба: «Применить» басқанда ғана f-ке көшеді */
  const [d, setD] = useState<EF>(EMPTY_EF);
  const { period, users, entities, types, before, after } = f;
  const [rows, setRows] = useState<CrmEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [panel, setPanel] = useState(false);

  const [more, setMore] = useState(false);
  const seq = useRef(0);
  const load = useCallback(
    async (p = 0) => {
      const my = p === 0 ? ++seq.current : seq.current;
      const build = (q: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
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
      return q;
      };
      // Жалпы санды тізіммен қатар сұраймыз (бірінен соң бірі емес) — бет тезірек толады
      if (p === 0) {
        build(sb().from('events').select('id', { count: 'exact', head: true })).then(({ count }: { count: number | null }) => {
          if (my === seq.current) setTotal(count ?? 0);
        });
      }
      const { data } = await build(sb().from('events').select('*')).order('created_at', { ascending: false }).range(p * PAGE, p * PAGE + PAGE - 1);
      if (my !== seq.current) return;
      setRows((r) => (p === 0 ? data ?? [] : [...r, ...(data ?? [])]));
      setMore((data ?? []).length === PAGE);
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

  function applyF(x: EF) {
    setF({ ...x, before: x.before.trim(), after: x.after.trim() });
    setPanel(false);
  }

  function exportCsv() {
    downloadCsv('events.csv', [
      ['Дата', 'Автор', 'Объект', 'Название', 'Событие', 'Поле', 'Значение до', 'Значение после'],
      ...rows.map((e) => [dt(e.created_at), e.author_id ? refs.userName(e.author_id) : 'Robot', ENTITY_LABELS[e.entity] ?? e.entity, e.entity_name, EVENT_LABELS[e.type] ?? e.type, fieldName(e.field), JSON.stringify(e.value_before ?? ''), JSON.stringify(e.value_after ?? '')]),
    ]);
  }

  return (
    <StatsShell
      title={
        <button onClick={() => { setD(f); setPanel((p) => !p); }} className="normal-case">
          🔍 Фильтр: {PRESETS.find(([k]) => k === preset)?.[1]} <span className="ml-4 text-sm font-normal text-amo-muted">{total} событий</span>
        </button>
      }
      actions={refs.scope('lead', 'export') !== 'none' ? <Button onClick={exportCsv}>Экспорт</Button> : undefined}
    >
      {panel && (
        <div className="mb-4 flex rounded border bg-white">
          <div className="w-56 border-r py-2">
            {PRESETS.map(([k, l]) => (
              <button key={k} onClick={() => { setPreset(k); applyF(d); }} className={clsx('block w-full px-5 py-2 text-left text-sm hover:bg-gray-50', preset === k && 'font-semibold text-amo-blue')}>
                {l}
              </button>
            ))}
          </div>
          <div
            className="grid flex-1 grid-cols-2 content-start gap-2 p-4"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') applyF(d); }}
          >
            <Select value={d.period} onChange={(e) => setD({ ...d, period: e.target.value })} placeholder="За все время" options={PERIOD_OPTIONS} />
            <MultiSelect placeholder="Менеджеры" options={refs.profiles.map((p) => [p.id, p.full_name])} value={d.users} onChange={(v) => setD({ ...d, users: v })} />
            <MultiSelect placeholder="Все сущности" options={[['lead', 'Сделки'], ['contact', 'Контакты'], ['conversation', 'Беседы'], ['file', 'Файлы'], ['user', 'Пользователи'], ['pipeline', 'Воронки'], ['stage', 'Этапы'], ['automation', 'Триггеры']]} value={d.entities} onChange={(v) => setD({ ...d, entities: v })} />
            <MultiSelect placeholder="Типы событий" options={Object.entries(EVENT_LABELS)} value={d.types} onChange={(v) => setD({ ...d, types: v })} />
            <Input placeholder="Значение до" value={d.before} onChange={(e) => setD({ ...d, before: e.target.value })} />
            <Input placeholder="Значение после" value={d.after} onChange={(e) => setD({ ...d, after: e.target.value })} />
            <div className="col-span-2 mt-1 flex gap-2 border-t pt-3">
              <Button variant="primary" onClick={() => applyF(d)}>Применить</Button>
              <Button onClick={() => setD(EMPTY_EF)}>Сбросить</Button>
            </div>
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
      <AutoMore hasMore={more} count={rows.length} onMore={() => load(page + 1)} />
    </StatsShell>
  );
}
