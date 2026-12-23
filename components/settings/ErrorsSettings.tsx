'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { amoDate } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { Button } from '../ui';
import { AdminOnly, SettingsShell } from './SettingsShell';

interface Check { key: string; status: 'ok' | 'warn' | 'error'; title: string; detail: string }
interface ErrRow {
  id: number; source: string; area: string | null; message: string; stack: string | null; url: string | null;
  user_id: string | null; context: any; count: number; first_at: string; last_at: string; resolved: boolean;
}

const AREA: Record<string, string> = {
  wazzup: 'Wazzup', greenapi: 'Green API', cron: 'Автоматизация', automation: 'Триггер / бот', send: 'Отправка сообщения',
  save: 'Сохранение', page: 'Страница', browser: 'Браузер',
};

/** Настройки → Ошибки и мониторинг: жүйе тексеруі және қателер журналы */
export function ErrorsSettings() {
  return (
    <AdminOnly>
      <Inner />
    </AdminOnly>
  );
}

function Inner() {
  const refs = useRefs();
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [rows, setRows] = useState<ErrRow[]>([]);
  const [tab, setTab] = useState<'open' | 'all'>('open');
  const [open, setOpen] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<any[] | null>(null);
  async function loadFailed() {
    const { data } = await sb()
      .from('messages')
      .select('id, body, error, created_at, author_name, conversation:conversations(lead_id, contact_id, external_user_name, channel_label)')
      .eq('status', 'error')
      .gte('created_at', new Date(Date.now() - 864e5).toISOString())
      .order('created_at', { ascending: false })
      .limit(100);
    setFailed(data ?? []);
  }

  const load = useCallback(async () => {
    setLoading(true);
    const supabase = sb();
    let q = supabase.from('error_logs').select('*').order('last_at', { ascending: false }).limit(200);
    if (tab === 'open') q = q.eq('resolved', false);
    // Журнал жүйе тексеруін күтпей көрінеді
    supabase.rpc('system_health').then((h: { data: unknown }) => { if (h.data) setChecks(h.data as Check[]); });
    const e = await q;
    setRows((e.data as ErrRow[]) ?? []);
    setLoading(false);
  }, [tab]);

  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 60_000); // әр минут сайын жаңарады
    return () => clearInterval(t);
  }, [load]);

  async function resolve(ids: number[]) {
    if (!ids.length) return;
    await sb().from('error_logs').update({ resolved: true }).in('id', ids);
    load();
  }
  async function remove(id: number) {
    await sb().from('error_logs').delete().eq('id', id);
    load();
  }

  const bad = (checks ?? []).filter((c) => c.status !== 'ok').length;

  return (
    <SettingsShell
      title="Ошибки и мониторинг"
      actions={<Button onClick={load} disabled={loading}>{loading ? 'Проверка…' : '⟳ Проверить снова'}</Button>}
    >
      <div className="rounded-lg border border-amo-border bg-amo-panel p-5">
        <div className="mb-3 flex items-center gap-3">
          <h3 className="text-[17px] font-semibold">Проверка системы</h3>
          {checks && (
            <span className={clsx('rounded-full px-2.5 py-0.5 text-xs font-semibold', bad ? 'bg-amber-500/15 text-amber-600' : 'bg-green-500/15 text-green-600')}>
              {bad ? `Требует внимания: ${bad}` : 'Всё работает'}
            </span>
          )}
          <span className="ml-auto text-xs text-amo-muted">Обновляется каждую минуту</span>
        </div>
        {!checks ? (
          <div className="text-sm text-amo-muted">Загрузка…</div>
        ) : (
          <div className="divide-y divide-amo-border">
            {checks.map((c) => (
              <div key={c.key} className="flex items-start gap-3 py-2.5">
                <span
                  className={clsx(
                    'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                    c.status === 'ok' ? 'bg-green-500/15 text-green-600' : c.status === 'warn' ? 'bg-amber-500/15 text-amber-600' : 'bg-red-500/15 text-red-500',
                  )}
                >
                  {c.status === 'ok' ? '✓' : '!'}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-amo-text">{c.title}</div>
                  <div className={clsx('text-xs', c.status === 'ok' ? 'text-amo-muted' : c.status === 'warn' ? 'text-amber-600' : 'text-red-500')}>{c.detail}</div>
                  {c.key === 'msg_errors' && c.status !== 'ok' && (
                    failed === null ? (
                      <button onClick={loadFailed} className="mt-1 text-xs text-amo-link hover:underline">Показать сообщения</button>
                    ) : (
                      <div className="mt-2 max-h-80 divide-y divide-amo-border overflow-auto rounded-md border border-amo-border">
                        {failed.map((m) => (
                          <div key={m.id} className="px-2.5 py-1.5 text-xs">
                            <div className="flex flex-wrap items-center gap-x-2 text-amo-muted">
                              <span>{amoDate(m.created_at)}</span>
                              <span>{m.author_name ?? '—'}</span>
                              <span>→ {m.conversation?.external_user_name ?? '?'}</span>
                              {m.conversation?.channel_label && <span>· {m.conversation.channel_label}</span>}
                              {m.conversation?.lead_id && <a href={`/leads/${m.conversation.lead_id}`} className="text-amo-link hover:underline">сделка #{m.conversation.lead_id}</a>}
                            </div>
                            <div className="truncate text-amo-text">{m.body || '(файл)'}</div>
                            <div className="text-red-500">{m.error || 'Причина не указана (сообщение отмечено Wazzup как ошибка)'}</div>
                          </div>
                        ))}
                      </div>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-amo-border bg-amo-panel p-5">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h3 className="text-[17px] font-semibold">Журнал ошибок</h3>
          <div className="flex gap-0.5 rounded-full border border-amo-border bg-amo-bg p-0.5 text-xs">
            {([['open', 'Нерешённые'], ['all', 'Все']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={clsx('rounded-full px-3 py-1', tab === k ? 'bg-amo-blue font-semibold text-white' : 'text-amo-muted hover:text-amo-text')}>{l}</button>
            ))}
          </div>
          {tab === 'open' && rows.length > 0 && (
            <button onClick={() => resolve(rows.map((r) => r.id))} className="ml-auto text-xs text-amo-link hover:underline">Отметить все решёнными</button>
          )}
        </div>
        <p className="mb-3 text-xs text-amo-muted">
          Ошибки собираются автоматически — из браузеров сотрудников и с сервера (Wazzup, автоматизация, отправка сообщений, сохранение).
          О новой ошибке администраторы получают уведомление в колокольчике 🔔.
        </p>
        {rows.length === 0 ? (
          <div className="rounded-md border border-dashed border-amo-border py-8 text-center text-sm text-amo-muted">
            {tab === 'open' ? '🎉 Нерешённых ошибок нет' : 'Ошибок ещё не было'}
          </div>
        ) : (
          <div className="divide-y divide-amo-border rounded-md border border-amo-border">
            {rows.map((r) => (
              <div key={r.id} className={clsx('px-3 py-2.5', r.resolved && 'opacity-60')}>
                <div className="flex items-start gap-2">
                  <button onClick={() => setOpen(open === r.id ? null : r.id)} className="min-w-0 flex-1 text-left">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-amo-blue/10 px-1.5 text-[11px] font-semibold text-amo-link">{AREA[r.area ?? ''] ?? r.area ?? '—'}</span>
                      <span className="rounded bg-amo-border/60 px-1.5 text-[11px] text-amo-muted">{r.source === 'server' ? 'сервер' : 'браузер'}</span>
                      {r.count > 1 && <span className="rounded bg-red-500/10 px-1.5 text-[11px] font-semibold text-red-500">×{r.count}</span>}
                      {r.resolved && <span className="rounded bg-green-500/15 px-1.5 text-[11px] text-green-600">решено</span>}
                    </div>
                    <div className="mt-1 break-words text-sm text-amo-text">{r.message}</div>
                    <div className="mt-0.5 text-[11px] text-amo-muted">
                      {amoDate(r.last_at)}
                      {r.count > 1 && <> · впервые {amoDate(r.first_at)}</>}
                      {r.user_id && <> · {refs.userName(r.user_id)}</>}
                      {r.url && <> · {r.url}</>}
                    </div>
                  </button>
                  {!r.resolved && <Button onClick={() => resolve([r.id])}>Решено</Button>}
                  <button onClick={() => remove(r.id)} title="Удалить" className="px-1 text-lg leading-none text-amo-muted hover:text-red-500">×</button>
                </div>
                {open === r.id && (
                  <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-amo-bg p-2 text-[11px] text-amo-muted">
                    {[r.stack, Object.keys(r.context ?? {}).length ? JSON.stringify(r.context, null, 2) : null].filter(Boolean).join('\n\n') || 'Подробностей нет'}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </SettingsShell>
  );
}
