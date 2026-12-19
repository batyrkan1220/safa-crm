'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { ok } from '@/lib/db';
import { SettingsShell } from '../settings/SettingsShell';
import { Button, Dropdown, MenuItem, Modal, Toggle } from '../ui';
import { useRefs } from '../RefsProvider';
import { TEMPLATES } from '@/lib/bots/templates';
import { TRIGGER_LABEL, trigStages, type Trigger } from '@/lib/bots/engine';
import { dt } from '@/lib/format';

interface Bot { id: number; name: string; is_active: boolean; triggers: Trigger[]; graph: any; hours: any; keep_unread: boolean; steps: any[] }

export const RUN_STATUS: Record<string, [string, string]> = {
  running: ['Выполняется', 'bg-amo-blue/15 text-amo-link'],
  waiting: ['Ждёт ответа', 'bg-amber-500/15 text-amber-600'],
  sleeping: ['Пауза', 'bg-violet-500/15 text-violet-500'],
  done: ['Завершён', 'bg-green-500/15 text-green-600'],
  stopped: ['Остановлен', 'bg-gray-500/15 text-amo-muted'],
  error: ['Ошибка', 'bg-red-500/15 text-red-500'],
};

/** Настройки → Salesbot: боттар тізімі (amoCRM «Список ботов» сияқты) */
export function SalesbotList() {
  const refs = useRefs();
  const router = useRouter();
  const [bots, setBots] = useState<Bot[]>([]);
  const [stats, setStats] = useState<Record<number, { total: number; active: number; done: number }>>({});
  const [create, setCreate] = useState(false);
  const [runsOf, setRunsOf] = useState<Bot | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const supabase = sb();
    const [{ data: b }, { data: r }] = await Promise.all([
      supabase.from('salesbots').select('*').order('id'),
      supabase.from('salesbot_runs').select('bot_id, status').order('id', { ascending: false }).limit(20000),
    ]);
    setBots(b ?? []);
    const st: Record<number, { total: number; active: number; done: number }> = {};
    (r ?? []).forEach((x: any) => {
      const s = (st[x.bot_id] ??= { total: 0, active: 0, done: 0 });
      s.total++;
      if (['running', 'waiting', 'sleeping'].includes(x.status)) s.active++;
      if (x.status === 'done') s.done++;
    });
    setStats(st);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggle(b: Bot) {
    setBots((l) => l.map((x) => (x.id === b.id ? { ...x, is_active: !x.is_active } : x)));
    await ok(sb().from('salesbots').update({ is_active: !b.is_active }).eq('id', b.id));
  }
  async function duplicate(b: Bot) {
    const { id: _id, ...rest } = b as any;
    void _id;
    await ok(sb().from('salesbots').insert({ ...rest, name: b.name + ' (копия)', is_active: false, created_at: undefined, updated_at: undefined }));
    load();
  }
  async function remove(b: Bot) {
    const { amoConfirm } = await import('@/lib/confirm');
    const active = stats[b.id]?.active ?? 0;
    if (!(await amoConfirm(`Удалить бота «${b.name}»?${active ? ` Сейчас он работает в ${active} сделках — они будут остановлены.` : ''}`, 'Удалить'))) return;
    await ok(sb().from('salesbots').delete().eq('id', b.id));
    load();
  }

  const isAdmin = refs.me.role === 'admin';
  const trigText = (t: Trigger) => {
    const sts = trigStages(t).map((x) => refs.stage(x)?.name).filter(Boolean);
    return `${TRIGGER_LABEL[t.type]}${sts.length ? ` «${sts.join('», «')}»` : ''}`;
  };

  return (
    <SettingsShell title="Salesbot" actions={isAdmin && <Button variant="primary" onClick={() => setCreate(true)}>+ Создать бота</Button>}>
      <div className="p-6">
        <p className="mb-4 max-w-3xl text-sm text-amo-muted">
          Боты сами отвечают клиентам в WhatsApp, задают вопросы с кнопками, ждут ответа, меняют этап сделки и зовут менеджера.
          Бот запускается по триггеру (новый чат, переход в этап…) или вручную из сделки.
        </p>
        <div className="overflow-x-auto rounded-lg border border-amo-border bg-white">
          <table className="amo-table w-full">
            <thead>
              <tr>
                <th>Название</th>
                <th>Триггеры</th>
                <th className="text-right">Всего запусков</th>
                <th className="text-right">Сейчас работает</th>
                <th className="text-right">Завершено</th>
                <th>Статус</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={7} className="py-8 text-center text-amo-muted">Загрузка…</td></tr>}
              {!loading && !bots.length && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-amo-muted">
                    Ботов пока нет.{' '}
                    {isAdmin && <button onClick={() => setCreate(true)} className="link">Создать первого бота</button>}
                  </td>
                </tr>
              )}
              {bots.map((b) => {
                const s = stats[b.id] ?? { total: 0, active: 0, done: 0 };
                const legacy = !b.graph?.start && b.steps?.length;
                return (
                  <tr key={b.id}>
                    <td>
                      <Link href={`/settings/salesbot/${b.id}`} className="font-semibold text-amo-link hover:underline">{b.name || 'Без названия'}</Link>
                      {legacy ? <span className="ml-2 rounded bg-amber-500/15 px-1.5 text-[11px] text-amber-600">старый формат — откройте и сохраните</span> : null}
                    </td>
                    <td>
                      <div className="flex max-w-md flex-wrap gap-1">
                        {(b.triggers ?? []).length ? (b.triggers ?? []).map((t) => (
                          <span key={t.id} className="rounded bg-amo-blue/10 px-1.5 py-0.5 text-[11px] text-amo-link">{trigText(t)}</span>
                        )) : <span className="text-xs text-amo-muted">Вручную</span>}
                      </div>
                    </td>
                    <td className="text-right"><button onClick={() => setRunsOf(b)} className="link">{s.total}</button></td>
                    <td className="text-right">{s.active ? <span className="font-semibold text-amber-600">{s.active}</span> : 0}</td>
                    <td className="text-right">{s.done}</td>
                    <td>{isAdmin ? <Toggle checked={b.is_active} onChange={() => toggle(b)} label={b.is_active ? 'Включён' : 'Выключен'} /> : b.is_active ? 'Включён' : 'Выключен'}</td>
                    <td>
                      {isAdmin && (
                        <Dropdown trigger={<button className="px-2 text-amo-muted">⋯</button>}>
                          {(close) => (
                            <>
                              <MenuItem onClick={() => { close(); router.push(`/settings/salesbot/${b.id}`); }}>Редактировать</MenuItem>
                              <MenuItem onClick={() => { close(); setRunsOf(b); }}>Журнал запусков</MenuItem>
                              <MenuItem onClick={() => { close(); duplicate(b); }}>Дублировать</MenuItem>
                              <MenuItem onClick={() => { close(); remove(b); }}><span className="text-red-500">Удалить</span></MenuItem>
                            </>
                          )}
                        </Dropdown>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={create} onClose={() => setCreate(false)} title="Создать бота" width={760}>
        <div className="grid gap-3 sm:grid-cols-2">
          {TEMPLATES.map((t) => (
            <button
              key={t.key}
              onClick={() => router.push(`/settings/salesbot/new?tpl=${t.key}`)}
              className={clsx('flex gap-3 rounded-lg border p-4 text-left transition hover:border-amo-blue hover:bg-amo-blue/5', t.key === 'empty' ? 'border-amo-blue bg-amo-blue/5' : 'border-amo-border')}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amo-blue/15 text-xl">{t.icon}</span>
              <span>
                <span className="block font-semibold">{t.title}</span>
                <span className="mt-0.5 block text-xs text-amo-muted">{t.desc}</span>
              </span>
            </button>
          ))}
        </div>
      </Modal>

      {runsOf && <RunsModal bot={runsOf} onClose={() => setRunsOf(null)} />}
    </SettingsShell>
  );
}

/** Бот журналы: соңғы жүрістер, күйі, қадамдар тарихы */
function RunsModal({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    sb()
      .from('salesbot_runs')
      .select('*, lead:leads(id, name)')
      .eq('bot_id', bot.id)
      .order('id', { ascending: false })
      .limit(100)
      .then(({ data }: any) => setRows(data ?? []));
  }, [bot.id]);
  return (
    <Modal open onClose={onClose} title={`Журнал запусков · ${bot.name}`} width={820}>
      {!rows.length ? (
        <div className="py-8 text-center text-amo-muted">Бот ещё не запускался</div>
      ) : (
        <div className="max-h-[65vh] overflow-y-auto">
          <table className="amo-table w-full text-sm">
            <thead><tr><th>Запущен</th><th>Сделка</th><th>Триггер</th><th>Статус</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const [label, cls] = RUN_STATUS[r.status] ?? [r.status, ''];
                return (
                  <Fragment key={r.id}>
                    <tr>
                      <td className="whitespace-nowrap">{dt(r.created_at)}</td>
                      <td>{r.lead ? <Link href={`/leads/${r.lead.id}`} className="link">{r.lead.name}</Link> : '—'}</td>
                      <td className="text-xs text-amo-muted">{r.trigger === 'manual' ? 'Вручную' : TRIGGER_LABEL[r.trigger as keyof typeof TRIGGER_LABEL] ?? r.trigger}</td>
                      <td>
                        <span className={clsx('rounded px-1.5 py-0.5 text-xs font-semibold', cls)}>{label}</span>
                        {r.stop_reason && <div className="mt-0.5 text-[11px] text-amo-muted">{r.stop_reason}</div>}
                      </td>
                      <td><button onClick={() => setOpen(open === r.id ? null : r.id)} className="text-xs text-amo-link">{open === r.id ? 'Скрыть' : 'Шаги'}</button></td>
                    </tr>
                    {open === r.id && (
                      <tr>
                        <td colSpan={5} className="bg-amo-bg">
                          {(r.log ?? []).map((l: any, i: number) => (
                            <div key={i} className="text-xs"><span className="text-amo-muted">{dt(l.at)}</span> · {l.text}</div>
                          ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
