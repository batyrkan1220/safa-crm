'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { periodRange } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { PeriodPicker, StatsShell } from './StatsShell';

type Row = { id: string | null; in_cnt: number; out_cnt: number; in_sec: number; out_sec: number };
const COLORS = ['#7ab8f5', '#f5d76e', '#f3a683', '#f37575', '#8bc34a', '#b39ddb', '#4db6ac', '#ffb74d'];
const n = (v: unknown) => Number(v ?? 0);
const hms = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** «Звонки» — amo-дағыдай: әр сотрудникке кіріс/шығыс жолағы, «По количеству / По длительности» */
export function CallsReport() {
  const refs = useRefs();
  const [period, setPeriod] = useState<{ p: string; from?: string; to?: string }>({ p: 'month' });
  const [groups, setGroups] = useState<number[]>([]);
  const [mode, setMode] = useState<'count' | 'duration'>('count');
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    const [a, b] = periodRange(period.p, period.from, period.to);
    const { data } = await sb().rpc('calls_stats', { p_from: a.toISOString(), p_to: b.toISOString() });
    if (my !== seq.current) return;
    setRows((data ?? []) as Row[]);
    setLoaded(true);
  }, [period]);
  useEffect(() => { load(); }, [load]);

  const agg = rows
    .map((r) => ({ r, p: r.id ? refs.profiles.find((x) => x.id === r.id) : null }))
    .filter(({ p }) => !groups.length || (p?.group_id && groups.includes(p.group_id)))
    .map(({ r, p }) => ({
      id: r.id, name: p?.full_name ?? 'Без сотрудника',
      inV: mode === 'count' ? n(r.in_cnt) : n(r.in_sec), outV: mode === 'count' ? n(r.out_cnt) : n(r.out_sec),
      dur: n(r.in_sec) + n(r.out_sec),
    }))
    .sort((a, b) => b.inV + b.outV - (a.inV + a.outV));
  const max = Math.max(1, ...agg.map((a) => a.inV + a.outV));
  const fmt = (v: number) => (mode === 'count' ? v.toLocaleString('ru-RU') : hms(v));

  const filter = (
    <>
      <PeriodPicker value={period} onChange={setPeriod} />
      <MultiSelect placeholder="Все группы пользователей" options={refs.groups.map((g) => [g.id, g.name] as [number, string])} value={groups} onChange={setGroups} />
    </>
  );

  return (
    <StatsShell title="Звонки" filter={filter} filterCount={groups.length ? 1 : 0} actions={<Link href="/records" className="flex h-9 items-center rounded-lg border border-amo-border px-3 text-sm font-semibold hover:bg-gray-50">🎧 Записи звонков</Link>}>
      <div className="mb-4 rounded-xl border border-amo-blue/30 bg-amo-blue/[0.06] p-4 text-[13.5px] leading-relaxed text-amo-text/80">
        В отчете по звонкам представлен график, который позволяет быстро оценить эффективность работы как всего отдела продаж, так и каждого менеджера в частности,
        сравнив показатели по количеству и длительности звонков. Прослушать записи и оценить разговоры можно в разделе «Записи».
      </div>
      <div className="mb-3 flex items-center justify-between">
        <div className="text-[13px] text-amo-muted">{groups.length ? `Групп: ${groups.length}` : 'Все группы пользователей'}</div>
        <div className="flex overflow-hidden rounded-lg border border-amo-border text-sm">
          <button onClick={() => setMode('count')} className={clsx('px-3 py-1.5 transition', mode === 'count' ? 'bg-amo-blue text-white' : 'hover:bg-gray-50')}>По количеству</button>
          <button onClick={() => setMode('duration')} className={clsx('px-3 py-1.5 transition', mode === 'duration' ? 'bg-amo-blue text-white' : 'hover:bg-gray-50')}>По длительности</button>
        </div>
      </div>
      <div className="rounded-xl border border-amo-border bg-white p-5">
        <div className="mb-3 pl-[236px] text-[12px] text-amo-muted">Входящий / Исходящий</div>
        {agg.map((a, i) => {
          const c = COLORS[i % COLORS.length];
          const w = ((a.inV + a.outV) / max) * 100;
          return (
            <div key={a.id ?? 'none'} className="mb-3 flex items-center gap-4">
              <div className="w-[220px] shrink-0 text-right leading-tight">
                <div className="truncate text-[14px] font-medium">{a.name}</div>
                <div className="text-[12px] text-amo-muted">Продолжительность: {hms(a.dur)}</div>
              </div>
              <div className="flex flex-1 items-center gap-3">
                <div className="flex h-8 overflow-hidden rounded-md" style={{ width: `${Math.max(3, w)}%` }}>
                  <div className="flex items-center px-2 text-[12px] text-black/60" style={{ flex: a.inV || 0.0001, background: c }}>{a.inV ? fmt(a.inV) : ''}</div>
                  <div className="flex items-center justify-end px-2 text-[12px] text-black/50" style={{ flex: a.outV || 0.0001, background: c, opacity: 0.6 }}>{a.outV ? fmt(a.outV) : ''}</div>
                </div>
                <span className="text-[24px] font-light tabular-nums">{fmt(a.inV + a.outV)}</span>
              </div>
            </div>
          );
        })}
        {loaded && !agg.length && <div className="py-10 text-center text-amo-muted">За выбранный период звонков нет</div>}
        {!loaded && <div className="py-10 text-center text-amo-muted">Загрузка…</div>}
      </div>
    </StatsShell>
  );
}
