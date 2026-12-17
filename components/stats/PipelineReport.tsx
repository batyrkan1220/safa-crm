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
    // Бір сделка бір этапқа бір рет қана саналады (amo-дағыдай)
    const seen = new Set<string>();
    for (const e of ev ?? []) {
      const l = byId.get(e.entity_id);
      if (!l) continue;
      const to = e.type === 'created' ? Number((e.value_after as any)?.stage_id ?? l.stage_id) : Number(e.value_after);
      const key = `${l.id}:${to}`;
      if (out[to] && !seen.has(key)) {
        seen.add(key);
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
      <div className="overflow-x-auto rounded border bg-white p-4">
        <table className="w-full min-w-max border-separate border-spacing-x-3 text-center">
          <thead>
            <tr>
              <th className="w-28" />
              {openStages.map((s) => (
                <th key={s.id} className="w-40 align-bottom font-semibold">
                  <div className="h-1" style={{ background: s.color }} />
                  <div className="mt-2 truncate">{s.name}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="pt-5 text-left align-middle">
                <div className="text-sm font-semibold">Новые</div>
                <div className="text-4xl font-light">{summary.created}</div>
              </td>
              {openStages.map((s) => (
                <td key={s.id} className="pt-5 align-middle text-xs uppercase text-amo-muted" />
              ))}
            </tr>
            <tr>
              <td className="py-2 text-left text-xs uppercase text-amo-muted">Сейчас</td>
              {openStages.map((s) => (
                <td key={s.id} className="py-2">
                  <div className="text-sm">{data[s.id]?.now ?? 0}</div>
                  <div className="text-xs text-amo-muted">{money(data[s.id]?.nowSum ?? 0, cur)}</div>
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2 text-left text-xs uppercase text-amo-muted">Перешли в этап</td>
              {openStages.map((s, i) => {
                const d = data[s.id];
                const prev = i > 0 ? data[openStages[i - 1].id]?.entered : null;
                return (
                  <td key={s.id} className="rounded bg-gray-50 py-3">
                    <div className="text-3xl font-light">{d?.entered ?? 0}</div>
                    <div className="text-xs text-amo-muted">{money(d?.enteredSum ?? 0, cur)}</div>
                    {prev ? <div className="text-[11px] text-amo-blue">{Math.min(100, Math.round(((d?.entered ?? 0) / prev) * 100))}% конверсия</div> : null}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="py-2 text-left text-xs uppercase text-amo-muted">Потерянные</td>
              {openStages.map((s) => (
                <td key={s.id} className="py-2 text-xs text-red-500">
                  {data[s.id]?.lost ?? 0} · {money(data[s.id]?.lostSum ?? 0, cur)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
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
  // База — мәні бар бірінші этап (бос «Неразобранное» 200% бермеуі үшін)
  const first = Math.max(1, ...stages.map((x) => val(x.id)));
  return (
    <div className="mt-4 rounded border bg-white p-4">
      <div className="mb-3 flex justify-end gap-4 text-xs font-bold uppercase">
        <button onClick={() => setMode('sum')} className={mode === 'sum' ? 'border-b-2 border-amo-blue' : 'text-amo-muted'}>По бюджету</button>
        <button onClick={() => setMode('count')} className={mode === 'count' ? 'border-b-2 border-amo-blue' : 'text-amo-muted'}>По количеству</button>
      </div>
      {stages.map((s) => {
        const pct = Math.min(100, Math.round((val(s.id) / first) * 100));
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
