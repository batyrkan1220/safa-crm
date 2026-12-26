'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { AutoMore } from '../AutoMore';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
/** before/after — мәтін бойынша іздеу; beforeIn/afterIn — нақты мән (менеджер id немесе этап id) */
interface EF { period: string; users: string[]; entities: string[]; types: string[]; before: string; after: string; beforeIn: string[]; afterIn: string[] }
const EMPTY_EF: EF = { period: '', users: [], entities: [], types: [], before: '', after: '', beforeIn: [], afterIn: [] };

/** Дайын сүзгілер: [кілт, атауы, кезең, түрлер] */
const PRESETS: [string, string, string, string[]][] = [
  ['all', 'Все события', '', []],
  ['mine', 'Мои события', '', []],
  ['today', 'События за сегодня', 'today', []],
  ['yesterday', 'События за вчера', 'yesterday', []],
  ['month', 'События за месяц', 'month', []],
  ['resp', 'Смена ответственного', 'month', ['responsible_changed']],
  ['stage', 'Смена этапа', 'month', ['stage_changed']],
  ['calls', 'Звонки', 'month', ['incoming_call', 'outgoing_call']],
  ['msgs', 'Сообщения', 'month', ['incoming_message', 'outgoing_message']],
  ['fields', 'Изменения полей', 'month', ['field_changed']],
  ['del', 'Удаления', 'month', ['deleted', 'hard_deleted']],
];

const TYPE_COLOR: Record<string, string> = {
  responsible_changed: '#8B5CF6', stage_changed: '#2563EB', field_changed: '#64748B', created: '#16A34A', deleted: '#DC2626', hard_deleted: '#991B1B',
  incoming_call: '#0EA5E9', outgoing_call: '#0284C7', incoming_message: '#22C55E', outgoing_message: '#15803D', note_added: '#F59E0B', task_completed: '#14B8A6',
};
const color = (t: string) => TYPE_COLOR[t] ?? '#94A3B8';

/** Журналдағы jsonb мәннің before_text/after_text-тегі түрі: uuid → "uuid", сан → 123 */
const asText = (kind: 'user' | 'stage', v: string) => (kind === 'user' ? JSON.stringify(v) : String(v));

/** «События» — барлық әрекеттер журналы + нақты деректер бойынша талдау */
export function EventsReport() {
  const refs = useRefs();
  const [preset, setPreset] = useState('all');
  const [f, setF] = useState<EF>(EMPTY_EF);
  const [d, setD] = useState<EF>(EMPTY_EF);
  const [rows, setRows] = useState<CrmEvent[]>([]);
  const [sum, setSum] = useState<any>(null);
  const [page, setPage] = useState(0);
  const [panel, setPanel] = useState(false);
  const [more, setMore] = useState(false);
  const seq = useRef(0);

  /** Мәндер сүзгісінің түрі: тек «Ответственный» → менеджерлер, тек «Этап» → этаптар, әйтпесе мәтін */
  const valKind = (types: string[]): 'user' | 'stage' | 'text' =>
    types.length === 1 && types[0] === 'responsible_changed' ? 'user' : types.length === 1 && types[0] === 'stage_changed' ? 'stage' : 'text';

  const query = useMemo(() => {
    const p = PRESETS.find(([k]) => k === preset);
    const per = f.period || p?.[2] || '';
    const [a, b] = per ? periodRange(per) : [null, null];
    const kind = valKind(f.types);
    return {
      from: a?.toISOString() ?? null,
      to: b?.toISOString() ?? null,
      users: preset === 'mine' ? [refs.me.id] : f.users.length ? f.users : null,
      entities: f.entities.length ? f.entities : null,
      types: f.types.length ? f.types : null,
      before: kind === 'text' && f.before ? f.before : null,
      after: kind === 'text' && f.after ? f.after : null,
      beforeIn: kind !== 'text' && f.beforeIn.length ? f.beforeIn.map((v) => asText(kind, v)) : null,
      afterIn: kind !== 'text' && f.afterIn.length ? f.afterIn.map((v) => asText(kind, v)) : null,
    };
  }, [f, preset, refs.me.id]);

  const load = useCallback(
    async (p = 0) => {
      const my = p === 0 ? ++seq.current : seq.current;
      const Q = query;
      let q: any = sb().from('events').select('*');
      if (Q.from) q = q.gte('created_at', Q.from);
      if (Q.to) q = q.lte('created_at', Q.to);
      if (Q.users) q = q.in('author_id', Q.users);
      if (Q.entities) q = q.in('entity', Q.entities);
      if (Q.types) q = q.in('type', Q.types);
      if (Q.before) q = q.ilike('before_text', `%${Q.before}%`);
      if (Q.after) q = q.ilike('after_text', `%${Q.after}%`);
      if (Q.beforeIn) q = q.in('before_text', Q.beforeIn);
      if (Q.afterIn) q = q.in('after_text', Q.afterIn);
      if (p === 0) {
        setSum(null);
        sb().rpc('events_summary', {
          p_from: Q.from, p_to: Q.to, p_users: Q.users, p_entities: Q.entities, p_types: Q.types,
          p_before: Q.before, p_after: Q.after, p_before_in: Q.beforeIn, p_after_in: Q.afterIn,
        }).then(({ data }: { data: any }) => { if (my === seq.current) setSum(data ?? null); });
      }
      const { data } = await q.order('created_at', { ascending: false }).range(p * PAGE, p * PAGE + PAGE - 1);
      if (my !== seq.current) return;
      setRows((r) => (p === 0 ? data ?? [] : [...r, ...(data ?? [])]));
      setMore((data ?? []).length === PAGE);
      setPage(p);
    },
    [query],
  );
  useEffect(() => { load(0); }, [load]);

  const stageLabel = (id: unknown) => {
    const s = refs.stage(Number(id));
    return s ? `${refs.pipeline(s.pipeline_id)?.name ?? ''} · ${s.name}` : String(id ?? '—');
  };
  const userChip = (id: unknown) => {
    const name = id ? refs.userName(String(id)) : '—';
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-100 text-[10px] font-bold text-violet-700">{name.slice(0, 1).toUpperCase()}</span>
        <span className="truncate">{name}</span>
      </span>
    );
  };
  const val = (e: CrmEvent, v: unknown) => {
    if (v === null || v === undefined || v === '') return <span className="text-amo-muted">—</span>;
    if (e.type === 'stage_changed') {
      const s = refs.stage(Number(v));
      return s ? (
        <span className="inline-flex gap-1">
          <StagePill name={refs.pipeline(s.pipeline_id)?.name ?? ''} color="#fff" />
          <StagePill name={s.name} color={s.color} />
        </span>
      ) : String(v);
    }
    if (e.type === 'responsible_changed') return userChip(v);
    if (e.type === 'created' && typeof v === 'object') return '';
    if (typeof v === 'boolean') return v ? 'Да' : 'Нет';
    if (Array.isArray(v)) return v.join(', ');
    return typeof v === 'object' ? JSON.stringify(v).slice(0, 80) : String(v);
  };
  const link = (entity: string, id: number | null) =>
    !id ? null : entity === 'lead' ? `/leads/${id}` : entity === 'contact' ? `/contacts/${id}` : entity === 'company' ? `/companies/${id}` : entity === 'conversation' ? `/imbox` : null;
  const fieldName = (fl: string | null) => {
    if (!fl) return '';
    const code = fl.split('.')[1];
    return code ? refs.fields.find((x) => (x.code ?? String(x.id)) === code)?.name ?? code : fl;
  };

  function applyF(x: EF) {
    const kind = valKind(x.types);
    setF({ ...x, before: x.before.trim(), after: x.after.trim(), beforeIn: kind === 'text' ? [] : x.beforeIn, afterIn: kind === 'text' ? [] : x.afterIn });
    setPanel(false);
  }
  /** Талдау блогынан бір басумен сүзу */
  function drill(patch: Partial<EF>) {
    const next = { ...f, ...patch };
    setD(next);
    setF(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function exportCsv() {
    const plain = (e: CrmEvent, v: unknown) =>
      v === null || v === undefined ? '' : e.type === 'responsible_changed' ? refs.userName(String(v)) : e.type === 'stage_changed' ? stageLabel(v) : typeof v === 'object' ? JSON.stringify(v) : String(v);
    downloadCsv('events.csv', [
      ['Дата', 'Автор', 'Объект', 'Название', 'Событие', 'Поле', 'Значение до', 'Значение после'],
      ...rows.map((e) => [dt(e.created_at), e.author_id ? refs.userName(e.author_id) : 'Робот', ENTITY_LABELS[e.entity] ?? e.entity, e.entity_name, EVENT_LABELS[e.type] ?? e.type, fieldName(e.field), plain(e, e.value_before), plain(e, e.value_after)]),
    ]);
  }

  const dKind = valKind(d.types);
  const userOpts = refs.profiles.map((p) => [p.id, p.full_name] as [string, string]);
  const stageOpts = refs.pipelines.flatMap((p: any) => refs.stagesOf(p.id).map((s: any) => [String(s.id), `${p.name} · ${s.name}`] as [string, string]));
  const presetName = PRESETS.find(([k]) => k === preset)?.[1];
  const total = sum?.total ?? 0;

  return (
    <StatsShell
      title={
        <button onClick={() => { setD(f); setPanel((p) => !p); }} className="normal-case">
          🔍 Фильтр: {presetName} <span className="ml-4 text-sm font-normal text-amo-muted">{total.toLocaleString('ru-RU')} событий</span>
        </button>
      }
      actions={refs.scope('lead', 'export') !== 'none' ? <Button onClick={exportCsv}>Экспорт</Button> : undefined}
    >
      {panel && (
        <div className="mb-4 flex rounded-xl border bg-white">
          <div className="w-60 border-r py-2">
            {PRESETS.map(([k, l, per, types]) => (
              <button
                key={k}
                onClick={() => { setPreset(k); applyF({ ...EMPTY_EF, period: per, types }); }}
                className={clsx('block w-full px-5 py-2 text-left text-sm hover:bg-gray-50', preset === k && 'font-semibold text-amo-blue')}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="grid flex-1 grid-cols-2 content-start gap-2 p-4" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') applyF(d); }}>
            <Select value={d.period} onChange={(e) => setD({ ...d, period: e.target.value })} placeholder="За все время" options={PERIOD_OPTIONS} />
            <MultiSelect placeholder="Кто сделал (автор)" options={userOpts} value={d.users} onChange={(v) => setD({ ...d, users: v })} />
            <MultiSelect placeholder="Все сущности" options={[['lead', 'Сделки'], ['contact', 'Контакты'], ['conversation', 'Беседы'], ['file', 'Файлы'], ['user', 'Пользователи'], ['pipeline', 'Воронки'], ['stage', 'Этапы'], ['automation', 'Триггеры']]} value={d.entities} onChange={(v) => setD({ ...d, entities: v })} />
            <MultiSelect placeholder="Типы событий" options={Object.entries(EVENT_LABELS)} value={d.types} onChange={(v) => setD({ ...d, types: v, beforeIn: [], afterIn: [] })} />
            {dKind === 'user' ? (
              <>
                <MultiSelect placeholder="Был ответственный (до)" options={userOpts} value={d.beforeIn} onChange={(v) => setD({ ...d, beforeIn: v })} />
                <MultiSelect placeholder="Стал ответственный (после)" options={userOpts} value={d.afterIn} onChange={(v) => setD({ ...d, afterIn: v })} />
              </>
            ) : dKind === 'stage' ? (
              <>
                <MultiSelect placeholder="Этап до" options={stageOpts} value={d.beforeIn} onChange={(v) => setD({ ...d, beforeIn: v })} />
                <MultiSelect placeholder="Этап после" options={stageOpts} value={d.afterIn} onChange={(v) => setD({ ...d, afterIn: v })} />
              </>
            ) : (
              <>
                <Input placeholder="Значение до (текст)" value={d.before} onChange={(e) => setD({ ...d, before: e.target.value })} />
                <Input placeholder="Значение после (текст)" value={d.after} onChange={(e) => setD({ ...d, after: e.target.value })} />
              </>
            )}
            {dKind === 'text' && <div className="col-span-2 -mt-1 text-xs text-amo-muted">Выберите один тип «Ответственный изменен» или «Изменение этапа» — и вместо текста появится выбор менеджеров или этапов.</div>}
            <div className="col-span-2 mt-1 flex gap-2 border-t pt-3">
              <Button variant="primary" onClick={() => applyF(d)}>Применить</Button>
              <Button onClick={() => setD(EMPTY_EF)}>Сбросить</Button>
            </div>
          </div>
        </div>
      )}

      <Summary sum={sum} refs={refs} userChip={userChip} stageLabel={stageLabel} link={link} fieldName={fieldName} drill={drill} />

      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="amo-table">
          <thead>
            <tr>
              <th>Дата</th><th>Автор</th><th>Объект</th><th>Название</th><th>Событие</th><th>Значение до</th><th></th><th>Значение после</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => {
              const href = link(e.entity, e.entity_id);
              return (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">{dt(e.created_at)}</td>
                  <td className="whitespace-nowrap">{e.author_id ? refs.userName(e.author_id) : <span className="text-amo-muted">Робот</span>}</td>
                  <td className="whitespace-nowrap">{ENTITY_LABELS[e.entity] ?? e.entity}</td>
                  <td className="max-w-[220px] truncate">{href ? <Link href={href} className="link">{e.entity_name || `#${e.entity_id}`}</Link> : e.entity_name}</td>
                  <td className="whitespace-nowrap">
                    <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: color(e.type) }} />
                    {EVENT_LABELS[e.type] ?? e.type}{e.field ? ` «${fieldName(e.field)}»` : ''}
                  </td>
                  <td className="max-w-[240px] truncate">{val(e, e.value_before)}</td>
                  <td className="text-amo-muted">{e.value_before != null || e.value_after != null ? '→' : ''}</td>
                  <td className="max-w-[240px] truncate">{val(e, e.value_after)}</td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr><td colSpan={8} className="py-10 text-center text-amo-muted">Событий не найдено — измените период или фильтр</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <AutoMore hasMore={more} count={rows.length} onMore={() => load(page + 1)} />
    </StatsShell>
  );
}

/** Нақты деректер бойынша талдау: түрлер, сотрудниктер, күндер, ауысулар */
function Summary({ sum, refs, userChip, stageLabel, link, fieldName, drill }: {
  sum: any; refs: any; userChip: (id: unknown) => React.ReactNode; stageLabel: (id: unknown) => string;
  link: (entity: string, id: number | null) => string | null; fieldName: (f: string | null) => string; drill: (p: Partial<EF>) => void;
}) {
  if (!sum) return <div className="mb-4 h-28 animate-pulse rounded-xl border bg-white" />;
  const byType = new Map<string, number>((sum.by_type ?? []).map((x: any) => [x.type, Number(x.n)]));
  const n = (...t: string[]) => t.reduce((s, k) => s + (byType.get(k) ?? 0), 0);
  const kpis: [string, number, string[]][] = [
    ['Всего событий', Number(sum.total ?? 0), []],
    ['Смен ответственного', n('responsible_changed'), ['responsible_changed']],
    ['Смен этапа', n('stage_changed'), ['stage_changed']],
    ['Звонков', n('incoming_call', 'outgoing_call'), ['incoming_call', 'outgoing_call']],
    ['Сообщений', n('incoming_message', 'outgoing_message'), ['incoming_message', 'outgoing_message']],
    ['Новых объектов', n('created'), ['created']],
  ];
  const maxType = Math.max(1, ...(sum.by_type ?? []).map((x: any) => Number(x.n)));
  const maxAuth = Math.max(1, ...(sum.by_author ?? []).map((x: any) => Number(x.n)));
  const days: any[] = sum.by_day ?? [];
  const maxDay = Math.max(1, ...days.map((x) => Number(x.n)));
  const transfers: any[] = sum.transfers ?? [];
  const moves: any[] = sum.stage_moves ?? [];
  const fields: any[] = sum.fields ?? [];
  const top: any[] = sum.top_reassigned ?? [];
  const tby: any[] = sum.transfer_by_author ?? [];

  return (
    <div className="mb-4 space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map(([label, v, types]) => (
          <button key={label} onClick={() => types.length && drill({ types, beforeIn: [], afterIn: [], before: '', after: '' })} className={clsx('rounded-xl border bg-white p-4 text-left transition', types.length && 'hover:border-amo-blue hover:shadow-sm')}>
            <div className="text-xs text-amo-muted">{label}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{v.toLocaleString('ru-RU')}</div>
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Box title="По типам событий">
          {(sum.by_type ?? []).slice(0, 12).map((x: any) => (
            <Bar key={x.type} label={EVENT_LABELS[x.type] ?? x.type} n={Number(x.n)} max={maxType} color={color(x.type)} onClick={() => drill({ types: [x.type], beforeIn: [], afterIn: [] })} />
          ))}
        </Box>
        <Box title="Кто что делал (авторы)">
          {(sum.by_author ?? []).slice(0, 12).map((x: any) => (
            <Bar key={x.author_id ?? 'robot'} label={x.author_id ? refs.userName(x.author_id) : 'Робот / система'} n={Number(x.n)} max={maxAuth} color="#2563EB" onClick={() => x.author_id && drill({ users: [x.author_id] })} />
          ))}
        </Box>
        <Box title="По дням">
          {days.length ? (
            <div className="flex h-40 items-end gap-[3px]">
              {days.map((x) => (
                <div key={x.d} className="group relative flex-1" title={`${new Date(x.d).toLocaleDateString('ru-RU')}: ${x.n}`}>
                  <div className="rounded-t bg-amo-blue/70 transition group-hover:bg-amo-blue" style={{ height: `${Math.max(3, (Number(x.n) / maxDay) * 150)}px` }} />
                </div>
              ))}
            </div>
          ) : <Empty />}
          {days.length > 0 && <div className="mt-1 flex justify-between text-[11px] text-amo-muted"><span>{new Date(days[0].d).toLocaleDateString('ru-RU')}</span><span>{new Date(days[days.length - 1].d).toLocaleDateString('ru-RU')}</span></div>}
        </Box>
      </div>

      {transfers.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Box title="Передачи: от кого → кому" className="lg:col-span-2">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-amo-muted"><th className="py-1 font-normal">Был ответственный</th><th></th><th className="font-normal">Стал ответственный</th><th className="text-right font-normal">Раз</th><th className="text-right font-normal">Объектов</th></tr></thead>
              <tbody>
                {transfers.slice(0, 20).map((x, i) => (
                  <tr key={i} onClick={() => drill({ types: ['responsible_changed'], beforeIn: x.from ? [x.from] : [], afterIn: x.to ? [x.to] : [] })} className="cursor-pointer border-t hover:bg-gray-50">
                    <td className="max-w-[200px] py-1.5">{userChip(x.from)}</td>
                    <td className="px-2 text-amo-muted">→</td>
                    <td className="max-w-[200px]">{userChip(x.to)}</td>
                    <td className="text-right font-semibold tabular-nums">{x.n}</td>
                    <td className="text-right tabular-nums text-amo-muted">{x.objects}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Box>
          <div className="space-y-4">
            <Box title="Кто передаёт чаще">
              {tby.map((x) => <Bar key={x.author_id ?? 'r'} label={x.author_id ? refs.userName(x.author_id) : 'Робот / триггер'} n={Number(x.n)} max={Math.max(1, ...tby.map((y) => Number(y.n)))} color="#8B5CF6" onClick={() => x.author_id && drill({ types: ['responsible_changed'], users: [x.author_id] })} />)}
            </Box>
            {top.length > 0 && (
              <Box title="Чаще всего меняли ответственного">
                {top.map((x) => {
                  const href = link(x.entity, x.entity_id);
                  return (
                    <div key={`${x.entity}${x.entity_id}`} className="flex items-center justify-between gap-2 border-t py-1.5 text-sm first:border-0">
                      {href ? <Link href={href} className="link truncate">{x.name || `#${x.entity_id}`}</Link> : <span className="truncate">{x.name}</span>}
                      <span className="shrink-0 text-xs text-amo-muted">{x.n} раз · сейчас: {refs.userName(x.last_to)}</span>
                    </div>
                  );
                })}
              </Box>
            )}
          </div>
        </div>
      )}

      {(moves.length > 0 || fields.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-3">
          {moves.length > 0 && (
            <Box title="Переходы по этапам" className="lg:col-span-2">
              <table className="w-full text-sm">
                <tbody>
                  {moves.slice(0, 15).map((x, i) => {
                    const a = refs.stage(Number(x.from)), b = refs.stage(Number(x.to));
                    return (
                      <tr key={i} onClick={() => drill({ types: ['stage_changed'], beforeIn: x.from ? [x.from] : [], afterIn: x.to ? [x.to] : [] })} className="cursor-pointer border-t first:border-0 hover:bg-gray-50">
                        <td className="py-1.5">{a ? <StagePill name={a.name} color={a.color} /> : <span className="text-amo-muted">{stageLabel(x.from)}</span>}</td>
                        <td className="px-2 text-amo-muted">→</td>
                        <td>{b ? <StagePill name={b.name} color={b.color} /> : <span className="text-amo-muted">{stageLabel(x.to)}</span>}</td>
                        <td className="text-xs text-amo-muted">{b ? refs.pipeline(b.pipeline_id)?.name : ''}</td>
                        <td className="text-right font-semibold tabular-nums">{x.n}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Box>
          )}
          {fields.length > 0 && (
            <Box title="Какие поля меняют чаще">
              {fields.map((x) => <Bar key={x.field} label={fieldName(x.field)} n={Number(x.n)} max={Math.max(1, ...fields.map((y) => Number(y.n)))} color="#64748B" onClick={() => drill({ types: ['field_changed'] })} />)}
            </Box>
          )}
        </div>
      )}
    </div>
  );
}

function Box({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={clsx('rounded-xl border bg-white p-4', className)}>
      <div className="mb-3 text-sm font-semibold">{title}</div>
      {children}
    </div>
  );
}

function Bar({ label, n, max, color: c, onClick }: { label: string; n: number; max: number; color: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} className="group mb-1.5 block w-full text-left">
      <div className="flex justify-between gap-2 text-[13px]">
        <span className="truncate group-hover:text-amo-blue">{label}</span>
        <span className="shrink-0 font-semibold tabular-nums">{n.toLocaleString('ru-RU')}</span>
      </div>
      <div className="mt-0.5 h-1.5 rounded-full bg-gray-100">
        <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, (n / max) * 100)}%`, background: c }} />
      </div>
    </button>
  );
}

function Empty() {
  return <div className="py-6 text-center text-sm text-amo-muted">Нет данных</div>;
}
