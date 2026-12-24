'use client';
import { DateRangeInput } from '../DateRangePicker';
import { ok } from '@/lib/db';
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
import { Checkbox } from '../ui';
import { IconSearch, IconList } from '../icons';

const BACKGROUNDS: Record<string, string> = {
  // SAFA dark: біздің қараңғы тақырыпқа сай көк сәулелі фон (әдепкі)
  safa: 'radial-gradient(900px 480px at 15% -5%, rgba(96,172,255,.24), transparent 60%), radial-gradient(800px 500px at 100% 0%, rgba(37,132,255,.18), transparent 55%), linear-gradient(180deg,#0d1c2b 0%,#091522 100%)',
  mountains: 'linear-gradient(160deg,#5b7b93 0%,#9fb4c4 45%,#3f5466 100%)',
  ocean: 'linear-gradient(160deg,#1e88e5,#64b5f6)',
  light: 'linear-gradient(#f1f1f1,#f1f1f1)',
  sunset: 'linear-gradient(160deg,#ff9a56,#ff6a88 50%,#4a2c7a)',
  forest: 'linear-gradient(160deg,#2e7d32,#a5d6a7)',
  night: 'linear-gradient(160deg,#0f2027,#203a43,#2c5364)',
  violet: 'linear-gradient(160deg,#1a0b4f,#3c1a91)',
  city: 'linear-gradient(160deg,#283e51,#4b79a1)',
  sand: 'linear-gradient(160deg,#c2a36b,#eedcb3)',
};
const THEMES: Record<string, string> = {
  // dark (әдепкі) — CRM тақырыбына бағынады: ашықта ақ, қараңғыда қою көк
  dark: 'dash-tile',
  light: 'border border-black/5 bg-white/90 text-slate-800 shadow-sm',
  black: 'dash-on-dark bg-black/85 text-white',
  blue: 'dash-on-dark bg-[#2f45b5]/85 text-white',
};
const WIDGETS: [string, string][] = [
  ['goals', 'Выполнение плана (месяц)'],
  ['won_leads', 'Успешные сделки'],
  ['pipeline', 'Сделки в работе'],
  ['new_leads', 'Новые сделки'],
  ['conversion', 'Конверсия и потери'],
  ['managers', 'Рейтинг менеджеров'],
  ['stale_leads', 'Зависшие сделки (7+ дней)'],
  ['unsorted', 'Неразобранное'],
  ['activity', 'Активность: звонки, сообщения, примечания'],
  ['sources', 'Источники сделок'],
];
const KNOWN = new Set(WIDGETS.map(([k]) => k));
// Рөлге қарай әдепкі тізім: менеджерге — өз задачалары мен жоспары, РОП/әкімшіге — команда рейтингі
const DEFAULTS: Record<string, string[]> = {
  own: ['goals', 'won_leads', 'pipeline', 'stale_leads', 'new_leads', 'conversion', 'activity'],
  group: ['goals', 'won_leads', 'pipeline', 'conversion', 'managers', 'stale_leads', 'unsorted', 'new_leads', 'activity', 'sources'],
  all: ['goals', 'won_leads', 'pipeline', 'conversion', 'managers', 'new_leads', 'sources', 'stale_leads', 'unsorted', 'activity'],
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
  const [cfg, setCfg] = useState({ widgets: [] as string[], theme: 'dark', background: 'safa', dark_font: false });
  const [savedWidgets, setSavedWidgets] = useState<string[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(cfg);
  const [forAll, setForAll] = useState(false);
  const [q, setQ] = useState('');

  // Көлем (all / group / own) серверде анықталады
  useEffect(() => {
    sb().rpc('dashboard_scope').then(({ data }: any) => setScope(data ?? { scope: 'own', users: [refs.me.id] }));
  }, [refs.me.id]);

  useEffect(() => {
    sb()
      .from('dashboard_settings')
      .select('*')
      .then(({ data }: any) => {
        const row = data?.find((r: any) => r.user_id === refs.me.id) ?? data?.find((r: any) => r.user_id === null);
        if (row) {
          const known = (row.widgets ?? []).filter((k: string) => KNOWN.has(k));
          // Ескі баптаулар (жаңа виджеттер жоқ) — рөлдік әдепкіге ауысады
          const legacy = !known.some((k: string) => ['pipeline', 'managers', 'conversion'].includes(k));
          setSavedWidgets(legacy ? null : known);
          setCfg((c) => ({ ...c, theme: row.theme ?? c.theme, background: !row.background || row.background === 'mountains' ? 'safa' : row.background, dark_font: !!row.dark_font }));
        }
      });
  }, [refs.me.id]);

  // Виджеттер тізімі: сақталғаны болса — сол, әйтпесе рөлге сай әдепкі
  useEffect(() => {
    if (!scope) return;
    const w = savedWidgets ?? DEFAULTS[scope.scope] ?? DEFAULTS.own;
    setCfg((c) => ({ ...c, widgets: w }));
    setDraft((d) => ({ ...d, widgets: w }));
  }, [scope, savedWidgets]);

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

  async function saveCfg() {
    const supabase = sb();
    const row = { widgets: draft.widgets, theme: draft.theme, background: draft.background, dark_font: draft.dark_font };
    if (forAll && refs.me.role === 'admin') {
      await ok(supabase.from('dashboard_settings').delete().is('user_id', null));
      await ok(supabase.from('dashboard_settings').insert({ user_id: null, ...row }));
      await ok(supabase.from('dashboard_settings').delete().not('user_id', 'is', null));
    } else {
      await ok(supabase.from('dashboard_settings').upsert({ user_id: refs.me.id, ...row }, { onConflict: 'user_id' }));
    }
    setCfg(draft);
    setSavedWidgets(draft.widgets);
    setEditing(false);
  }

  const c = editing ? draft : cfg;
  const tile = clsx('block rounded-2xl p-5 backdrop-blur transition duration-200 [&>div:first-child]:text-[11px] [&>div:first-child]:tracking-wider [&>div:first-child]:opacity-60', THEMES[c.theme] ?? THEMES.dark);
  const num = (v: any, color = 'dash-num') => <div className={clsx('mt-1.5 text-[38px] font-light leading-none tracking-tight tabular-nums', color)}>{v ?? 0}</div>;
  // Әдепкі фон тақырыпқа бағынады; басқа таңдалған фондарда мәтін ақ (немесе «Темный шрифт»)
  const autoBg = !c.background || c.background === 'safa';
  const lightBg = c.background === 'light' || c.background === 'sand';
  const headText = autoBg ? 'text-amo-text' : c.dark_font || lightBg ? 'text-slate-800' : 'text-white';
  const chip = autoBg ? 'border-amo-border bg-amo-panel/90 text-amo-text shadow-sm' : lightBg ? 'border-black/10 bg-white/80 text-slate-800' : 'border-white/15 bg-black/25 text-white';
  const has = (k: string) => c.widgets.includes(k);
  const o = (k: string) => c.widgets.indexOf(k);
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
    <div className={clsx('min-h-screen bg-cover bg-fixed', autoBg && 'dash-bg')} style={autoBg ? undefined : { background: BACKGROUNDS[c.background], backgroundAttachment: 'fixed' }}>
      {editing ? (
        <div className="sticky top-0 z-30 flex items-center gap-4 border-b border-amo-border bg-amo-panel/95 px-8 py-3 text-amo-text backdrop-blur">
          {refs.me.role === 'admin' && <Checkbox label="Применить настройки рабочего стола ко всем пользователям" checked={forAll} onChange={(e) => setForAll(e.target.checked)} />}
          <div className="flex-1" />
          <button onClick={() => { setDraft(cfg); setEditing(false); }} className="text-sm text-amo-muted hover:text-amo-text">Отмена</button>
          <button onClick={saveCfg} className="rounded-lg bg-amo-blue px-4 py-1.5 text-sm font-semibold text-white hover:brightness-110">Сохранить</button>
        </div>
      ) : (
        <div className="flex items-center gap-6 px-8 pb-4 pt-6">
          <div className={clsx('text-2xl font-bold tracking-tight', headText)}>{refs.account.name}</div>
          <form onSubmit={(e) => { e.preventDefault(); router.push(`/search?q=${encodeURIComponent(q)}`); }} className={clsx('flex flex-1 items-center gap-2 rounded-xl border px-3.5 py-2.5 transition focus-within:border-amo-blue', chip)}>
            <span className="opacity-60"><IconSearch size={18} /></span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск" className="flex-1 bg-transparent outline-none placeholder:opacity-60" />
          </form>
          {scope && (
            <span className={clsx('rounded-full px-3 py-1.5 text-sm font-semibold', autoBg ? 'bg-amo-blue/10 text-amo-link' : 'bg-white/20 text-white')}>
              {SCOPE_LABEL[scope.scope]}{scope.scope === 'group' && scope.group ? `: ${scope.group}` : ''}
            </span>
          )}
          <Link href="/stats/events" className="flex items-center gap-2 rounded-xl bg-amo-blue px-4 py-2.5 text-sm font-bold uppercase text-white shadow-md shadow-amo-blue/25 transition hover:brightness-110">
            <IconList size={18} /> События
          </Link>
        </div>
      )}

      {editing && (
        <div className="space-y-4 px-8 py-4 text-amo-text">
          <div className="flex items-center gap-4">
            <Checkbox label="Темный шрифт" checked={draft.dark_font} onChange={(e) => setDraft({ ...draft, dark_font: e.target.checked })} />
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold">Тема виджетов</div>
            <div className="flex gap-3">
              {Object.keys(THEMES).map((t) => (
                <button key={t} onClick={() => setDraft({ ...draft, theme: t })} className={clsx('h-14 w-20 rounded-xl', THEMES[t], draft.theme === t && 'ring-4 ring-amo-blue')} />
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold">Фоновое изображение</div>
            <div className="flex flex-wrap gap-3">
              {Object.entries(BACKGROUNDS).map(([k, v]) => (
                <button key={k} onClick={() => setDraft({ ...draft, background: k })} title={k === 'safa' ? 'Авто — по теме CRM' : undefined} className={clsx('h-20 w-24 rounded-xl border border-amo-border', draft.background === k && 'ring-4 ring-amo-blue')} style={{ background: k === 'safa' ? 'linear-gradient(135deg,#f6f7fb 50%,#14141f 50%)' : v }} />
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold">Виджеты</div>
            <div className="grid grid-cols-4 gap-2">
              {[...draft.widgets.map((k) => WIDGETS.find(([x]) => x === k)!).filter(Boolean), ...WIDGETS.filter(([k]) => !draft.widgets.includes(k) && !(scope?.scope === 'own' && ['managers', 'unsorted'].includes(k)))].map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 rounded-lg border border-amo-border bg-amo-panel px-3 py-2 text-sm">
                  {draft.widgets.includes(k) && (
                    <span className="flex flex-col text-[10px] leading-none">
                      <button type="button" onClick={(e) => { e.preventDefault(); const i = draft.widgets.indexOf(k); if (i > 0) { const w = [...draft.widgets]; [w[i - 1], w[i]] = [w[i], w[i - 1]]; setDraft({ ...draft, widgets: w }); } }}>▲</button>
                      <button type="button" onClick={(e) => { e.preventDefault(); const i = draft.widgets.indexOf(k); if (i < draft.widgets.length - 1) { const w = [...draft.widgets]; [w[i + 1], w[i]] = [w[i], w[i + 1]]; setDraft({ ...draft, widgets: w }); } }}>▼</button>
                    </span>
                  )}
                  <input type="checkbox" checked={draft.widgets.includes(k)} onChange={() => setDraft({ ...draft, widgets: draft.widgets.includes(k) ? draft.widgets.filter((x) => x !== k) : [...draft.widgets, k] })} />
                  {l}
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {!editing && (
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
          <button onClick={() => setEditing(true)} className={clsx('rounded-full border px-4 py-1.5 transition hover:border-amo-blue', chip)}>⚙ Настроить</button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 px-8 pb-10 md:grid-cols-2 xl:grid-cols-4">
        {has('goals') && (
          <Link style={{ order: o('goals') }} href="/stats/goals" className={tile}>
            <div className="text-xs font-bold uppercase">Выполнение плана · месяц</div>
            {Number(stats?.goal_sum ?? 0) > 0 ? (
              <>
                <div className="mt-2 text-3xl font-light">{pct(stats?.month_won_sum, stats?.goal_sum)}%</div>
                <div className="dash-track mt-2 h-2.5 rounded-full">
                  <div className="h-2.5 rounded-full bg-gradient-to-r from-[#5b4cf0] to-[#a498ff]" style={{ width: `${Math.min(100, pct(stats?.month_won_sum, stats?.goal_sum))}%` }} />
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
