'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { money, periodRange } from '@/lib/format';
import { cacheGet, cacheSet } from '@/lib/viewCache';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { PeriodPicker, StatsShell } from './StatsShell';

type Gran = 'day' | 'week' | 'month';
type Row = { id: any; cnt: number; sum?: number };
type Res = {
  series: { d: string; created: number; won: number; won_sum: number; lost: number }[];
  deals: { cnt: number; sum: number };
  by_stage: Row[]; by_manager: Row[];
  contacts: number; companies: number; contacts_by_manager: Row[];
  tasks: number; tasks_by_type: Row[]; tasks_by_manager: Row[];
};
const PALETTE = ['#4c8bf7', '#d4f36b', '#c9d3df', '#a5e8c5', '#9fc6ff', '#f3a683', '#c5b3ff', '#ffd36e', '#f78fb3', '#7bd4e0'];
const n = (v: unknown) => Number(v ?? 0);
const fmtN = (v: number) => v.toLocaleString('ru-RU');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const defaultPeriod = (g: Gran) => (g === 'day' ? 'last30' : g === 'month' ? 'year' : 'quarter');

/** «Сводный отчет» — amo-дағыдай: сызықтық график (день/неделя/месяц), сделкалар шеңбері, контактілер, тапсырмалар */
export function ConsolidatedReport() {
  const refs = useRefs();
  const cur = refs.account.currency;
  const [gran, setGran] = useState<Gran>('week');
  const [period, setPeriod] = useState<{ p: string; from?: string; to?: string }>({ p: 'quarter' });
  const [users, setUsers] = useState<string[]>([]);
  const [res, setRes] = useState<Res | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    const key = `cons:${refs.tenant.id}:${refs.me.id}:${gran}:${JSON.stringify(period)}:${users.join()}`;
    const c = cacheGet<Res>(key);
    if (c) setRes(c);
    const [a, b] = periodRange(period.p, period.from, period.to);
    const { data } = await sb().rpc('consolidated_report', { p_gran: gran, p_from: a.toISOString(), p_to: b.toISOString(), p_users: users.length ? users : null });
    if (my === seq.current && data) { setRes(data as Res); cacheSet(key, data); }
  }, [gran, period, users, refs.tenant.id, refs.me.id]);
  useEffect(() => { load(); }, [load]);

  const stageName = (id: number) => refs.stage(id)?.name ?? '—';
  const stageColor = (id: number, i: number) => refs.stage(id)?.color ?? PALETTE[i % PALETTE.length];
  const userName = (id: string | null) => (id ? refs.userName(id) : 'Без ответственного');
  const typeName = (id: number | null) => refs.taskTypes.find((t) => t.id === id)?.name ?? 'Без типа';

  const filter = (
    <>
      <PeriodPicker value={period} onChange={setPeriod} />
      <MultiSelect placeholder="Все сотрудники" options={refs.profiles.map((p) => [p.id, p.full_name] as [string, string])} value={users} onChange={setUsers} />
    </>
  );

  return (
    <StatsShell title="Сводный отчет" filter={filter} filterCount={users.length ? 1 : 0}>
      {/* График */}
      <div className="rounded-xl border border-amo-border bg-white p-5">
        <div className="mb-2 flex items-center">
          <div className="text-[13px] font-semibold uppercase tracking-wider">Сделки</div>
          <div className="mx-auto flex gap-5">
            {(['day', 'week', 'month'] as Gran[]).map((g) => (
              <button key={g} onClick={() => { setGran(g); setPeriod({ p: defaultPeriod(g) }); }} className={clsx('border-b-2 pb-1 text-[11px] font-semibold uppercase tracking-wider', gran === g ? 'border-amo-blue text-amo-link' : 'border-transparent text-amo-muted hover:text-amo-text')}>
                {g === 'day' ? 'По дням' : g === 'week' ? 'По неделям' : 'По месяцам'}
              </button>
            ))}
          </div>
          <div className="flex gap-4 text-[12px] text-amo-muted">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#4c8bf7]" />Новые</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#8bc34a]" />Успешные</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#f37575]" />Нереализованные</span>
          </div>
        </div>
        <LineChart data={res?.series ?? []} gran={gran} />
      </div>

      {/* Сделкалар */}
      <div className="mt-4 rounded-xl border border-amo-border bg-white p-5">
        <div className="mb-4 text-[13px] font-semibold uppercase tracking-wider">Сделки</div>
        <div className="grid items-center gap-6 lg:grid-cols-[1fr_auto_1fr]">
          <Breakdown title="Этапы продаж" total={n(res?.deals.cnt)} rows={(res?.by_stage ?? []).map((r, i) => ({ label: stageName(r.id), cnt: n(r.cnt), sum: n(r.sum), color: stageColor(r.id, i) }))} cur={cur} unit="сделок" />
          <Donut
            segments={(res?.by_stage ?? []).map((r, i) => ({ v: n(r.cnt), c: stageColor(r.id, i) }))}
            big={fmtN(n(res?.deals.cnt))}
            top={money(n(res?.deals.sum), cur)}
            sub="Всего сделок"
          />
          <Breakdown title="Сделки по менеджеру" total={n(res?.deals.cnt)} rows={(res?.by_manager ?? []).map((r) => ({ label: userName(r.id), cnt: n(r.cnt), sum: n(r.sum), color: '#4c8bf7' }))} cur={cur} unit="сделок" />
        </div>
      </div>

      {/* Контактілер */}
      <div className="mt-4 rounded-xl border border-amo-border bg-white p-5">
        <div className="mb-4 text-[13px] font-semibold uppercase tracking-wider">Контакты</div>
        <div className="grid items-center gap-6 lg:grid-cols-[auto_1fr_1fr]">
          <div>
            <Donut segments={[{ v: n(res?.contacts), c: '#4c8bf7' }, { v: n(res?.companies), c: '#ffd36e' }]} big={fmtN(n(res?.contacts) + n(res?.companies))} sub="Все контакты" />
            <div className="mt-3 space-y-1 text-[13px]">
              <div className="flex items-center gap-2"><span className="w-10 text-right tabular-nums">{pct(n(res?.contacts), n(res?.contacts) + n(res?.companies))}%</span><span className="h-4 w-[3px] bg-[#4c8bf7]" />Контакты: <span className="text-amo-muted">{fmtN(n(res?.contacts))}</span></div>
              <div className="flex items-center gap-2"><span className="w-10 text-right tabular-nums">{pct(n(res?.companies), n(res?.contacts) + n(res?.companies))}%</span><span className="h-4 w-[3px] bg-[#ffd36e]" />Компании: <span className="text-amo-muted">{fmtN(n(res?.companies))}</span></div>
            </div>
          </div>
          <div />
          <Breakdown title="Контакты по менеджерам" total={n(res?.contacts)} rows={(res?.contacts_by_manager ?? []).map((r) => ({ label: userName(r.id), cnt: n(r.cnt), color: '#4c8bf7' }))} unit="контактов" />
        </div>
      </div>

      {/* Тапсырмалар */}
      <div className="mt-4 rounded-xl border border-amo-border bg-white p-5">
        <div className="mb-4 text-[13px] font-semibold uppercase tracking-wider">Задачи</div>
        <div className="grid items-start gap-6 lg:grid-cols-[auto_1fr_1fr]">
          <Donut segments={[{ v: n(res?.tasks), c: '#9fc6ff' }]} big={fmtN(n(res?.tasks))} sub="Все задачи" />
          <Breakdown title="Задачи по типу" total={n(res?.tasks)} rows={(res?.tasks_by_type ?? []).map((r, i) => ({ label: typeName(r.id), cnt: n(r.cnt), color: PALETTE[(i + 4) % PALETTE.length] }))} unit="задач" />
          <Breakdown title="Задачи по менеджерам" total={n(res?.tasks)} rows={(res?.tasks_by_manager ?? []).map((r) => ({ label: userName(r.id), cnt: n(r.cnt), color: '#9fc6ff' }))} unit="задач" />
        </div>
      </div>
    </StatsShell>
  );
}

/** amo-дағыдай тізім: «36% | Аты / 22845 сделок, ₸…»; алғашқы 6, қалғаны «Показать все» */
function Breakdown({ title, rows, total, cur, unit }: { title: string; rows: { label: string; cnt: number; sum?: number; color: string }[]; total: number; cur?: string; unit: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 6);
  const rest = rows.slice(6);
  const restCnt = rest.reduce((a, r) => a + r.cnt, 0);
  const restSum = rest.reduce((a, r) => a + (r.sum ?? 0), 0);
  return (
    <div>
      <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-amo-muted">{title}</div>
      <div className={clsx('space-y-2.5', all && 'max-h-[420px] overflow-y-auto pr-1')}>
        {shown.map((r, i) => (
          <div key={i} className="flex items-center gap-3">
            <span className="w-14 shrink-0 text-right text-[24px] font-light tabular-nums text-amo-text/80">{pct(r.cnt, total)}%</span>
            <span className="h-9 w-[3px] shrink-0 rounded-full" style={{ background: r.color }} />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[14px]" title={r.label}>{r.label}</div>
              <div className="truncate text-[12.5px] text-amo-muted">{fmtN(r.cnt)} {unit}{cur && r.sum !== undefined ? `, ${money(r.sum, cur)}` : ''}</div>
            </div>
          </div>
        ))}
        {!all && rest.length > 0 && (
          <div className="flex items-center gap-3">
            <span className="w-14 shrink-0 text-right text-[24px] font-light tabular-nums text-amo-text/80">{pct(restCnt, total)}%</span>
            <span className="h-9 w-[3px] shrink-0 rounded-full bg-amo-border" />
            <div className="leading-tight">
              <button onClick={() => setAll(true)} className="text-[14px] underline hover:text-amo-link">Показать все</button>
              <div className="text-[12.5px] text-amo-muted">{fmtN(restCnt)} {unit}{cur ? `, ${money(restSum, cur)}` : ''}</div>
            </div>
          </div>
        )}
        {!rows.length && <div className="text-sm text-amo-muted">Нет данных</div>}
      </div>
    </div>
  );
}

/** Шеңбер-диаграмма (SVG) */
function Donut({ segments, big, top, sub }: { segments: { v: number; c: string }[]; big: string; top?: string; sub: string }) {
  const total = segments.reduce((a, s) => a + s.v, 0);
  const R = 120, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <div className="relative mx-auto h-[280px] w-[280px]">
      <svg viewBox="0 0 280 280" className="h-full w-full -rotate-90">
        <circle cx="140" cy="140" r={R} fill="none" stroke="rgb(var(--amo-border))" strokeWidth="14" />
        {total > 0 && segments.filter((s) => s.v > 0).map((s, i) => {
          const len = (s.v / total) * C;
          const gap = segments.length > 1 ? Math.min(6, len * 0.3) : 0;
          const el = <circle key={i} cx="140" cy="140" r={R} fill="none" stroke={s.c} strokeWidth="14" strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-off} />;
          off += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {top && <div className="text-[12px] text-amo-muted">{top}</div>}
        <div className="text-[52px] font-light leading-none tabular-nums">{big}</div>
        <div className="mt-2 text-[13px] text-amo-muted">{sub}</div>
      </div>
    </div>
  );
}

/** Сызықтық график (SVG): жаңа / успешные / нереализованные */
function LineChart({ data, gran }: { data: Res['series']; gran: Gran }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000, H = 300, P = { l: 52, r: 16, t: 12, b: 30 };
  const lines: [keyof Res['series'][number], string][] = [['created', '#4c8bf7'], ['won', '#8bc34a'], ['lost', '#f37575']];
  const max = Math.max(1, ...data.flatMap((d) => lines.map(([k]) => n(d[k]))));
  const x = (i: number) => P.l + (data.length > 1 ? (i * (W - P.l - P.r)) / (data.length - 1) : (W - P.l - P.r) / 2);
  const y = (v: number) => P.t + (1 - v / max) * (H - P.t - P.b);
  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => Math.round(max * t));
  const lbl = (d: string) => {
    const [yy, mm, dd] = d.split('-');
    return gran === 'month' ? `${mm}.${yy.slice(2)}` : `${dd}.${mm}`;
  };
  const every = Math.ceil(data.length / 14);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[300px] w-full" onMouseLeave={() => setHover(null)}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="rgb(var(--amo-border))" strokeWidth="1" />
            <text x={P.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--amo-muted))">{fmtN(t)}</text>
          </g>
        ))}
        {data.map((d, i) => (
          <g key={d.d}>
            <line x1={x(i)} x2={x(i)} y1={P.t} y2={H - P.b} stroke="rgb(var(--amo-border))" strokeWidth="1" opacity={hover === i ? 1 : 0.5} />
            {i % every === 0 && <text x={x(i)} y={H - 10} textAnchor="middle" fontSize="11" fill="rgb(var(--amo-muted))">{lbl(d.d)}</text>}
            <rect x={x(i) - (W / data.length) / 2} y={P.t} width={W / Math.max(1, data.length)} height={H - P.t - P.b} fill="transparent" onMouseEnter={() => setHover(i)} />
          </g>
        ))}
        {lines.map(([k, c]) => (
          <g key={k}>
            <polyline fill="none" stroke={c} strokeWidth="2.5" strokeLinejoin="round" points={data.map((d, i) => `${x(i)},${y(n(d[k]))}`).join(' ')} />
            {data.map((d, i) => <circle key={i} cx={x(i)} cy={y(n(d[k]))} r={hover === i ? 5 : 3.5} fill="rgb(var(--amo-panel))" stroke={c} strokeWidth="2" />)}
          </g>
        ))}
      </svg>
      {hover !== null && data[hover] && (
        <div className="pointer-events-none absolute top-2 rounded-lg border border-amo-border bg-white px-3 py-2 text-[12.5px] shadow-lg" style={{ left: `min(calc(${(x(hover) / W) * 100}% + 12px), calc(100% - 180px))` }}>
          <div className="mb-1 font-semibold">{lbl(data[hover].d)}</div>
          <div><span className="text-[#4c8bf7]">●</span> Новые: {fmtN(n(data[hover].created))}</div>
          <div><span className="text-[#8bc34a]">●</span> Успешные: {fmtN(n(data[hover].won))}</div>
          <div><span className="text-[#f37575]">●</span> Нереализованные: {fmtN(n(data[hover].lost))}</div>
        </div>
      )}
    </div>
  );
}
