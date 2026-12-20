'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { sb } from '@/lib/supabase/client';
import { useRefs } from '../RefsProvider';
import { AdminOnly } from './SettingsShell';
import { AutoMore } from '../AutoMore';
import { MultiSelect } from '../MultiSelect';
import { Button, Input, Select } from '../ui';
import { amoDate } from '@/lib/format';

type Row = { id: number; at: string; kind: string; user_id: string | null; page: string | null; ip: string | null; user_agent: string | null };
const PAGE = 50;

/** Браузерді қысқа атпен көрсету: «Chrome 131 · Windows» */
function browserOf(ua: string | null) {
  if (!ua) return '—';
  const b = /Edg\/(\d+)/.exec(ua) ? `Edge ${/Edg\/(\d+)/.exec(ua)![1]}` : /OPR\/(\d+)/.exec(ua) ? 'Opera' : /Chrome\/(\d+)/.exec(ua) ? `Chrome ${/Chrome\/(\d+)/.exec(ua)![1]}` : /Firefox\/(\d+)/.exec(ua) ? `Firefox ${/Firefox\/(\d+)/.exec(ua)![1]}` : /Safari/.test(ua) ? 'Safari' : ua.slice(0, 30);
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} · ${os}` : b;
}

/** «Лог авторизаций» — amo-дағыдай: кім, қашан, қай бетке, IP, браузер; сүзгі */
export function AuthLog() {
  const refs = useRefs();
  const [rows, setRows] = useState<Row[]>([]);
  const [more, setMore] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [users, setUsers] = useState<string[]>([]);
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async (offset: number) => {
    const my = offset === 0 ? ++seq.current : seq.current;
    let q = sb().from('auth_log').select('*').order('at', { ascending: false }).range(offset, offset + PAGE - 1);
    if (users.length) q = q.in('user_id', users);
    if (kind) q = q.eq('kind', kind);
    if (from) q = q.gte('at', from);
    if (to) q = q.lte('at', to + 'T23:59:59');
    const { data } = await q;
    if (my !== seq.current) return;
    const got = (data ?? []) as Row[];
    setRows((p) => (offset === 0 ? got : [...p, ...got]));
    setMore(got.length === PAGE);
    setLoaded(true);
  }, [users, kind, from, to]);
  useEffect(() => { load(0); }, [load]);
  const active = users.length + (kind ? 1 : 0) + (from || to ? 1 : 0);

  return (
    <AdminOnly>
      <div className="page-head sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-amo-border bg-white px-4">
        <Link href="/settings/users" title="Назад к пользователям" className="flex h-9 w-9 items-center justify-center rounded-lg text-xl text-amo-text/70 transition hover:bg-gray-100">←</Link>
        <div className="relative">
          <button onClick={() => setFilterOpen((o) => !o)} className="flex h-9 items-center gap-1.5 rounded-lg border border-amo-border px-3 text-sm font-semibold transition hover:bg-gray-50">
            ⛃ Фильтр{active ? <span className="rounded-full bg-amo-blue px-1.5 text-[11px] text-white">{active}</span> : null} ›
          </button>
          {filterOpen && (
            <div className="modal-pop absolute left-0 top-11 z-40 w-[380px] space-y-2.5 rounded-xl border border-amo-border bg-white p-4 shadow-2xl">
              <MultiSelect placeholder="Все пользователи" options={refs.profiles.map((p) => [p.id, p.full_name] as [string, string])} value={users} onChange={setUsers} />
              <Select value={kind} onChange={(e) => setKind(e.target.value)} options={[['', 'Все типы'], ['web', 'Web'], ['api', 'API'], ['login', 'Вход']]} />
              <div className="flex items-center gap-2">
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                <span className="text-amo-muted">—</span>
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => { setUsers([]); setKind(''); setFrom(''); setTo(''); }}>Сбросить</Button>
                <Button variant="primary" onClick={() => setFilterOpen(false)}>Применить</Button>
              </div>
            </div>
          )}
        </div>
        <div className="page-title">Лог авторизаций</div>
      </div>
      <div className="p-4">
        <div className="overflow-x-auto rounded-xl border border-amo-border bg-white">
          <table className="amo-table">
            <thead>
              <tr><th>Дата</th><th>Тип</th><th>Пользователь</th><th>Страница</th><th>IP адрес</th><th>Браузер</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap tabular-nums">{amoDate(r.at)}</td>
                  <td>{r.kind === 'api' ? 'API' : r.kind === 'login' ? 'Вход' : 'Web'}</td>
                  <td className="whitespace-nowrap">{r.user_id ? refs.userName(r.user_id) : '—'}</td>
                  <td className="max-w-[420px] truncate text-amo-text/80" title={r.page ?? ''}>{r.page ?? '—'}</td>
                  <td className="whitespace-nowrap tabular-nums">{r.ip ?? '—'}</td>
                  <td className="whitespace-nowrap text-amo-text/80" title={r.user_agent ?? ''}>{browserOf(r.user_agent)}</td>
                </tr>
              ))}
              {loaded && !rows.length && <tr><td colSpan={6} className="py-14 text-center text-amo-muted">Записей пока нет</td></tr>}
            </tbody>
          </table>
          <AutoMore hasMore={loaded && more} count={rows.length} onMore={() => load(rows.length)} />
        </div>
      </div>
    </AdminOnly>
  );
}
