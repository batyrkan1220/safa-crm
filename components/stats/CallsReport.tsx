'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { dt, periodRange, PERIOD_OPTIONS, phoneFmt } from '@/lib/format';
import type { Call } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { Select } from '../ui';
import { StatsShell } from './StatsShell';

const COLORS = ['#7ab8f5', '#f5d76e', '#f5b041', '#f37575', '#8bc34a', '#9575cd', '#4db6ac'];

export function CallsReport() {
  const refs = useRefs();
  const [period, setPeriod] = useState('week');
  const [users, setUsers] = useState<string[]>([]);
  const [mode, setMode] = useState<'count' | 'duration'>('count');
  const [calls, setCalls] = useState<Call[]>([]);

  const load = useCallback(async () => {
    const [a, b] = periodRange(period);
    let q = sb().from('calls').select('*').gte('created_at', a.toISOString()).lte('created_at', b.toISOString()).order('created_at', { ascending: false }).limit(20000);
    if (users.length) q = q.in('user_id', users);
    const { data } = await q;
    setCalls(data ?? []);
  }, [period, users]);

  useEffect(() => {
    load();
  }, [load]);

  const people = refs.profiles.filter((p) => p.is_active && (!users.length || users.includes(p.id)));
  const agg = people.map((p) => {
    const mine = calls.filter((c) => c.user_id === p.id);
    const inc = mine.filter((c) => c.direction === 'in');
    const out = mine.filter((c) => c.direction === 'out');
    const sum = (x: Call[]) => x.reduce((s, c) => s + c.duration_sec, 0);
    return { p, in: mode === 'count' ? inc.length : sum(inc), out: mode === 'count' ? out.length : sum(out), dur: sum(mine) };
  });
  const max = Math.max(1, ...agg.map((a) => Math.max(a.in, a.out)));
  const fmt = (v: number) => (mode === 'count' ? String(v) : `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`);

  return (
    <StatsShell title="Звонки">
      <div className="mb-4 flex items-center gap-2">
        <div className="w-60"><MultiSelect placeholder="Все" options={refs.profiles.map((p) => [p.id, p.full_name])} value={users} onChange={setUsers} /></div>
        <div className="w-60"><Select value={period} onChange={(e) => setPeriod(e.target.value)} options={PERIOD_OPTIONS} /></div>
        <div className="flex-1" />
        <div className="flex overflow-hidden rounded border text-sm">
          <button onClick={() => setMode('count')} className={clsx('px-3 py-1.5', mode === 'count' && 'bg-gray-100 font-semibold')}>По количеству</button>
          <button onClick={() => setMode('duration')} className={clsx('px-3 py-1.5', mode === 'duration' && 'bg-gray-100 font-semibold')}>По длительности</button>
        </div>
      </div>
      <div className="rounded border bg-white p-6">
        <div className="mb-2 pl-48 text-xs text-amo-muted">Входящий/Исходящий</div>
        {agg.map((a, i) => (
          <div key={a.p.id} className="mb-4 flex items-center gap-4">
            <div className="w-44 text-right text-sm">
              <div>{a.p.full_name}</div>
              <div className="text-xs text-amo-muted">Продолжительность {fmt(a.dur).padStart(5, '0')}</div>
            </div>
            <div className="flex-1 space-y-1">
              <div className="h-5 rounded" style={{ width: `${Math.max(2, (a.in / max) * 100)}%`, background: COLORS[i % 7] }} />
              <div className="h-5 rounded opacity-60" style={{ width: `${Math.max(2, (a.out / max) * 100)}%`, background: COLORS[i % 7] }} />
            </div>
            <div className="w-16 text-lg">{fmt(a.in + a.out)}</div>
          </div>
        ))}
      </div>
      <h3 className="mb-2 mt-6 font-semibold">Журнал звонков</h3>
      <table className="amo-table">
        <thead><tr><th>Дата</th><th>Тип</th><th>Номер</th><th>Сотрудник</th><th>Длительность</th><th>Статус</th><th>Сделка</th><th>Запись</th></tr></thead>
        <tbody>
          {calls.slice(0, 300).map((c) => (
            <tr key={c.id}>
              <td>{dt(c.created_at)}</td>
              <td>{c.direction === 'in' ? 'Входящий' : 'Исходящий'}</td>
              <td>{phoneFmt(c.phone)}</td>
              <td>{refs.userName(c.user_id)}</td>
              <td>{Math.floor(c.duration_sec / 60)}:{String(c.duration_sec % 60).padStart(2, '0')}</td>
              <td>{c.status}</td>
              <td>{c.lead_id ? <Link href={`/leads/${c.lead_id}`} className="link">#{c.lead_id}</Link> : ''}</td>
              <td>{c.recording_url && <audio controls src={c.recording_url} className="h-7" />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </StatsShell>
  );
}
