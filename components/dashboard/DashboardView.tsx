'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { amoDate, money, periodRange } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { Checkbox, Input } from '../ui';
import { IconSearch, IconList } from '../icons';

const BACKGROUNDS: Record<string, string> = {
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
  dark: 'bg-[#13304a]/85 text-white',
  light: 'bg-white/90 text-amo-text',
  black: 'bg-black/85 text-white',
  blue: 'bg-[#2f45b5]/85 text-white',
};
const WIDGETS: [string, string][] = [
  ['goals', 'Выполнение плана (месяц)'],
  ['won_leads', 'Успешные сделки'],
  ['pipeline', 'Сделки в работе'],
  ['new_leads', 'Новые сделки'],
  ['conversion', 'Конверсия и потери'],
  ['my_tasks', 'Мои задачи на сегодня'],
  ['managers', 'Рейтинг менеджеров'],
  ['overdue_tasks', 'Просроченные задачи'],
  ['today_tasks', 'Задачи на сегодня'],
  ['leads_without_tasks', 'Сделки без задач'],
  ['stale_leads', 'Зависшие сделки (7+ дней)'],
  ['unsorted', 'Неразобранное'],
  ['done_tasks', 'Выполненные задачи'],
  ['activity', 'Активность: звонки, сообщения, примечания'],
  ['sources', 'Источники сделок'],
];
const KNOWN = new Set(WIDGETS.map(([k]) => k));
// Рөлге қарай әдепкі тізім: менеджерге — өз задачалары мен жоспары, РОП/әкімшіге — команда рейтингі
const DEFAULTS: Record<string, string[]> = {
  own: ['my_tasks', 'goals', 'won_leads', 'pipeline', 'overdue_tasks', 'today_tasks', 'leads_without_tasks', 'stale_leads', 'new_leads', 'conversion', 'done_tasks', 'activity'],
  group: ['goals', 'won_leads', 'pipeline', 'conversion', 'managers', 'overdue_tasks', 'leads_without_tasks', 'stale_leads', 'unsorted', 'new_leads', 'today_tasks', 'activity', 'sources', 'my_tasks'],
  all: ['goals', 'won_leads', 'pipeline', 'conversion', 'managers', 'new_leads', 'sources', 'overdue_tasks', 'leads_without_tasks', 'stale_leads', 'unsorted', 'today_tasks', 'activity', 'done_tasks', 'my_tasks'],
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
  const [cfg, setCfg] = useState({ widgets: [] as string[], theme: 'dark', background: 'mountains', dark_font: false });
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
          const legacy = !known.some((k: string) => ['pipeline', 'my_tasks', 'managers', 'conversion'].includes(k));
          setSavedWidgets(legacy ? null : known);
          setCfg((c) => ({ ...c, theme: row.theme ?? c.theme, background: row.background ?? c.background, dark_font: !!row.dark_font }));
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

  const load = useCallback(async () => {
    const [a, b] = periodRange(period, from, to);
    const { data } = await sb().rpc('dashboard_stats2', { p_from: a.toISOString(), p_to: b.toISOString(), p_users: users.length ? users : null });
    setStats(data);
  }, [period, from, to, users]);

  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  async function saveCfg() {
    const supabase = sb();
    const row = { widgets: draft.widgets, theme: draft.theme, background: draft.background, dark_font: draft.dark_font };
    if (forAll && refs.me.role === 'admin') {
      await supabase.from('dashboard_settings').delete().is('user_id', null);
      await supabase.from('dashboard_settings').insert({ user_id: null, ...row });
      await supabase.from('dashboard_settings').delete().not('user_id', 'is', null);
    } else {
      await supabase.from('dashboard_settings').upsert({ user_id: refs.me.id, ...row }, { onConflict: 'user_id' });
    }
    setCfg(draft);
    setSavedWidgets(draft.widgets);
    setEditing(false);
  }

  const c = editing ? draft : cfg;
  const tile = clsx('rounded-lg p-4 backdrop-blur', THEMES[c.theme] ?? THEMES.dark);
  const num = (v: any, color = 'text-indigo-300') => <div className={clsx('text-4xl font-light', c.theme === 'light' ? 'text-amo-blue' : color)}>{v ?? 0}</div>;
  const has = (k: string) => c.widgets.includes(k);
  const o = (k: string) => c.widgets.indexOf(k);
  const cur = (v: any) => money(Number(v ?? 0), refs.account.currency);
  const pct = (a: any, b: any) => (Number(b) > 0 ? Math.round((Number(a ?? 0) / Number(b)) * 100) : 0);
  const fmtSec = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} ч ${Math.floor((s % 3600) / 60)} мин` : `${Math.floor(s / 60)} мин ${s % 60} с`);

  const list = (rows: { name: string; cnt: number; total?: number }[]) => (
    <div className="mt-2 space-y-1 text-sm">
      {(rows ?? []).map((r) => (
        <div key={r.name} className="flex justify-between border-b border-white/10 py-1">
          <span className="truncate">{r.name}</span>
          <span>{r.cnt}{r.total !== undefined && <span className="ml-2 opacity-60">{money(r.total, refs.account.currency)}</span>}</span>
        </div>
      ))}
      {(!rows || rows.length === 0) && <div className="text-amber-300">⚠ Недостаточно данных для отображения</div>}
    </div>
  );

  return (
    <div className="min-h-screen bg-cover bg-fixed" style={{ background: BACKGROUNDS[c.background] ?? BACKGROUNDS.mountains }}>
      {editing ? (
        <div className="sticky top-0 z-30 flex items-center gap-4 bg-black/60 px-8 py-3 text-white">
          {refs.me.role === 'admin' && <Checkbox label="Применить настройки рабочего стола ко всем пользователям" checked={forAll} onChange={(e) => setForAll(e.target.checked)} />}
          <div className="flex-1" />
          <button onClick={() => { setDraft(cfg); setEditing(false); }} className="text-sm text-white/80">Отмена</button>
          <button onClick={saveCfg} className="rounded bg-white px-4 py-1.5 text-sm font-semibold text-amo-text">Сохранить</button>
        </div>
      ) : (
        <div className="flex items-center gap-6 px-8 py-4">
          <div className={clsx('text-2xl font-bold italic', c.dark_font ? 'text-amo-text' : 'text-white')}>{refs.account.name}</div>
          <form onSubmit={(e) => { e.preventDefault(); router.push(`/search?q=${encodeURIComponent(q)}`); }} className="flex flex-1 items-center gap-2 rounded border border-white/40 bg-white/10 px-3 py-2 text-white">
            <IconSearch size={18} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск" className="flex-1 bg-transparent outline-none placeholder:text-white/70" />
          </form>
          {scope && (
            <span className="rounded-full bg-white/20 px-3 py-1.5 text-sm font-semibold text-white">
              {SCOPE_LABEL[scope.scope]}{scope.scope === 'group' && scope.group ? `: ${scope.group}` : ''}
            </span>
          )}
          <Link href="/stats/events" className="flex items-center gap-2 rounded bg-[#13304a] px-4 py-2 text-sm font-bold uppercase text-white">
            <IconList size={18} /> События
          </Link>
        </div>
      )}

      {editing && (
        <div className="space-y-4 px-8 text-white">
          <div className="flex items-center gap-4">
            <Checkbox label="Темный шрифт" checked={draft.dark_font} onChange={(e) => setDraft({ ...draft, dark_font: e.target.checked })} />
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold">Тема виджетов</div>
            <div className="flex gap-3">
              {Object.keys(THEMES).map((t) => (
                <button key={t} onClick={() => setDraft({ ...draft, theme: t })} className={clsx('h-14 w-20 rounded', THEMES[t], draft.theme === t && 'ring-4 ring-white')} />
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold">Фоновое изображение</div>
            <div className="flex flex-wrap gap-3">
              {Object.entries(BACKGROUNDS).map(([k, v]) => (
                <button key={k} onClick={() => setDraft({ ...draft, background: k })} className={clsx('h-20 w-24 rounded', draft.background === k && 'ring-4 ring-white')} style={{ background: v }} />
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm font-semibold">Виджеты</div>
            <div className="grid grid-cols-4 gap-2">
              {[...draft.widgets.map((k) => WIDGETS.find(([x]) => x === k)!).filter(Boolean), ...WIDGETS.filter(([k]) => !draft.widgets.includes(k) && !(scope?.scope === 'own' && ['managers', 'unsorted'].includes(k)))].map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 rounded bg-black/30 px-3 py-2 text-sm">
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
        <div className="flex flex-wrap items-center justify-center gap-3 px-8 pb-6 text-sm text-white">
          <div className="flex overflow-hidden rounded-full border border-white/40">
            {[['today', 'Сегодня'], ['yesterday', 'Вчера'], ['week', 'Неделя'], ['month', 'Месяц'], ['custom', 'Период']].map(([k, l]) => (
              <button key={k} onClick={() => setPeriod(k)} className={clsx('px-4 py-1.5', period === k ? 'bg-white/30 font-semibold' : 'hover:bg-white/10')}>
                {l}
              </button>
            ))}
          </div>
          {period === 'custom' && (
            <div className="flex gap-1 text-amo-text">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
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
          <button onClick={() => setEditing(true)} className="rounded-full border border-white/40 px-4 py-1.5 hover:bg-white/10">⚙ Настроить</button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 px-8 pb-10 md:grid-cols-2 xl:grid-cols-4">
        {has('goals') && (
          <Link style={{ order: o('goals') }} href="/stats/goals" className={tile}>
            <div className="text-xs font-bold uppercase">Выполнение плана · месяц</div>
            {Number(stats?.goal_sum ?? 0) > 0 ? (
              <>
                <div className="mt-2 text-3xl font-light">{pct(stats?.month_won_sum, stats?.goal_sum)}%</div>
                <div className="mt-2 h-2.5 rounded bg-white/20">
                  <div className="h-2.5 rounded bg-lime-400" style={{ width: `${Math.min(100, pct(stats?.month_won_sum, stats?.goal_sum))}%` }} />
                </div>
                <div className="mt-2 text-xs opacity-80">{cur(stats?.month_won_sum)} из {cur(stats?.goal_sum)}</div>
              </>
            ) : (
              <>
                {num(cur(stats?.month_won_sum), 'text-lime-300')}
                <div className="text-xs opacity-70">продано за месяц · план не задан</div>
              </>
            )}
          </Link>
        )}
        {has('won_leads') && (
          <Link style={{ order: o('won_leads') }} href="/stats/pipeline" className={tile}>
            <div className="text-xs font-bold uppercase">Успешные сделки</div>
            {num(stats?.won_leads, 'text-lime-300')}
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
            {num(`${pct(stats?.won_leads, Number(stats?.won_leads ?? 0) + Number(stats?.lost_leads ?? 0))}%`, 'text-lime-300')}
            <div className="text-xs opacity-80">
              <span className="text-red-300">Потеряно: {stats?.lost_leads ?? 0} · {cur(stats?.lost_sum)}</span>
            </div>
          </div>
        )}
        {has('my_tasks') && (
          <div style={{ order: o('my_tasks') }} className={clsx(tile, 'row-span-2 xl:col-span-2')}>
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase">Мои задачи на сегодня</div>
              <Link href="/tasks" className="text-xs underline opacity-70">все задачи</Link>
            </div>
            <div className="mt-2 space-y-1 text-sm">
              {(stats?.my_tasks ?? []).map((t: any) => {
                const late = new Date(t.due_at) < new Date();
                return (
                  <Link
                    key={t.id}
                    href={t.entity === 'lead' ? `/leads/${t.entity_id}` : t.entity === 'contact' ? `/contacts/${t.entity_id}` : '/tasks'}
                    className="flex items-center gap-2 border-b border-white/10 py-1.5 hover:bg-white/5"
                  >
                    <span className={clsx('w-24 shrink-0 text-xs', late ? 'text-red-300' : 'opacity-70')}>{amoDate(t.due_at)}</span>
                    <span className="truncate"><b>{t.type_name ?? 'Задача'}</b> — {t.text}</span>
                    <span className="ml-auto truncate text-xs opacity-60">{t.entity_name}</span>
                  </Link>
                );
              })}
              {(!stats?.my_tasks || stats.my_tasks.length === 0) && <div className="opacity-70">На сегодня задач нет 🎉</div>}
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
                    <th className="text-right">Задачи ✓</th>
                    <th className="text-right">Просроч.</th>
                  </tr>
                </thead>
                <tbody>
                  {(stats?.managers ?? []).map((m: any, i: number) => (
                    <tr key={m.id} className="border-t border-white/10">
                      <td className="py-1.5 pr-2"><span className="mr-2 opacity-50">{i + 1}</span>{m.name}</td>
                      <td className="text-right text-lime-300">{m.won_cnt} · {cur(m.won_sum)}</td>
                      <td className="text-right">{m.open_cnt} · {cur(m.open_sum)}</td>
                      <td className="text-right text-red-300">{m.lost_cnt}</td>
                      <td className="text-right">{m.done}</td>
                      <td className={clsx('text-right', m.overdue > 0 && 'font-semibold text-red-300')}>{m.overdue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {has('overdue_tasks') && (
          <Link style={{ order: o('overdue_tasks') }} href="/tasks" className={tile}>
            <div className="text-xs font-bold uppercase">Просроченные задачи</div>
            {num(stats?.overdue_tasks, Number(stats?.overdue_tasks) > 0 ? 'text-red-300' : 'text-green-400')}
            <div className="text-xs opacity-60">к выполнению всего: {stats?.todo_tasks ?? 0}</div>
          </Link>
        )}
        {has('today_tasks') && (
          <Link style={{ order: o('today_tasks') }} href="/tasks" className={tile}>
            <div className="text-xs font-bold uppercase">Задачи на сегодня</div>
            {num(stats?.today_tasks)}
          </Link>
        )}
        {has('leads_without_tasks') && (
          <Link style={{ order: o('leads_without_tasks') }} href="/leads" className={tile}>
            <div className="text-xs font-bold uppercase">Сделки без задач</div>
            {num(stats?.leads_without_tasks, Number(stats?.leads_without_tasks) > 0 ? 'text-amber-300' : 'text-green-400')}
            <div className="text-sm">{cur(stats?.leads_without_tasks_sum)}</div>
          </Link>
        )}
        {has('stale_leads') && (
          <Link style={{ order: o('stale_leads') }} href="/leads" className={tile}>
            <div className="text-xs font-bold uppercase">Зависшие сделки</div>
            {num(stats?.stale_leads, 'text-amber-300')}
            <div className="text-xs opacity-60">без смены этапа 7+ дней</div>
          </Link>
        )}
        {has('unsorted') && scope?.scope !== 'own' && (
          <Link style={{ order: o('unsorted') }} href="/leads" className={tile}>
            <div className="text-xs font-bold uppercase">Неразобранное</div>
            {num(stats?.unsorted, Number(stats?.unsorted) > 0 ? 'text-amber-300' : 'text-green-400')}
            <div className="text-xs opacity-60">ждут обработки</div>
          </Link>
        )}
        {has('done_tasks') && (
          <div style={{ order: o('done_tasks') }} className={tile}>
            <div className="text-xs font-bold uppercase">Выполненные задачи</div>
            {num(stats?.done_tasks, 'text-green-400')}
            <div className="text-xs opacity-60">за период</div>
          </div>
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
