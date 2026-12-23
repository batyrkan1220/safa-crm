'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { useRefs } from '../RefsProvider';
import { BotControl } from '../salesbot/BotControl';
import { dt, humanDay, time } from '@/lib/format';
import { EVENT_LABELS, type Call, type Conversation, type CrmEvent, type Message, type Note } from '@/lib/types';
import { Button, Dropdown, MenuItem, StagePill } from '../ui';
import { IconNote, IconPhone } from '../icons';
import { MessengerIcon } from '../MessengerIcon';
import { startJob } from '@/lib/progress';

type Item =
  | { kind: 'note'; at: string; data: Note }
  | { kind: 'event'; at: string; data: CrmEvent }
  | { kind: 'msg'; at: string; data: Message }
  | { kind: 'call'; at: string; data: Call };


/** Соңғы ашылған ленталар (жадта ғана): чатқа қайта кіргенде бірден көрінеді, артынан үнсіз жаңарады */
const feedCache = new Map<string, { items: Item[]; convs: Conversation[] }>();
function feedPut(k: string, v: { items: Item[]; convs: Conversation[] }) {
  feedCache.delete(k);
  feedCache.set(k, v);
  if (feedCache.size > 30) feedCache.delete(feedCache.keys().next().value as string);
}
/** Шаблондар әр чат ашылған сайын емес, 5 минутта бір рет жүктеледі */
type Tpl = { id: number; name: string; body: string };
let tplCache: { key: string; at: number; p: Promise<Tpl[]> } | null = null;
function loadTemplates(key: string): Promise<Tpl[]> {
  if (tplCache && tplCache.key === key && Date.now() - tplCache.at < 5 * 60_000) return tplCache.p;
  const p: Promise<Tpl[]> = Promise.resolve(
    sb().from('reply_templates').select('id,name,body').eq('is_active', true).then(({ data, error }: any) => { if (error) tplCache = null; return data ?? []; }),
  );
  tplCache = { key, at: Date.now(), p };
  return p;
}

export function Feed({
  entity,
  entityId,
  onChanged,
  defaultMode = 'note',
  preferConvId,
}: {
  entity: 'lead' | 'contact' | 'company';
  entityId: number;
  onChanged?: () => void;
  closed?: boolean;
  /** Чаттар бетінде — 'chat': ашылғанда бірден клиентке жазуға дайын */
  defaultMode?: 'chat' | 'note';
  /** Қай беседаға жазу керек (Чаттар бетінде таңдалған беседа) */
  preferConvId?: number;
}) {
  const refs = useRefs();
  const [items, setItems] = useState<Item[]>([]);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [mode, setMode] = useState<'chat' | 'note'>(defaultMode);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  // Примечаниеге тіркелетін файлдар (Supabase Storage → crm-files)
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const addFiles = (list: FileList | File[] | null) => {
    if (!list) return;
    const arr = Array.from(list).filter((f) => f.size <= 50 * 1024 * 1024);
    if (arr.length < Array.from(list).length) alert('Файл больше 50 МБ не загружается');
    if (arr.length) { setFiles((x) => [...x, ...arr]); setMode('note'); }
  };
  const [convId, setConvId] = useState<number | null>(null);
  const convIdRef = useRef<number | null>(null);
  convIdRef.current = convId;
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<{ id: number; name: string; body: string }[]>([]);
  const bottom = useRef<HTMLDivElement>(null);

  const fKey = `${refs.tenant.id}:${refs.me.id}:${entity}:${entityId}`;
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const my = ++loadSeq.current;
    const supabase = sb();
    const convQ =
      entity === 'lead'
        ? supabase.from('conversations').select('*').eq('lead_id', entityId)
        : entity === 'contact'
          ? supabase.from('conversations').select('*').eq('contact_id', entityId)
          : Promise.resolve({ data: [] });
    // Бәрі ПАРАЛЛЕЛЬ, бір айналымда: хабарламалар беседаның id-ін күтпей, беседа арқылы (inner join) бірден сұралады.
    // Ұзақ тарихтан тек соңғылары (жаңадан ескіге алып, кері аударамыз) — үлкен сделкада да жылдам ашылады.
    const msgQ =
      entity === 'company'
        ? Promise.resolve({ data: [] })
        : supabase.rpc('feed_messages', { p_entity: entity, p_id: entityId, p_limit: 400 }).then((r: any) =>
            r.error
              ? supabase
                  .from('messages')
                  .select('*, cv:conversations!inner(lead_id, contact_id)')
                  .eq(entity === 'lead' ? 'cv.lead_id' : 'cv.contact_id', entityId)
                  .order('created_at', { ascending: false })
                  .limit(400)
              : r,
          );
    const [notes, events, conv, calls, msgRes] = await Promise.all([
      supabase.from('notes').select('*').eq('entity', entity).eq('entity_id', entityId).is('deleted_at', null).order('created_at', { ascending: false }).limit(300),
      supabase.from('events').select('*').eq('entity', entity).eq('entity_id', entityId).neq('type', 'note_added').order('created_at', { ascending: false }).limit(300),
      convQ,
      entity === 'company'
        ? Promise.resolve({ data: [] })
        : supabase.from('calls').select('*').eq(entity === 'lead' ? 'lead_id' : 'contact_id', entityId).order('created_at', { ascending: false }).limit(200),
      msgQ,
    ]);
    if (my !== loadSeq.current) return; // ескі жауап жаңасын баспасын
    const cs: Conversation[] = (conv as any).data ?? [];
    setConvs(cs);
    // Чат таңдалып тұрады, бірақ ашылғанда әрқашан «Примечание» — менеджер қажет болса «Чат»-ты өзі таңдайды
    if (cs.length && !cs.some((c) => c.id === convIdRef.current)) setConvId(preferConvId && cs.some((c) => c.id === preferConvId) ? preferConvId : cs[0].id);
    if (!cs.length && defaultMode === 'chat') setMode('note');
    const msgs: Message[] = (((msgRes as any).data ?? []) as any[]).map(({ cv: _cv, ...m }) => m as Message); // eslint-disable-line @typescript-eslint/no-unused-vars
    const all: Item[] = [
      ...(notes.data ?? []).map((n: Note) => ({ kind: 'note' as const, at: n.created_at, data: n })),
      ...(events.data ?? [])
        .filter((e: CrmEvent) => !(e.type === 'created' && e.entity !== entity))
        .map((e: CrmEvent) => ({ kind: 'event' as const, at: e.created_at, data: e })),
      ...msgs.map((m) => ({ kind: 'msg' as const, at: m.created_at, data: m })),
      ...((calls as any).data ?? []).map((c: Call) => ({ kind: 'call' as const, at: c.created_at, data: c })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    setItems(all);
    if (!(conv as any).error && !(msgRes as any).error && !notes.error) feedPut(fKey, { items: all, convs: cs });
    setTimeout(() => bottom.current?.scrollIntoView(), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, entityId]);

  // Чаттар бетінде: ашылғанда курсор бірден жазу өрісінде (тек компьютерде)
  useEffect(() => {
    if (defaultMode === 'chat' && typeof window !== 'undefined' && window.innerWidth >= 768) setTimeout(() => textRef.current?.focus(), 80);
  }, [defaultMode, entityId, preferConvId]);

  useEffect(() => {
    const c = feedCache.get(fKey);
    if (c) {
      setItems(c.items);
      setConvs(c.convs);
      if (c.convs.length) setConvId(preferConvId && c.convs.some((x) => x.id === preferConvId) ? preferConvId : c.convs[0].id);
      setTimeout(() => bottom.current?.scrollIntoView(), 0);
    }
    load();
    let on = true;
    loadTemplates(`${refs.tenant.id}:${refs.me.id}`).then((t) => on && setTemplates(t));
    return () => { on = false; loadSeq.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, entityId]);

  // Тек осы сделканың беседалары тыңдалады (бұрын бүкіл компанияның барлық хабары келетін)
  const convIds = convs.map((c) => c.id).sort((a, b) => a - b).slice(0, 100).join(',');
  useEffect(() => {
    if (!convIds) return;
    const ids = convIds.split(',').map(Number);
    const flt = `conversation_id=in.(${convIds})`;
    const supabase = sb();
    const ch = supabase
      .channel(`feed-${entity}-${entityId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: flt }, (p: any) => {
        if (!ids.includes(p.new.conversation_id)) return;
        // Өзім жіберген хабар load() арқылы да келуі мүмкін — қайталамау
        setItems((x) => (x.some((i) => i.kind === 'msg' && (i.data as any).id === p.new.id) ? x : [...x, { kind: 'msg', at: p.new.created_at, data: p.new }]));
        setTimeout(() => bottom.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      })
      // Хабар статусы (доставлено / прочитано / ошибка) — live
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: flt }, (p: any) => {
        if (!ids.includes(p.new.conversation_id)) return;
        setItems((x) => x.map((i) => (i.kind === 'msg' && (i.data as any).id === p.new.id ? { ...i, data: { ...(i.data as any), ...p.new } } : i)));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [convIds, entity, entityId]);

  async function submit() {
    if (!text.trim() && !(mode === 'note' && files.length)) return;
    setBusy(true);
    const supabase = sb();
    try {
      if (mode === 'note') {
        // Файлдар алдымен жүктеледі, сосын примечание сол файлдармен сақталады
        const attached: { id: number; path: string; name: string; mime: string | null; size: number }[] = [];
        if (files.length) {
          const { uploadFile } = await import('@/lib/crud');
          const total = files.reduce((a, f) => a + f.size, 0);
          const job = total > 2 * 1024 * 1024 || files.length > 3 ? startJob(`Загрузка файлов · ${files.length}`, files.length) : null;
          try {
            for (const f of files) {
              const row: any = await uploadFile(f, entity, entityId, 'note');
              attached.push({ id: row.id, path: row.storage_path, name: row.name, mime: row.mime, size: row.size });
              job?.add(1);
            }
            job?.finish(`Загружено файлов: ${attached.length}`);
          } catch (e: any) {
            job?.fail(e?.message ?? 'Ошибка загрузки');
            alert('Не удалось загрузить файл: ' + (e?.message ?? ''));
            return;
          }
        }
        const { error } = await supabase.from('notes').insert({ entity, entity_id: entityId, body: text, created_by: refs.me.id, params: attached.length ? { files: attached } : {} });
        if (error) { alert(error.message); return; }
        setFiles([]);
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


  const lastConv = useRef<number | null>(null);
  lastConv.current = null;
  // Лента сүзгісі: барлығы / тек чат (Wazzup хаттары, қоңыраулар) / примечаниелер / тарих
  const [view, setView] = useState<'all' | 'chat' | 'notes' | 'events'>('all');
  const grouped = useMemo(() => {
    const g: { day: string; items: Item[] }[] = [];
    const shown = items.filter((it) =>
      view === 'all' ? true : view === 'chat' ? it.kind === 'msg' || it.kind === 'call' : view === 'notes' ? it.kind === 'note' : it.kind === 'event',
    );
    for (const it of shown) {
      const day = humanDay(it.at);
      if (!g.length || g[g.length - 1].day !== day) g.push({ day, items: [] });
      g[g.length - 1].items.push(it);
    }
    return g;
  }, [items, view]);
  const counts = useMemo(
    () => ({
      chat: items.filter((i) => i.kind === 'msg' || i.kind === 'call').length,
      notes: items.filter((i) => i.kind === 'note').length,
      events: items.filter((i) => i.kind === 'event').length,
    }),
    [items],
  );

  return (
    <div className="flex h-full flex-col bg-amo-bg">
      <div className="flex shrink-0 items-center gap-1 border-b border-amo-border bg-amo-panel px-4 py-1.5 text-[13px]">
        {([['all', 'Все', items.length], ['chat', 'Чат', counts.chat], ['notes', 'Примечания', counts.notes], ['events', 'История', counts.events]] as const).map(([k, l, n]) => (
          <button
            key={k}
            onClick={() => setView(k)}
            className={clsx('rounded-full px-3 py-1 transition', view === k ? 'bg-amo-blue text-white' : 'text-amo-muted hover:bg-amo-link/10 hover:text-amo-text')}
          >
            {l}
            {n > 0 && <span className={clsx('ml-1.5 text-[11px]', view === k ? 'text-white/80' : 'opacity-70')}>{n}</span>}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-3 md:px-8">
        {grouped.length === 0 && <div className="mt-10 text-center text-sm text-amo-muted">Здесь пока пусто</div>}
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
                      {c?.avatar_url ? <img src={c.avatar_url} alt="" className="h-6 w-6 rounded-full object-cover" /> : null}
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
                  <FeedItem item={x} avatar={x.kind === 'msg' && (x.data as Message).direction === 'in' ? convs.find((y) => y.id === (x.data as Message).conversation_id)?.avatar_url : null} />
                </div>
              );
            })}
          </div>
        ))}
        <div ref={bottom} />
      </div>


      <div
        className="m-4 mt-2 rounded border border-amo-border bg-white p-3"
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } }}
      >
        <div className="mb-2 flex flex-wrap items-center gap-1 text-sm">
          <Dropdown align="left" trigger={<button className="link">{mode === 'chat' ? 'Чат' : 'Примечание'}</button>}>
            {(close) => (
              <>
                <MenuItem onClick={() => { setMode('note'); close(); }}>Примечание</MenuItem>
                {convs.length > 0 && <MenuItem onClick={() => { setMode('chat'); close(); }}>Чат</MenuItem>}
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
          {entity === 'lead' && <BotControl leadId={entityId} onStarted={load} />}
        </div>
        <textarea
          ref={textRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } }}
          onKeyDown={(e) => {
            // Чатта Enter — жіберу, Shift+Enter — жаңа жол; примечаниеде Ctrl/⌘+Enter
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (mode === 'chat' && !e.shiftKey))) {
              e.preventDefault();
              submit();
            }
          }}
          rows={2}
          placeholder={mode === 'chat' ? 'Сообщение клиенту… (Enter — отправить, Shift+Enter — новая строка)' : 'введите текст ...'}
          className="w-full resize-y text-sm outline-none"
        />
        {mode === 'note' && files.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {files.map((f, i) => (
              <span key={i} className="inline-flex max-w-[240px] items-center gap-1.5 rounded-md border border-amo-border bg-amo-bg px-2 py-1 text-xs">
                <span>{fileIcon(f.type, f.name)}</span>
                <span className="truncate">{f.name}</span>
                <span className="shrink-0 text-amo-muted">{fmtSize(f.size)}</span>
                <button onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} className="shrink-0 text-amo-muted hover:text-red-500" title="Убрать">×</button>
              </span>
            ))}
          </div>
        )}
        <div className="mt-2 flex items-center gap-2">
          {mode === 'note' && (
            <>
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
              <button onClick={() => fileInput.current?.click()} title="Прикрепить файл (можно перетащить или вставить из буфера)" className="inline-flex items-center gap-1 rounded-md border border-amo-border px-2 py-1 text-xs text-amo-muted transition hover:border-amo-link hover:text-amo-link">
                📎 Файл
              </button>
            </>
          )}
          {(text || (mode === 'note' && files.length > 0)) && (
            <>
              <Button variant="primary" disabled={busy} onClick={submit}>
                {busy ? 'Сохранение…' : mode === 'chat' ? 'Отправить' : 'Добавить'}
              </Button>
              <Button variant="ghost" onClick={() => { setText(''); setFiles([]); }}>Отменить</Button>
            </>
          )}
        </div>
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
    <div className="my-1 flex items-center gap-2.5 text-[12.5px]">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amo-border/70 text-[11px] text-amo-muted">✎</span>
      <span className="text-amo-text">{EVENT_LABELS[e.type] ?? e.type}: {items.length}</span>
      <button onClick={() => setOpen(true)} className="rounded-full border border-amo-border px-2 py-px text-[11px] text-amo-link hover:border-amo-link">Показать</button>
      <span className="text-[11px] text-amo-muted">{time(e.created_at)} · {e.author_id ? refs.userName(e.author_id) : 'Робот'}</span>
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

function FeedItem({ item, avatar }: { item: Item; avatar?: string | null }) {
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
      <div className="my-2.5 flex gap-3 rounded-lg border border-amber-300/60 bg-amber-50 px-3.5 py-2.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-400/25 text-amber-600"><IconNote size={15} /></span>
        <div className="min-w-0 text-[13.5px]">
          <div className="text-[11.5px] text-amo-muted">
            <b className="font-semibold text-amber-600">Примечание</b> · {time(n.created_at)} · {refs.userName(n.created_by)}
          </div>
          {n.body && <div className="mt-0.5 whitespace-pre-wrap break-words text-amo-text">{n.body}</div>}
          {Array.isArray((n.params as any)?.files) && <NoteFiles files={(n.params as any).files} />}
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
      <div className={clsx('my-1.5 flex items-end gap-2', out ? 'justify-end' : 'justify-start')}>
        {!out && avatar && <img src={avatar} alt="" className="mb-0.5 h-7 w-7 shrink-0 rounded-full object-cover" />}
        <div className={clsx('max-w-[70%] rounded-lg px-2.5 py-1.5 text-[13px] leading-snug shadow-sm', out ? 'bg-[#2f6fb3] text-white' : 'border border-amo-border bg-white')}>
          <div className={clsx('mb-0.5 flex flex-wrap items-center gap-x-2 text-xs', out ? 'text-white/75' : 'text-amo-muted')}>
            <span>{time(m.created_at)} {m.author_name ?? refs.userName(m.author_id)}</span>
            {out && ticks}
            {m.status === 'error' && <span className="rounded bg-red-500/90 px-1 text-white" title={m.error ?? ''}>Не доставлено{m.error ? `: ${m.error}` : ''}</span>}
          </div>
          {m.body && <div className="whitespace-pre-wrap break-words">{linkify(m.body)}</div>}
          {m.attachments?.map((a, i) => <MsgAttachment key={i} a={a as any} />)}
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
  const e = item.data;
  const author = e.author_id ? refs.userName(e.author_id) : (e.meta?.bot as string) ?? 'Робот';
  let icon = '•';
  let tone = 'bg-amo-border/70 text-amo-muted';
  let body: React.ReactNode = EVENT_LABELS[e.type] ?? e.type;
  if (e.type === 'stage_changed') {
    const a = refs.stage(Number(e.value_after));
    const b = refs.stage(Number(e.value_before));
    icon = '⇄';
    tone = 'bg-amo-blue/15 text-amo-link';
    body = (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <span className="text-amo-muted">Этап:</span>
        {b && <span className="text-amo-muted line-through decoration-amo-muted/50">{b.name}</span>}
        {b && <span className="text-amo-muted">→</span>}
        {a && <StagePill name={a.name} color={a.color} />}
        {a && b && a.pipeline_id !== b.pipeline_id && <span className="text-amo-muted">(воронка «{refs.pipeline(a.pipeline_id)?.name}»)</span>}
      </span>
    );
  } else if (e.type === 'field_changed') {
    icon = '✎';
    body = (
      <>
        <span className="text-amo-muted">{fieldLabel(e.field)}:</span>{' '}
        {show(e.value_before) !== '—' && <><span className="text-amo-muted line-through decoration-amo-muted/50">{show(e.value_before)}</span> <span className="text-amo-muted">→</span> </>}
        <b className="font-semibold">{show(e.value_after)}</b>
      </>
    );
  } else if (e.type === 'responsible_changed') {
    icon = '👤';
    tone = 'bg-violet-500/15 text-violet-500';
    body = <><span className="text-amo-muted">Ответственный:</span> {refs.userName(e.value_before as string)} <span className="text-amo-muted">→</span> <b className="font-semibold">{refs.userName(e.value_after as string)}</b></>;
  } else if (e.type === 'tag_added' || e.type === 'tag_removed') {
    icon = '#';
    body = <><span className="text-amo-muted">{EVENT_LABELS[e.type]}:</span> <b className="font-semibold">{show(e.value_after)}</b></>;
  } else if (e.type === 'created') {
    icon = '✚';
    tone = 'bg-green-500/15 text-green-600';
    // Сделка қай Wazzup арнасынан келді: «Wazzup · WhatsApp · 77471271392» (Источник)
    const srcId = (e.value_after as any)?.source_id;
    const src = srcId ? refs.sources.find((x) => x.id === Number(srcId))?.name : null;
    const gw = src ? /^(wazzup|green api)\s*·\s*/i.exec(src) : null;
    const wz = gw ? src!.slice(gw[0].length) : null;
    const wzTag = gw && /green/i.test(gw[1]) ? 'GA' : 'WZ';
    body = (
      <>
        {e.entity === 'lead' ? 'Сделка создана' : e.entity === 'contact' ? 'Контакт создан' : 'Создано'}: <b className="font-semibold">{e.entity_name}</b>
        {wz ? (
          <span className="ml-1.5 inline-flex items-center gap-1 rounded border border-green-500/40 bg-green-500/10 px-1.5 align-middle text-[11px] font-semibold text-green-600" title={src ?? ''}>
            {wzTag} · {wz}
          </span>
        ) : src ? (
          <span className="ml-1.5 text-amo-muted">· {src}</span>
        ) : null}
      </>
    );
  } else if (e.type === 'automation_run') {
    // Salesbot: «Salesbot «Аты» запущен / завершён / әрекет»
    icon = '🤖';
    tone = 'bg-cyan-500/15 text-cyan-500';
    body = <span className="text-amo-text">{typeof e.value_after === 'string' ? e.value_after : `${EVENT_LABELS[e.type]}: ${show(e.value_after)}`}</span>;
  } else if (e.type === 'contact_linked' || e.type === 'contact_unlinked') {
    icon = '🔗';
  }
  return (
    <div className="my-1 flex items-start gap-2.5 text-[12.5px]">
      <span className={clsx('mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] leading-none', tone)}>{icon}</span>
      <div className="min-w-0 flex-1 leading-5">
        <span className="text-amo-text">{body}</span>
        <span className="ml-2 whitespace-nowrap text-[11px] text-amo-muted">{time(e.created_at)} · {author}</span>
      </div>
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

const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} МБ` : b >= 1024 ? `${Math.round(b / 1024)} КБ` : `${b} Б`);
function fileIcon(mime?: string | null, name?: string) {
  const m = mime ?? '';
  if (m.startsWith('image/')) return '🖼';
  if (m.startsWith('audio/')) return '🎵';
  if (m.startsWith('video/')) return '🎬';
  if (/pdf/.test(m) || /\.pdf$/i.test(name ?? '')) return '📄';
  if (/sheet|excel|csv/.test(m) || /\.(xlsx?|csv)$/i.test(name ?? '')) return '📊';
  if (/word|document/.test(m) || /\.docx?$/i.test(name ?? '')) return '📝';
  return '📎';
}

/** Примечаниедегі файлдар: суреттер — кішкентай көрініс, қалғаны — жүктеп алу белгісі */
function NoteFiles({ files }: { files: { path: string; name: string; mime: string | null; size: number }[] }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    sb().storage.from('crm-files').createSignedUrls(files.map((f) => f.path), 3600).then(({ data }: any) => {
      const m: Record<string, string> = {};
      (data ?? []).forEach((d: any) => d.signedUrl && (m[d.path] = d.signedUrl));
      setUrls(m);
    });
  }, [files]);
  const images = files.filter((f) => f.mime?.startsWith('image/'));
  const others = files.filter((f) => !f.mime?.startsWith('image/'));
  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((f) => (
            <a key={f.path} href={urls[f.path] ?? '#'} target="_blank" rel="noreferrer" title={f.name} className="block overflow-hidden rounded-md border border-amo-border bg-amo-bg">
              {urls[f.path] ? <img src={urls[f.path]} alt={f.name} className="h-24 w-24 object-cover transition hover:opacity-90" /> : <span className="block h-24 w-24 animate-pulse" />}
            </a>
          ))}
        </div>
      )}
      {others.map((f) => (
        <a key={f.path} href={urls[f.path] ?? '#'} target="_blank" rel="noreferrer" download={f.name} className="flex max-w-sm items-center gap-2 rounded-md border border-amo-border bg-amo-panel px-2.5 py-1.5 text-xs hover:border-amo-link">
          <span className="text-base">{fileIcon(f.mime, f.name)}</span>
          <span className="min-w-0 flex-1 truncate text-amo-link">{f.name}</span>
          <span className="shrink-0 text-amo-muted">{fmtSize(f.size)}</span>
          <span className="shrink-0 text-amo-muted">⤓</span>
        </a>
      ))}
    </div>
  );
}

/** Хабардағы файл: Supabase-те сақталса — сілтеме әр ашқанда жаңадан жасалады (ескірмейді) */
function MsgAttachment({ a }: { a: { url?: string; path?: string; name?: string; mime?: string } }) {
  const [url, setUrl] = useState<string | undefined>(a.path ? undefined : a.url);
  useEffect(() => {
    if (!a.path) return;
    sb().storage.from('crm-files').createSignedUrl(a.path, 3600).then(({ data }: any) => setUrl(data?.signedUrl ?? a.url));
  }, [a.path, a.url]);
  const key = a.url ?? a.name ?? '';
  if (a.mime?.startsWith('image') || /\.(png|jpe?g|gif|webp)(\?|$)/i.test(key))
    return (
      <a href={url ?? '#'} target="_blank" rel="noreferrer" className="mt-1 block">
        {url ? <img src={url} alt={a.name} className="max-h-60 rounded" /> : <span className="block h-32 w-40 animate-pulse rounded bg-black/10" />}
      </a>
    );
  if (a.mime?.startsWith('audio') || /\.(ogg|mp3|m4a|oga|opus)(\?|$)/i.test(key)) return url ? <audio controls src={url} className="mt-1 max-w-full" /> : null;
  return <a href={url ?? '#'} target="_blank" rel="noreferrer" className="mt-1 block underline">📎 {a.name}</a>;
}
