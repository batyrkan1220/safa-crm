'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTgPhone } from './TgPhone';

/*
 * uCRM — Telegram Mini App (@ucrmkz_bot).
 * Толық экран, жарқын дизайн. Тек керегі: Сделки · Чаты · uCall (телефоннан қоңырау).
 */

/* ── Telegram көмекшілері ── */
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
const digits = (p: string) => String(p ?? '').replace(/\D/g, '');
const fmtPhone = (p: string) => {
  const d = digits(p);
  return d.length === 11 ? `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}` : p;
};
const money = (n: number) => (Number(n) ? `${Number(n).toLocaleString('ru-RU')} ₸` : '');
const when = (s?: string) => {
  if (!s) return '';
  const d = new Date(s), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'вчера';
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
};
const initials = (s?: string) => (String(s ?? '#').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '#');
const GRAD = ['from-fuchsia-500 to-pink-500', 'from-orange-400 to-rose-500', 'from-emerald-400 to-teal-500', 'from-sky-400 to-blue-600', 'from-violet-500 to-indigo-600', 'from-amber-400 to-orange-500'];
const gradOf = (s?: string) => GRAD[[...String(s ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0) % GRAD.length];
const MSG: Record<string, string> = { whatsapp: '🟢 WhatsApp', telegram: '✈️ Telegram', instagram: '📸 Instagram', web: '💬 Сайт', vk: 'VK', avito: 'Avito' };
type Phone = ReturnType<typeof useTgPhone>;
const PhoneCtx = createContext<Phone | null>(null);
const usePhone = () => useContext(PhoneCtx)!;

function Avatar({ name, src, size = 44 }: { name?: string; src?: string | null; size?: number }) {
  if (src) return <img src={src} alt="" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  return <span className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-bold text-white ${gradOf(name)}`} style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials(name)}</span>;
}

export function TgApp() {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<any>(null);
  const [tab, setTab] = useState<'leads' | 'chats' | 'call'>('leads');
  const [open, setOpen] = useState<{ id: number; chat?: boolean } | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let n = 0;
    const t = setInterval(async () => {
      const w = W();
      if (!w && ++n < 40) return;
      clearInterval(t);
      if (w) {
        w.ready();
        w.expand();
        try { if (w.isVersionAtLeast?.('8.0') && !w.isFullscreen) w.requestFullscreen(); } catch { /* ескі клиент */ }
        w.disableVerticalSwipes?.();
        w.setHeaderColor?.('#172a63');
        w.setBackgroundColor?.('#f2f4f8');
        w.setBottomBarColor?.('#ffffff');
      }
      setMe(await api('me'));
      const sp = new URLSearchParams(location.search).get('lead') ?? String(w?.initDataUnsafe?.start_param ?? '').replace(/^lead_/, '');
      if (/^\d+$/.test(sp)) setOpen({ id: Number(sp) });
      setReady(true);
    }, 100);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const bb = W()?.BackButton;
    if (!bb) return;
    const back = () => { if (open) setOpen(null); else setCreating(false); };
    if (open || creating) { bb.show(); bb.onClick(back); } else bb.hide();
    return () => bb.offClick?.(back);
  }, [open, creating]);

  if (!ready) return <Shell><Splash /></Shell>;
  if (!W()?.initData) return <Shell><Center title="Откройте в Telegram" text="Приложение работает внутри бота @ucrmkz_bot" /></Shell>;
  if (!me?.linked) {
    return (
      <Shell>
        <Center
          title="Подключите uCRM"
          text={'1. Откройте uCRM на компьютере\n2. Профиль → «Подключить Telegram (QR-код)»\n3. Отсканируйте QR и вернитесь сюда'}
          action={<button onClick={() => location.reload()} className="mt-6 rounded-2xl bg-gradient-to-r from-[#1e3a8a] to-[#2563eb] px-6 py-3.5 font-semibold text-white shadow-lg shadow-blue-900/20">Я подключил — обновить</button>}
        />
      </Shell>
    );
  }

  return <Linked me={me} open={open} setOpen={setOpen} creating={creating} setCreating={setCreating} tab={tab} setTab={setTab} />;
}

function Linked({ me, open, setOpen, creating, setCreating, tab, setTab }: any) {
  const phone = useTgPhone(api);
  return (
    <PhoneCtx.Provider value={phone}>
    <Shell>
      {phone.call && <CallScreen />}
      {open ? (
        <LeadView id={open.id} focusChat={open.chat} onClose={() => setOpen(null)} />
      ) : creating ? (
        <NewLead onDone={(id) => { setCreating(false); if (id) setOpen({ id }); }} />
      ) : (
        <>
          {/* Шапка — жарқын градиент */}
          <div className="relative overflow-hidden bg-gradient-to-br from-[#172a63] via-[#1e3a8a] to-[#2563eb] px-5 pb-6 pt-3 text-white">
            <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
            <div className="absolute -bottom-16 -left-6 h-40 w-40 rounded-full bg-fuchsia-400/20" />
            <div className="relative flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/20 text-xl font-black backdrop-blur">u</span>
              <div className="min-w-0">
                <div className="text-[26px] font-extrabold leading-tight tracking-tight">{tab === 'leads' ? 'Сделки' : tab === 'chats' ? 'Чаты' : 'uCall'}</div>
                <div className="truncate text-xs text-white/75">{me.company?.name} · {me.me?.name}</div>
              </div>
              <div className="ml-auto shrink-0">
                <LineBadge />
              </div>
            </div>
          </div>
          <div className="-mt-3 rounded-t-3xl bg-[#f2f4f8] pb-28 pt-4">
            {tab === 'leads' && <LeadList role={me.me?.role} onOpen={(id) => setOpen({ id })} />}
            {tab === 'chats' && <ChatList onOpen={(id) => setOpen({ id, chat: true })} />}
            {tab === 'call' && <UCall onOpen={(id) => setOpen({ id })} />}
          </div>
          {tab === 'leads' && (
            <button onClick={() => { haptic('medium'); setCreating(true); }} className="fixed right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-green-500 text-3xl font-light text-white shadow-xl shadow-emerald-900/30 active:scale-95" style={{ bottom: 'calc(76px + env(safe-area-inset-bottom))' }}>+</button>
          )}
          <BottomNav tab={tab} setTab={setTab} />
        </>
      )}
    </Shell>
    </PhoneCtx.Provider>
  );
}

/* ── Қоңырау экраны (uCall) ── */
function CallScreen() {
  const p = usePhone();
  const c = p.call!;
  const [now, setNow] = useState(0);
  const [pad, setPad] = useState(false);
  useEffect(() => { if (c.state !== 'talk') return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [c.state]);
  useEffect(() => {
    if (c.name || c.phone.length < 10) return;
    api('lookup', { phone: c.phone }).then((j) => j.contact && p.setWho(j.contact.name, j.lead?.id ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.phone]);
  const sec = c.state === 'talk' && c.startedAt ? Math.max(0, Math.floor(((now || Date.now()) - c.startedAt) / 1000)) : 0;
  const status = c.state === 'talk' ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : c.state === 'ringing' ? 'Входящий звонок…' : c.state === 'calling' ? 'Вызов…' : c.reason || 'Звонок завершён';
  const btn = 'flex h-16 w-16 items-center justify-center rounded-full text-2xl transition active:scale-90';
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center bg-gradient-to-b from-[#0f1d47] via-[#172a63] to-[#1e3a8a] px-6 text-white" style={{ paddingTop: 'calc(var(--tg-safe-area-inset-top, 0px) + var(--tg-content-safe-area-inset-top, 0px) + 40px)', paddingBottom: 'calc(env(safe-area-inset-bottom) + 36px)' }}>
      <div className="text-xs font-semibold uppercase tracking-[0.2em] text-white/60">uCall · {c.dir === 'in' ? 'входящий' : 'исходящий'}</div>
      <div className="mt-8"><Avatar name={c.name || c.phone} size={104} /></div>
      <div className="mt-5 max-w-full truncate text-center text-2xl font-extrabold">{c.name || fmtPhone(c.phone)}</div>
      {c.name && <div className="mt-1 text-sm tabular-nums text-white/70">{fmtPhone(c.phone)}</div>}
      <div className={`mt-3 rounded-full px-4 py-1 text-sm font-semibold ${c.state === 'ended' && c.reason ? 'bg-rose-500/90' : 'bg-white/15'} ${c.state === 'talk' ? 'tabular-nums' : ''}`}>{status}</div>
      {c.state === 'talk' && <div className="mt-2 text-[11px] text-white/60">● Запись разговора — сохранится в сделке</div>}
      <div className="flex-1" />
      {pad && c.state === 'talk' && (
        <div className="mb-6 grid w-full max-w-xs grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((k) => (
            <button key={k} onClick={() => { haptic(); p.dtmf(k); }} className="h-14 rounded-2xl bg-white/15 text-2xl font-semibold active:bg-white/30">{k}</button>
          ))}
        </div>
      )}
      {c.state === 'ringing' ? (
        <div className="flex w-full max-w-xs justify-between">
          <button onClick={() => { haptic('medium'); p.hangup(); }} className={`${btn} bg-rose-500 shadow-xl shadow-rose-900/40`}><span className="rotate-[135deg]">📞</span></button>
          <button onClick={() => { haptic('medium'); p.answer(); }} className={`${btn} animate-pulse bg-emerald-500 shadow-xl shadow-emerald-900/40`}>📞</button>
        </div>
      ) : c.state === 'ended' ? (
        <div className="h-16" />
      ) : (
        <div className="flex w-full max-w-xs items-center justify-between">
          <button onClick={() => { haptic(); p.mute(); }} className={`${btn} ${c.muted ? 'bg-white text-indigo-700' : 'bg-white/15'}`}>{c.muted ? '🔇' : '🎙️'}</button>
          <button onClick={() => { haptic('medium'); p.hangup(); }} className="flex h-20 w-20 items-center justify-center rounded-full bg-rose-500 text-3xl shadow-xl shadow-rose-900/40 active:scale-90"><span className="rotate-[135deg]">📞</span></button>
          <button onClick={() => { haptic(); setPad((v) => !v); }} disabled={c.state !== 'talk'} className={`${btn} ${pad ? 'bg-white text-indigo-700' : 'bg-white/15'} disabled:opacity-30`}>⌗</button>
        </div>
      )}
    </div>
  );
}

function LineBadge() {
  const p = usePhone();
  const t = p.reg === 'ok' ? ['bg-emerald-400', 'Линия'] : p.reg === 'fail' ? ['bg-rose-400', 'Нет линии'] : ['bg-amber-300 animate-pulse', 'Линия…'];
  return <span className="flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold backdrop-blur"><span className={`h-2 w-2 rounded-full ${t[0]}`} />{t[1]}</span>;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="min-h-screen select-none overscroll-none bg-[#f2f4f8] text-[15px] text-slate-900 antialiased [-webkit-tap-highlight-color:transparent]"
      style={{ paddingTop: 'calc(var(--tg-safe-area-inset-top, 0px) + var(--tg-content-safe-area-inset-top, 0px))' }}
    >
      {children}
    </div>
  );
}
function Splash() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3">
      <span className="flex h-16 w-16 animate-pulse items-center justify-center rounded-3xl bg-gradient-to-br from-[#172a63] to-[#2563eb] text-3xl font-black text-white shadow-xl shadow-blue-900/20">u</span>
      <div className="text-sm text-slate-400">uCRM</div>
    </div>
  );
}
function Center({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
      <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-[#172a63] to-[#2563eb] text-3xl font-black text-white shadow-xl shadow-blue-900/20">u</span>
      <div className="text-2xl font-extrabold">{title}</div>
      <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-500">{text}</div>
      {action}
    </div>
  );
}

function BottomNav({ tab, setTab }: { tab: string; setTab: (t: 'leads' | 'chats' | 'call') => void }) {
  const items = [
    ['leads', 'Сделки', <svg key="l" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="7" width="18" height="13" rx="3" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>],
    ['chats', 'Чаты', <svg key="c" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.4A8 8 0 1 1 21 12z" /></svg>],
    ['call', 'uCall', <svg key="u" viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>],
  ] as const;
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-slate-200/80 bg-white/90 px-2 pt-1.5 backdrop-blur-xl" style={{ paddingBottom: 'calc(6px + env(safe-area-inset-bottom))' }}>
      {items.map(([k, l, icon]) => (
        <button key={k} onClick={() => { haptic(); setTab(k); }} className={`relative flex flex-col items-center gap-0.5 py-1 text-[10.5px] font-semibold transition active:scale-90 ${tab === k ? 'text-[#1e3a8a]' : 'text-slate-400'}`}>
          <span className={`flex h-8 w-14 items-center justify-center rounded-full transition ${tab === k ? 'bg-[#2563eb]/12 bg-blue-100' : ''}`}>{icon}</span>{l}
        </button>
      ))}
    </div>
  );
}

/* ── Сделки ── */
function LeadList({ role, onOpen }: { role?: string; onOpen: (id: number) => void }) {
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(true);
  const [stageF, setStageF] = useState<number | null>(null);
  const [chips, setChips] = useState<any[]>([]);
  const [data, setData] = useState<{ leads: any[]; stages: any[] } | null>(null);
  const load = useCallback(async () => {
    const j = await api('leads', { q, mine, stage_id: stageF });
    setData({ leads: j.leads ?? [], stages: j.stages ?? [] });
    if (j.chips?.length) setChips(j.chips);
  }, [q, mine, stageF]);
  useEffect(() => { const t = setTimeout(load, q ? 350 : 0); return () => clearTimeout(t); }, [load, q]);
  const st = useMemo(() => new Map((data?.stages ?? []).map((s: any) => [s.id, s])), [data]);
  const boss = role === 'admin' || role === 'rop';
  return (
    <div className="px-4">
      <div className="mb-3 flex gap-2">
        <div className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl bg-white px-4 shadow-sm">
          <svg viewBox="0 0 24 24" className="h-5 w-5 text-indigo-400" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Имя или телефон" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-slate-400" />
        </div>
        {boss && (
          <button onClick={() => { haptic(); setMine((m) => !m); }} className={`rounded-2xl px-4 text-sm font-semibold shadow-sm ${mine ? 'bg-[#1e3a8a] text-white' : 'bg-white text-slate-500'}`}>{mine ? 'Мои' : 'Все'}</button>
        )}
      </div>
      {chips.length > 0 && (
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          <button onClick={() => { haptic(); setStageF(null); }} className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold ${stageF === null ? 'bg-[#1e3a8a] text-white shadow-md shadow-blue-900/20' : 'bg-white text-slate-500 shadow-sm'}`}>Все</button>
          {chips.map((c: any) => (
            <button key={c.id} onClick={() => { haptic(); setStageF(stageF === c.id ? null : c.id); }} className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold shadow-sm ${stageF === c.id ? 'text-slate-900 ring-2 ring-[#2563eb]' : 'bg-white text-slate-600'}`} style={stageF === c.id ? { background: c.color } : undefined}>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: c.color }} />{c.name}
            </button>
          ))}
        </div>
      )}
      {!data ? <Skeleton /> : data.leads.length === 0 ? <Empty text="Сделок не найдено" /> : (
        <div className="space-y-2.5">
          {data.leads.map((l) => {
            const s: any = st.get(l.stage_id);
            return (
              <button key={l.id} onClick={() => { haptic(); onOpen(l.id); }} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.06)] transition active:bg-slate-50">
                <Avatar name={l.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="truncate font-semibold">{l.name || `Сделка #${l.id}`}</div>
                    <div className="shrink-0 text-xs text-slate-400">{when(l.updated_at)}</div>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs">
                    {s && <span className="truncate rounded-full px-2 py-0.5 font-semibold text-slate-800" style={{ background: s.color }}>{s.name}</span>}
                    {money(l.price) && <span className="shrink-0 font-semibold text-emerald-600">{money(l.price)}</span>}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Skeleton() {
  return <div className="space-y-2.5">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-[72px] animate-pulse rounded-2xl bg-white/70" />)}</div>;
}
function Empty({ text }: { text: string }) {
  return <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-400 shadow-sm">{text}</div>;
}

/* ── Сделка ── */
function LeadView({ id, focusChat, onClose }: { id: number; focusChat?: boolean; onClose: () => void }) {
  const [d, setD] = useState<any>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  const load = useCallback(async () => setD(await api('lead', { id })), [id]);
  useEffect(() => { load(); }, [load]);
  const hasData = !!d;
  useEffect(() => { if (hasData && focusChat) setTimeout(() => chatRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400); }, [hasData, focusChat]);
  if (!d) return <div className="p-4"><Skeleton /></div>;
  if (!d.ok) return <Center title="Нет доступа" text={d.error || ''} action={<button onClick={onClose} className="mt-6 font-semibold text-[#1e3a8a]">Назад</button>} />;
  const users = new Map((d.users ?? []).map((u: any) => [u.id, u.full_name]));
  const stage = d.stages.find((s: any) => s.id === d.lead.stage_id);
  const call = (p: string, name?: string) => { haptic('medium'); phone.dial(p, { leadId: id, name: name || d.lead.name }); };
  const wa = (phone: string) => { const u = `https://wa.me/${digits(phone)}`; if (W()?.openLink) W().openLink(u); else window.open(u); };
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
    <div className="pb-10">
      {/* Сделка басы */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#172a63] via-[#1e3a8a] to-[#2563eb] px-5 pb-8 pt-4 text-white">
        <div className="absolute -right-12 -top-12 h-44 w-44 rounded-full bg-white/10" />
        <div className="relative text-xs text-white/70">{d.pipeline} · #{d.lead.id}</div>
        <div className="relative mt-1 text-2xl font-extrabold leading-tight">{d.lead.name || `Сделка #${d.lead.id}`}</div>
        <div className="relative mt-2 flex flex-wrap items-center gap-2 text-sm">
          {stage && <span className="rounded-full px-2.5 py-0.5 text-xs font-bold text-slate-800" style={{ background: stage.color }}>{stage.name}</span>}
          {money(d.lead.price) && <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-bold">{money(d.lead.price)}</span>}
          <span className="text-xs text-white/75">👤 {String(users.get(d.lead.responsible_id) ?? '—')}</span>
        </div>
      </div>

      {/* Этаптар — бір тапта ауыстыру (көлденең айналады) */}
      <div className="sticky z-10 -mt-4 bg-transparent px-4" style={{ top: 'calc(var(--tg-safe-area-inset-top, 0px) + var(--tg-content-safe-area-inset-top, 0px))' }}>
        <div className="flex gap-2 overflow-x-auto rounded-2xl bg-white/95 p-2 shadow-md backdrop-blur [scrollbar-width:none]">
          {d.stages.map((s: any) => {
            const on = s.id === d.lead.stage_id;
            return (
              <button key={s.id} onClick={() => setStage(s.id)} className={`shrink-0 rounded-xl px-3 py-2 text-[13px] font-semibold transition active:scale-95 ${on ? 'text-slate-900 shadow ring-2 ring-[#2563eb]' : 'bg-slate-100 text-slate-500'}`} style={on ? { background: s.color } : undefined}>
                {on ? '✓ ' : ''}{s.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3 space-y-3 px-4">
        {focusChat && <div ref={chatRef}><ChatBox leadId={id} /></div>}
        {/* Контакт — бір тапта қоңырау */}
        {d.contacts.map((c: any) => (
          <div key={c.id} className="rounded-3xl bg-white p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <Avatar name={c.name} size={48} />
              <div className="min-w-0">
                <div className="truncate text-base font-bold">{c.name || 'Контакт'}</div>
                <div className="text-xs text-slate-400">{(c.phones ?? []).length ? `${(c.phones ?? []).length} номер(а)` : 'Нет телефона'}</div>
              </div>
            </div>
            {(c.phones ?? []).map((p: string) => (
              <div key={p} className="mt-3">
                <div className="mb-1.5 text-center text-lg font-semibold tabular-nums tracking-wide">{fmtPhone(p)}</div>
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => call(p, c.name)} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-green-500 font-bold text-white shadow-lg shadow-emerald-500/30 active:scale-95">📞 uCall</button>
                  <button onClick={() => wa(p)} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#25D366]/15 font-bold text-[#128C4B] active:scale-95">WhatsApp</button>
                </div>
              </div>
            ))}
          </div>
        ))}

        {/* Чат */}
        {!focusChat && <div ref={chatRef}><ChatBox leadId={id} /></div>}

        {/* Примечания */}
        <div className="rounded-3xl bg-white p-4 shadow-sm">
          <div className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#1e3a8a]/70">Примечания</div>
          <div className="flex gap-2">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={1} placeholder="О чём договорились…" className="min-w-0 flex-1 resize-none rounded-2xl bg-slate-100 px-3.5 py-3 outline-none placeholder:text-slate-400" />
            <button disabled={busy || !note.trim()} onClick={addNote} className="shrink-0 rounded-2xl bg-[#1e3a8a] px-4 font-bold text-white disabled:opacity-30">{busy ? '…' : '✓'}</button>
          </div>
          <div className="mt-3 space-y-2">
            {d.notes.length === 0 && <div className="py-2 text-center text-xs text-slate-400">Пока пусто</div>}
            {d.notes.map((n: any) => (
              <div key={n.id} className="rounded-2xl bg-slate-50 p-3 text-sm">
                <div className="whitespace-pre-wrap break-words">{n.body || (String(n.kind).startsWith('call') ? '📞 Звонок' : '—')}</div>
                <div className="mt-1 text-[11px] text-slate-400">{String(users.get(n.created_by) ?? '')} · {new Date(n.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Сделка чаты — оқу және жауап */
function ChatBox({ leadId }: { leadId: number }) {
  const [d, setD] = useState<any>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => setD(await api('chat', { id: leadId })), [leadId]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  const count = d?.messages?.length ?? 0;
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [count]);
  if (!d) return null;
  if (!d.conversation) return null;
  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    const j = await api('send', { conversation_id: d.conversation.id, text });
    setBusy(false);
    if (j.ok) { haptic('success'); setText(''); load(); } else { haptic('error'); W()?.showAlert?.(j.error || 'Не отправлено'); }
  }
  return (
    <div className="rounded-3xl bg-white p-4 shadow-sm">
      <div className="mb-2.5 flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-[#1e3a8a]/70">Чат</span>
        <span className="text-xs font-semibold text-slate-500">{MSG[d.conversation.messenger] ?? d.conversation.messenger ?? ''} {d.conversation.channel_label ? `· ${d.conversation.channel_label}` : ''}</span>
      </div>
      <div className="max-h-[55vh] space-y-1.5 overflow-y-auto rounded-2xl bg-gradient-to-b from-indigo-50/60 to-sky-50/60 p-2.5">
        {d.messages.length === 0 && <div className="py-4 text-center text-xs text-slate-400">Сообщений нет</div>}
        {d.messages.map((m: any) => (
          <div key={m.id} className={m.direction === 'out' ? 'flex justify-end' : 'flex'}>
            <div className={`max-w-[82%] rounded-2xl px-3 py-2 text-sm shadow-sm ${m.direction === 'out' ? 'rounded-br-md bg-gradient-to-br from-[#1e3a8a] to-[#2563eb] text-white' : 'rounded-bl-md bg-white'}`}>
              {m.body && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
              {m.attachments?.map((a: any, i: number) => <div key={i} className="mt-0.5 text-xs underline opacity-90" onClick={() => a.url && W()?.openLink?.(a.url)}>📎 {a.name || 'файл'}</div>)}
              <div className={`mt-0.5 text-right text-[10px] ${m.direction === 'out' ? 'text-white/70' : 'text-slate-400'}`}>{when(m.created_at)}</div>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="mt-2.5 flex gap-2">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="Сообщение клиенту…" className="min-w-0 flex-1 resize-none rounded-2xl bg-slate-100 px-3.5 py-3 outline-none placeholder:text-slate-400" />
        <button disabled={busy || !text.trim()} onClick={send} className="flex w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1e3a8a] to-[#2563eb] text-white shadow-md shadow-blue-900/20 disabled:opacity-30">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor"><path d="M3 20l18-8L3 4v6l12 2-12 2z" /></svg>
        </button>
      </div>
    </div>
  );
}

/* ── Чаттар ── */
function ChatList({ onOpen }: { onOpen: (leadId: number) => void }) {
  const [d, setD] = useState<any>(null);
  const load = useCallback(async () => setD(await api('chats')), []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  if (!d) return <div className="px-4"><Skeleton /></div>;
  if (!d.chats?.length) return <div className="px-4"><Empty text="Чатов пока нет" /></div>;
  return (
    <div className="space-y-2 px-4">
      {d.chats.map((c: any) => (
        <button key={c.id} onClick={() => { haptic(); onOpen(c.lead_id); }} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.06)] active:bg-slate-50">
          <Avatar name={c.name} src={c.avatar} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <div className="truncate font-semibold">{c.name || 'Клиент'}</div>
              <div className="shrink-0 text-xs text-slate-400">{when(c.at)}</div>
            </div>
            <div className="truncate text-[13px] text-slate-500">{c.last ? `${c.last.dir === 'out' ? 'Вы: ' : ''}${c.last.text}` : c.lead_name}</div>
            <div className="mt-0.5 text-[11px] font-medium text-[#1e3a8a]/70">{MSG[c.messenger] ?? c.messenger ?? ''}</div>
          </div>
        </button>
      ))}
    </div>
  );
}

/* ── uCall: телефоннан қоңырау + тарих ── */
const KEYS: [string, string][] = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['+', ''], ['0', ''], ['⌫', '']];
function UCall({ onOpen }: { onOpen: (id: number) => void }) {
  const [num, setNum] = useState('');
  const [who, setWho] = useState<any>(null);
  const [hist, setHist] = useState<any[] | null>(null);
  useEffect(() => { api('calls').then((j) => setHist(j.calls ?? [])); }, []);
  useEffect(() => {
    setWho(null);
    if (digits(num).length < 10) return;
    const t = setTimeout(() => api('lookup', { phone: num }).then((j) => setWho(j.contact ? j : null)), 300);
    return () => clearTimeout(t);
  }, [num]);
  const press = (k: string) => { haptic(); setNum((n) => (k === '⌫' ? n.slice(0, -1) : (n + k).slice(0, 16))); };
  const ph = usePhone();
  const busy = !!ph.call;
  useEffect(() => { if (!busy) api('calls').then((j) => setHist(j.calls ?? [])); }, [busy]);
  const dial = (phone: string, leadId?: number | null, name?: string | null) => {
    if (digits(phone).length < 5) return;
    haptic('medium');
    ph.dial(phone, { leadId: leadId ?? who?.lead?.id ?? null, name: name ?? who?.contact?.name ?? null });
  };
  return (
    <div className="px-4">
      {/* uCall панелі — сайттағы uCall стилі (қою көк) */}
      <div className="overflow-hidden rounded-[28px] bg-gradient-to-b from-[#172a63] to-[#0f1d47] p-4 text-white shadow-xl shadow-blue-950/30">
        <div className="flex items-center justify-between text-[11px] font-semibold text-white/60">
          <span className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${ph.reg === 'ok' ? 'bg-emerald-400' : ph.reg === 'fail' ? 'bg-rose-400' : 'animate-pulse bg-amber-300'}`} />uCall</span>
          <span className="truncate pl-3">{ph.reg === 'ok' ? 'Линия компании · запись в сделку' : ph.reg === 'fail' ? ph.err : 'Подключаем линию…'}</span>
        </div>
        <div className="mt-3 flex h-12 items-center justify-center text-[32px] font-semibold tabular-nums tracking-wide">
          {num ? fmtPhone(num) : <span className="text-base font-medium text-white/35">Введите номер</span>}
        </div>
        <div className="flex h-7 items-center justify-center">
          {who?.contact && (
            <button onClick={() => who.lead && onOpen(who.lead.id)} className="max-w-full truncate rounded-full bg-white/10 px-3 py-1 text-[13px] font-semibold text-sky-200">👤 {who.contact.name}{who.lead ? ` · ${who.lead.name}` : ''}</button>
          )}
        </div>
        <div className="mx-auto mt-3 grid max-w-[300px] grid-cols-3 justify-items-center gap-x-5 gap-y-3">
          {KEYS.map(([k, sub]) => (
            <button key={k} onClick={() => press(k)} onContextMenu={(e) => { if (k === '⌫') { e.preventDefault(); setNum(''); } }} className={`flex h-[68px] w-[68px] flex-col items-center justify-center rounded-full text-[28px] font-normal leading-none transition active:scale-90 active:bg-white/30 ${k === '⌫' ? 'text-xl text-white/70' : 'bg-white/10'}`}>
              {k}{sub && <span className="mt-0.5 text-[9px] font-bold tracking-[0.2em] text-white/45">{sub}</span>}
            </button>
          ))}
        </div>
        <div className="mt-4 flex justify-center">
          <button onClick={() => dial(num)} disabled={digits(num).length < 5 || ph.reg !== 'ok'} className="flex h-[68px] w-[68px] items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-green-600 shadow-lg shadow-emerald-500/40 transition active:scale-90 disabled:opacity-30">
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
          </button>
        </div>
      </div>

      <div className="mb-2 mt-5 px-1 text-xs font-bold uppercase tracking-wider text-[#1e3a8a]/70">Последние звонки</div>
      {hist === null ? <Skeleton /> : hist.length === 0 ? <Empty text="Звонков пока нет" /> : (
        <div className="space-y-2">
          {hist.map((c) => {
            const missed = c.status !== 'answered';
            return (
              <div key={c.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg ${missed ? 'bg-rose-100 text-rose-500' : c.direction === 'in' ? 'bg-emerald-100 text-emerald-600' : 'bg-indigo-100 text-[#1e3a8a]'}`}>{c.direction === 'in' ? '↙' : '↗'}</span>
                <button onClick={() => c.lead_id && onOpen(c.lead_id)} className="min-w-0 flex-1 text-left">
                  <div className={`truncate font-semibold ${missed ? 'text-rose-500' : ''}`}>{c.name || fmtPhone(c.phone)}</div>
                  <div className="truncate text-xs text-slate-400">{when(c.created_at)}{c.duration_sec ? ` · ${Math.floor(c.duration_sec / 60)}:${String(c.duration_sec % 60).padStart(2, '0')}` : missed ? ' · не отвечен' : ''}</div>
                </button>
                <button onClick={() => dial(c.phone, c.lead_id, c.name)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-green-500 text-white shadow-md shadow-emerald-500/30 active:scale-95">📞</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ── Жаңа сделка ── */
function NewLead({ onDone }: { onDone: (id?: number) => void }) {
  const [f, setF] = useState({ contact: '', phone: '', name: '', price: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const field = (k: keyof typeof f, label: string, mode?: 'tel' | 'numeric') => (
    <label className="block">
      <div className="mb-1.5 text-xs font-semibold text-slate-500">{label}</div>
      <input inputMode={mode} type={mode === 'tel' ? 'tel' : 'text'} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="h-12 w-full rounded-2xl bg-slate-100 px-4 outline-none focus:bg-indigo-50 focus:ring-2 focus:ring-indigo-400" />
    </label>
  );
  async function save() {
    setBusy(true); setErr('');
    const j = await api('create_lead', f);
    setBusy(false);
    if (!j.ok) { haptic('error'); return setErr(j.error || 'Ошибка'); }
    haptic('success');
    onDone(j.id);
  }
  return (
    <div>
      <div className="bg-gradient-to-br from-[#172a63] via-[#1e3a8a] to-[#2563eb] px-5 pb-8 pt-4 text-white">
        <div className="text-2xl font-extrabold">Новая сделка</div>
        <div className="text-sm text-white/75">Достаточно телефона или имени клиента</div>
      </div>
      <div className="-mt-4 px-4">
        <div className="space-y-3 rounded-3xl bg-white p-4 shadow-sm">
          {field('contact', 'Имя клиента')}
          {field('phone', 'Телефон', 'tel')}
          {field('name', 'Название сделки')}
          {field('price', 'Бюджет, ₸', 'numeric')}
          {err && <div className="text-sm font-medium text-rose-500">{err}</div>}
          <button disabled={busy || (!f.phone.trim() && !f.contact.trim())} onClick={save} className="h-13 w-full rounded-2xl bg-gradient-to-r from-[#1e3a8a] to-[#2563eb] py-3.5 text-base font-bold text-white shadow-lg shadow-blue-900/20 disabled:opacity-30">{busy ? 'Создаём…' : 'Создать сделку'}</button>
          <button onClick={() => onDone()} className="w-full py-2 text-sm font-medium text-slate-400">Отмена</button>
        </div>
      </div>
    </div>
  );
}
