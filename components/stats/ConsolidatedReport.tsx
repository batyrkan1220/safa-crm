'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { money } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { Bars, StatsShell } from './StatsShell';

type Gran = 'day' | 'week' | 'month';

function bucket(dte: Date, g: Gran) {
  const x = new Date(dte);
  x.setHours(0, 0, 0, 0);
  if (g === 'week') x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  if (g === 'month') x.setDate(1);
  return x.toISOString().slice(0, 10);
}

/** Сводный отчет: сделкалар, контактілер, тапсырмалар — күн/апта/ай бойынша */
export function ConsolidatedReport() {
  const refs = useRefs();
  const [gran, setGran] = useState<Gran>('week');
  const [users, setUsers] = useState<string[]>([]);
  const [series, setSeries] = useState<Record<string, { label: string; value: number }[]>>({});

  const load = useCallback(async () => {
    const supabase = sb();
    const n = gran === 'day' ? 30 : gran === 'week' ? 16 : 12;
    const from = new Date();
    if (gran === 'day') from.setDate(from.getDate() - n);
    if (gran === 'week') from.setDate(from.getDate() - n * 7);
    if (gran === 'month') from.setMonth(from.getMonth() - n);
    const keys: string[] = [];
    for (let x = new Date(from); x <= new Date(); ) {
      const k = bucket(x, gran);
      if (!keys.includes(k)) keys.push(k);
      if (gran === 'day') x.setDate(x.getDate() + 1);
      else if (gran === 'week') x.setDate(x.getDate() + 7);
      else x.setMonth(x.getMonth() + 1);
    }
    const f = (q: any, col = 'responsible_id') => (users.length ? q.in(col, users) : q);
    const [leads, won, contacts, tasks, done] = await Promise.all([
      f(supabase.from('leads').select('created_at').gte('created_at', from.toISOString()).is('deleted_at', null).limit(100000)),
      f(supabase.from('leads').select('closed_at,price,stage_id').gte('closed_at', from.toISOString()).limit(100000)),
      f(supabase.from('contacts').select('created_at').gte('created_at', from.toISOString()).limit(100000)),
      f(supabase.from('tasks').select('created_at').gte('created_at', from.toISOString()).limit(100000)),
      f(supabase.from('tasks').select('completed_at').gte('completed_at', from.toISOString()).limit(100000)),
    ]);
    const count = (rows: any[], col: string, val?: (r: any) => number) => {
      const m: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
      for (const r of rows ?? []) if (r[col]) {
        const k = bucket(new Date(r[col]), gran);
        if (k in m) m[k] += val ? val(r) : 1;
      }
      return keys.map((k) => ({ label: k.slice(5).split('-').reverse().join('.'), value: m[k] }));
    };
    const wonRows = (won.data ?? []).filter((r: any) => refs.stage(r.stage_id)?.kind === 'won');
    const lostRows = (won.data ?? []).filter((r: any) => refs.stage(r.stage_id)?.kind === 'lost');
    setSeries({
      'Новые сделки': count(leads.data, 'created_at'),
      'Успешные сделки, сумма': count(wonRows, 'closed_at', (r) => Number(r.price)),
      'Успешные сделки': count(wonRows, 'closed_at'),
      'Нереализованные сделки': count(lostRows, 'closed_at'),
      'Новые контакты': count(contacts.data, 'created_at'),
      'Поставлено задач': count(tasks.data, 'created_at'),
      'Выполнено задач': count(done.data, 'completed_at'),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gran, users]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <StatsShell title="Сводный отчет">
      <div className="mb-4 flex items-center gap-4">
        <div className="flex gap-3 text-xs font-bold uppercase">
          {(['day', 'week', 'month'] as Gran[]).map((g) => (
            <button key={g} onClick={() => setGran(g)} className={clsx(gran === g ? 'border-b-2 border-amo-blue text-amo-blue' : 'text-amo-muted')}>
              {g === 'day' ? 'По дням' : g === 'week' ? 'По неделям' : 'По месяцам'}
            </button>
          ))}
        </div>
        <div className="w-72">
          <MultiSelect placeholder="Все сотрудники" options={refs.profiles.map((p) => [p.id, p.full_name])} value={users} onChange={setUsers} />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Object.entries(series).map(([title, data], i) => (
          <div key={title} className="rounded border bg-white p-4">
            <div className="mb-3 text-xs font-bold uppercase text-amo-muted">{title}</div>
            <Bars data={data} color={['#4c8bf7', '#8bc34a', '#8bc34a', '#f37575', '#ffb74d', '#9575cd', '#4db6ac'][i % 7]} format={title.includes('сумма') ? (v) => money(v, refs.account.currency) : undefined} />
          </div>
        ))}
      </div>
    </StatsShell>
  );
}
