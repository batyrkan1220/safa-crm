'use client';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { money } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { Button, Input, Select } from '../ui';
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

  const seq = useRef(0);
  const load = useCallback(async () => {
    const my = ++seq.current;
    const supabase = sb();
    const start = new Date(month + '-01T00:00:00');
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    const [{ data: g }, r] = await Promise.all([
      supabase.from('goals').select('*').eq('month', month + '-01'),
      supabase.rpc('goals_fact', { p_from: start.toISOString(), p_to: end.toISOString() }),
    ]);
    if (my !== seq.current) return;
    const gm: typeof goals = {};
    (g ?? []).forEach((x: any) => x.user_id && (gm[x.user_id] = { sum: Number(x.target_sum), count: x.target_count }));
    setGoals(gm);
    if (!r.error) {
      setFact(Object.fromEntries(((r.data ?? []) as any[]).map((x) => [x.id, { sum: Number(x.sum), count: Number(x.cnt) }])));
      return;
    }
    // Миграция әлі қолданылмаса — ескі жол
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
    await ok(supabase.from('goals').delete().eq('month', month + '-01'));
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
      {curMonth && <div className="absolute -top-1 bottom-[-4px] w-px bg-amo-muted/60" style={{ left: `${(today.getDate() / daysIn) * 100}%` }} />}
      {!g && <span className="absolute left-2 top-0 text-[11px] text-amo-muted">Цель не задана</span>}
      <div className={clsx('h-4 rounded', f >= g && g > 0 ? 'bg-lime-400' : 'bg-lime-300')} style={{ width: `${g ? Math.min(100, (f / g) * 100) : 0}%` }} />
      {g > 0 && f < g && <div className="absolute right-1 top-0 text-[10px] text-amo-muted">{Math.round((f / g) * 100)}%</div>}
    </div>
  );

  const shiftMonth = (n: number) => {
    const d0 = new Date(month + '-01T00:00:00');
    d0.setMonth(d0.getMonth() + n);
    setMonth(d0.toISOString().slice(0, 7));
  };
  const monthLabel = new Date(month + '-01T00:00:00').toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
  const daysIn = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const today = new Date();
  const curMonth = today.toISOString().slice(0, 7) === month;

  if (edit)
    return (
      <StatsShell
        title="Цели по сделкам"
        actions={
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setEdit(false)}>Выйти</Button>
            <Button variant="primary" onClick={save}>Сохранить</Button>
          </div>
        }
      >
        <div className="mb-4 rounded border bg-white p-4 text-sm text-amo-muted">
          Установите цели по количеству и/или сумме сделок для каждого менеджера. С этого момента каждый менеджер видит свою цель и прогресс ее выполнения.
        </div>
        <div className="mb-4 flex items-center gap-4">
          <span className="text-sm">на</span>
          <div className="flex items-center rounded border bg-white">
            <button className="px-3 py-1.5" onClick={() => shiftMonth(-1)}>‹</button>
            <span className="w-40 text-center text-sm capitalize">{monthLabel}</span>
            <button className="px-3 py-1.5" onClick={() => shiftMonth(1)}>›</button>
          </div>
        </div>
        <div className="rounded border bg-white p-6">
          <div className="mb-2 grid grid-cols-[1fr_160px_160px] gap-3 text-xs text-amo-muted">
            <span>Всего</span>
            <span>Бюджет: {money(Object.values(draft).reduce((x, v) => x + (Number(v?.sum) || 0), 0), cur)}</span>
            <span>Количество: {Object.values(draft).reduce((x, v) => x + (Number(v?.count) || 0), 0)}</span>
          </div>
          {[...refs.groups.map((g) => ({ id: g.id as number | null, name: g.name })), { id: null, name: 'Без группы' }].map((g) => {
            const list = refs.profiles.filter((p) => p.is_active && (p.group_id ?? null) === g.id);
            if (!list.length) return null;
            return (
              <div key={String(g.id)} className="mt-4">
                <div className="mb-1 font-bold">{g.name}</div>
                {list.map((p) => (
                  <div key={p.id} className="grid grid-cols-[1fr_160px_160px] items-center gap-3 py-1">
                    <span className="truncate text-sm">{p.full_name}</span>
                    <Input placeholder="Бюджет" value={draft[p.id]?.sum ?? ''} onChange={(e) => setDraft({ ...draft, [p.id]: { ...draft[p.id], sum: e.target.value } })} />
                    <Input placeholder="Количество" value={draft[p.id]?.count ?? ''} onChange={(e) => setDraft({ ...draft, [p.id]: { ...draft[p.id], count: e.target.value } })} />
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </StatsShell>
    );

  return (
    <StatsShell
      title="Цели по сделкам"
      actions={refs.me.role !== 'manager' && <Button onClick={() => { setDraft(Object.fromEntries(refs.profiles.map((p) => [p.id, { sum: String(goals[p.id]?.sum ?? ''), count: String(goals[p.id]?.count ?? '') }]))); setEdit(true); }}>Настройки целей</Button>}
    >
      <div className="mb-4 flex items-center gap-3">
        <div className="flex items-center rounded border bg-white">
          <button className="px-3 py-1.5" onClick={() => shiftMonth(-1)}>‹</button>
          <span className="w-40 text-center text-sm capitalize">{monthLabel}{curMonth ? ` · ${today.getDate()} дней из ${daysIn}` : ''}</span>
          <button className="px-3 py-1.5" onClick={() => shiftMonth(1)}>›</button>
        </div>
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
    </StatsShell>
  );
}
