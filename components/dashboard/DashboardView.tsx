'use client';
import { DateRangeInput } from '../DateRangePicker';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { money, periodRange } from '@/lib/format';
import { cacheGet, cacheSet } from '@/lib/viewCache';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { IconSearch, IconList } from '../icons';

// Баптаусыз: рөлге қарай ең маңызды көрсеткіштер өзі шығады (маңыздылығы бойынша реттелген)
const DEFAULTS: Record<string, string[]> = {
  own: ['won_leads', 'goals', 'new_leads', 'pipeline', 'conversion', 'stale_leads', 'activity'],
  group: ['won_leads', 'goals', 'new_leads', 'conversion', 'pipeline', 'unsorted', 'stale_leads', 'activity', 'managers', 'sources'],
  all: ['won_leads', 'goals', 'new_leads', 'conversion', 'pipeline', 'unsorted', 'stale_leads', 'activity', 'managers', 'sources'],
};
const SCOPE_LABEL: Record<string, string> = { all: 'Вся компания', group: 'Моя команда', own: 'Мои показатели' };

export function DashboardView() {
  const refs = useRefs();
  const router = useRouter();
  const [period, setPeriod] = useState('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [users, setUsers] = useState<string[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [scope, setScope] = useState<{ scope: string; users: string[]; group?: string | null } | null>(null);
  const [q, setQ] = useState('');

  // Көлем (all / group / own) серверде анықталады
  useEffect(() => {
    sb().rpc('dashboard_scope').then(({ data }: any) => setScope(data ?? { scope: 'own', users: [refs.me.id] }));
  }, [refs.me.id]);


  const seq = useRef(0);
  const load = useCallback(async () => {
    const my = ++seq.current;
    // Соңғы көрген сандар бірден шығады, артынан жаңарады
    const key = `dash:${refs.tenant.id}:${refs.me.id}:${period}:${from}:${to}:${users.join()}`;
    const c = cacheGet<any>(key);
    if (c) setStats(c);
    const [a, b] = periodRange(period, from, to);
    const { data } = await sb().rpc('dashboard_stats2', { p_from: a.toISOString(), p_to: b.toISOString(), p_users: users.length ? users : null });
    if (my !== seq.current || !data) return;
    setStats(data);
    cacheSet(key, data);
  }, [period, from, to, users, refs.tenant.id, refs.me.id]);

  useEffect(() => {
    load();
    // Көрінбей тұрған қойынды базаны босқа жүктемейді
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 120_000);
    return () => clearInterval(t);
  }, [load]);


  const widgets = DEFAULTS[scope?.scope ?? 'own'] ?? DEFAULTS.own;
  const tile = 'dash-tile block rounded-2xl p-5 transition duration-200 [&>div:first-child]:text-[11px] [&>div:first-child]:tracking-wider [&>div:first-child]:opacity-60';
  const num = (v: any, color = 'dash-num') => <div className={clsx('mt-1.5 text-[38px] font-light leading-none tracking-tight tabular-nums', color)}>{v ?? 0}</div>;
  const chip = 'border-amo-border bg-amo-panel text-amo-text shadow-sm';
  const has = (k: string) => !!scope && widgets.includes(k);
  const o = (k: string) => widgets.indexOf(k);
  const cur = (v: any) => money(Number(v ?? 0), refs.account.currency);
  const pct = (a: any, b: any) => (Number(b) > 0 ? Math.round((Number(a ?? 0) / Number(b)) * 100) : 0);

  const list = (rows: { name: string; cnt: number; total?: number }[]) => (
    <div className="mt-2 space-y-1 text-sm">
      {(rows ?? []).map((r) => (
        <div key={r.name} className="dash-sep flex justify-between border-b py-1.5">
          <span className="truncate">{r.name}</span>
          <span>{r.cnt}{r.total !== undefined && <span className="ml-2 opacity-60">{money(r.total, refs.account.currency)}</span>}</span>
        </div>
      ))}
      {(!rows || rows.length === 0) && <div className="dash-warn">⚠ Недостаточно данных для отображения</div>}
    </div>
  );

  return (
    <div className="dash-bg min-h-screen">
        <div className="flex items-center gap-6 px-8 pb-4 pt-6">
          <div className="text-2xl font-bold tracking-tight text-amo-text">{refs.account.name}</div>
          <form onSubmit={(e) => { e.preventDefault(); router.push(`/search?q=${encodeURIComponent(q)}`); }} className={clsx('flex flex-1 items-center gap-2 rounded-xl border px-3.5 py-2.5 transition focus-within:border-amo-blue', chip)}>
            <span className="opacity-60"><IconSearch size={18} /></span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск" className="flex-1 bg-transparent outline-none placeholder:opacity-60" />
          </form>
          {scope && (
            <span className={clsx('rounded-full px-3 py-1.5 text-sm font-semibold', 'bg-amo-blue/10 text-amo-link')}>
              {SCOPE_LABEL[scope.scope]}{scope.scope === 'group' && scope.group ? `: ${scope.group}` : ''}
            </span>
          )}
          <Link href="/stats/events" className="flex items-center gap-2 rounded-xl bg-amo-blue px-4 py-2.5 text-sm font-bold uppercase text-white shadow-md shadow-amo-blue/25 transition hover:brightness-110">
            <IconList size={18} /> События
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 px-8 pb-6 text-sm">
          <div className={clsx('flex overflow-hidden rounded-full border p-0.5', chip)}>
            {[['today', 'Сегодня'], ['yesterday', 'Вчера'], ['week', 'Неделя'], ['month', 'Месяц'], ['custom', 'Период']].map(([k, l]) => (
              <button key={k} onClick={() => setPeriod(k)} className={clsx('rounded-full px-4 py-1.5 transition', period === k ? 'bg-amo-blue font-semibold text-white shadow-sm' : 'opacity-75 hover:opacity-100')}>
                {l}
              </button>
            ))}
          </div>
          {period === 'custom' && (
            <div className="w-64 text-amo-text">
              <DateRangeInput from={from} to={to} onChange={(r) => { setFrom(r.from); setTo(r.to); }} />
            </div>
          )}
          {scope && scope.scope !== 'own' && (
            <div className="w-64 text-amo-text">
              <MultiSelect
                placeholder={scope.scope === 'group' ? 'Вся команда' : 'Все менеджеры'}
                options={refs.profiles.filter((p) => p.is_active && scope.users.includes(p.id)).map((p) => [p.id, p.full_name])}
                value={users}
                onChange={setUsers}
              />
            </div>
          )}
        </div>

      <div className="grid grid-cols-1 gap-3 px-8 pb-10 md:grid-cols-2 xl:grid-cols-4">
        {has('goals') && (
          <Link style={{ order: o('goals') }} href="/stats/goals" className={tile}>
            <div className="text-xs font-bold uppercase">Выполнение плана · месяц</div>
            {Number(stats?.goal_sum ?? 0) > 0 ? (
              <>
                <div className="mt-2 text-3xl font-light">{pct(stats?.month_won_sum, stats?.goal_sum)}%</div>
                <div className="dash-track mt-2 h-2.5 rounded-full">
                  <div className="h-2.5 rounded-full bg-gradient-to-r from-[#2563eb] to-[#60a5fa]" style={{ width: `${Math.min(100, pct(stats?.month_won_sum, stats?.goal_sum))}%` }} />
                </div>
                <div className="mt-2 text-xs opacity-80">{cur(stats?.month_won_sum)} из {cur(stats?.goal_sum)}</div>
              </>
            ) : (
              <>
                {num(cur(stats?.month_won_sum), 'dash-good')}
                <div className="text-xs opacity-70">продано за месяц · план не задан</div>
              </>
            )}
          </Link>
        )}
        {has('won_leads') && (
          <Link style={{ order: o('won_leads') }} href="/stats/pipeline" className={tile}>
            <div className="text-xs font-bold uppercase">Успешные сделки</div>
            {num(stats?.won_leads, 'dash-good')}
            <div className="text-sm">{cur(stats?.won_sum)}</div>
            <div className="text-xs opacity-60">средний чек {cur(Number(stats?.won_leads) ? Number(stats?.won_sum) / Number(stats?.won_leads) : 0)}</div>
          </Link>
        )}
        {has('pipeline') && (
          <Link style={{ order: o('pipeline') }} href="/leads" className={tile}>
            <div className="text-xs font-bold uppercase">Сделки в работе</div>
            {num(stats?.open_leads)}
            <div className="text-sm">{cur(stats?.open_sum)}</div>
          </Link>
        )}
        {has('new_leads') && (
          <div style={{ order: o('new_leads') }} className={tile}>
            <div className="text-xs font-bold uppercase">Новые сделки</div>
            {num(stats?.new_leads)}
            <div className="text-sm">{cur(stats?.new_sum)}</div>
          </div>
        )}
        {has('conversion') && (
          <div style={{ order: o('conversion') }} className={tile}>
            <div className="text-xs font-bold uppercase">Конверсия в продажу</div>
            {num(`${pct(stats?.won_leads, Number(stats?.won_leads ?? 0) + Number(stats?.lost_leads ?? 0))}%`, 'dash-good')}
            <div className="text-xs opacity-80">
              <span className="dash-bad">Потеряно: {stats?.lost_leads ?? 0} · {cur(stats?.lost_sum)}</span>
            </div>
          </div>
        )}
        {has('managers') && scope?.scope !== 'own' && (
          <div style={{ order: o('managers') }} className={clsx(tile, 'row-span-2 md:col-span-2')}>
            <div className="text-xs font-bold uppercase">Рейтинг менеджеров</div>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[11px] uppercase opacity-60">
                  <tr>
                    <th className="py-1 text-left">Менеджер</th>
                    <th className="text-right">Продажи</th>
                    <th className="text-right">В работе</th>
                    <th className="text-right">Потери</th>
                  </tr>
                </thead>
                <tbody>
                  {(stats?.managers ?? []).map((m: any, i: number) => (
                    <tr key={m.id} className="dash-sep border-t">
                      <td className="py-1.5 pr-2"><span className="mr-2 opacity-50">{i + 1}</span>{m.name}</td>
                      <td className="dash-good text-right">{m.won_cnt} · {cur(m.won_sum)}</td>
                      <td className="text-right">{m.open_cnt} · {cur(m.open_sum)}</td>
                      <td className="dash-bad text-right">{m.lost_cnt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {has('stale_leads') && (
          <Link style={{ order: o('stale_leads') }} href="/leads" className={tile}>
            <div className="text-xs font-bold uppercase">Зависшие сделки</div>
            {num(stats?.stale_leads, 'dash-warn')}
            <div className="text-xs opacity-60">без смены этапа 7+ дней</div>
          </Link>
        )}
        {has('unsorted') && scope?.scope !== 'own' && (
          <Link style={{ order: o('unsorted') }} href="/leads" className={tile}>
            <div className="text-xs font-bold uppercase">Неразобранное</div>
            {num(stats?.unsorted, Number(stats?.unsorted) > 0 ? 'dash-warn' : 'dash-good')}
            <div className="text-xs opacity-60">ждут обработки</div>
          </Link>
        )}
        {has('activity') && (
          <div style={{ order: o('activity') }} className={tile}>
            <div className="text-xs font-bold uppercase">Активность за период</div>
            <div className="mt-2 grid grid-cols-2 gap-y-1 text-sm">
              <span className="opacity-70">Звонки вх./исх.</span><span className="text-right">{stats?.incoming_calls ?? 0} / {stats?.outgoing_calls ?? 0}</span>
              <span className="opacity-70">Сообщения вх./исх.</span><span className="text-right">{stats?.incoming_messages ?? 0} / {stats?.outgoing_messages ?? 0}</span>
              <span className="opacity-70">Примечания</span><span className="text-right">{stats?.notes ?? 0}</span>
            </div>
          </div>
        )}
        {has('sources') && (
          <div style={{ order: o('sources') }} className={clsx(tile, 'row-span-2')}>
            <div className="text-xs font-bold uppercase">Источники сделок</div>
            {list(stats?.sources)}
          </div>
        )}
      </div>
    </div>
  );
}
