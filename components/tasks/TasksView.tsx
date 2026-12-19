'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { downloadCsv } from '@/lib/crud';
import { dt, periodRange, PERIOD_OPTIONS, time } from '@/lib/format';
import type { Task } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { Button, Dropdown, Input, MenuItem, Modal, Select, Textarea } from '../ui';
import { IconDots, IconKanban, IconList, IconSearch } from '../icons';

type View = 'kanban' | 'list' | 'day' | 'week' | 'month';
interface TF {
  preset: 'mine' | 'overdue' | 'done' | 'all' | 'deleted';
  q?: string;
  period?: string;
  periodField?: 'created' | 'closed' | 'due';
  types?: number[];
  statuses?: string[];
  responsible?: string[];
  authors?: string[];
  stageIds?: number[];
}
const PRESETS: [TF['preset'], string][] = [
  ['mine', 'Только мои задачи'],
  ['overdue', 'Просроченные задачи'],
  ['done', 'Выполненные задачи'],
  ['all', 'Все задачи'],
  ['deleted', 'Удаленные'],
];

type Row = Task & { parentName?: string };

export function TasksView() {
  const refs = useRefs();
  const [view, setView] = useState<View>('kanban');
  const [filter, setFilter] = useState<TF>({ preset: 'mine', responsible: [refs.me.id] });
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState(new Date());
  const [filterOpen, setFilterOpen] = useState(false);
  const [edit, setEdit] = useState<Partial<Task> | null>(null);
  const [typesOpen, setTypesOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  const range = useMemo(() => {
    const s = new Date(cursor);
    s.setHours(0, 0, 0, 0);
    const e = new Date(s);
    if (view === 'day') e.setDate(e.getDate() + 1);
    if (view === 'week') {
      s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
      e.setTime(s.getTime());
      e.setDate(e.getDate() + 7);
    }
    if (view === 'month') {
      s.setDate(1);
      s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
      e.setTime(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1).getTime());
      e.setDate(e.getDate() + ((7 - ((e.getDay() + 6) % 7)) % 7));
    }
    return [s, e] as const;
  }, [cursor, view]);

  const reqSeq = useRef(0);
  const load = useCallback(async () => {
    const my = ++reqSeq.current;
    const supabase = sb();
    let q = supabase.from('tasks').select('*', { count: 'exact' });
    q = filter.preset === 'deleted' ? q.not('deleted_at', 'is', null) : q.is('deleted_at', null);
    if (filter.preset === 'done') q = q.eq('is_completed', true);
    else if (filter.preset !== 'all' && filter.preset !== 'deleted') q = q.eq('is_completed', false);
    if (filter.preset === 'overdue') q = q.lt('due_at', new Date().toISOString());
    if (filter.responsible?.length) q = q.in('responsible_id', filter.responsible);
    if (filter.authors?.length) q = q.in('created_by', filter.authors);
    if (filter.types?.length) q = q.in('type_id', filter.types);
    const term = filter.q?.trim().replace(/[%,()*]/g, ' ');
    if (term) {
      // Задача мәтіні + байланысқан сделка/контакт/компания аты, поля мәндері, телефон
      const like = `%${term}%`;
      const [l, c, co] = await Promise.all([
        supabase.from('leads').select('id').ilike('search_text', like).limit(500),
        supabase.from('contacts').select('id').ilike('search_text', like).limit(500),
        supabase.from('companies').select('id').ilike('search_text', like).limit(500),
      ]);
      const ors = [`text.ilike.${like}`];
      const add = (ent: string, r: { data: any[] | null }) => r.data?.length && ors.push(`and(entity.eq.${ent},entity_id.in.(${r.data.map((x) => x.id).join(',')}))`);
      add('lead', l);
      add('contact', c);
      add('company', co);
      q = q.or(ors.join(','));
    }
    const st = new Set(filter.statuses ?? []);
    if (st.size && st.size < 3) {
      const ors: string[] = [];
      if (st.has('open')) ors.push('is_completed.eq.false');
      if (st.has('done')) ors.push('is_completed.eq.true');
      if (st.has('overdue')) ors.push(`and(is_completed.eq.false,due_at.lt.${new Date().toISOString()})`);
      q = q.or(ors.join(','));
    }
    if (filter.period) {
      const [a, b] = periodRange(filter.period);
      const col = filter.periodField === 'closed' ? 'completed_at' : filter.periodField === 'due' ? 'due_at' : 'created_at';
      q = q.gte(col, a.toISOString()).lte(col, b.toISOString());
    }
    if (filter.stageIds?.length) {
      const { data: ls } = await supabase.from('leads').select('id').in('stage_id', filter.stageIds).limit(10000);
      q = q.eq('entity', 'lead').in('entity_id', (ls ?? []).map((l: any) => l.id).concat(0));
    }
    if (['day', 'week', 'month'].includes(view)) q = q.gte('due_at', range[0].toISOString()).lt('due_at', range[1].toISOString());
    const { data, count } = await q.order('due_at').limit(view === 'list' || view === 'kanban' ? 500 : 2000);
    const list: Row[] = data ?? [];
    // Байланысқан нысан атауы
    for (const ent of ['lead', 'contact', 'company'] as const) {
      const ids = [...new Set(list.filter((t) => t.entity === ent).map((t) => t.entity_id!))];
      if (!ids.length) continue;
      const { data: ps } = await supabase.from(ent === 'lead' ? 'leads' : ent === 'contact' ? 'contacts' : 'companies').select('id,name').in('id', ids);
      const m = new Map((ps ?? []).map((p: any) => [p.id, p.name]));
      list.forEach((t) => t.entity === ent && (t.parentName = m.get(t.entity_id!) as string));
    }
    if (my !== reqSeq.current) return; // ескі жауап жаңасын баспасын
    setRows(list);
    setTotal(count ?? 0);
  }, [filter, view, range]);

  useEffect(() => {
    const t = setTimeout(load, filter.q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, filter.q]);

  useEffect(() => {
    const h = (e: MouseEvent) => panel.current && !panel.current.contains(e.target as Node) && setFilterOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const now = new Date();
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const startTomorrow = new Date(startToday.getTime() + 86400000);
  const startAfter = new Date(startToday.getTime() + 2 * 86400000);
  const cols: [string, string, (t: Task) => boolean][] = [
    ['Просроченные задачи', '#f37575', (t) => !t.is_completed && new Date(t.due_at) < now],
    ['Задачи на сегодня', '#7dd87d', (t) => !t.is_completed && new Date(t.due_at) >= now && new Date(t.due_at) < startTomorrow],
    ['Задачи на завтра', '#7ab8f5', (t) => !t.is_completed && new Date(t.due_at) >= startTomorrow && new Date(t.due_at) < startAfter],
    ['Позже', '#c1c1c1', (t) => !t.is_completed && new Date(t.due_at) >= startAfter],
  ];

  function exportCsv() {
    downloadCsv('tasks.csv', [
      ['ID', 'Дата исполнения', 'Ответственный', 'Объект', 'Тип', 'Текст', 'Результат', 'Выполнена'],
      ...rows.map((t) => [t.id, dt(t.due_at), refs.userName(t.responsible_id), t.parentName ?? '', refs.taskTypes.find((x) => x.id === t.type_id)?.name ?? '', t.text, t.result ?? '', t.is_completed ? 'Да' : 'Нет']),
    ]);
  }
  function exportIcs() {
    const pad = (s: string) => s.replace(/[-:]/g, '').replace(/\.\d+/, '');
    const body = rows
      .filter((t) => !t.is_completed)
      .map((t) => `BEGIN:VEVENT\nUID:task-${t.id}@safa-crm\nDTSTAMP:${pad(new Date().toISOString())}\nDTSTART:${pad(new Date(t.due_at).toISOString())}\nSUMMARY:${(refs.taskTypes.find((x) => x.id === t.type_id)?.name ?? 'Задача') + ': ' + (t.parentName ?? '')}\nDESCRIPTION:${t.text.replace(/\n/g, ' ')}\nEND:VEVENT`)
      .join('\n');
    const blob = new Blob([`BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//SAFA CRM//RU\n${body}\nEND:VCALENDAR`], { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'tasks.ics';
    a.click();
  }

  const typeName = (id: number | null) => refs.taskTypes.find((x) => x.id === id)?.name ?? 'Задача';
  const parentLink = (t: Row) => (t.entity ? `/${t.entity === 'lead' ? 'leads' : t.entity === 'contact' ? 'contacts' : 'companies'}/${t.entity_id}` : '#');

  const card = (t: Row) => (
    <div key={t.id} onClick={() => setEdit(t)} className="cursor-pointer rounded border border-amo-border bg-white p-2.5 text-sm hover:shadow">
      <Link href={parentLink(t)} onClick={(e) => e.stopPropagation()} className="block truncate font-semibold hover:underline">
        {t.parentName ?? 'Без привязки'}
      </Link>
      <div className={clsx('text-xs', new Date(t.due_at) < now && !t.is_completed ? 'text-red-500' : 'text-amo-muted')}>
        {dt(t.due_at)}, от {refs.userName(t.created_by)} для {refs.userName(t.responsible_id)}
      </div>
      <div className="mt-1 text-xs">
        <b>{typeName(t.type_id)}:</b> {t.text}
      </div>
    </div>
  );

  const days: Date[] = [];
  for (let x = new Date(range[0]); x < range[1]; x = new Date(x.getTime() + 86400000)) days.push(x);

  return (
    <div className="flex h-screen flex-col">
      <div className="flex h-16 shrink-0 items-center border-b border-amo-border bg-white">
        <div className="flex items-center gap-3 px-5">
          <button onClick={() => setView('kanban')} className={view === 'kanban' ? 'text-amo-blue' : 'text-amo-muted'}><IconKanban /></button>
          <button onClick={() => setView('list')} className={view === 'list' ? 'text-amo-blue' : 'text-amo-muted'}><IconList /></button>
        </div>
        <div className="flex gap-3 border-l px-5 text-xs font-bold uppercase">
          {(['day', 'week', 'month'] as View[]).map((v) => (
            <button key={v} onClick={() => setView(v)} className={view === v ? 'text-amo-text' : 'text-amo-muted'}>
              {v === 'day' ? 'День' : v === 'week' ? 'Неделя' : 'Месяц'}
            </button>
          ))}
        </div>
        <div className="relative flex h-full flex-1 items-center gap-2 border-l border-r px-4" ref={panel}>
          <IconSearch size={18} className="text-amo-muted" />
          <input className="flex-1 outline-none" placeholder="Фильтр" value={filter.q ?? ''} onFocus={() => setFilterOpen(true)} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
          <span className="text-sm text-amo-muted">{total} задач</span>
          {filterOpen && (
            <div className="absolute left-0 top-16 z-40 flex w-[720px] rounded-b border bg-white shadow-xl">
              <div className="w-56 border-r py-3">
                {PRESETS.map(([k, l]) => (
                  <button key={k} onClick={() => { setFilter({ preset: k, responsible: k === 'mine' ? [refs.me.id] : [] }); setFilterOpen(false); }} className={clsx('block w-full px-5 py-2.5 text-left text-sm hover:bg-gray-50', filter.preset === k && 'font-semibold text-amo-blue')}>
                    {l}
                  </button>
                ))}
              </div>
              <div className="flex-1 space-y-2 p-4">
                <div className="grid grid-cols-3 gap-2">
                  <Select value={filter.periodField ?? 'created'} onChange={(e) => setFilter({ ...filter, periodField: e.target.value as TF['periodField'] })} options={[['created', 'Созданы'], ['closed', 'Закрыты'], ['due', 'В работе']]} />
                  <Select className="col-span-2" value={filter.period ?? ''} onChange={(e) => setFilter({ ...filter, period: e.target.value || undefined })} placeholder="За все время" options={PERIOD_OPTIONS} />
                </div>
                <MultiSelect placeholder="Все типы" options={refs.taskTypes.map((t) => [t.id, t.name])} value={filter.types ?? []} onChange={(v) => setFilter({ ...filter, types: v })} />
                <MultiSelect placeholder="Воронки, этапы" options={refs.stages.map((s) => [s.id, `${refs.pipeline(s.pipeline_id)?.name}: ${s.name}`])} value={filter.stageIds ?? []} onChange={(v) => setFilter({ ...filter, stageIds: v })} />
                <MultiSelect placeholder="Все статусы" options={[['open', 'Не завершенные'], ['done', 'Завершенные'], ['overdue', 'Просроченные']]} value={filter.statuses ?? []} onChange={(v) => setFilter({ ...filter, statuses: v })} />
                <MultiSelect placeholder="Ответственные" options={refs.profiles.map((p) => [p.id, p.full_name])} value={filter.responsible ?? []} onChange={(v) => setFilter({ ...filter, responsible: v })} />
                <MultiSelect placeholder="Авторы" options={refs.profiles.map((p) => [p.id, p.full_name])} value={filter.authors ?? []} onChange={(v) => setFilter({ ...filter, authors: v })} />
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 px-4">
          <Dropdown trigger={<button className="p-2 text-amo-muted"><IconDots /></button>}>
            {(close) => (
              <>
                <MenuItem onClick={() => { close(); setTypesOpen(true); }}>Управление типами задач</MenuItem>
                <MenuItem onClick={() => { close(); window.print(); }}>Печать</MenuItem>
                <MenuItem onClick={() => { close(); exportCsv(); }}>Экспорт</MenuItem>
                <MenuItem onClick={() => { close(); exportIcs(); }}>Синхронизировать (.ics)</MenuItem>
              </>
            )}
          </Dropdown>
          <Button variant="primary" className="uppercase" onClick={() => setEdit({ responsible_id: refs.me.id, type_id: refs.taskTypes[0]?.id, due_at: new Date(Date.now() + 3600e3).toISOString(), text: '' })}>
            + Задача
          </Button>
        </div>
      </div>

      {view === 'kanban' && (
        <div className="scroll-x flex flex-1 gap-4 px-4 pt-3">
          {cols.map(([title, color, pred]) => {
            const list = rows.filter(pred);
            return (
              <div key={title} className="kanban-col flex flex-col">
                <div className="pb-2 text-center">
                  <div className="text-xs font-bold uppercase">{title}</div>
                  <div className="text-xs text-amo-muted">{list.length} задач</div>
                  <div className="mt-2 h-[3px]" style={{ background: color }} />
                </div>
                <div className="flex-1 space-y-1.5 overflow-y-auto pb-10">{list.map(card)}</div>
              </div>
            );
          })}
        </div>
      )}

      {view === 'list' && (
        <div className="flex-1 overflow-y-auto p-4">
          <table className="amo-table">
            <thead>
              <tr><th>Дата исполнения</th><th>Ответственный</th><th>Объект</th><th>Тип задачи</th><th>Текст задачи</th><th>Результат</th></tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} onClick={() => setEdit(t)} className="cursor-pointer">
                  <td className={new Date(t.due_at) < now && !t.is_completed ? 'text-red-500' : ''}>{dt(t.due_at)}</td>
                  <td>{refs.userName(t.responsible_id)}</td>
                  <td><Link href={parentLink(t)} onClick={(e) => e.stopPropagation()} className="link">{t.parentName}</Link></td>
                  <td>{typeName(t.type_id)}</td>
                  <td className="max-w-xs truncate">{t.text}</td>
                  <td>{t.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(view === 'day' || view === 'week' || view === 'month') && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center gap-4 border-b bg-white px-6 py-2 text-sm">
            <button onClick={() => setCursor(new Date(cursor.getTime() - (view === 'month' ? 30 : view === 'week' ? 7 : 1) * 86400000))}>‹</button>
            <span className="font-semibold">
              {view === 'month' ? cursor.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }) : `${range[0].toLocaleDateString('ru-RU')} — ${new Date(range[1].getTime() - 1).toLocaleDateString('ru-RU')}`}
            </span>
            <button onClick={() => setCursor(new Date(cursor.getTime() + (view === 'month' ? 30 : view === 'week' ? 7 : 1) * 86400000))}>›</button>
            <button className="text-amo-link" onClick={() => setCursor(new Date())}>Сегодня</button>
          </div>
          {view === 'month' ? (
            <div className="grid flex-1 grid-cols-7 overflow-y-auto">
              {days.map((dd) => (
                <div key={dd.toISOString()} className={clsx('min-h-28 border-b border-r bg-white p-1', dd.getMonth() !== cursor.getMonth() && 'bg-gray-50 text-amo-muted')}>
                  <div className="text-xs">{dd.getDate()}</div>
                  {rows.filter((t) => new Date(t.due_at).toDateString() === dd.toDateString()).slice(0, 4).map((t) => (
                    <div key={t.id} onClick={() => setEdit(t)} className="mb-0.5 cursor-pointer truncate rounded bg-sky-100 px-1 text-[11px]">
                      {time(t.due_at)} {t.parentName}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-1 overflow-y-auto">
              <div className="w-14 shrink-0">
                {Array.from({ length: 24 }, (_, h) => <div key={h} className="h-12 pr-1 text-right text-xs text-amo-muted">{String(h).padStart(2, '0')}:00</div>)}
              </div>
              {days.map((dd) => (
                <div key={dd.toISOString()} className={clsx('relative flex-1 border-l bg-white', dd.toDateString() === now.toDateString() && 'bg-blue-50/40')}>
                  <div className="sticky top-0 z-10 border-b bg-white py-1 text-center text-xs">{dd.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric' })}</div>
                  {Array.from({ length: 24 }, (_, h) => <div key={h} className="h-12 border-b border-dashed" />)}
                  {rows.filter((t) => new Date(t.due_at).toDateString() === dd.toDateString()).map((t) => {
                    const dte = new Date(t.due_at);
                    return (
                      <div key={t.id} onClick={() => setEdit(t)} className="absolute left-1 right-1 cursor-pointer truncate rounded bg-sky-200 px-1 text-[11px]" style={{ top: 24 + (dte.getHours() + dte.getMinutes() / 60) * 48 }}>
                        {time(t.due_at)} {typeName(t.type_id)}: {t.parentName}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <TaskModal task={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />
      <TaskTypesModal open={typesOpen} onClose={() => setTypesOpen(false)} />
    </div>
  );
}

function TaskModal({ task, onClose, onSaved }: { task: Partial<Task> | null; onClose: () => void; onSaved: () => void }) {
  const refs = useRefs();
  const [t, setT] = useState<Partial<Task>>({});
  useEffect(() => setT(task ?? {}), [task]);
  if (!task) return null;
  const local = (iso?: string) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16) : '');
  async function save(extra: Partial<Task> = {}) {
    const p = { ...t, ...extra };
    const body = { text: p.text ?? '', type_id: p.type_id, responsible_id: p.responsible_id, due_at: p.due_at, result: p.result, is_completed: p.is_completed ?? false, completed_at: p.is_completed ? p.completed_at ?? new Date().toISOString() : null };
    if (p.id) await sb().from('tasks').update(body).eq('id', p.id);
    else await sb().from('tasks').insert({ ...body, created_by: refs.me.id });
    onSaved();
  }
  async function del() {
    await sb().from('tasks').update({ deleted_at: new Date().toISOString() }).eq('id', t.id);
    onSaved();
  }
  return (
    <Modal open onClose={onClose} title={t.id ? `Задача #${t.id}` : 'Новая задача'}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <Input type="datetime-local" value={local(t.due_at)} onChange={(e) => setT({ ...t, due_at: new Date(e.target.value).toISOString() })} />
          <Select value={t.type_id ?? ''} onChange={(e) => setT({ ...t, type_id: Number(e.target.value) })} options={refs.taskTypes.map((x) => [x.id, x.name])} />
        </div>
        <Select value={t.responsible_id ?? ''} onChange={(e) => setT({ ...t, responsible_id: e.target.value })} options={refs.profiles.filter((p) => p.is_active).map((p) => [p.id, p.full_name])} />
        <Textarea rows={3} placeholder="Текст задачи" value={t.text ?? ''} onChange={(e) => setT({ ...t, text: e.target.value })} />
        <Input placeholder="Результат" value={t.result ?? ''} onChange={(e) => setT({ ...t, result: e.target.value })} />
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => save()}>Сохранить</Button>
          {t.id && !t.is_completed && <Button onClick={() => save({ is_completed: true })}>Выполнить</Button>}
          {t.id && t.is_completed && <Button onClick={() => save({ is_completed: false })}>Возобновить</Button>}
          {t.id && <Button variant="ghost" className="text-red-500" onClick={del}>Удалить</Button>}
        </div>
      </div>
    </Modal>
  );
}

function TaskTypesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const refs = useRefs();
  const [types, setTypes] = useState(refs.taskTypes);
  const [name, setName] = useState('');
  async function add() {
    const { data } = await sb().from('task_types').insert({ name, sort: types.length }).select().single();
    if (data) setTypes([...types, data]);
    setName('');
  }
  async function rename(id: number, n: string) {
    await sb().from('task_types').update({ name: n }).eq('id', id);
  }
  async function remove(id: number) {
    await sb().from('task_types').delete().eq('id', id);
    setTypes(types.filter((t) => t.id !== id));
  }
  return (
    <Modal open={open} onClose={onClose} title="Типы задач">
      <div className="space-y-2">
        {types.map((t) => (
          <div key={t.id} className="flex gap-2">
            <Input defaultValue={t.name} onBlur={(e) => rename(t.id, e.target.value)} disabled={refs.me.role !== 'admin'} />
            {!t.is_system && refs.me.role === 'admin' && <Button variant="ghost" onClick={() => remove(t.id)}>×</Button>}
          </div>
        ))}
        {refs.me.role === 'admin' && (
          <div className="flex gap-2 pt-2">
            <Input placeholder="Новый тип" value={name} onChange={(e) => setName(e.target.value)} />
            <Button variant="primary" disabled={!name} onClick={add}>Добавить</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
