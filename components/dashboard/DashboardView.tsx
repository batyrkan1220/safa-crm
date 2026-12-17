'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { money, periodRange } from '@/lib/format';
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
  ['overdue_tasks', 'Просроченные задачи'],
  ['done_tasks', 'Выполненные задачи'],
  ['todo_tasks', 'Задачи к выполнению'],
  ['leads_without_tasks', 'Сделок без задач'],
  ['sources', 'Источники сделок'],
  ['by_managers', 'Сделки по менеджерам'],
  ['goals', 'Цели'],
  ['won_leads', 'Успешные сделки'],
  ['new_leads', 'Новые сделки'],
  ['incoming_calls', 'Входящие звонки'],
  ['outgoing_calls', 'Исходящие звонки'],
  ['notes', 'Примечаний'],
  ['closed_conversations', 'Обработанные беседы'],
  ['out_messages_by_manager', 'Исходящие сообщения по менеджерам'],
  ['incoming_messages', 'Входящие сообщения'],
  ['avg_response', 'Среднее время ответа'],
];

export function DashboardView() {
  const refs = useRefs();
  const router = useRouter();
  const [period, setPeriod] = useState('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [users, setUsers] = useState<string[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [cfg, setCfg] = useState({ widgets: WIDGETS.map(([k]) => k), theme: 'dark', background: 'mountains', dark_font: false });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(cfg);
  const [forAll, setForAll] = useState(false);
  const [q, setQ] = useState('');
  const [goal, setGoal] = useState<{ target: number; fact: number; count: number; targetCount: number } | null>(null);

  useEffect(() => {
    sb()
      .from('dashboard_settings')
      .select('*')
      .then(({ data }: any) => {
        const row = data?.find((r: any) => r.user_id === refs.me.id) ?? data?.find((r: any) => r.user_id === null);
        if (row) {
          const c = { widgets: row.widgets?.length ? row.widgets : WIDGETS.map(([k]) => k), theme: row.theme, background: row.background, dark_font: row.dark_font };
          setCfg(c);
          setDraft(c);
        }
      });
  }, [refs.me.id]);

  const load = useCallback(async () => {
    const [a, b] = periodRange(period, from, to);
    const { data } = await sb().rpc('dashboard_stats', { p_from: a.toISOString(), p_to: b.toISOString(), p_users: users.length ? users : null });
    setStats(data);
    const month = new Date();
    month.setDate(1);
    const { data: goals } = await sb().from('goals').select('*').eq('month', month.toISOString().slice(0, 10));
    const target = (goals ?? []).filter((g: any) => !users.length || users.includes(g.user_id)).reduce((s: number, g: any) => s + Number(g.target_sum), 0);
    const targetCount = (goals ?? []).filter((g: any) => !users.length || users.includes(g.user_id)).reduce((s: number, g: any) => s + Number(g.target_count), 0);
    setGoal({ target, targetCount, fact: Number(data?.won_sum ?? 0), count: Number(data?.won_leads ?? 0) });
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
    setEditing(false);
  }

  const c = editing ? draft : cfg;
  const tile = clsx('rounded-lg p-4 backdrop-blur', THEMES[c.theme] ?? THEMES.dark);
  const num = (v: any, color = 'text-indigo-300') => <div className={clsx('text-4xl font-light', c.theme === 'light' ? 'text-amo-blue' : color)}>{v ?? 0}</div>;
  const has = (k: string) => c.widgets.includes(k);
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
              {[...draft.widgets.map((k) => WIDGETS.find(([x]) => x === k)!).filter(Boolean), ...WIDGETS.filter(([k]) => !draft.widgets.includes(k))].map(([k, l]) => (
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
          <div className="w-64 text-amo-text">
            <MultiSelect placeholder="Все менеджеры" options={refs.profiles.filter((p) => p.is_active).map((p) => [p.id, p.full_name])} value={users} onChange={setUsers} />
          </div>
          <button onClick={() => setEditing(true)} className="rounded-full border border-white/40 px-4 py-1.5 hover:bg-white/10">⚙ Настроить</button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 px-8 pb-10 md:grid-cols-2 xl:grid-cols-4">
        {has('overdue_tasks') && (
          <Link style={{ order: c.widgets.indexOf('overdue_tasks') }} href="/tasks" className={tile}>
            <div className="text-xs font-bold uppercase">Просроченные задачи</div>
            {num(stats?.overdue_tasks)}
            <div className="text-xs opacity-60">всего</div>
          </Link>
        )}
        {has('done_tasks') && (
          <div style={{ order: c.widgets.indexOf('done_tasks') }} className={tile}>
            <div className="text-xs font-bold uppercase">Выполненные задачи</div>
            {num(stats?.done_tasks, 'text-green-400')}
            <div className="text-xs opacity-60">за период</div>
          </div>
        )}
        {has('todo_tasks') && (
          <div style={{ order: c.widgets.indexOf('todo_tasks') }} className={tile}>
            <div className="text-xs font-bold uppercase">Задачи к выполнению</div>
            {num(stats?.todo_tasks)}
          </div>
        )}
        {has('leads_without_tasks') && (
          <Link style={{ order: c.widgets.indexOf('leads_without_tasks') }} href="/leads" className={tile}>
            <div className="text-xs font-bold uppercase">Сделок без задач</div>
            {num(stats?.leads_without_tasks)}
            <div className="text-sm">{money(stats?.leads_without_tasks_sum ?? 0, refs.account.currency)}</div>
          </Link>
        )}
        {has('won_leads') && (
          <div style={{ order: c.widgets.indexOf('won_leads') }} className={tile}>
            <div className="text-xs font-bold uppercase">Успешные сделки</div>
            {num(stats?.won_leads, 'text-lime-300')}
            <div className="text-sm">{money(stats?.won_sum ?? 0, refs.account.currency)}</div>
          </div>
        )}
        {has('new_leads') && (
          <div style={{ order: c.widgets.indexOf('new_leads') }} className={tile}>
            <div className="text-xs font-bold uppercase">Новые сделки</div>
            {num(stats?.new_leads)}
          </div>
        )}
        {has('sources') && (
          <div style={{ order: c.widgets.indexOf('sources') }} className={clsx(tile, 'row-span-2')}>
            <div className="text-xs font-bold uppercase">Источники сделок</div>
            {list(stats?.sources)}
          </div>
        )}
        {has('by_managers') && (
          <div style={{ order: c.widgets.indexOf('by_managers') }} className={clsx(tile, 'row-span-2')}>
            <div className="text-xs font-bold uppercase">Сделки по менеджерам</div>
            {list(stats?.by_managers)}
          </div>
        )}
        {has('goals') && (
          <Link style={{ order: c.widgets.indexOf('goals') }} href="/stats/goals" className={tile}>
            <div className="text-xs font-bold uppercase">Цели (месяц)</div>
            {goal && goal.target > 0 ? (
              <>
                <div className="mt-3 h-3 rounded bg-white/20">
                  <div className="h-3 rounded bg-lime-400" style={{ width: `${Math.min(100, (goal.fact / goal.target) * 100)}%` }} />
                </div>
                <div className="mt-2 text-sm">{money(goal.fact, refs.account.currency)} из {money(goal.target, refs.account.currency)}</div>
              </>
            ) : (
              <div className="mt-2 text-sm opacity-70">Цели не установлены</div>
            )}
          </Link>
        )}
        {has('incoming_calls') && (
          <div style={{ order: c.widgets.indexOf('incoming_calls') }} className={tile}>
            <div className="text-xs font-bold uppercase">Входящие звонки</div>
            {num(stats?.incoming_calls)}
          </div>
        )}
        {has('outgoing_calls') && (
          <div style={{ order: c.widgets.indexOf('outgoing_calls') }} className={tile}>
            <div className="text-xs font-bold uppercase">Исходящие звонки</div>
            {num(stats?.outgoing_calls)}
          </div>
        )}
        {has('notes') && (
          <div style={{ order: c.widgets.indexOf('notes') }} className={tile}>
            <div className="text-xs font-bold uppercase">Примечаний</div>
            {num(stats?.notes)}
          </div>
        )}
        {has('closed_conversations') && (
          <div style={{ order: c.widgets.indexOf('closed_conversations') }} className={tile}>
            <div className="text-xs font-bold uppercase">Обработанные беседы</div>
            {num(stats?.closed_conversations, 'text-green-400')}
          </div>
        )}
        {has('incoming_messages') && (
          <div style={{ order: c.widgets.indexOf('incoming_messages') }} className={tile}>
            <div className="text-xs font-bold uppercase">Входящие сообщения</div>
            {num(stats?.incoming_messages, 'text-green-400')}
          </div>
        )}
        {has('out_messages_by_manager') && (
          <div style={{ order: c.widgets.indexOf('out_messages_by_manager') }} className={clsx(tile, 'row-span-2')}>
            <div className="text-xs font-bold uppercase">Исходящие сообщения по менеджерам</div>
            <div className="text-right text-2xl text-green-400">{stats?.outgoing_messages ?? 0}</div>
            {list(stats?.out_messages_by_manager)}
          </div>
        )}
        {has('avg_response') && (
          <div style={{ order: c.widgets.indexOf('avg_response') }} className={tile}>
            <div className="text-xs font-bold uppercase">Среднее время ответа</div>
            <div className="mt-2 text-2xl font-light">{fmtSec(Number(stats?.avg_response_sec ?? 0))}</div>
          </div>
        )}
      </div>
    </div>
  );
}
