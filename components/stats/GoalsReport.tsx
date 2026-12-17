'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { money } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { Button, Input, Modal, Select } from '../ui';
import { StatsShell } from './StatsShell';

/** Цели по сделкам: әр қызметкерге айлық жоспар (сома/саны) және факт */
export function GoalsReport() {
  const refs = useRefs();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [mode, setMode] = useState<'sum' | 'count'>('sum');
  const [group, setGroup] = useState('');
  const [goals, setGoals] = useState<Record<string, { sum: number; count: number }>>({});
  const [fact, setFact] = useState<Record<string, { sum: number; count: number }>>({});
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Record<string, { sum: string; count: string }>>({});

  const load = useCallback(async () => {
    const supabase = sb();
    const start = new Date(month + '-01T00:00:00');
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    const { data: g } = await supabase.from('goals').select('*').eq('month', month + '-01');
    const gm: typeof goals = {};
    (g ?? []).forEach((x: any) => x.user_id && (gm[x.user_id] = { sum: Number(x.target_sum), count: x.target_count }));
    setGoals(gm);
    const won = refs.stages.filter((s) => s.kind === 'won').map((s) => s.id);
    const { data: l } = await supabase.from('leads').select('responsible_id,price').in('stage_id', won).gte('closed_at', start.toISOString()).lt('closed_at', end.toISOString()).limit(100000);
    const fm: typeof fact = {};
    (l ?? []).forEach((x: any) => {
      if (!x.responsible_id) return;
      fm[x.responsible_id] ??= { sum: 0, count: 0 };
      fm[x.responsible_id].sum += Number(x.price);
      fm[x.responsible_id].count++;
    });
    setFact(fm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    const supabase = sb();
    await supabase.from('goals').delete().eq('month', month + '-01');
    const rows = Object.entries(draft)
      .filter(([, v]) => Number(v.sum) || Number(v.count))
      .map(([user_id, v]) => ({ user_id, month: month + '-01', target_sum: Number(v.sum) || 0, target_count: Number(v.count) || 0 }));
    if (rows.length) await supabase.from('goals').insert(rows);
    setEdit(false);
    load();
  }

  const people = refs.profiles.filter((p) => p.is_active && (!group || String(p.group_id) === group));
  const cur = refs.account.currency;
  const val = (o?: { sum: number; count: number }) => (mode === 'sum' ? o?.sum ?? 0 : o?.count ?? 0);
  const totalGoal = people.reduce((s, p) => s + val(goals[p.id]), 0);
  const totalFact = people.reduce((s, p) => s + val(fact[p.id]), 0);
  const fmt = (v: number) => (mode === 'sum' ? money(v, cur) : String(v));

  const bar = (g: number, f: number) => (
    <div className="relative h-4 flex-1 rounded bg-gray-100">
      <div className={clsx('h-4 rounded', f >= g && g > 0 ? 'bg-lime-400' : 'bg-lime-300')} style={{ width: `${g ? Math.min(100, (f / g) * 100) : 0}%` }} />
      {g > 0 && f < g && <div className="absolute right-1 top-0 text-[10px] text-amo-muted">{Math.round((f / g) * 100)}%</div>}
    </div>
  );

  return (
    <StatsShell
      title="Цели по сделкам"
      actions={refs.me.role !== 'manager' && <Button onClick={() => { setDraft(Object.fromEntries(refs.profiles.map((p) => [p.id, { sum: String(goals[p.id]?.sum ?? ''), count: String(goals[p.id]?.count ?? '') }]))); setEdit(true); }}>Настройки целей</Button>}
    >
      <div className="mb-4 flex items-center gap-3">
        <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-44" />
        <Select className="w-56" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Все группы" options={refs.groups.map((g) => [g.id, g.name])} />
        <div className="flex-1" />
        <div className="flex overflow-hidden rounded border text-sm">
          <button onClick={() => setMode('sum')} className={clsx('px-3 py-1.5', mode === 'sum' && 'bg-gray-100 font-semibold')}>По бюджету</button>
          <button onClick={() => setMode('count')} className={clsx('px-3 py-1.5', mode === 'count' && 'bg-gray-100 font-semibold')}>По количеству</button>
        </div>
      </div>
      <div className="space-y-3 rounded border bg-white p-6">
        <div className="flex items-center gap-4">
          <div className="w-48 font-semibold">Всего</div>
          {bar(totalGoal, totalFact)}
          <div className="w-56 text-right text-sm">{fmt(totalFact)} / {fmt(totalGoal)}</div>
        </div>
        {refs.groups.filter((g) => !group || String(g.id) === group).map((g) => (
          <div key={g.id}>
            <div className="mt-4 font-bold">{g.name}</div>
            {people.filter((p) => p.group_id === g.id).map((p) => (
              <div key={p.id} className="mt-2 flex items-center gap-4">
                <div className="w-48 truncate text-sm">{p.full_name}</div>
                {bar(val(goals[p.id]), val(fact[p.id]))}
                <div className="w-56 text-right text-sm">{fmt(val(fact[p.id]))} / {fmt(val(goals[p.id]))}</div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <Modal open={edit} onClose={() => setEdit(false)} title={`Цели на ${month}`} width={640}>
        <div className="max-h-[60vh] space-y-2 overflow-y-auto">
          <div className="grid grid-cols-[1fr_140px_100px] gap-2 text-xs text-amo-muted"><span>Сотрудник</span><span>Бюджет</span><span>Кол-во</span></div>
          {refs.profiles.filter((p) => p.is_active).map((p) => (
            <div key={p.id} className="grid grid-cols-[1fr_140px_100px] items-center gap-2">
              <span className="truncate text-sm">{p.full_name}</span>
              <Input value={draft[p.id]?.sum ?? ''} onChange={(e) => setDraft({ ...draft, [p.id]: { ...draft[p.id], sum: e.target.value } })} />
              <Input value={draft[p.id]?.count ?? ''} onChange={(e) => setDraft({ ...draft, [p.id]: { ...draft[p.id], count: e.target.value } })} />
            </div>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="primary" onClick={save}>Сохранить</Button>
          <Button variant="ghost" onClick={() => setEdit(false)}>Отменить</Button>
        </div>
      </Modal>
    </StatsShell>
  );
}
