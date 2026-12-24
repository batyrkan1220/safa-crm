'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { ACCURACY_KEYS, STEPS, STEP_LABEL, accuracy, progress } from '@/lib/importProgress';
import { SettingsShell } from './SettingsShell';
import { Button, Input } from '../ui';

interface Job {
  id: number;
  portal: string | null;
  status: string;
  step: string | null;
  state: any;
  totals: Record<string, number>;
  done: Record<string, number>;
  log: { at: string; msg: string }[];
  errors_count: number;
  created_at: string;
  finished_at: string | null;
}

const fmt = (n: number | undefined) => (n ?? 0).toLocaleString('ru-RU');
const STATUS: Record<string, [string, string]> = {
  running: ['Идёт перенос', 'bg-amo-blue text-white'],
  paused: ['Пауза', 'bg-amber-500 text-white'],
  done: ['Завершено', 'bg-green-600 text-white'],
  error: ['Остановлено из-за ошибки', 'bg-red-600 text-white'],
};

/** Битрикс24-тен толық көшіру: вебхук → прогресс % → сверка */
export function ImportBitrix() {
  const [job, setJob] = useState<Job | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [errors, setErrors] = useState<any[]>([]);
  const [hook, setHook] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const driving = useRef(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    const supabase = sb();
    const { data } = await supabase.from('import_jobs').select('*').order('id', { ascending: false }).limit(1).maybeSingle();
    setJob(data as Job | null);
    setLoaded(true);
    if (data) {
      const { data: e } = await supabase.from('import_errors').select('*').eq('job_id', data.id).eq('resolved', false).order('id', { ascending: false }).limit(100);
      setErrors(e ?? []);
    }
    return data as Job | null;
  }, []);

  const api = (body: any) =>
    fetch('/api/admin/import/bitrix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

  /** Бет ашық тұрғанда импортты үздіксіз жүргізу (жабылса — cron жалғастырады) */
  const drive = useCallback(async (id: number) => {
    if (driving.current) return;
    driving.current = true;
    try {
      while (alive.current) {
        const r = await api({ action: 'run', id }).catch(() => ({ busy: true }));
        const j = await load();
        if (!j || j.id !== id || j.status !== 'running') break;
        if (r?.busy) await new Promise((res) => setTimeout(res, 4000));
      }
    } finally {
      driving.current = false;
    }
  }, [load]);

  useEffect(() => {
    alive.current = true;
    load().then((j) => { if (j?.status === 'running') drive(j.id); });
    return () => { alive.current = false; };
  }, [load, drive]);

  async function start() {
    setBusy(true);
    setMsg(null);
    const r = await api({ action: 'start', webhook: hook });
    setBusy(false);
    if (r.error) return setMsg(r.error);
    setHook('');
    await load();
    drive(r.id);
  }
  async function control(action: 'pause' | 'resume') {
    if (!job) return;
    await api({ action, id: job.id });
    const j = await load();
    if (action === 'resume' && j) drive(j.id);
  }

  const pct = job ? progress(job) : 0;
  const acc = job ? accuracy(job) : 0;
  const stepIdx = job ? STEPS.indexOf((job.step ?? 'init') as any) : -1;
  const showForm = loaded && (!job || job.status === 'done' || job.status === 'error');
  const verify = job?.state?.verify ?? {};

  return (
    <SettingsShell title="Импорт из Битрикс24">
      <div className="mx-auto max-w-4xl space-y-5 p-6">
        {job && (
          <div className="rounded-xl border border-amo-border bg-white p-5">
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-lg font-semibold">Перенос из {job.portal ?? 'Битрикс24'}</div>
              <span className={clsx('rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS[job.status]?.[1] ?? 'bg-gray-200')}>{STATUS[job.status]?.[0] ?? job.status}</span>
              <span className="ml-auto flex gap-2">
                {job.status === 'running' && <Button onClick={() => control('pause')}>⏸ Пауза</Button>}
                {(job.status === 'paused' || job.status === 'error') && <Button variant="primary" onClick={() => control('resume')}>▶ Продолжить</Button>}
              </span>
            </div>

            <div className="mt-5 flex items-end gap-4">
              <div className="text-5xl font-bold tabular-nums text-amo-blue">{pct}%</div>
              <div className="pb-1.5 text-sm text-amo-muted">
                {job.status === 'done' ? 'Перенос завершён' : STEP_LABEL[job.step ?? 'init']}
                {job.status === 'running' && <span className="ml-2 inline-block h-3 w-3 animate-spin rounded-full border-2 border-amo-blue/30 border-t-amo-blue align-middle" />}
              </div>
              {(job.step === 'verify' || job.status === 'done') && (
                <div className="ml-auto text-right">
                  <div className={clsx('text-3xl font-bold tabular-nums', acc >= 100 ? 'text-green-600' : 'text-amber-500')}>{acc}%</div>
                  <div className="text-xs text-amo-muted">данных подтверждено сверкой</div>
                </div>
              )}
            </div>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-amo-bg">
              <div className="h-full rounded-full bg-amo-blue transition-all duration-700" style={{ width: `${pct}%` }} />
            </div>

            {/* Қадамдар */}
            <div className="mt-5 grid gap-1.5 sm:grid-cols-2">
              {STEPS.filter((s) => s !== 'finish').map((s, i) => {
                const done = job.status === 'done' || i < stepIdx;
                const cur = i === stepIdx && job.status !== 'done';
                const t = job.totals?.[s];
                const d = job.done?.[s];
                return (
                  <div key={s} className={clsx('flex items-center gap-2 rounded-md px-3 py-2 text-sm', cur ? 'bg-amo-blue/10' : 'bg-amo-bg/60')}>
                    <span className={clsx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', done ? 'bg-green-500 text-white' : cur ? 'bg-amo-blue text-white' : 'bg-gray-300 text-white')}>
                      {done ? '✓' : i + 1}
                    </span>
                    <span className={clsx('flex-1', cur && 'font-semibold')}>{STEP_LABEL[s]}</span>
                    {t ? <span className="tabular-nums text-xs text-amo-muted">{fmt(Math.min(d ?? 0, t))} / {fmt(t)}</span> : null}
                  </div>
                );
              })}
            </div>

            {/* Сверка нәтижесі */}
            {(Object.keys(verify).length > 0 || job.status === 'done') && (
              <table className="mt-5 w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-amo-muted">
                    <th className="py-1.5">Данные</th><th>В Битрикс24</th><th>Перенесено в uCRM</th><th>Догружено при сверке</th><th />
                  </tr>
                </thead>
                <tbody>
                  {ACCURACY_KEYS.map((k) => {
                    const t = job.totals?.[k] ?? 0;
                    const d = Math.min(job.done?.[k] ?? 0, t);
                    const okAll = t === d;
                    return (
                      <tr key={k} className="border-t border-amo-border">
                        <td className="py-1.5">{STEP_LABEL[k]}</td>
                        <td className="tabular-nums">{fmt(t)}</td>
                        <td className="tabular-nums">{fmt(d)}</td>
                        <td className="tabular-nums text-amo-muted">{verify[k]?.fixed ? fmt(verify[k].fixed) : '—'}</td>
                        <td>{t ? (okAll ? <span className="text-green-600">✓ 100%</span> : <span className="text-amber-500">{Math.floor((d / t) * 1000) / 10}%</span>) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {job && errors.length > 0 && (
          <div className="rounded-xl border border-red-300/60 bg-white p-5">
            <div className="mb-2 font-semibold text-red-600">Не перенесено: {fmt(job.errors_count)}</div>
            <div className="max-h-64 space-y-1 overflow-y-auto text-xs">
              {errors.map((e) => (
                <div key={e.id} className="flex gap-2 border-b border-amo-border py-1">
                  <span className="w-20 shrink-0 text-amo-muted">{e.entity}</span>
                  <span className="w-16 shrink-0 tabular-nums">#{e.ext_id}</span>
                  <span className="min-w-0 flex-1 break-words">{e.message}</span>
                </div>
              ))}
            </div>
            <div className="mt-2 text-xs text-amo-muted">После исправления причины нажмите «Продолжить» или запустите импорт повторно — уже перенесённое не задвоится.</div>
          </div>
        )}

        {job && job.log?.length > 0 && (
          <div className="rounded-xl border border-amo-border bg-white p-5">
            <div className="mb-2 font-semibold">Журнал</div>
            <div className="max-h-56 space-y-0.5 overflow-y-auto font-mono text-xs">
              {[...job.log].reverse().map((l, i) => (
                <div key={i}><span className="text-amo-muted">{new Date(l.at).toLocaleTimeString('ru-RU')}</span> {l.msg}</div>
              ))}
            </div>
          </div>
        )}

        {showForm && (
          <div className="rounded-xl border border-amo-border bg-white p-5">
            <div className="text-lg font-semibold">{job ? 'Запустить импорт повторно' : 'Перенести всё из Битрикс24'}</div>
            <p className="mt-1 text-sm text-amo-muted">
              {job
                ? 'Повторный запуск догрузит новое и обновит изменённое. Уже перенесённое не задвоится.'
                : 'Переносятся сотрудники (аккаунты и отделы), воронки и этапы, все поля, компании, контакты, сделки с ответственными, комментарии, звонки, письма, дела, задачи и переписка из открытых линий (WhatsApp и др.). Роботы, Salesbot и уведомления во время переноса не срабатывают.'}
            </p>
            <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm">
              <li>В Битрикс24 откройте <b>Разработчикам → Другое → Входящий вебхук</b> (от имени администратора).</li>
              <li>Отметьте права: <b>CRM (crm)</b>, <b>Пользователи (user)</b>, <b>Структура компании (department)</b>, <b>Открытые линии (imopenlines)</b>, <b>Задачи (task)</b>.</li>
              <li>Сохраните и вставьте ссылку вебхука ниже. Она хранится только на сервере и не показывается в браузере.</li>
            </ol>
            <div className="mt-4 flex gap-2">
              <Input type="password" autoComplete="off" placeholder="https://ваш-портал.bitrix24.kz/rest/1/xxxxxxxxxx/" value={hook} onChange={(e) => setHook(e.target.value)} />
              <Button variant="primary" disabled={busy || !hook.trim()} onClick={start}>{busy ? 'Проверка…' : 'Начать перенос'}</Button>
            </div>
            {msg && <div className="mt-2 text-sm text-red-600">{msg}</div>}
            <div className="mt-4 rounded-md bg-amo-bg p-3 text-xs leading-relaxed text-amo-muted">
              Аккаунты сотрудников создаются по их e-mail из Битрикс24, без пароля. Сотрудник входит через «Забыли пароль?» на странице входа,
              либо администратор задаёт пароль в «Пользователи». Руководители отделов получают роль РОП, остальные — Менеджер.
              Можно закрыть эту страницу: перенос продолжится на сервере.
            </div>
          </div>
        )}
      </div>
    </SettingsShell>
  );
}
