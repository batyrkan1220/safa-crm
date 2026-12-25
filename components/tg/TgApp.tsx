'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useState } from 'react';

/* ── Telegram WebApp көмекшілері ── */
const W = () => (typeof window !== 'undefined' ? (window as any).Telegram?.WebApp : null);
const haptic = (t: 'light' | 'medium' | 'success' | 'error' = 'light') => {
  const h = W()?.HapticFeedback;
  if (!h) return;
  if (t === 'success' || t === 'error') h.notificationOccurred(t); else h.impactOccurred(t);
};
async function api(action: string, body: Record<string, unknown> = {}) {
  const r = await fetch('/api/tg/app', { method: 'POST', headers: { 'content-type': 'application/json', 'x-tg-init': W()?.initData ?? '' }, body: JSON.stringify({ action, ...body }) });
  return r.json().catch(() => ({ ok: false, error: 'Нет связи' }));
}
const fmtPhone = (p: string) => {
  const d = String(p).replace(/\D/g, '');
  return d.length === 11 ? `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}` : p;
};
const money = (n: number) => (Number(n) ? `${Number(n).toLocaleString('ru-RU')} ₸` : '');
const ago = (s: string) => {
  const d = new Date(s); const diff = (Date.now() - d.getTime()) / 6e4;
  if (diff < 60) return `${Math.max(1, Math.round(diff))} мин`;
  if (diff < 1440) return `${Math.round(diff / 60)} ч`;
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
};

const C = {
  bg: 'var(--tg-theme-bg-color, #ffffff)',
  bg2: 'var(--tg-theme-secondary-bg-color, #f1f4f9)',
  text: 'var(--tg-theme-text-color, #0f172a)',
  hint: 'var(--tg-theme-hint-color, #64748b)',
  link: 'var(--tg-theme-link-color, #2563eb)',
  btn: 'var(--tg-theme-button-color, #2563eb)',
  btnText: 'var(--tg-theme-button-text-color, #ffffff)',
};

export function TgApp() {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<any>(null);
  const [tab, setTab] = useState<'leads' | 'tasks'>('leads');
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    let n = 0;
    const t = setInterval(async () => {
      const w = W();
      if (!w && ++n < 40) return;
      clearInterval(t);
      if (w) { w.ready(); w.expand(); w.setHeaderColor?.('secondary_bg_color'); }
      setMe(await api('me'));
      setReady(true);
    }, 100);
    return () => clearInterval(t);
  }, []);

  // Telegram «Назад» батырмасы — сделкадан тізімге
  useEffect(() => {
    const bb = W()?.BackButton;
    if (!bb) return;
    const back = () => setOpen(null);
    if (open) { bb.show(); bb.onClick(back); } else bb.hide();
    return () => bb.offClick?.(back);
  }, [open]);

  if (!ready) return <Screen><div style={{ color: C.hint }} className="p-10 text-center">Загрузка…</div></Screen>;
  if (!W()?.initData) return <Screen><Center title="Откройте в Telegram" text="Это приложение работает внутри Telegram-бота @ucrmkz_bot." /></Screen>;
  if (!me?.linked) {
    return (
      <Screen>
        <Center
          title="Подключите uCRM"
          text={'1. Откройте uCRM в браузере\n2. Профиль → «Подключить Telegram»\n3. Нажмите ссылку — и вернитесь сюда'}
          action={<button onClick={() => location.reload()} className="mt-4 rounded-xl px-5 py-3 font-semibold" style={{ background: C.btn, color: C.btnText }}>Я подключил — обновить</button>}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      {open ? (
        <LeadView id={open} onClose={() => setOpen(null)} />
      ) : (
        <>
          <div className="sticky top-0 z-10 px-4 pb-2 pt-3" style={{ background: C.bg2 }}>
            <div className="flex items-baseline justify-between">
              <div className="text-lg font-bold">uCRM</div>
              <div className="truncate text-xs" style={{ color: C.hint }}>{me.company?.name} · {me.me?.name}</div>
            </div>
            <div className="mt-2 grid grid-cols-2 rounded-xl p-1" style={{ background: C.bg }}>
              {(['leads', 'tasks'] as const).map((k) => (
                <button key={k} onClick={() => { haptic(); setTab(k); }} className="rounded-lg py-2 text-sm font-semibold transition" style={tab === k ? { background: C.btn, color: C.btnText } : { color: C.hint }}>
                  {k === 'leads' ? 'Сделки' : 'Задачи на сегодня'}
                </button>
              ))}
            </div>
          </div>
          {tab === 'leads' ? <LeadList role={me.me?.role} onOpen={setOpen} /> : <TaskList onOpen={setOpen} />}
        </>
      )}
    </Screen>
  );
}

function Screen({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen pb-10 text-[15px]" style={{ background: C.bg2, color: C.text }}>{children}</div>;
}
function Center({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-2xl font-black text-white" style={{ background: 'linear-gradient(135deg,#3b82f6,#1d4ed8)' }}>u</div>
      <div className="text-xl font-bold">{title}</div>
      <div className="mt-2 whitespace-pre-line text-sm" style={{ color: C.hint }}>{text}</div>
      {action}
    </div>
  );
}

function LeadList({ role, onOpen }: { role?: string; onOpen: (id: number) => void }) {
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(true);
  const [data, setData] = useState<{ leads: any[]; stages: any[] } | null>(null);
  const load = useCallback(async () => { const j = await api('leads', { q, mine }); setData({ leads: j.leads ?? [], stages: j.stages ?? [] }); }, [q, mine]);
  useEffect(() => { const t = setTimeout(load, q ? 350 : 0); return () => clearTimeout(t); }, [load, q]);
  const st = useMemo(() => new Map((data?.stages ?? []).map((s: any) => [s.id, s])), [data]);
  const boss = role === 'admin' || role === 'rop';
  return (
    <div className="px-3">
      <div className="mb-2 flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Название или телефон" className="h-11 min-w-0 flex-1 rounded-xl px-3 outline-none" style={{ background: C.bg, color: C.text }} />
        {boss && <button onClick={() => setMine((m) => !m)} className="rounded-xl px-3 text-sm font-medium" style={{ background: C.bg, color: mine ? C.link : C.hint }}>{mine ? 'Мои' : 'Все'}</button>}
      </div>
      {!data ? <div className="p-6 text-center text-sm" style={{ color: C.hint }}>Загрузка…</div> : data.leads.length === 0 ? <div className="p-6 text-center text-sm" style={{ color: C.hint }}>Ничего не найдено</div> : (
        <div className="space-y-2">
          {data.leads.map((l) => {
            const s: any = st.get(l.stage_id);
            return (
              <button key={l.id} onClick={() => { haptic(); onOpen(l.id); }} className="block w-full rounded-2xl p-3 text-left active:opacity-70" style={{ background: C.bg }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 font-semibold leading-snug">{l.name || `Сделка #${l.id}`}</div>
                  <div className="shrink-0 text-xs" style={{ color: C.hint }}>{ago(l.updated_at)}</div>
                </div>
                <div className="mt-1.5 flex items-center gap-2 text-xs">
                  {s && <span className="rounded-full px-2 py-0.5 font-medium" style={{ background: s.color, color: '#0f172a' }}>{s.name}</span>}
                  {money(l.price) && <span style={{ color: C.hint }}>{money(l.price)}</span>}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LeadView({ id, onClose }: { id: number; onClose: () => void }) {
  const [d, setD] = useState<any>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setD(await api('lead', { id })), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <div className="p-10 text-center" style={{ color: C.hint }}>Загрузка…</div>;
  if (!d.ok) return <Center title="Нет доступа" text={d.error || ''} action={<button onClick={onClose} className="mt-4 font-semibold" style={{ color: C.link }}>Назад</button>} />;
  const users = new Map((d.users ?? []).map((u: any) => [u.id, u.full_name]));
  const stage = d.stages.find((s: any) => s.id === d.lead.stage_id);
  const call = (phone: string) => {
    haptic('medium');
    api('call_log', { id, phone });
    location.href = `tel:+${String(phone).replace(/\D/g, '')}`;
  };
  const wa = (phone: string) => W()?.openLink?.(`https://wa.me/${String(phone).replace(/\D/g, '')}`) ?? window.open(`https://wa.me/${String(phone).replace(/\D/g, '')}`);
  const setStage = async (sid: number) => {
    if (sid === d.lead.stage_id) return;
    haptic();
    setD({ ...d, lead: { ...d.lead, stage_id: sid } });
    const j = await api('stage', { id, stage_id: sid });
    if (!j.ok) { haptic('error'); load(); } else haptic('success');
  };
  const addNote = async () => {
    if (!note.trim()) return;
    setBusy(true);
    const j = await api('note', { id, text: note });
    setBusy(false);
    if (j.ok) { haptic('success'); setNote(''); load(); } else haptic('error');
  };
  return (
    <div className="px-3 pt-3">
      <div className="rounded-2xl p-4" style={{ background: C.bg }}>
        <div className="text-xs" style={{ color: C.hint }}>{d.pipeline} · #{d.lead.id}</div>
        <div className="mt-0.5 text-lg font-bold leading-snug">{d.lead.name || `Сделка #${d.lead.id}`}</div>
        <div className="mt-1 text-sm" style={{ color: C.hint }}>{money(d.lead.price) || 'Без бюджета'} · {String(users.get(d.lead.responsible_id) ?? '—')}</div>
        {stage && <div className="mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ background: stage.color, color: '#0f172a' }}>{stage.name}</div>}
      </div>

      {/* Контактілер — бір тапта қоңырау */}
      {d.contacts.map((c: any) => (
        <div key={c.id} className="mt-2 rounded-2xl p-4" style={{ background: C.bg }}>
          <div className="font-semibold">{c.name || 'Контакт'}</div>
          {(c.phones ?? []).length === 0 && <div className="mt-1 text-sm" style={{ color: C.hint }}>Нет телефона</div>}
          {(c.phones ?? []).map((p: string) => (
            <div key={p} className="mt-2 flex items-center gap-2">
              <div className="min-w-0 flex-1 tabular-nums">{fmtPhone(p)}</div>
              <button onClick={() => wa(p)} className="h-10 rounded-xl px-3 text-sm font-semibold text-white" style={{ background: '#22c55e' }}>WhatsApp</button>
              <button onClick={() => call(p)} className="flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold" style={{ background: C.btn, color: C.btnText }}>📞 Позвонить</button>
            </div>
          ))}
        </div>
      ))}

      {/* Этап */}
      <div className="mt-2 rounded-2xl p-4" style={{ background: C.bg }}>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: C.hint }}>Этап</div>
        <div className="flex flex-wrap gap-1.5">
          {d.stages.map((s: any) => (
            <button key={s.id} onClick={() => setStage(s.id)} className="rounded-full px-3 py-1.5 text-sm font-medium transition" style={s.id === d.lead.stage_id ? { background: s.color, color: '#0f172a', boxShadow: '0 0 0 2px ' + 'var(--tg-theme-button-color,#2563eb)' } : { background: C.bg2, color: C.text }}>
              {s.name}
            </button>
          ))}
        </div>
      </div>

      {/* Примечание */}
      <div className="mt-2 rounded-2xl p-4" style={{ background: C.bg }}>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Примечание: о чём договорились…" className="w-full resize-none rounded-xl p-3 outline-none" style={{ background: C.bg2, color: C.text }} />
        <button disabled={busy || !note.trim()} onClick={addNote} className="mt-2 w-full rounded-xl py-3 font-semibold disabled:opacity-40" style={{ background: C.btn, color: C.btnText }}>{busy ? 'Сохраняем…' : 'Добавить примечание'}</button>
        <div className="mt-3 space-y-2">
          {d.notes.map((n: any) => (
            <div key={n.id} className="rounded-xl p-3 text-sm" style={{ background: C.bg2 }}>
              <div className="whitespace-pre-wrap break-words">{n.body || (n.kind === 'call_out' || n.kind === 'call_in' ? '📞 Звонок' : '—')}</div>
              <div className="mt-1 text-xs" style={{ color: C.hint }}>{String(users.get(n.created_by) ?? '')} · {new Date(n.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function TaskList({ onOpen }: { onOpen: (id: number) => void }) {
  const [d, setD] = useState<any>(null);
  const load = useCallback(async () => setD(await api('tasks')), []);
  useEffect(() => { load(); }, [load]);
  if (!d) return <div className="p-6 text-center text-sm" style={{ color: C.hint }}>Загрузка…</div>;
  const names = new Map((d.leads ?? []).map((l: any) => [l.id, l.name]));
  if (!d.tasks?.length) return <div className="p-10 text-center" style={{ color: C.hint }}>🎉 Задач на сегодня нет</div>;
  return (
    <div className="space-y-2 px-3">
      {d.tasks.map((t: any) => {
        const late = new Date(t.due_at).getTime() < Date.now();
        return (
          <div key={t.id} className="rounded-2xl p-3" style={{ background: C.bg }}>
            <div className="text-xs font-medium" style={{ color: late ? '#ef4444' : C.hint }}>{late ? 'Просрочена · ' : ''}{new Date(t.due_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
            <div className="mt-0.5">{t.text || 'Задача'}</div>
            {t.entity === 'lead' && <button onClick={() => onOpen(t.entity_id)} className="mt-1 text-sm" style={{ color: C.link }}>💼 {String(names.get(t.entity_id) ?? `Сделка #${t.entity_id}`)}</button>}
            <button onClick={async () => { haptic('success'); await api('task_done', { id: t.id }); load(); }} className="mt-2 w-full rounded-xl py-2.5 text-sm font-semibold" style={{ background: C.bg2, color: C.link }}>✓ Выполнено</button>
          </div>
        );
      })}
    </div>
  );
}
