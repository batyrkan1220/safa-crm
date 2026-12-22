'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { cacheGet, cacheSet } from '@/lib/viewCache';
import { money, periodRange, PERIOD_OPTIONS } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { StatsShell } from './StatsShell';

type Row = {
  id: string; work_cnt: number; work_sum: number; created_cnt: number; created_sum: number; won_cnt: number; won_sum: number; lost_cnt: number;
  notes: number; tasks_done: number; calls: number; call_sec: number; messages: number;
};
const n = (v: unknown) => Number(v ?? 0);
const fmtN = (v: number) => v.toLocaleString('ru-RU');
const dur = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

const COLS: { key: string; label: string; v: (r: Row, cur: string) => string; sort: (r: Row) => number }[] = [
  { key: 'work', label: 'Сделок в работе', v: (r, c) => (r.work_cnt ? `${fmtN(n(r.work_cnt))} (${money(n(r.work_sum), c)})` : ''), sort: (r) => n(r.work_cnt) },
  { key: 'created', label: 'Создано сделок', v: (r, c) => (r.created_cnt ? `${fmtN(n(r.created_cnt))} (${money(n(r.created_sum), c)})` : ''), sort: (r) => n(r.created_cnt) },
  { key: 'won', label: 'Выиграно сделок', v: (r, c) => (r.won_cnt ? `${fmtN(n(r.won_cnt))} (${money(n(r.won_sum), c)})` : ''), sort: (r) => n(r.won_cnt) },
  { key: 'lost', label: 'Проиграно сделок', v: (r) => (r.lost_cnt ? fmtN(n(r.lost_cnt)) : ''), sort: (r) => n(r.lost_cnt) },
  { key: 'notes', label: 'Примечаний', v: (r) => (r.notes ? fmtN(n(r.notes)) : ''), sort: (r) => n(r.notes) },
  { key: 'tasks', label: 'Задач выполнено', v: (r) => (r.tasks_done ? fmtN(n(r.tasks_done)) : ''), sort: (r) => n(r.tasks_done) },
  { key: 'calls', label: 'Звонков', v: (r) => (r.calls ? `${fmtN(n(r.calls))} · ${dur(n(r.call_sec))}` : ''), sort: (r) => n(r.calls) },
  { key: 'msg', label: 'Исх. сообщений', v: (r) => (r.messages ? fmtN(n(r.messages)) : ''), sort: (r) => n(r.messages) },
];

/** «Отчет по сотрудникам» — amo-дағыдай: тақырыптағы «по [сотрудникам ▾] [период ▾]» */
export function EmployeesReport() {
  const refs = useRefs();
  const cur = refs.account.currency;
  const [who, setWho] = useState<{ kind: 'all' } | { kind: 'group'; id: number } | { kind: 'user'; id: string }>({ kind: 'all' });
  const [period, setPeriod] = useState('week');
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [sort, setSort] = useState<{ k: string; d: 1 | -1 }>({ k: 'work', d: -1 });
  const [menu, setMenu] = useState<'who' | 'period' | null>(null);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!menu) return;
    const h = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && setMenu(null);
    document.addEventListener('pointerdown', h, true);
    return () => document.removeEventListener('pointerdown', h, true);
  }, [menu]);

  const load = useCallback(async () => {
    const my = ++seq.current;
    const key = `empl:${refs.tenant.id}:${refs.me.id}:${period}`;
    const c = cacheGet<Row[]>(key);
    if (c) { setRows(c); setLoaded(true); }
    const [a, b] = periodRange(period);
    const { data } = await sb().rpc('employees_report', { p_from: a.toISOString(), p_to: b.toISOString() });
    if (my !== seq.current) return;
    if (data) { setRows(data as Row[]); cacheSet(key, data); }
    setLoaded(true);
  }, [period, refs.tenant.id, refs.me.id]);
  useEffect(() => { load(); }, [load]);

  const prof = (id: string) => refs.profiles.find((p) => p.id === id);
  const shown = useMemo(() => {
    const col = COLS.find((c) => c.key === sort.k);
    return rows
      .filter((r) => {
        const p = prof(r.id);
        if (!p?.is_active) return false;
        if (who.kind === 'group') return p.group_id === who.id;
        if (who.kind === 'user') return r.id === who.id;
        return true;
      })
      .sort((a, b) => (col ? (col.sort(a) - col.sort(b)) * sort.d : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, who, sort, refs.profiles]);
  const total = (f: (r: Row) => number) => shown.reduce((a, r) => a + f(r), 0);

  const whoLabel = who.kind === 'all' ? 'всем сотрудникам' : who.kind === 'group' ? refs.groups.find((g) => g.id === who.id)?.name ?? '' : prof(who.id)?.full_name ?? '';
  const periodLabel = PERIOD_OPTIONS.find(([k]) => k === period)?.[1]?.replace(/^За /, '') ?? '';
  const ql = q.toLowerCase();

  const title = (
    <span ref={box} className="relative flex items-center gap-2 normal-case">
      <span className="uppercase">Отчет по</span>
      <button onClick={() => setMenu(menu === 'who' ? null : 'who')} className="border-b border-dashed border-amo-text/40 uppercase hover:text-amo-link">{whoLabel}</button>
      <button onClick={() => setMenu(menu === 'period' ? null : 'period')} className="border-b border-dashed border-amo-text/40 uppercase hover:text-amo-link">{periodLabel}</button>
      {menu === 'who' && (
        <div className="modal-pop absolute left-16 top-9 z-50 max-h-[420px] w-72 overflow-hidden rounded-xl border border-amo-border bg-white text-[14px] font-normal normal-case tracking-normal shadow-2xl">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск" className="w-full border-b border-amo-border px-3 py-2 text-sm outline-none" />
          <div className="max-h-[360px] overflow-y-auto">
            <button onClick={() => { setWho({ kind: 'all' }); setMenu(null); }} className="block w-full px-3 py-2 text-left hover:bg-gray-50">Все сотрудники</button>
            {[...refs.groups, { id: -1, name: 'Без группы' } as { id: number; name: string }].map((g) => {
              const us = refs.profiles.filter((p) => p.is_active && (g.id === -1 ? !p.group_id : p.group_id === g.id) && p.full_name.toLowerCase().includes(ql));
              if (!us.length) return null;
              return (
                <div key={g.id}>
                  <button onClick={() => { if (g.id > 0) { setWho({ kind: 'group', id: g.id }); setMenu(null); } }} className="block w-full bg-amo-blue/10 px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-amo-link hover:bg-amo-blue/20">{g.name}</button>
                  {us.map((u) => (
                    <button key={u.id} onClick={() => { setWho({ kind: 'user', id: u.id }); setMenu(null); }} className="block w-full truncate px-3 py-2 text-left hover:bg-gray-50">{u.full_name}</button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {menu === 'period' && (
        <div className="modal-pop absolute left-56 top-9 z-50 w-56 overflow-hidden rounded-xl border border-amo-border bg-white text-[14px] font-normal normal-case tracking-normal shadow-2xl">
          {PERIOD_OPTIONS.map(([k, l]) => (
            <button key={k} onClick={() => { setPeriod(k); setMenu(null); }} className={clsx('block w-full border-b border-amo-border/50 px-3 py-2 text-left last:border-b-0 hover:bg-gray-50', period === k && 'font-semibold text-amo-link')}>{l}</button>
          ))}
        </div>
      )}
    </span>
  );

  return (
    <StatsShell title={title}>
      <div className="overflow-x-auto rounded-xl border border-amo-border bg-white">
        <table className="amo-table">
          <thead>
            <tr>
              <th className="min-w-[200px]">Название</th>
              {COLS.map((c) => (
                <th key={c.key} className="cursor-pointer select-none text-right hover:text-amo-text" onClick={() => setSort((s) => ({ k: c.key, d: s.k === c.key ? (s.d === 1 ? -1 : 1) : -1 }))}>
                  {c.label}{sort.k === c.key ? (sort.d === -1 ? ' ▼' : ' ▲') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/leads/list/${refs.pipelines.find((p) => p.is_main)?.id ?? refs.pipelines[0]?.id ?? ''}`} className="font-medium text-amo-link hover:underline">{prof(r.id)?.full_name}</Link></td>
                {COLS.map((c) => <td key={c.key} className="whitespace-nowrap text-right tabular-nums">{c.v(r, cur)}</td>)}
              </tr>
            ))}
            {loaded && shown.length > 1 && (
              <tr className="font-semibold">
                <td>Итого</td>
                <td className="text-right tabular-nums">{fmtN(total((r) => n(r.work_cnt)))} ({money(total((r) => n(r.work_sum)), cur)})</td>
                <td className="text-right tabular-nums">{fmtN(total((r) => n(r.created_cnt)))}</td>
                <td className="text-right tabular-nums">{fmtN(total((r) => n(r.won_cnt)))} ({money(total((r) => n(r.won_sum)), cur)})</td>
                <td className="text-right tabular-nums">{fmtN(total((r) => n(r.lost_cnt)))}</td>
                <td className="text-right tabular-nums">{fmtN(total((r) => n(r.notes)))}</td>
                <td className="text-right tabular-nums">{fmtN(total((r) => n(r.tasks_done)))}</td>
                <td className="text-right tabular-nums">{fmtN(total((r) => n(r.calls)))}</td>
                <td className="text-right tabular-nums">{fmtN(total((r) => n(r.messages)))}</td>
              </tr>
            )}
            {!loaded && Array.from({ length: 8 }).map((_, i) => (
              <tr key={i}>{Array.from({ length: COLS.length + 1 }).map((__, j) => <td key={j}><div className="h-3 animate-pulse rounded bg-amo-border/70" /></td>)}</tr>
            ))}
            {loaded && !shown.length && <tr><td colSpan={COLS.length + 1} className="py-14 text-center text-amo-muted">Нет сотрудников</td></tr>}
          </tbody>
        </table>
      </div>
    </StatsShell>
  );
}
