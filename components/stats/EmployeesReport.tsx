'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { money, periodRange, PERIOD_OPTIONS } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { Select } from '../ui';
import { StatsShell } from './StatsShell';

interface Row { id: string; name: string; leads: number; leadsSum: number; notes: number; tasks: number; tasksDone: number; won: number; wonSum: number; calls: number; messages: number }

/** Отчет по сотрудникам */
export function EmployeesReport() {
  const refs = useRefs();
  const [period, setPeriod] = useState('week');
  const [group, setGroup] = useState('');
  const [rows, setRows] = useState<Row[]>([]);

  const load = useCallback(async () => {
    const supabase = sb();
    const [a, b] = periodRange(period);
    const A = a.toISOString();
    const B = b.toISOString();
    const openStages = refs.stages.filter((s) => s.kind === 'open' || s.kind === 'unsorted').map((s) => s.id);
    const wonStages = refs.stages.filter((s) => s.kind === 'won').map((s) => s.id);
    const [leads, won, notes, tasks, done, calls, msgs] = await Promise.all([
      supabase.from('leads').select('responsible_id,price').in('stage_id', openStages).is('deleted_at', null).limit(200000),
      supabase.from('leads').select('responsible_id,price').in('stage_id', wonStages).gte('closed_at', A).lte('closed_at', B).limit(100000),
      supabase.from('notes').select('created_by').gte('created_at', A).lte('created_at', B).limit(100000),
      supabase.from('tasks').select('responsible_id').eq('is_completed', false).is('deleted_at', null).limit(200000),
      supabase.from('tasks').select('responsible_id').eq('is_completed', true).gte('completed_at', A).lte('completed_at', B).limit(100000),
      supabase.from('calls').select('user_id').gte('created_at', A).lte('created_at', B).limit(100000),
      supabase.from('messages').select('author_id').eq('direction', 'out').gte('created_at', A).lte('created_at', B).limit(100000),
    ]);
    const m = new Map<string, Row>();
    refs.profiles
      .filter((p) => p.is_active && (!group || String(p.group_id) === group))
      .forEach((p) => m.set(p.id, { id: p.id, name: p.full_name, leads: 0, leadsSum: 0, notes: 0, tasks: 0, tasksDone: 0, won: 0, wonSum: 0, calls: 0, messages: 0 }));
    const inc = (id: string | null, k: keyof Row, v = 1) => {
      const r = id ? m.get(id) : undefined;
      if (r) (r[k] as number) += v;
    };
    (leads.data ?? []).forEach((l: any) => { inc(l.responsible_id, 'leads'); inc(l.responsible_id, 'leadsSum', Number(l.price)); });
    (won.data ?? []).forEach((l: any) => { inc(l.responsible_id, 'won'); inc(l.responsible_id, 'wonSum', Number(l.price)); });
    (notes.data ?? []).forEach((n: any) => inc(n.created_by, 'notes'));
    (tasks.data ?? []).forEach((t: any) => inc(t.responsible_id, 'tasks'));
    (done.data ?? []).forEach((t: any) => inc(t.responsible_id, 'tasksDone'));
    (calls.data ?? []).forEach((c: any) => inc(c.user_id, 'calls'));
    (msgs.data ?? []).forEach((c: any) => inc(c.author_id, 'messages'));
    setRows([...m.values()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, group]);

  useEffect(() => {
    load();
  }, [load]);

  const cur = refs.account.currency;
  return (
    <StatsShell title="Отчет по сотрудникам">
      <div className="mb-4 grid max-w-xl grid-cols-2 gap-2">
        <Select value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Всем сотрудникам" options={refs.groups.map((g) => [g.id, g.name])} />
        <Select value={period} onChange={(e) => setPeriod(e.target.value)} options={PERIOD_OPTIONS} />
      </div>
      <table className="amo-table">
        <thead>
          <tr>
            <th>Название</th><th>Сделок в работе</th><th>Добавлено примечаний</th><th>Задач в работе</th><th>Выполнено задач</th><th>Успешные сделки</th><th>Звонков</th><th>Исх. сообщений</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="text-amo-link">{r.name}</td>
              <td>{r.leads} ({money(r.leadsSum, cur)})</td>
              <td>{r.notes || ''}</td>
              <td>{r.tasks}</td>
              <td>{r.tasksDone || ''}</td>
              <td>{r.won ? `${r.won} (${money(r.wonSum, cur)})` : ''}</td>
              <td>{r.calls || ''}</td>
              <td>{r.messages || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </StatsShell>
  );
}
