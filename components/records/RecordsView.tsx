'use client';
import { CallButton } from '@/components/phone/CallButton';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { amoDate, dt, periodRange, phoneFmt } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { AutoMore } from '../AutoMore';
import { Button, Select, StagePill, Textarea, useToast } from '../ui';
import { PeriodPicker } from '../stats/StatsShell';
import { IconSearch } from '../icons';
import { ListsMenu } from '../lists/ListsView';

type CallRow = {
  id: number; direction: 'in' | 'out'; phone: string; duration_sec: number; status: string; recording_url: string | null;
  user_id: string | null; contact_id: number | null; lead_id: number | null; created_at: string;
  reviewed_by: string | null; reviewed_at: string | null; review_score: number | null; review_comment: string | null;
  leads?: { id: number; name: string; stage_id: number } | null; contacts?: { id: number; name: string } | null;
};
type Summary = { total: number; recorded: number; answered: number; missed: number; avg_sec: number; total_sec: number; reviewed: number; avg_score: number | null };

const PAGE = 50;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const hms = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} ч ${Math.floor((s % 3600) / 60)} мин` : `${Math.floor(s / 60)} мин`);
const STATUS: Record<string, [string, string]> = {
  answered: ['Состоялся', 'text-emerald-600'],
  missed: ['Пропущен', 'text-red-500'],
  busy: ['Занято', 'text-amber-600'],
  failed: ['Ошибка связи', 'text-red-500'],
};
/** Шығыс қоңырауда «пропущен» емес — клиент жауап бермеді */
const statusOf = (status: string, dir?: string): [string, string] =>
  status === 'missed' && dir === 'out' ? ['Не ответил', 'text-amber-600'] : STATUS[status] ?? [status, 'text-amo-muted'];
const SPEEDS = [1, 1.25, 1.5, 2];

/**
 * «Записи» — барлық сделкалар бойынша қоңырау жазбалары (әкімші мен РОП үшін):
 * жылдам іздеу, толық сүзгі, ыңғайлы ойнатқыш (жылдамдық, ±10 с, пернетақта), бағалау және түсініктеме (разбор).
 */
export function RecordsView() {
  const refs = useRefs();
  const { toast, toastNode } = useToast();
  const allowed = refs.me.role === 'admin' || refs.me.role === 'rop';

  // Сүзгілер
  const [period, setPeriod] = useState<{ p: string; from?: string; to?: string }>({ p: 'week' });
  const [users, setUsers] = useState<string[]>([]);
  const [groups, setGroups] = useState<number[]>([]);
  const [dir, setDir] = useState('');
  const [status, setStatus] = useState('');
  const [minDur, setMinDur] = useState('');
  const [onlyRec, setOnlyRec] = useState(true);
  const [review, setReview] = useState('');
  const [q, setQ] = useState('');
  const [qDeb, setQDeb] = useState('');
  useEffect(() => { const t = setTimeout(() => setQDeb(q.trim()), 350); return () => clearTimeout(t); }, [q]);

  const [rows, setRows] = useState<CallRow[]>([]);
  const [more, setMore] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [sum, setSum] = useState<Summary | null>(null);
  const [sel, setSel] = useState<CallRow | null>(null);
  const seq = useRef(0);

  // Топ таңдалса — сол топтың адамдары
  const userIds = useMemo(() => {
    const fromGroups = groups.length ? refs.profiles.filter((p) => p.group_id && groups.includes(p.group_id)).map((p) => p.id) : [];
    const set = [...new Set([...users, ...fromGroups])];
    return set.length ? set : null;
  }, [users, groups, refs.profiles]);

  const load = useCallback(async (offset: number) => {
    const my = offset === 0 ? ++seq.current : seq.current;
    const supabase = sb();
    const [a, b] = periodRange(period.p, period.from, period.to);
    let query = supabase
      .from('calls')
      .select('*, leads(id,name,stage_id), contacts(id,name)')
      .gte('created_at', a.toISOString())
      .lte('created_at', b.toISOString())
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE - 1);
    if (userIds) query = query.in('user_id', userIds);
    if (dir) query = query.eq('direction', dir);
    if (status) query = status === 'answered' ? query.eq('status', 'answered') : query.neq('status', 'answered');
    if (minDur) query = query.gte('duration_sec', Number(minDur));
    if (onlyRec) query = query.not('recording_url', 'is', null);
    if (review === 'no') query = query.is('reviewed_at', null);
    if (review === 'yes') query = query.not('reviewed_at', 'is', null);
    if (review === 'low') query = query.lte('review_score', 2);
    if (qDeb) {
      const digits = qDeb.replace(/\D/g, '');
      if (digits.length >= 3) query = query.ilike('phone', `%${digits}%`);
      else {
        // Аты бойынша: контакт немесе сделка
        const [c, l] = await Promise.all([
          supabase.from('contacts').select('id').ilike('name', `%${qDeb}%`).limit(300),
          supabase.from('leads').select('id').ilike('name', `%${qDeb}%`).limit(300),
        ]);
        const cids = (c.data ?? []).map((x: any) => x.id);
        const lids = (l.data ?? []).map((x: any) => x.id);
        if (!cids.length && !lids.length) { if (my === seq.current) { setRows([]); setMore(false); setLoaded(true); } return; }
        const ors = [cids.length ? `contact_id.in.(${cids.join(',')})` : '', lids.length ? `lead_id.in.(${lids.join(',')})` : ''].filter(Boolean).join(',');
        query = query.or(ors);
      }
    }
    const { data } = await query;
    if (my !== seq.current) return;
    const got = (data ?? []) as CallRow[];
    setRows((p) => (offset === 0 ? got : [...p, ...got]));
    setMore(got.length === PAGE);
    setLoaded(true);
  }, [period, userIds, dir, status, minDur, onlyRec, review, qDeb]);

  useEffect(() => {
    setLoaded(false);
    load(0);
    const [a, b] = periodRange(period.p, period.from, period.to);
    sb().rpc('calls_summary', { p_from: a.toISOString(), p_to: b.toISOString(), p_users: userIds, p_dir: dir || null }).then(({ data }: { data: unknown }) => { if (data) setSum(data as Summary); });
  }, [load, period, userIds, dir]);

  // ── Ойнатқыш ──────────────────────────────────────────────
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const [paused, setPaused] = useState(true);
  const [t, setT] = useState(0);
  const [len, setLen] = useState(0);
  const [speed, setSpeed] = useState(1);
  const cur = rows.find((r) => r.id === playing) ?? null;

  function play(r: CallRow) {
    if (!r.recording_url) return;
    const el = audio.current;
    if (!el) return;
    if (playing === r.id) { if (el.paused) el.play(); else el.pause(); return; }
    el.src = r.recording_url;
    el.playbackRate = speed;
    el.play().catch(() => toast('Не удалось воспроизвести запись', true));
    setPlaying(r.id);
    setSel(r);
  }
  const step = (d: number) => {
    const i = rows.findIndex((r) => r.id === playing);
    const next = rows.slice(i + 1).concat(rows.slice(0, Math.max(0, i))).filter((r) => r.recording_url);
    const target = d > 0 ? rows.slice(i + 1).find((r) => r.recording_url) : [...rows.slice(0, Math.max(0, i))].reverse().find((r) => r.recording_url);
    if (target) play(target);
    else if (!next.length) toast('Других записей нет');
  };
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const tu = () => setT(el.currentTime);
    const lm = () => setLen(el.duration || 0);
    const pp = () => setPaused(el.paused);
    el.addEventListener('timeupdate', tu); el.addEventListener('loadedmetadata', lm); el.addEventListener('play', pp); el.addEventListener('pause', pp); el.addEventListener('ended', pp);
    return () => { el.removeEventListener('timeupdate', tu); el.removeEventListener('loadedmetadata', lm); el.removeEventListener('play', pp); el.removeEventListener('pause', pp); el.removeEventListener('ended', pp); };
  }, []);
  // Пернетақта: бос орын — ойнату/тоқтату, ← → — 5 секунд
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !audio.current || playing === null) return;
      if (e.code === 'Space') { e.preventDefault(); if (audio.current.paused) audio.current.play(); else audio.current.pause(); }
      if (e.code === 'ArrowRight') audio.current.currentTime += 5;
      if (e.code === 'ArrowLeft') audio.current.currentTime -= 5;
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [playing]);

  function onReviewed(id: number, score: number, comment: string) {
    const patch = { review_score: score, review_comment: comment || null, reviewed_by: refs.me.id, reviewed_at: new Date().toISOString() };
    setRows((p) => p.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setSel((s) => (s && s.id === id ? { ...s, ...patch } : s));
  }

  const activeFilters = (users.length ? 1 : 0) + (groups.length ? 1 : 0) + (dir ? 1 : 0) + (status ? 1 : 0) + (minDur ? 1 : 0) + (review ? 1 : 0) + (onlyRec ? 0 : 1);
  const reset = () => { setUsers([]); setGroups([]); setDir(''); setStatus(''); setMinDur(''); setReview(''); setOnlyRec(true); setQ(''); };

  if (!allowed) return <div className="p-10 text-center text-amo-muted">Раздел «Записи» доступен администратору и РОП</div>;

  return (
    <div className="flex h-screen flex-col">
      {/* Тақырып және іздеу */}
      <div className="page-head flex h-16 shrink-0 items-center gap-3 border-b border-amo-border bg-white px-5">
        <ListsMenu current="/records" />
        <div className="ml-3 flex h-9 max-w-xl flex-1 items-center gap-2 rounded-lg border border-amo-border bg-gray-50 px-3 focus-within:border-amo-blue focus-within:bg-white">
          <IconSearch size={17} className="text-amo-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Телефон, имя контакта или название сделки" className="h-full flex-1 bg-transparent text-sm outline-none" />
          {q && <button onClick={() => setQ('')} className="text-amo-muted hover:text-amo-text">×</button>}
        </div>
        <div className="flex-1" />
        <Link href="/stats/calls" className="text-sm text-amo-link hover:underline">Отчёт по звонкам →</Link>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Сол жақ сүзгі */}
        <aside className="hidden w-[260px] shrink-0 space-y-3 overflow-y-auto border-r border-amo-border bg-white p-4 lg:block">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-amo-muted">Фильтр</span>
            {activeFilters > 0 && <button onClick={reset} className="text-[12.5px] text-amo-link hover:underline">Сбросить ({activeFilters})</button>}
          </div>
          <PeriodPicker value={period} onChange={setPeriod} />
          <MultiSelect placeholder="Все менеджеры" options={refs.profiles.filter((p) => p.is_active).map((p) => [p.id, p.full_name] as [string, string])} value={users} onChange={setUsers} />
          <MultiSelect placeholder="Все группы" options={refs.groups.map((g) => [g.id, g.name] as [number, string])} value={groups} onChange={setGroups} />
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-gray-100 p-1">
            {([['', 'Все'], ['in', 'Входящие'], ['out', 'Исходящие']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setDir(k)} className={clsx('rounded-md py-1.5 text-[12.5px] font-medium transition', dir === k ? 'bg-white shadow-sm' : 'text-amo-muted hover:text-amo-text')}>{l}</button>
            ))}
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} options={[['', 'Любой результат'], ['answered', 'Состоявшиеся'], ['missed', 'Пропущенные / не ответили'], ['failed', 'Ошибка связи']]} />
          <Select value={minDur} onChange={(e) => setMinDur(e.target.value)} options={[['', 'Любая длительность'], ['30', 'Дольше 30 сек'], ['60', 'Дольше 1 мин'], ['180', 'Дольше 3 мин'], ['300', 'Дольше 5 мин'], ['600', 'Дольше 10 мин']]} />
          <Select value={review} onChange={(e) => setReview(e.target.value)} options={[['', 'Все записи'], ['no', 'Не прослушанные (без оценки)'], ['yes', 'С оценкой'], ['low', 'Плохие (оценка 1–2)']]} />
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-amo-blue" checked={onlyRec} onChange={(e) => setOnlyRec(e.target.checked)} />
            Только с записью
          </label>
          <div className="rounded-lg bg-gray-50 p-3 text-[12px] leading-relaxed text-amo-muted">
            <b className="text-amo-text/80">Горячие клавиши:</b> пробел — пауза, ← → — перемотка на 5 сек.
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto p-4 pb-28">
          {/* Көрсеткіштер */}
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {[
              ['Всего звонков', sum ? sum.total.toLocaleString('ru-RU') : '…', ''],
              ['С записью', sum ? sum.recorded.toLocaleString('ru-RU') : '…', ''],
              ['Состоялись', sum ? sum.answered.toLocaleString('ru-RU') : '…', 'text-emerald-600'],
              ['Пропущено', sum ? sum.missed.toLocaleString('ru-RU') : '…', 'text-red-500'],
              ['Средняя длительность', sum ? mmss(Number(sum.avg_sec)) : '…', ''],
              ['Оценено', sum ? `${sum.reviewed}${sum.avg_score ? ` · ★ ${sum.avg_score}` : ''}` : '…', 'text-amber-600'],
            ].map(([l, v, c]) => (
              <div key={l} className="rounded-xl border border-amo-border bg-white px-4 py-3">
                <div className="text-[11.5px] text-amo-muted">{l}</div>
                <div className={clsx('mt-0.5 text-[22px] font-semibold tabular-nums', c)}>{v}</div>
              </div>
            ))}
          </div>
          {sum && <div className="mb-2 text-[12.5px] text-amo-muted">Общее время разговоров: {hms(Number(sum.total_sec))}</div>}

          <div className="overflow-x-auto rounded-xl border border-amo-border bg-white">
            <table className="amo-table">
              <thead>
                <tr>
                  <th className="w-12" /><th>Дата</th><th>Менеджер</th><th>Клиент</th><th>Сделка</th><th className="text-right">Длит.</th><th>Результат</th><th>Оценка</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const on = playing === r.id;
                  const st = statusOf(r.status, r.direction);
                  const stage = r.leads ? refs.stage(r.leads.stage_id) : null;
                  return (
                    <tr key={r.id} onClick={() => setSel(r)} className={clsx('cursor-pointer', sel?.id === r.id && '[&>td]:!bg-amo-blue/[0.07]')}>
                      <td onClick={(e) => e.stopPropagation()}>
                        {r.recording_url ? (
                          <button onClick={() => play(r)} title={on && !paused ? 'Пауза' : 'Слушать'} className={clsx('flex h-8 w-8 items-center justify-center rounded-full text-[12px] transition', on && !paused ? 'bg-amo-blue text-white' : 'bg-amo-blue/10 text-amo-link hover:bg-amo-blue/20')}>
                            {on && !paused ? '❚❚' : '▶'}
                          </button>
                        ) : <span className="flex h-8 w-8 items-center justify-center text-amo-muted/50" title="Нет записи">—</span>}
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className={clsx('text-[13px]', r.direction === 'in' ? 'text-emerald-600' : 'text-amo-link')} title={r.direction === 'in' ? 'Входящий' : 'Исходящий'}>{r.direction === 'in' ? '↙' : '↗'}</span>
                          <span className="tabular-nums">{amoDate(r.created_at)}</span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap">{r.user_id ? refs.userName(r.user_id) : <span className="text-amo-muted">—</span>}</td>
                      <td className="max-w-[220px]">
                        <div className="truncate">{r.contacts?.name ?? <span className="text-amo-muted">Без контакта</span>}</div>
                        <div className="text-[12px] tabular-nums text-amo-muted">{phoneFmt(r.phone)}</div>
                      </td>
                      <td className="max-w-[240px]" onClick={(e) => e.stopPropagation()}>
                        {r.leads ? (
                          <div className="min-w-0">
                            <Link href={`/leads/${r.leads.id}`} className="block truncate text-amo-link hover:underline">{r.leads.name}</Link>
                            {stage && <StagePill name={stage.name} color={stage.color} />}
                          </div>
                        ) : <span className="text-amo-muted">—</span>}
                      </td>
                      <td className="text-right tabular-nums">{mmss(r.duration_sec)}</td>
                      <td className={clsx('whitespace-nowrap text-[13px]', st[1])}>{st[0]}</td>
                      <td className="whitespace-nowrap">
                        {r.review_score ? <span className="text-amber-500" title={r.review_comment ?? ''}>{'★'.repeat(r.review_score)}<span className="text-amo-border">{'★'.repeat(5 - r.review_score)}</span></span> : <span className="text-[12.5px] text-amo-muted">не оценён</span>}
                      </td>
                    </tr>
                  );
                })}
                {!loaded && Array.from({ length: 8 }).map((_, i) => (
                  <tr key={'s' + i}>{Array.from({ length: 8 }).map((__, j) => <td key={j}><div className="h-3 animate-pulse rounded bg-amo-border/70" /></td>)}</tr>
                ))}
                {loaded && !rows.length && (
                  <tr><td colSpan={8} className="py-16 text-center text-amo-muted">
                    Записей не найдено{onlyRec ? ' — попробуйте снять галочку «Только с записью»' : ''}
                  </td></tr>
                )}
              </tbody>
            </table>
            <AutoMore hasMore={loaded && more} count={rows.length} onMore={() => load(rows.length)} />
          </div>
        </main>

        {/* Оң жақ: разбор */}
        {sel && <ReviewPanel key={sel.id} call={sel} onClose={() => setSel(null)} onPlay={() => play(sel)} playing={playing === sel.id && !paused} onReviewed={onReviewed} toast={toast} />}
      </div>

      {/* Төменгі ойнатқыш */}
      <div className={clsx('fixed bottom-0 left-[65px] right-0 z-30 border-t border-amo-border bg-white px-5 py-3 shadow-[0_-4px_16px_rgba(16,24,40,0.08)] transition-transform', cur ? 'translate-y-0' : 'translate-y-full')}>
        {cur && (
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1">
              <button onClick={() => step(-1)} title="Предыдущая запись" className="flex h-9 w-9 items-center justify-center rounded-lg text-amo-muted hover:bg-gray-100">⏮</button>
              <button onClick={() => audio.current && (audio.current.currentTime -= 10)} title="Назад 10 сек" className="flex h-9 w-10 items-center justify-center rounded-lg text-[12px] text-amo-muted hover:bg-gray-100">−10</button>
              <button onClick={() => play(cur)} className="flex h-11 w-11 items-center justify-center rounded-full bg-amo-blue text-white shadow hover:brightness-110">{paused ? '▶' : '❚❚'}</button>
              <button onClick={() => audio.current && (audio.current.currentTime += 10)} title="Вперёд 10 сек" className="flex h-9 w-10 items-center justify-center rounded-lg text-[12px] text-amo-muted hover:bg-gray-100">+10</button>
              <button onClick={() => step(1)} title="Следующая запись" className="flex h-9 w-9 items-center justify-center rounded-lg text-amo-muted hover:bg-gray-100">⏭</button>
            </div>
            <div className="w-56 min-w-0 leading-tight">
              <div className="truncate text-[14px] font-medium">{cur.contacts?.name ?? phoneFmt(cur.phone)}</div>
              <div className="truncate text-[12px] text-amo-muted">{cur.user_id ? refs.userName(cur.user_id) : '—'} · {dt(cur.created_at)}</div>
            </div>
            <span className="w-12 text-right text-[12.5px] tabular-nums text-amo-muted">{mmss(t)}</span>
            <input type="range" min={0} max={len || cur.duration_sec || 1} step={0.1} value={t} onChange={(e) => audio.current && (audio.current.currentTime = Number(e.target.value))} className="h-1.5 flex-1 cursor-pointer accent-amo-blue" />
            <span className="w-12 text-[12.5px] tabular-nums text-amo-muted">{mmss(len || cur.duration_sec)}</span>
            <button onClick={() => { const i = (SPEEDS.indexOf(speed) + 1) % SPEEDS.length; setSpeed(SPEEDS[i]); if (audio.current) audio.current.playbackRate = SPEEDS[i]; }} title="Скорость" className="h-8 w-14 rounded-lg border border-amo-border text-[12.5px] font-semibold hover:bg-gray-50">{speed}×</button>
            {cur.recording_url && <a href={cur.recording_url} target="_blank" rel="noreferrer" download title="Скачать" className="flex h-8 w-8 items-center justify-center rounded-lg text-amo-muted hover:bg-gray-100">⤓</a>}
            <button onClick={() => { audio.current?.pause(); setPlaying(null); }} title="Закрыть плеер" className="flex h-8 w-8 items-center justify-center rounded-lg text-xl text-amo-muted hover:bg-gray-100">×</button>
          </div>
        )}
      </div>
      <audio ref={audio} preload="none" className="hidden" />
      {toastNode}
    </div>
  );
}

/** Оң жақ панель: қоңырау туралы толық ақпарат және бағалау (1–5 жұлдыз + түсініктеме) */
function ReviewPanel({ call, onClose, onPlay, playing, onReviewed, toast }: {
  call: CallRow; onClose: () => void; onPlay: () => void; playing: boolean;
  onReviewed: (id: number, score: number, comment: string) => void; toast: (t: string, e?: boolean) => void;
}) {
  const refs = useRefs();
  const [score, setScore] = useState(call.review_score ?? 0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState(call.review_comment ?? '');
  const [busy, setBusy] = useState(false);
  const stage = call.leads ? refs.stage(call.leads.stage_id) : null;
  async function save() {
    if (!score) return toast('Поставьте оценку от 1 до 5', true);
    setBusy(true);
    const { error } = await sb().rpc('review_call', { p_id: call.id, p_score: score, p_comment: comment });
    setBusy(false);
    if (error) return toast(error.message, true);
    onReviewed(call.id, score, comment.trim());
    toast('Оценка сохранена');
  }
  const LABELS = ['', 'Очень плохо', 'Плохо', 'Нормально', 'Хорошо', 'Отлично'];
  return (
    <aside className="slide-in w-[340px] shrink-0 overflow-y-auto border-l border-amo-border bg-white pb-28">
      <div className="flex h-14 items-center justify-between border-b border-amo-border px-4">
        <span className="text-[13px] font-semibold uppercase tracking-wider">Разбор звонка</span>
        <button onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-lg text-xl text-amo-muted hover:bg-gray-100">×</button>
      </div>
      <div className="space-y-4 p-4 text-sm">
        <div className="flex items-center gap-3">
          {call.recording_url ? (
            <button onClick={onPlay} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amo-blue text-white shadow hover:brightness-110">{playing ? '❚❚' : '▶'}</button>
          ) : <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gray-100 text-amo-muted">—</span>}
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold">{call.contacts?.name ?? phoneFmt(call.phone)}</div>
            <div className="text-[12.5px] text-amo-muted">{call.direction === 'in' ? 'Входящий' : 'Исходящий'} · {mmss(call.duration_sec)} · {dt(call.created_at)}</div>
          </div>
        </div>
        <dl className="grid grid-cols-[96px_1fr] gap-y-2 rounded-lg bg-gray-50 p-3 text-[13px]">
          <dt className="text-amo-muted">Менеджер</dt><dd>{call.user_id ? refs.userName(call.user_id) : '—'}</dd>
          <dt className="text-amo-muted">Телефон</dt><dd className="tabular-nums"><span className="inline-flex items-center gap-1">{phoneFmt(call.phone)}<CallButton phone={call.phone} /></span></dd>
          <dt className="text-amo-muted">Контакт</dt><dd>{call.contacts ? <Link href={`/contacts/${call.contacts.id}`} className="text-amo-link hover:underline">{call.contacts.name}</Link> : '—'}</dd>
          <dt className="text-amo-muted">Сделка</dt>
          <dd className="min-w-0">{call.leads ? <><Link href={`/leads/${call.leads.id}`} className="block truncate text-amo-link hover:underline">{call.leads.name}</Link>{stage && <StagePill name={stage.name} color={stage.color} />}</> : '—'}</dd>
          <dt className="text-amo-muted">Результат</dt><dd>{statusOf(call.status, call.direction)[0]}</dd>
        </dl>

        <div>
          <div className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-amo-muted">Оценка разговора</div>
          <div className="flex items-center gap-1" onMouseLeave={() => setHover(0)}>
            {[1, 2, 3, 4, 5].map((i) => (
              <button key={i} onMouseEnter={() => setHover(i)} onClick={() => setScore(i)} className={clsx('text-[28px] leading-none transition', (hover || score) >= i ? 'text-amber-400' : 'text-amo-border hover:text-amber-200')}>★</button>
            ))}
            <span className="ml-2 text-[12.5px] text-amo-muted">{LABELS[hover || score]}</span>
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-amo-muted">Комментарий для менеджера</div>
          <Textarea rows={5} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Что хорошо, что улучшить: приветствие, выявление потребности, работа с возражениями, закрытие…" />
        </div>
        <Button variant="primary" className="w-full" disabled={busy} onClick={save}>{busy ? 'Сохраняем…' : call.reviewed_at ? 'Обновить оценку' : 'Сохранить оценку'}</Button>
        {call.reviewed_at && (
          <div className="text-[12px] text-amo-muted">Оценил: {call.reviewed_by ? refs.userName(call.reviewed_by) : '—'}, {dt(call.reviewed_at)}</div>
        )}
      </div>
    </aside>
  );
}
