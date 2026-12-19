'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { Dropdown, MenuItem } from '../ui';

const STATUS: Record<string, string> = { running: 'работает', waiting: 'ждёт ответа клиента', sleeping: 'на паузе' };
const hhmm = (v?: string | null) => (v ? new Date(v).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

/** Сделкада: қазір жұмыс істеп тұрған бот (live) және ботты қолмен іске қосу */
export function BotControl({ leadId, onStarted }: { leadId: number; onStarted?: () => void }) {
  const [run, setRun] = useState<any>(null);
  const [bots, setBots] = useState<{ id: number; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await sb()
      .from('salesbot_runs')
      .select('id, status, wake_at, bot:salesbots(name)')
      .eq('lead_id', leadId)
      .in('status', ['running', 'waiting', 'sleeping'])
      .order('id', { ascending: false })
      .limit(1);
    setRun((data ?? [])[0] ?? null);
  }, [leadId]);

  useEffect(() => {
    load();
    const supabase = sb();
    const ch = supabase
      .channel('bot-run-' + leadId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'salesbot_runs', filter: `lead_id=eq.${leadId}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [leadId, load]);

  async function loadBots() {
    if (bots) return;
    const { data } = await sb().from('salesbots').select('id, name, graph').eq('is_active', true).order('name');
    setBots((data ?? []).filter((b: any) => b.graph?.start).map((b: any) => ({ id: b.id, name: b.name })));
  }
  async function start(id: number) {
    setBusy(true);
    const r = await fetch('/api/bots/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bot_id: id, lead_id: leadId }) });
    setBusy(false);
    if (!r.ok) {
      const { notifyError } = await import('@/lib/progress');
      notifyError((await r.json().catch(() => ({}))).error ?? 'Не удалось запустить бота');
      return;
    }
    load();
    onStarted?.();
  }
  async function stop() {
    if (!run) return;
    setBusy(true);
    await fetch('/api/bots/stop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lead_id: leadId, run_id: run.id }) });
    setBusy(false);
    load();
  }

  if (run)
    return (
      <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs text-amber-600" title={run.wake_at ? `До ${hhmm(run.wake_at)}` : ''}>
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
        🤖 {run.bot?.name ?? 'Бот'}: {STATUS[run.status] ?? run.status}
        <button disabled={busy} onClick={stop} className="ml-1 font-semibold hover:underline">Остановить</button>
      </span>
    );
  return (
    <span className="ml-auto">
      <Dropdown trigger={<button onClick={loadBots} disabled={busy} className="text-xs text-amo-muted hover:text-amo-link">🤖 Запустить бота ▾</button>}>
        {(close) => (
          <>
            {bots === null && <div className="px-4 py-2 text-sm text-amo-muted">Загрузка…</div>}
            {bots?.length === 0 && <div className="px-4 py-2 text-sm text-amo-muted">Нет включённых ботов</div>}
            {bots?.map((b) => <MenuItem key={b.id} onClick={() => { close(); start(b.id); }}>{b.name}</MenuItem>)}
          </>
        )}
      </Dropdown>
    </span>
  );
}
