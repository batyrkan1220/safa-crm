'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { money, periodRange } from '@/lib/format';
import { cacheGet, cacheSet } from '@/lib/viewCache';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { Select } from '../ui';
import { PeriodPicker, StatsShell } from './StatsShell';

type St = {
  id: number; now_cnt: number; now_sum: number; moved_cnt: number; moved_sum: number; lost_cnt: number; lost_sum: number; avg_days: number | null;
  f_all_cnt: number; f_all_sum: number; f_active_cnt: number; f_active_sum: number; f_closed_cnt: number; f_closed_sum: number;
};
type Res = { new: { cnt: number; sum: number }; won: { cnt: number; sum: number }; lost: { cnt: number; sum: number }; stages: St[] };

const n = (v: unknown) => Number(v ?? 0);
const fmtN = (v: number) => v.toLocaleString('ru-RU');

/** «Анализ продаж» — amo-дағыдай: Новые / Сейчас / Перешли в этап / Потерянные және төмендегі воронка */
export function PipelineReport() {
  const refs = useRefs();
  const cur = refs.account.currency;
  const [pipelineId, setPipelineId] = useState<number>(refs.pipelines.find((p) => p.is_main)?.id ?? refs.pipelines[0]?.id ?? 0);
  const [period, setPeriod] = useState<{ p: string; from?: string; to?: string }>({ p: 'week' });
  const [by, setBy] = useState<'created' | 'closed'>('created');
  const [users, setUsers] = useState<string[]>([]);
  const [res, setRes] = useState<Res | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!pipelineId) return;
    const my = ++seq.current;
    const key = `sales:${refs.tenant.id}:${refs.me.id}:${pipelineId}:${by}:${JSON.stringify(period)}:${users.join()}`;
    const c = cacheGet<Res>(key);
    if (c) setRes(c);
    setLoading(!c);
    const [a, b] = periodRange(period.p, period.from, period.to);
    const { data, error } = await sb().rpc('sales_analysis', {
      p_pipeline: pipelineId, p_from: a.toISOString(), p_to: b.toISOString(), p_by: by, p_users: users.length ? users : null,
    });
    if (my !== seq.current) return;
    if (!error) { setRes(data as Res); cacheSet(key, data); }
    setLoading(false);
  }, [pipelineId, period, by, users, refs.tenant.id, refs.me.id]);
  useEffect(() => { load(); }, [load]);

  const stages = refs.stagesOf(pipelineId).filter((s) => s.kind === 'open' || s.kind === 'unsorted');
  const byId = new Map((res?.stages ?? []).map((s) => [s.id, s]));
  const filterCount = (users.length ? 1 : 0) + (period.p !== 'week' ? 1 : 0) + (by !== 'created' ? 1 : 0);

  const filter = (
    <>
      <PeriodPicker value={period} onChange={setPeriod} by={by} onBy={setBy} />
      <Select value={pipelineId} onChange={(e) => setPipelineId(Number(e.target.value))} options={refs.pipelines.filter((p) => !p.is_archive).map((p) => [p.id, p.name])} />
      <MultiSelect placeholder="Менеджеры" options={refs.profiles.filter((p) => p.is_active).map((p) => [p.id, p.full_name] as [string, string])} value={users} onChange={setUsers} />
      {(users.length > 0 || period.p !== 'week' || by !== 'created') && (
        <button onClick={() => { setUsers([]); setPeriod({ p: 'week' }); setBy('created'); }} className="text-sm text-amo-link hover:underline">Сбросить фильтр</button>
      )}
    </>
  );

  return (
    <StatsShell title="Анализ продаж" filter={filter} filterCount={filterCount}>
      {/* Жоғарғы блок: этаптар бойынша */}
      <div className={clsx('relative rounded-xl border border-amo-border bg-white p-4 transition-opacity', loading && res && 'opacity-60')}>
        <div className="flex">
          <div className="flex w-40 shrink-0 flex-col justify-center border-r border-amo-border pr-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amo-muted">{by === 'closed' ? 'Закрытые' : 'Новые'}</div>
            <div className="text-5xl font-light tabular-nums text-amo-text/70">{res ? fmtN(n(res.new.cnt)) : '…'}</div>
            <div className="mt-1 text-xs text-amo-muted">{res ? money(n(res.new.sum), cur) : ''}</div>
          </div>
          <div className="flex w-28 shrink-0 flex-col pl-4 text-[11px] font-semibold uppercase leading-tight tracking-wider text-amo-muted">
            <div className="flex h-[92px] items-end pb-3">Сейчас</div>
            <div className="flex h-[120px] items-center">Перешли<br />в этап</div>
            <div className="flex h-[52px] items-center">Потерянные</div>
          </div>
          <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-2">
            {stages.map((s) => {
              const d = byId.get(s.id);
              return (
                <div key={s.id} className="w-[186px] shrink-0">
                  <div className="rounded-t-lg border border-amo-border bg-gray-50">
                    <div className="h-1 rounded-t-lg" style={{ background: s.color }} />
                    <div className="h-[87px] px-2 pt-2 text-center">
                      <div className="truncate text-[14px] font-medium" title={s.name}>{s.name}</div>
                      <div className="mt-1 text-[13px] tabular-nums">{d ? fmtN(n(d.now_cnt)) : '—'}</div>
                      <div className="text-[12px] tabular-nums text-amo-muted">{d ? money(n(d.now_sum), cur) : ''}</div>
                    </div>
                    {/* Стрелка-блок «Перешли в этап» */}
                    <div className="relative mx-1 mb-1 flex h-[112px] flex-col items-center justify-center bg-white text-center" style={{ clipPath: 'polygon(0 0, 88% 0, 100% 50%, 88% 100%, 0 100%, 8% 50%)' }}>
                      <div className="text-[30px] font-light tabular-nums text-amo-text/80">{d ? fmtN(n(d.moved_cnt)) : '…'}</div>
                      <div className="text-[12px] tabular-nums text-amo-muted">{d ? money(n(d.moved_sum), cur) : ''}</div>
                    </div>
                  </div>
                  <div className="mt-2 flex h-[40px] items-center justify-center rounded-lg border border-dashed border-amo-border text-[13px] tabular-nums text-amo-muted">
                    {d ? `${fmtN(n(d.lost_cnt))} , ${money(n(d.lost_sum), cur)}` : '—'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <Funnel stages={stages} byId={byId} cur={cur} />

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-amo-border bg-white p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-lime-600">Успешно реализовано</div>
          <div className="mt-1 text-3xl font-light tabular-nums">{res ? fmtN(n(res.won.cnt)) : '…'}</div>
          <div className="text-sm text-amo-muted">{res ? money(n(res.won.sum), cur) : ''}</div>
        </div>
        <div className="rounded-xl border border-amo-border bg-white p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-red-500">Закрыто и не реализовано</div>
          <div className="mt-1 text-3xl font-light tabular-nums">{res ? fmtN(n(res.lost.cnt)) : '…'}</div>
          <div className="text-sm text-amo-muted">{res ? money(n(res.lost.sum), cur) : ''}</div>
        </div>
      </div>
    </StatsShell>
  );
}

/** Воронка: «Все / Активные / Закрытые» × «По бюджету / По количеству»; сол жақта — этаптағы орташа күн */
function Funnel({ stages, byId, cur }: { stages: { id: number; name: string; color: string }[]; byId: Map<number, St>; cur: string }) {
  const [tab, setTab] = useState<'all' | 'active' | 'closed'>('all');
  const [mode, setMode] = useState<'cnt' | 'sum'>('cnt');
  const val = (id: number, m: 'cnt' | 'sum' = mode) => n((byId.get(id) as any)?.[`f_${tab}_${m}`]);
  const base = Math.max(1, ...stages.map((s) => val(s.id)));
  const maxDays = Math.max(1, ...stages.map((s) => n(byId.get(s.id)?.avg_days)));
  const tabCls = (on: boolean) => clsx('border-b-2 pb-1 text-[11px] font-semibold uppercase tracking-wider transition', on ? 'border-amo-blue text-amo-link' : 'border-transparent text-amo-muted hover:text-amo-text');
  return (
    <div className="mt-4 rounded-xl border border-amo-border bg-white p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex gap-5">
          <button className={tabCls(tab === 'all')} onClick={() => setTab('all')}>Все</button>
          <button className={tabCls(tab === 'active')} onClick={() => setTab('active')}>Активные</button>
          <button className={tabCls(tab === 'closed')} onClick={() => setTab('closed')}>Закрытые</button>
        </div>
        <div className="flex gap-5">
          <button className={tabCls(mode === 'sum')} onClick={() => setMode('sum')}>По бюджету</button>
          <button className={tabCls(mode === 'cnt')} onClick={() => setMode('cnt')}>По количеству</button>
        </div>
      </div>
      {stages.map((s) => {
        const d = byId.get(s.id);
        const pct = Math.round((val(s.id) / base) * 100);
        const days = n(d?.avg_days);
        return (
          <div key={s.id} className="flex h-[52px] items-center gap-3 border-b border-amo-border/50 last:border-b-0">
            {/* Этапта орташа неше күн */}
            <div className="relative h-full w-[34%] min-w-[120px]">
              <div className="absolute left-0 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-emerald-300/80" style={{ width: `${Math.max(2, (days / maxDays) * 100)}%` }} />
              <span className="absolute left-0 top-1 text-[11px] text-amo-muted">{days ? `${days} д.` : '0 д.'}</span>
            </div>
            <div className="flex flex-1 items-center justify-end gap-2">
              <span className="text-[26px] font-light tabular-nums text-amo-text/80">{pct}%</span>
              <div className="flex w-[45%] justify-end">
                <div
                  className="h-9 transition-all"
                  style={{ width: `${Math.max(3, pct)}%`, background: s.color, clipPath: 'polygon(6% 0, 100% 0, 100% 100%, 0 100%)' }}
                />
              </div>
            </div>
            <div className="w-[200px] shrink-0 pl-2 leading-tight">
              <div className="truncate text-[14px]" title={s.name}>{s.name}</div>
              <div className="text-[12.5px] text-amo-muted">
                <span className="underline">{fmtN(val(s.id, 'cnt'))}</span> сделок {money(val(s.id, 'sum'), cur)}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
