'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { money, periodRange, PERIOD_OPTIONS } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { Select } from '../ui';
import { StatsShell } from './StatsShell';

/** Анализ продаж: әр этаптағы қазіргі сделкалар, кезеңде кіргендер, жоғалғандар, конверсия */
export function PipelineReport() {
  const refs = useRefs();
  const [pipelineId, setPipelineId] = useState(refs.pipelines.find((p) => p.is_main)?.id ?? refs.pipelines[0]?.id);
  const [period, setPeriod] = useState('week');
  const [users, setUsers] = useState<string[]>([]);
  const [data, setData] = useState<Record<number, { now: number; nowSum: number; entered: number; enteredSum: number; lost: number; lostSum: number }>>({});
  const [summary, setSummary] = useState({ created: 0, won: 0, wonSum: 0, lost: 0, lostSum: 0 });

  const stages = refs.stagesOf(pipelineId ?? 0);

  const load = useCallback(async () => {
    if (!pipelineId) return;
    const supabase = sb();
    const [a, b] = periodRange(period);
    const out: typeof data = {};
    let lq = supabase.from('leads').select('id,stage_id,price,responsible_id,created_at,closed_at').eq('pipeline_id', pipelineId).is('deleted_at', null).limit(100000);
    if (users.length) lq = lq.in('responsible_id', users);
    const { data: leads } = await lq;
    const byId = new Map<number, any>((leads ?? []).map((l: any) => [l.id, l]));
    stages.forEach((s) => (out[s.id] = { now: 0, nowSum: 0, entered: 0, enteredSum: 0, lost: 0, lostSum: 0 }));
    for (const l of leads ?? []) {
      const o = out[l.stage_id];
      if (o) {
        o.now++;
        o.nowSum += Number(l.price);
      }
    }
    const { data: ev } = await supabase
      .from('events')
      .select('entity_id,value_before,value_after,type')
      .eq('entity', 'lead')
      .in('type', ['stage_changed', 'created'])
      .gte('created_at', a.toISOString())
      .lte('created_at', b.toISOString())
      .limit(100000);
    const lostIds = stages.filter((s) => s.kind === 'lost').map((s) => s.id);
    for (const e of ev ?? []) {
      const l = byId.get(e.entity_id);
      if (!l) continue;
      const to = e.type === 'created' ? Number((e.value_after as any)?.stage_id) : Number(e.value_after);
      if (out[to]) {
        out[to].entered++;
        out[to].enteredSum += Number(l.price);
      }
      if (e.type === 'stage_changed' && lostIds.includes(to) && out[Number(e.value_before)]) {
        out[Number(e.value_before)].lost++;
        out[Number(e.value_before)].lostSum += Number(l.price);
      }
    }
    setData(out);
    const won = (leads ?? []).filter((l: any) => stages.find((s) => s.id === l.stage_id)?.kind === 'won' && l.closed_at && new Date(l.closed_at) >= a && new Date(l.closed_at) <= b);
    const lost = (leads ?? []).filter((l: any) => stages.find((s) => s.id === l.stage_id)?.kind === 'lost' && l.closed_at && new Date(l.closed_at) >= a && new Date(l.closed_at) <= b);
    setSummary({
      created: (leads ?? []).filter((l: any) => new Date(l.created_at) >= a && new Date(l.created_at) <= b).length,
      won: won.length,
      wonSum: won.reduce((s: number, l: any) => s + Number(l.price), 0),
      lost: lost.length,
      lostSum: lost.reduce((s: number, l: any) => s + Number(l.price), 0),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipelineId, period, users]);

  useEffect(() => {
    load();
  }, [load]);

  const cur = refs.account.currency;
  const openStages = stages.filter((s) => s.kind !== 'won' && s.kind !== 'lost');
  return (
    <StatsShell title="Анализ продаж">
      <div className="mb-4 grid max-w-3xl grid-cols-3 gap-2">
        <Select value={pipelineId} onChange={(e) => setPipelineId(Number(e.target.value))} options={refs.pipelines.map((p) => [p.id, p.name])} />
        <Select value={period} onChange={(e) => setPeriod(e.target.value)} options={PERIOD_OPTIONS} />
        <MultiSelect placeholder="Менеджеры" options={refs.profiles.map((p) => [p.id, p.full_name])} value={users} onChange={setUsers} />
      </div>
      <div className="flex gap-4 overflow-x-auto rounded border bg-white p-4">
        <div className="w-28 shrink-0 pt-10 text-xs uppercase text-amo-muted">
          <div className="text-center text-sm font-semibold text-amo-text">Новые</div>
          <div className="text-center text-5xl font-light text-amo-text">{summary.created}</div>
          <div className="mt-8">Сейчас</div>
          <div className="mt-8">Перешли в этап</div>
          <div className="mt-10">Потерянные</div>
        </div>
        {openStages.map((s, i) => {
          const d = data[s.id];
          const prev = i > 0 ? data[openStages[i - 1].id]?.entered : null;
          return (
            <div key={s.id} className="w-40 shrink-0 text-center">
              <div className="h-1" style={{ background: s.color }} />
              <div className="mt-2 truncate font-semibold">{s.name}</div>
              <div className="mt-6 text-sm">{d?.now ?? 0}</div>
              <div className="text-xs text-amo-muted">{money(d?.nowSum ?? 0, cur)}</div>
              <div className="mt-4 rounded bg-gray-50 py-3">
                <div className="text-3xl font-light">{d?.entered ?? 0}</div>
                <div className="text-xs text-amo-muted">{money(d?.enteredSum ?? 0, cur)}</div>
                {prev ? <div className="text-[11px] text-amo-blue">{Math.round(((d?.entered ?? 0) / prev) * 100)}% конверсия</div> : null}
              </div>
              <div className="mt-3 text-xs text-red-500">{d?.lost ?? 0} , {money(d?.lostSum ?? 0, cur)}</div>
            </div>
          );
        })}
      </div>
      <Funnel stages={openStages} data={data} cur={cur} />
      <div className="mt-4 grid max-w-3xl grid-cols-2 gap-4">
        <div className="rounded border bg-white p-4">
          <div className="text-xs font-bold uppercase text-lime-600">Успешно реализовано</div>
          <div className="text-3xl font-light">{summary.won}</div>
          <div className="text-sm text-amo-muted">{money(summary.wonSum, cur)}</div>
        </div>
        <div className="rounded border bg-white p-4">
          <div className="text-xs font-bold uppercase text-red-500">Закрыто и не реализовано</div>
          <div className="text-3xl font-light">{summary.lost}</div>
          <div className="text-sm text-amo-muted">{money(summary.lostSum, cur)}</div>
        </div>
      </div>
    </StatsShell>
  );
}

function Funnel({ stages, data, cur }: { stages: { id: number; name: string; color: string }[]; data: Record<number, { entered: number; enteredSum: number }>; cur: string }) {
  const [mode, setMode] = useState<'count' | 'sum'>('count');
  const val = (id: number) => (mode === 'count' ? data[id]?.entered ?? 0 : data[id]?.enteredSum ?? 0);
  const first = Math.max(1, val(stages[0]?.id ?? 0));
  return (
    <div className="mt-4 rounded border bg-white p-4">
      <div className="mb-3 flex justify-end gap-4 text-xs font-bold uppercase">
        <button onClick={() => setMode('sum')} className={mode === 'sum' ? 'border-b-2 border-amo-blue' : 'text-amo-muted'}>По бюджету</button>
        <button onClick={() => setMode('count')} className={mode === 'count' ? 'border-b-2 border-amo-blue' : 'text-amo-muted'}>По количеству</button>
      </div>
      {stages.map((s) => {
        const pct = Math.round((val(s.id) / first) * 100);
        return (
          <div key={s.id} className="mb-1.5 flex items-center gap-3 text-sm">
            <span className="w-14 text-right text-lg font-light">{pct}%</span>
            <div className="flex-1">
              <div className="h-6 rounded-r" style={{ width: `${Math.min(100, pct)}%`, background: s.color, minWidth: 4 }} />
            </div>
            <span className="w-56 truncate">{s.name}<br /><span className="text-xs text-amo-muted">{data[s.id]?.entered ?? 0} сделок {money(data[s.id]?.enteredSum ?? 0, cur)}</span></span>
          </div>
        );
      })}
    </div>
  );
}
