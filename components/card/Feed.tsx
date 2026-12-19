'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { useRefs } from '../RefsProvider';
import { dt, humanDay, time } from '@/lib/format';
import { EVENT_LABELS, type Call, type Conversation, type CrmEvent, type Message, type Note, type Task } from '@/lib/types';
import { Button, Dropdown, MenuItem, StagePill } from '../ui';
import { IconClock, IconNote, IconPhone, IconRobot } from '../icons';
import { MessengerIcon } from '../MessengerIcon';

type Item =
  | { kind: 'note'; at: string; data: Note }
  | { kind: 'event'; at: string; data: CrmEvent }
  | { kind: 'msg'; at: string; data: Message }
  | { kind: 'task'; at: string; data: Task }
  | { kind: 'call'; at: string; data: Call };

const QUICK_DUE: [string, () => Date][] = [
  ['Через 15 минут', () => new Date(Date.now() + 15 * 60e3)],
  ['Через 30 минут', () => new Date(Date.now() + 30 * 60e3)],
  ['Через час', () => new Date(Date.now() + 60 * 60e3)],
  ['Сегодня', () => endOfDay(0)],
  ['Завтра', () => endOfDay(1)],
  ['До конца недели', () => endOfDay(7 - ((new Date().getDay() + 6) % 7) - 1)],
  ['Через неделю', () => endOfDay(7)],
  ['Через месяц', () => endOfDay(30)],
  ['Через год', () => endOfDay(365)],
];
function endOfDay(plus: number) {
  const x = new Date();
  x.setDate(x.getDate() + plus);
  x.setHours(23, 59, 0, 0);
  return x;
}
const toLocal = (x: Date) => new Date(x.getTime() - x.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);

export function Feed({ entity, entityId, onChanged, closed }: { entity: 'lead' | 'contact' | 'company'; entityId: number; onChanged?: () => void; closed?: boolean }) {
  const refs = useRefs();
  const [items, setItems] = useState<Item[]>([]);
  const [openTasks, setOpenTasks] = useState<Task[]>([]);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [mode, setMode] = useState<'chat' | 'note' | 'task'>('note');
  const [text, setText] = useState('');
  const [convId, setConvId] = useState<number | null>(null);
  const [due, setDue] = useState(toLocal(endOfDay(0)));
  const [allDay, setAllDay] = useState(false);
  const [taskUser, setTaskUser] = useState(refs.me.id);
  const [taskType, setTaskType] = useState<number | null>(refs.taskTypes[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<{ id: number; name: string; body: string }[]>([]);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const supabase = sb();
    const convQ =
      entity === 'lead'
        ? supabase.from('conversations').select('*').eq('lead_id', entityId)
        : entity === 'contact'
          ? supabase.from('conversations').select('*').eq('contact_id', entityId)
          : Promise.resolve({ data: [] });
    const [notes, events, tasks, conv, calls] = await Promise.all([
      supabase.from('notes').select('*').eq('entity', entity).eq('entity_id', entityId).is('deleted_at', null).order('created_at'),
      supabase.from('events').select('*').eq('entity', entity).eq('entity_id', entityId).neq('type', 'note_added').order('created_at').limit(500),
      supabase.from('tasks').select('*').eq('entity', entity).eq('entity_id', entityId).is('deleted_at', null).order('due_at'),
      convQ,
      entity === 'company'
        ? Promise.resolve({ data: [] })
        : supabase.from('calls').select('*').eq(entity === 'lead' ? 'lead_id' : 'contact_id', entityId).order('created_at'),
    ]);
    const cs: Conversation[] = (conv as any).data ?? [];
    setConvs(cs);
    if (cs.length && !convId) {
      setConvId(cs[0].id);
      setMode('chat');
    }
    let msgs: Message[] = [];
    if (cs.length) {
      const { data } = await supabase.from('messages').select('*').in('conversation_id', cs.map((c) => c.id)).order('created_at').limit(1000);
      msgs = data ?? [];
    }
    const all: Item[] = [
      ...(notes.data ?? []).map((n: Note) => ({ kind: 'note' as const, at: n.created_at, data: n })),
      ...(events.data ?? [])
        .filter((e: CrmEvent) => !(e.type === 'created' && e.entity !== entity))
        .map((e: CrmEvent) => ({ kind: 'event' as const, at: e.created_at, data: e })),
      ...(tasks.data ?? []).filter((t: Task) => t.is_completed).map((t: Task) => ({ kind: 'task' as const, at: t.completed_at ?? t.due_at, data: t })),
      ...msgs.map((m) => ({ kind: 'msg' as const, at: m.created_at, data: m })),
      ...((calls as any).data ?? []).map((c: Call) => ({ kind: 'call' as const, at: c.created_at, data: c })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    setItems(all);
    setOpenTasks((tasks.data ?? []).filter((t: Task) => !t.is_completed));
    setTimeout(() => bottom.current?.scrollIntoView(), 50);
  }, [entity, entityId, convId]);

  useEffect(() => {
    load();
    sb()
      .from('reply_templates')
      .select('id,name,body')
      .eq('is_active', true)
      .then(({ data }: any) => setTemplates(data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, entityId]);

  useEffect(() => {
    if (!convs.length) return;
    const ids = convs.map((c) => c.id);
    const supabase = sb();
    const ch = supabase
      .channel(`feed-${entity}-${entityId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p: any) => {
        if (ids.includes(p.new.conversation_id)) setItems((x) => [...x, { kind: 'msg', at: p.new.created_at, data: p.new }]);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [convs, entity, entityId]);

  async function submit() {
    if (!text.trim() && mode !== 'task') return;
    setBusy(true);
    const supabase = sb();
    try {
      if (mode === 'note') {
        await supabase.from('notes').insert({ entity, entity_id: entityId, body: text, created_by: refs.me.id });
      } else if (mode === 'task') {
        const at = allDay ? new Date(due.slice(0, 10) + 'T23:59:00') : new Date(due);
        await supabase.from('tasks').insert({
          entity,
          entity_id: entityId,
          text,
          type_id: taskType,
          due_at: at.toISOString(),
          all_day: allDay,
          responsible_id: taskUser,
          created_by: refs.me.id,
        });
      } else if (mode === 'chat' && convId) {
        const r = await fetch('/api/messages/send', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ conversation_id: convId, text }),
        });
        if (!r.ok) alert((await r.json()).error ?? 'Ошибка отправки');
      }
      setText('');
      await load();
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  async function completeTask(t: Task, result: string) {
    await sb().from('tasks').update({ is_completed: true, completed_at: new Date().toISOString(), result }).eq('id', t.id);
    load();
  }
  async function deleteTask(t: Task) {
    await sb().from('tasks').update({ deleted_at: new Date().toISOString() }).eq('id', t.id);
    load();
  }
  async function closeConversation(id: number) {
    await sb().from('conversations').update({ is_closed: true, closed_at: new Date().toISOString(), needs_reply: false }).eq('id', id);
    load();
  }

  const lastConv = useRef<number | null>(null);
  lastConv.current = null;
  const grouped = useMemo(() => {
    const g: { day: string; items: Item[] }[] = [];
    for (const it of items) {
      const day = humanDay(it.at);
      if (!g.length || g[g.length - 1].day !== day) g.push({ day, items: [] });
      g[g.length - 1].items.push(it);
    }
    return g;
  }, [items]);

  return (
    <div className="flex h-full flex-col bg-amo-bg">
      <div className="flex-1 overflow-y-auto px-8 py-4">
        {grouped.map((g) => (
          <div key={g.day}>
            <div className="my-3 text-center">
              <span className="rounded-full border border-amo-border bg-white px-3 py-0.5 text-xs text-amo-muted">{g.day}</span>
            </div>
            {collapse(g.items).map((x) => {
              if (Array.isArray(x)) return <Collapsed key={'c' + (x[0].data as any).id} items={x} />;
              // amo-дағыдай: беседа ауысқанда — арна тақырыбы («[WABA] 7700…»)
              let header: React.ReactNode = null;
              if (x.kind === 'msg') {
                const cid = (x.data as Message).conversation_id;
                if (cid !== lastConv.current) {
                  lastConv.current = cid;
                  const c = convs.find((y) => y.id === cid);
                  header = (
                    <div className="mb-1 mt-4 flex items-center justify-center gap-2 border-t border-amo-border pt-3 text-sm text-amo-muted">
                      <MessengerIcon messenger={c?.messenger} size={16} />
                      <span>{c?.channel_label ?? c?.number}</span>
                      {c?.external_user_name && <span className="text-amo-text/80">· {c.external_user_name}</span>}
                    </div>
                  );
                }
              }
              return (
                <div key={x.kind + (x.data as any).id}>
                  {header}
                  <FeedItem item={x} />
                </div>
              );
            })}
          </div>
        ))}
        {convs.filter((c) => !c.is_closed).map((c) => (
          <div key={c.id} className="my-2 flex justify-end gap-2 text-xs">
            <Button onClick={() => closeConversation(c.id)}>Закрыть</Button>
            <span className="self-center text-green-600">Беседа № {c.number}</span>
          </div>
        ))}
        <div ref={bottom} />
      </div>

      {openTasks.map((t) => (
        <OpenTask key={t.id} task={t} onComplete={completeTask} onDelete={deleteTask} />
      ))}
      {entity === 'lead' && !closed && openTasks.length === 0 && (
        <div className="mx-4 mt-2 inline-flex w-fit items-center gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs">
          <span className="text-amber-500">⏱</span>
          Нет запланированных задач, рекомендуем{' '}
          <button onClick={() => setMode('task')} className="text-amo-link underline">добавить</button>
        </div>
      )}

      <div className="m-4 mt-2 rounded border border-amo-border bg-white p-3">
        <div className="mb-2 flex flex-wrap items-center gap-1 text-sm">
          <Dropdown align="left" trigger={<button className="link">{mode === 'chat' ? 'Чат' : mode === 'note' ? 'Примечание' : 'Задача'}</button>}>
            {(close) => (
              <>
                {convs.length > 0 && <MenuItem onClick={() => { setMode('chat'); close(); }}>Чат</MenuItem>}
                <MenuItem onClick={() => { setMode('note'); close(); }}>Примечание</MenuItem>
                <MenuItem onClick={() => { setMode('task'); close(); }}>Задача</MenuItem>
              </>
            )}
          </Dropdown>
          {mode === 'chat' && (
            <>
              <span className="text-amo-muted">для</span>
              <select className="link bg-transparent" value={convId ?? ''} onChange={(e) => setConvId(Number(e.target.value))}>
                {convs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.external_user_name ?? c.number}{c.channel_label ? ` · ${c.channel_label}` : ''}
                  </option>
                ))}
              </select>
              <WabaTimer conv={convs.find((c) => c.id === convId)} />
              {templates.length > 0 && (
                <Dropdown align="left" trigger={<button className="ml-2 text-xs text-amo-muted">Шаблоны ▾</button>}>
                  {(close) => templates.map((t) => <MenuItem key={t.id} onClick={() => { setText(t.body); close(); }}>{t.name}</MenuItem>)}
                </Dropdown>
              )}
            </>
          )}
          {mode === 'task' && (
            <>
              <span>на</span>
              <Dropdown align="left" trigger={<button className="rounded border px-2 py-0.5">{allDay ? due.slice(0, 10) : dt(new Date(due).toISOString())}</button>}>
                {(close) => (
                  <div className="flex">
                    <div className="border-r">
                      {QUICK_DUE.map(([l, f]) => (
                        <MenuItem key={l} onClick={() => { setDue(toLocal(f())); close(); }}>{l}</MenuItem>
                      ))}
                    </div>
                    <div className="space-y-2 p-3">
                      <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className="rounded border px-2 py-1" />
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Весь день
                      </label>
                    </div>
                  </div>
                )}
              </Dropdown>
              <span>для</span>
              <select className="link bg-transparent" value={taskUser} onChange={(e) => setTaskUser(e.target.value)}>
                {refs.groups.map((g) => (
                  <optgroup key={g.id} label={g.name}>
                    {refs.profiles.filter((p) => p.group_id === g.id && p.is_active).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                  </optgroup>
                ))}
                {refs.profiles.filter((p) => !p.group_id && p.is_active).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
              <span>:</span>
              <select className="font-semibold" value={taskType ?? ''} onChange={(e) => setTaskType(Number(e.target.value))}>
                {refs.taskTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </>
          )}
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
          }}
          rows={2}
          placeholder="введите текст ..."
          className="w-full resize-y text-sm outline-none"
        />
        {(text || mode === 'task') && (
          <div className="mt-2 flex gap-2">
            <Button variant="primary" disabled={busy} onClick={submit}>
              {mode === 'task' ? 'Поставить' : mode === 'chat' ? 'Отправить' : 'Добавить'}
            </Button>
            <Button variant="ghost" onClick={() => setText('')}>Отменить</Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** amoCRM-дегідей: қатар келген бірдей оқиғалар (бір автор, бір түр) «N событий · Развернуть» болып жиналады */
function collapse(items: Item[]): (Item | Item[])[] {
  const out: (Item | Item[])[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    const prev = Array.isArray(last) ? last[last.length - 1] : last;
    const same =
      prev && prev.kind === 'event' && it.kind === 'event' &&
      (prev.data as CrmEvent).type === (it.data as CrmEvent).type &&
      (prev.data as CrmEvent).author_id === (it.data as CrmEvent).author_id &&
      ['field_changed', 'responsible_changed', 'tag_added', 'tag_removed', 'automation_run'].includes((it.data as CrmEvent).type);
    if (same) {
      if (Array.isArray(last)) last.push(it);
      else out[out.length - 1] = [prev as Item, it];
    } else out.push(it);
  }
  return out;
}

function Collapsed({ items }: { items: Item[] }) {
  const refs = useRefs();
  const [open, setOpen] = useState(false);
  if (open) return <>{items.map((it) => <FeedItem key={it.kind + (it.data as any).id} item={it} />)}</>;
  const e = items[items.length - 1].data as CrmEvent;
  return (
    <div className="my-1 pl-12 text-xs text-amo-muted">
      {dt(e.created_at)} {e.author_id ? refs.userName(e.author_id) : 'Robot'}: {EVENT_LABELS[e.type] ?? e.type}: {items.length} событий{' '}
      <button onClick={() => setOpen(true)} className="text-amo-text underline">Развернуть</button>
    </div>
  );
}

function OpenTask({ task, onComplete, onDelete }: { task: Task; onComplete: (t: Task, r: string) => void; onDelete: (t: Task) => void }) {
  const refs = useRefs();
  const [res, setRes] = useState('');
  const [open, setOpen] = useState(false);
  const overdue = new Date(task.due_at) < new Date();
  const type = refs.taskTypes.find((t) => t.id === task.type_id);
  return (
    <div className={clsx('mx-4 mb-2 rounded border bg-white p-3', overdue ? 'border-red-300' : 'border-green-300')}>
      <div className="flex items-start gap-3">
        <IconClock className={overdue ? 'text-red-500' : 'text-green-600'} />
        <div className="flex-1 text-sm">
          <div className={overdue ? 'text-red-500' : 'text-amo-muted'}>
            {humanDay(task.due_at)} {task.all_day ? '' : time(task.due_at)} для {refs.userName(task.responsible_id)}
          </div>
          <div>
            <b>{type?.name ?? 'Задача'}</b> {task.text && '— ' + task.text}
          </div>
          {open && (
            <div className="mt-2 flex gap-2">
              <input value={res} onChange={(e) => setRes(e.target.value)} placeholder="Добавить результат" className="flex-1 rounded border px-2 py-1" autoFocus />
              <Button variant="primary" onClick={() => onComplete(task, res)}>Выполнить</Button>
              <Button variant="ghost" onClick={() => onDelete(task)}>Удалить</Button>
            </div>
          )}
        </div>
        {!open && (
          <button onClick={() => setOpen(true)} className="text-xs text-amo-link">
            Выполнить
          </button>
        )}
      </div>
    </div>
  );
}

/** Мәтіндегі сілтемелерді басылатын ету */
function linkify(text: string) {
  return text.split(/(https?:\/\/[^\s]+)/g).map((p, i) =>
    /^https?:\/\//.test(p) ? (
      <a key={i} href={p} target="_blank" rel="noreferrer" className="underline">{p}</a>
    ) : (
      p
    ),
  );
}

function FeedItem({ item }: { item: Item }) {
  const refs = useRefs();
  const fieldLabel = (f: string | null) => {
    if (!f) return '';
    if (f.startsWith('custom.') || f.startsWith('utm.')) {
      const code = f.split('.')[1];
      return refs.fields.find((x) => (x.code ?? String(x.id)) === code)?.name ?? code;
    }
    return ({ name: 'Название', price: 'Бюджет', company_id: 'Компания', phones: 'Телефон', emails: 'Email', position: 'Должность', text: 'Текст задачи', due_at: 'Дата исполнения' } as Record<string, string>)[f] ?? f;
  };
  const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v));

  if (item.kind === 'note') {
    const n = item.data;
    return (
      <div className="my-2 flex gap-3 rounded border border-amo-border bg-white p-3">
        <IconNote className="mt-0.5 shrink-0 text-amo-muted" />
        <div className="text-sm">
          <div className="text-xs text-amo-muted">
            {dt(n.created_at)} {refs.userName(n.created_by)}
          </div>
          <div className="whitespace-pre-wrap">{n.body}</div>
        </div>
      </div>
    );
  }
  if (item.kind === 'msg') {
    const m = item.data;
    const out = m.direction === 'out';
    const ticks =
      m.status === 'read' ? <span className="text-sky-300" title="Прочитано">✓✓ Прочитано</span>
      : m.status === 'delivered' ? <span title="Доставлено">✓✓ Доставлено</span>
      : m.status === 'sent' ? <span title="Отправлено">✓ Отправлено</span>
      : null;
    return (
      <div className={clsx('my-1.5 flex', out ? 'justify-end' : 'justify-start')}>
        <div className={clsx('max-w-[70%] rounded-lg px-3 py-2 text-sm shadow-sm', out ? 'bg-[#2f6fb3] text-white' : 'border border-amo-border bg-white')}>
          <div className={clsx('mb-0.5 flex flex-wrap items-center gap-x-2 text-xs', out ? 'text-white/75' : 'text-amo-muted')}>
            <span>{time(m.created_at)} {m.author_name ?? refs.userName(m.author_id)}</span>
            {out && ticks}
            {m.status === 'error' && <span className="rounded bg-red-500/90 px-1 text-white" title={m.error ?? ''}>Не доставлено{m.error ? `: ${m.error}` : ''}</span>}
          </div>
          {m.body && <div className="whitespace-pre-wrap break-words">{linkify(m.body)}</div>}
          {m.attachments?.map((a, i) =>
            a.mime?.startsWith('image') || /\.(png|jpe?g|gif|webp)(\?|$)/i.test(a.url ?? a.name ?? '') ? (
              <a key={i} href={a.url ?? '#'} target="_blank" rel="noreferrer" className="mt-1 block">
                <img src={a.url} alt={a.name} className="max-h-60 rounded" />
              </a>
            ) : a.mime?.startsWith('audio') || /\.(ogg|mp3|m4a|oga|opus)(\?|$)/i.test(a.url ?? a.name ?? '') ? (
              <audio key={i} controls src={a.url} className="mt-1 max-w-full" />
            ) : (
              <a key={i} href={a.url ?? '#'} target="_blank" rel="noreferrer" className="mt-1 block underline">📎 {a.name}</a>
            ),
          )}
        </div>
      </div>
    );
  }
  if (item.kind === 'call') {
    const c = item.data;
    return (
      <div className="my-2 flex gap-3 rounded border border-amo-border bg-white p-3 text-sm">
        <IconPhone className="text-green-600" />
        <div>
          <div className="text-xs text-amo-muted">{dt(c.created_at)} {refs.userName(c.user_id)}</div>
          {c.direction === 'in' ? 'Входящий' : 'Исходящий'} звонок {c.phone} · {Math.floor(c.duration_sec / 60)}:{String(c.duration_sec % 60).padStart(2, '0')} · {c.status}
          {c.recording_url && <audio controls src={c.recording_url} className="mt-2 h-8" />}
        </div>
      </div>
    );
  }
  if (item.kind === 'task') {
    const t = item.data;
    return (
      <div className="my-1 pl-12 text-xs text-amo-muted">
        {dt(t.completed_at)} {refs.userName(t.responsible_id)}: задача выполнена — <b>{refs.taskTypes.find((x) => x.id === t.type_id)?.name}</b> {t.text}
        {t.result && <> · Результат: {t.result}</>}
      </div>
    );
  }
  const e = item.data;
  const author = e.author_id ? refs.userName(e.author_id) : (e.meta?.bot as string) ?? 'Robot';
  let body: React.ReactNode = EVENT_LABELS[e.type] ?? e.type;
  if (e.type === 'stage_changed') {
    const a = refs.stage(Number(e.value_after));
    const b = refs.stage(Number(e.value_before));
    body = (
      <span className="inline-flex flex-wrap items-center gap-1">
        Новый этап: <StagePill name={refs.pipeline(a?.pipeline_id)?.name ?? ''} color="#fff" />
        {a && <StagePill name={a.name} color={a.color} />} {b && <span>из {b.name}</span>}
      </span>
    );
  } else if (e.type === 'field_changed') {
    body = (
      <>
        Изменение поля «{fieldLabel(e.field)}»: {show(e.value_before)} → <b>{show(e.value_after)}</b>
      </>
    );
  } else if (e.type === 'responsible_changed') {
    body = <>Смена ответственного: {refs.userName(e.value_before as string)} → <b>{refs.userName(e.value_after as string)}</b></>;
  } else if (e.type === 'tag_added' || e.type === 'tag_removed') {
    body = <>{EVENT_LABELS[e.type]}: {show(e.value_after)}</>;
  } else if (e.type === 'created') {
    body = <>{e.entity === 'lead' ? 'Сделка создана' : e.entity === 'contact' ? 'Контакт создан' : 'Создано'}: {e.entity_name}</>;
  }
  return (
    <div className="my-1 flex items-center gap-2 pl-12 text-xs text-amo-muted">
      {!e.author_id && <IconRobot size={14} />}
      <span>{dt(e.created_at)} {author}</span>
      <span className="text-amo-text">{body}</span>
    </div>
  );
}

/** WABA: клиенттің соңғы хабарынан бері 24 сағаттық терезе (amo-дағыдай «(23:59:06)») */
function WabaTimer({ conv }: { conv?: Conversation }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!conv?.last_in_at || !(conv.channel_label ?? '').startsWith('[WABA]')) return null;
  const left = new Date(conv.last_in_at).getTime() + 864e5 - now;
  if (left <= 0) return <span className="text-xs text-red-400" title="Окно 24 часа закрыто — можно отправить только шаблон WABA">(окно закрыто)</span>;
  const h = Math.floor(left / 36e5), mi = Math.floor((left % 36e5) / 6e4), sec = Math.floor((left % 6e4) / 1e3);
  const pad = (n: number) => String(n).padStart(2, '0');
  return <span className="text-xs text-amo-link" title="Осталось времени в 24-часовом окне WABA">({pad(h)}:{pad(mi)}:{pad(sec)})</span>;
}
