'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTgPhone } from './TgPhone';
import { normalizePhone } from '@/lib/format';
import { BrandMark } from '@/components/Brand';

/*
 * uCRM — Telegram Mini App (@ucrmkz_bot). Мобильді қосымша сияқты: Сделки · Чаты · uCall.
 * Сделка ішінде: карточка (өрістер формасы), чат, события (примечания + қоңырау жазбалары).
 */

/* ── Көмекшілер ── */
const W = () => (typeof window !== 'undefined' ? (window as any).Telegram?.WebApp : null);
const haptic = (t: 'light' | 'medium' | 'success' | 'error' | 'select' = 'light') => {
  const h = W()?.HapticFeedback;
  if (!h) return;
  if (t === 'select') h.selectionChanged();
  else if (t === 'success' || t === 'error') h.notificationOccurred(t);
  else h.impactOccurred(t);
};
async function api(action: string, body: Record<string, unknown> = {}) {
  const r = await fetch('/api/tg/app', { method: 'POST', headers: { 'content-type': 'application/json', 'x-tg-init': W()?.initData ?? '' }, body: JSON.stringify({ action, ...body }) });
  return r.json().catch(() => ({ ok: false, error: 'Нет связи' }));
}
const digits = (p: string) => String(p ?? '').replace(/\D/g, '');
const fmtPhone = (p: string) => {
  const d = digits(p).length >= 10 ? normalizePhone(p) : digits(p);
  return d.length === 11 ? `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}` : d ? (String(p).startsWith('+') ? p : d) : '';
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
const fullWhen = (s: string) => new Date(s).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const dur = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const initials = (s?: string) => (String(s ?? '#').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '#');
const GRAD = ['bg-[#2563EB]', 'bg-[#0EA5E9]', 'bg-[#16A34A]', 'bg-[#F59E0B]', 'bg-[#E11D48]', 'bg-[#475569]'];
const gradOf = (s?: string) => GRAD[[...String(s ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0) % GRAD.length];
const MSG: Record<string, [string, string]> = { whatsapp: ['WhatsApp', '#25D366'], telegram: ['Telegram', '#2AABEE'], instagram: ['Instagram', '#E1306C'], web: ['Сайт', '#6366f1'], vk: ['VK', '#0077FF'], avito: ['Avito', '#00AAFF'] };
const SAFE_TOP = 'calc(var(--tg-safe-area-inset-top, 0px) + var(--tg-content-safe-area-inset-top, 0px))';
const NAVY = '#0F172A';
const BLUE = '#2563eb';
const GREEN = '#16A34A';

type Phone = ReturnType<typeof useTgPhone>;
const PhoneCtx = createContext<Phone | null>(null);
const usePhone = () => useContext(PhoneCtx)!;

/* ── Иконкалар ── */
function Svg({ d, className = 'h-6 w-6', fill }: { d: string; className?: string; fill?: boolean }) {
  return <svg viewBox="0 0 24 24" className={className} fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}
const ICO = {
  phone: 'M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z',
  deals: 'M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.4A8 8 0 1 1 21 12z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5',
  back: 'M15 18l-6-6 6-6',
  chev: 'M9 18l6-6-6-6',
  plus: 'M12 5v14M5 12h14',
  send: 'M4 12l16-8-6 16-2.5-6.5z',
  note: 'M4 4h16v12H8l-4 4zM8 9h8M8 12h5',
  wa: 'M3 21l1.6-4.8A8.5 8.5 0 1 1 8 19.5z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  close: 'M18 6L6 18M6 6l12 12',
  check: 'M5 12l5 5L20 7',
  del: 'M21 5H8l-6 7 6 7h13a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1zM17 9l-6 6M11 9l6 6',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 11a7 7 0 0 1-14 0M12 18v4',
  grid: 'M5 5h2v2H5zM11 5h2v2h-2zM17 5h2v2h-2zM5 11h2v2H5zM11 11h2v2h-2zM17 11h2v2h-2zM5 17h2v2H5zM11 17h2v2h-2zM17 17h2v2h-2z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  speaker: 'M11 5L6 9H3v6h3l5 4zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
};

function Avatar({ name, src, size = 44 }: { name?: string; src?: string | null; size?: number }) {
  if (src) return <img src={src} alt="" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  return <span className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${gradOf(name)}`} style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials(name)}</span>;
}

/* ── Түбір ── */
export function TgApp() {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<any>(null);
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
        w.setHeaderColor?.('#F4F5F7');
        w.setBackgroundColor?.('#F4F5F7');
        w.setBottomBarColor?.('#ffffff');
      }
      setMe(await api('me'));
      setReady(true);
    }, 100);
    return () => clearInterval(t);
  }, []);
  if (!ready) return <Shell><Splash /></Shell>;
  if (!W()?.initData) return <Shell><Center title="Откройте в Telegram" text="Приложение работает внутри бота @ucrmkz_bot" /></Shell>;
  if (!me?.linked) {
    return (
      <Shell>
        <Center
          title="Подключите uCRM"
          text={'1. Откройте uCRM на компьютере\n2. Профиль → «Подключить Telegram»\n3. Отсканируйте QR-код и вернитесь сюда'}
          action={<button onClick={() => location.reload()} className="mt-7 h-12 rounded-2xl px-7 font-semibold text-white shadow-lg shadow-blue-600/20 active:scale-95" style={{ background: NAVY }}>Я подключил — обновить</button>}
        />
      </Shell>
    );
  }
  return <Main me={me} />;
}

type Screen = { kind: 'lead'; id: number; tab?: 'form' | 'chat' | 'events' } | { kind: 'new' };

function Main({ me }: { me: any }) {
  const phone = useTgPhone(api);
  const [tab, setTab] = useState<'leads' | 'chats' | 'call'>('leads');
  const [stack, setStack] = useState<Screen[]>(() => {
    const sp = typeof window !== 'undefined' ? new URLSearchParams(location.search).get('lead') ?? String(W()?.initDataUnsafe?.start_param ?? '').replace(/^lead_/, '') : '';
    return /^\d+$/.test(sp) ? [{ kind: 'lead', id: Number(sp) }] : [];
  });
  const push = (s: Screen) => { haptic(); setStack((x) => [...x, s]); };
  const pop = useCallback(() => setStack((x) => x.slice(0, -1)), []);
  const top = stack[stack.length - 1];

  useEffect(() => {
    const bb = W()?.BackButton;
    if (!bb) return;
    if (top) { bb.show(); bb.onClick(pop); } else bb.hide();
    return () => bb.offClick?.(pop);
  }, [top, pop]);
  useEffect(() => { W()?.setHeaderColor?.(!top && tab === 'call' ? NAVY : '#F4F5F7'); }, [top, tab]);

  return (
    <PhoneCtx.Provider value={phone}>
      <Shell dark={!top && tab === 'call'}>
        <style>{`@keyframes slideIn{from{transform:translateX(30%);opacity:.4}to{transform:none;opacity:1}}@keyframes up{from{transform:translateY(100%)}to{transform:none}}@keyframes fade{from{opacity:0}to{opacity:1}}.anim-in{animation:slideIn .22s cubic-bezier(.2,.8,.2,1)}.anim-up{animation:up .28s cubic-bezier(.2,.8,.2,1)}.anim-fade{animation:fade .2s}`}</style>
        <div className={top ? 'hidden' : ''}>
          {tab === 'leads' && <LeadsTab me={me} onOpen={(id) => push({ kind: 'lead', id })} onNew={() => push({ kind: 'new' })} />}
          {tab === 'chats' && <ChatsTab onOpen={(id) => push({ kind: 'lead', id, tab: 'chat' })} />}
          {tab === 'call' && <CallTab onOpen={(id) => push({ kind: 'lead', id })} />}
          <TabBar tab={tab} setTab={setTab} dark={tab === 'call'} />
        </div>
        {top?.kind === 'lead' && <LeadScreen key={`${top.id}-${stack.length}`} id={top.id} initialTab={top.tab} me={me} onBack={pop} />}
        {top?.kind === 'new' && <NewLead onBack={pop} onDone={(id) => setStack((x) => [...x.slice(0, -1), { kind: 'lead', id }])} />}
        {phone.call && <CallScreen />}
      </Shell>
    </PhoneCtx.Provider>
  );
}

function Shell({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return <div className={`min-h-[100dvh] select-none overscroll-none text-[15px] antialiased [-webkit-tap-highlight-color:transparent] ${dark ? 'bg-[#0F172A] text-white' : 'bg-[#F4F5F7] text-slate-900'}`} style={{ paddingTop: SAFE_TOP }}>{children}</div>;
}
function Splash() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3">
      <Logo size={64} />
      <div className="mt-1 h-1 w-16 overflow-hidden rounded-full bg-slate-200"><div className="h-full w-1/2 animate-pulse rounded-full" style={{ background: NAVY }} /></div>
    </div>
  );
}
function Logo({ size = 40 }: { size?: number }) {
  return <BrandMark size={size} className="drop-shadow-[0_4px_12px_rgba(37,99,235,0.3)]" />;
}
function Center({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center p-8 text-center">
      <Logo size={64} />
      <div className="mt-5 text-[22px] font-bold">{title}</div>
      <div className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-slate-500">{text}</div>
      {action}
    </div>
  );
}

/* Навигация жолағы (iOS сияқты) */
function NavBar({ title, onBack, right, sub }: { title: string; onBack?: () => void; right?: React.ReactNode; sub?: string }) {
  return (
    <div className="sticky top-0 z-30 flex h-12 items-center gap-1 border-b border-[#E5E7EB] bg-[#F4F5F7]/90 px-1.5 backdrop-blur-xl">
      <div className="flex min-w-[84px]">{onBack && <button onClick={onBack} className="flex h-10 items-center pr-2 text-[16px] font-medium active:opacity-50" style={{ color: BLUE }}><Svg d={ICO.back} className="h-7 w-7" />Назад</button>}</div>
      <div className="min-w-0 flex-1 text-center">
        <div className="truncate text-[16px] font-semibold">{title}</div>
        {sub && <div className="-mt-0.5 truncate text-[11px] text-slate-400">{sub}</div>}
      </div>
      <div className="flex min-w-[84px] justify-end pr-2">{right}</div>
    </div>
  );
}
function LargeTitle({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between px-4 pb-1 pt-3">
      <h1 className="text-[32px] font-bold leading-none tracking-tight">{title}</h1>
      {right}
    </div>
  );
}

function TabBar({ tab, setTab, dark }: { tab: string; setTab: (t: 'leads' | 'chats' | 'call') => void; dark?: boolean }) {
  const p = usePhone();
  const items: ['leads' | 'chats' | 'call', string, string, boolean?][] = [['leads', 'Сделки', ICO.deals], ['chats', 'Чаты', ICO.chat], ['call', 'uCall', ICO.phone, true]];
  return (
    <div className={`fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t backdrop-blur-xl ${dark ? 'border-white/10 bg-[#0F172A]/95' : 'border-slate-200/80 bg-white/90'}`} style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}>
      {items.map(([k, l, d, fill]) => (
        <button key={k} onClick={() => { haptic('select'); setTab(k); }} className={`relative flex flex-col items-center gap-0.5 pb-0.5 pt-2 text-[10.5px] font-medium ${tab === k ? (dark ? 'text-white' : 'text-[#2563eb]') : dark ? 'text-white/45' : 'text-slate-400'}`}>
          <Svg d={d} fill={fill} className="h-[26px] w-[26px]" />
          {l}
          {k === 'call' && <span className={`absolute right-[calc(50%-18px)] top-1.5 h-2 w-2 rounded-full ring-2 ${dark ? 'ring-[#0F172A]' : 'ring-white'} ${p.reg === 'ok' ? 'bg-emerald-500' : p.reg === 'fail' ? 'bg-rose-500' : 'bg-amber-400'}`} />}
        </button>
      ))}
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="flex h-10 items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3 text-slate-500">
      <Svg d={ICO.search} className="h-[18px] w-[18px]" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent text-[16px] text-slate-900 outline-none placeholder:text-slate-500" />
      {value && <button onClick={() => onChange('')} className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-400 text-white"><Svg d={ICO.close} className="h-3 w-3" /></button>}
    </div>
  );
}
function Segmented<T extends string>({ value, onChange, items, dark }: { value: T; onChange: (v: T) => void; items: [T, string][]; dark?: boolean }) {
  return (
    <div className={`grid rounded-[10px] p-0.5 ${dark ? 'bg-white/10' : 'bg-slate-200/80'}`} style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
      {items.map(([k, l]) => (
        <button key={k} onClick={() => { haptic('select'); onChange(k); }} className={`truncate rounded-[8px] px-1 py-1.5 text-[13px] font-semibold transition ${value === k ? (dark ? 'bg-white text-[#0F172A] shadow' : 'bg-white text-slate-900 shadow-sm') : dark ? 'text-white/70' : 'text-slate-500'}`}>{l}</button>
      ))}
    </div>
  );
}
function Skeleton({ n = 6 }: { n?: number }) {
  return <div className="space-y-px overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">{Array.from({ length: n }, (_, i) => <div key={i} className="flex items-center gap-3 p-3.5"><div className="h-11 w-11 animate-pulse rounded-full bg-slate-100" /><div className="flex-1 space-y-2"><div className="h-3.5 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-3 w-1/3 animate-pulse rounded bg-slate-100" /></div></div>)}</div>;
}
function Empty({ icon, text, sub }: { icon: string; text: string; sub?: string }) {
  return (
    <div className="flex flex-col items-center px-8 py-16 text-center text-slate-400">
      <span className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-white shadow-sm"><Svg d={icon} className="h-8 w-8" /></span>
      <div className="font-semibold text-slate-600">{text}</div>
      {sub && <div className="mt-1 text-sm">{sub}</div>}
    </div>
  );
}
function useToast() {
  const [t, setT] = useState('');
  const show = useCallback((s: string) => { setT(s); setTimeout(() => setT(''), 1800); }, []);
  const el = t ? <div key="t" className="anim-fade pointer-events-none fixed inset-x-0 z-[60] flex justify-center" style={{ top: `calc(${SAFE_TOP} + 58px)` }}><div className="rounded-full bg-slate-900/90 px-4 py-2 text-sm font-medium text-white shadow-lg backdrop-blur">{t}</div></div> : null;
  return [el, show] as const;
}
function Chip({ on, label, color, onClick }: { on: boolean; label: string; color?: string; onClick: () => void }) {
  return (
    <button onClick={() => { haptic('select'); onClick(); }} className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition ${on ? 'bg-[#0F172A] text-white' : 'border border-[#E5E7EB] bg-white text-slate-600'}`}>
      {color && <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />}{label}
    </button>
  );
}

/* ══════════ Сделки ══════════ */
function LeadsTab({ me, onOpen, onNew }: { me: any; onOpen: (id: number) => void; onNew: () => void }) {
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
  const boss = me.me?.role === 'admin' || me.me?.role === 'rop';
  const total = (data?.leads ?? []).reduce((a, l) => a + (Number(l.price) || 0), 0);
  return (
    <div className="anim-fade pb-28">
      <LargeTitle title="Сделки" right={<button onClick={() => { haptic('medium'); onNew(); }} className="flex h-9 w-9 items-center justify-center rounded-full text-white shadow-md shadow-blue-600/20 active:scale-90" style={{ background: BLUE }}><Svg d={ICO.plus} className="h-5 w-5" /></button>} />
      <div className="px-4 pt-1 text-[13px] text-slate-500">{me.company?.name}{data ? ` · ${data.leads.length} сделок${total ? ` · ${money(total)}` : ''}` : ''}</div>
      <div className="sticky top-0 z-10 space-y-2 bg-[#F4F5F7]/90 px-4 pb-2 pt-2 backdrop-blur-xl">
        <SearchBox value={q} onChange={setQ} placeholder="Поиск по имени или телефону" />
        {boss && <Segmented value={mine ? 'mine' : 'all'} onChange={(v) => setMine(v === 'mine')} items={[['mine', 'Мои сделки'], ['all', 'Все сделки']]} />}
        {chips.length > 0 && (
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]">
            <Chip on={stageF === null} onClick={() => setStageF(null)} label="Все этапы" />
            {chips.map((c: any) => <Chip key={c.id} on={stageF === c.id} color={c.color} onClick={() => setStageF(stageF === c.id ? null : c.id)} label={c.name} />)}
          </div>
        )}
      </div>
      <div className="px-4 pt-1">
        {!data ? <Skeleton /> : data.leads.length === 0 ? <Empty icon={ICO.deals} text="Сделок нет" sub="Нажмите «+», чтобы создать" /> : (
          <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            {data.leads.map((l, i) => {
              const s: any = st.get(l.stage_id);
              return (
                <button key={l.id} onClick={() => onOpen(l.id)} className="flex w-full items-center gap-3 pl-3.5 text-left active:bg-slate-100">
                  <Avatar name={l.name} size={46} />
                  <div className={`flex min-w-0 flex-1 items-center gap-2 py-3 pr-3 ${i ? 'border-t border-slate-100' : ''}`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="truncate text-[16px] font-semibold">{l.name || `Сделка #${l.id}`}</div>
                        <div className="shrink-0 text-[12px] text-slate-400">{when(l.updated_at)}</div>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[12.5px]">
                        {s && <span className="flex min-w-0 items-center gap-1.5 truncate text-slate-500"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />{s.name}</span>}
                        {money(l.price) && <span className="ml-auto shrink-0 font-semibold text-emerald-600">{money(l.price)}</span>}
                      </div>
                    </div>
                    <Svg d={ICO.chev} className="h-4 w-4 shrink-0 text-slate-300" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ══════════ Чаты ══════════ */
function ChatsTab({ onOpen }: { onOpen: (leadId: number) => void }) {
  const [d, setD] = useState<any>(null);
  const [q, setQ] = useState('');
  const load = useCallback(async () => setD(await api('chats')), []);
  useEffect(() => { load(); const t = setInterval(load, 12000); return () => clearInterval(t); }, [load]);
  const list = (d?.chats ?? []).filter((c: any) => !q || `${c.name} ${c.lead_name} ${c.last?.text ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="anim-fade pb-28">
      <LargeTitle title="Чаты" />
      <div className="sticky top-0 z-10 bg-[#F4F5F7]/90 px-4 pb-2 pt-2 backdrop-blur-xl"><SearchBox value={q} onChange={setQ} placeholder="Поиск по чатам" /></div>
      <div className="px-4 pt-1">
        {!d ? <Skeleton /> : list.length === 0 ? <Empty icon={ICO.chat} text="Чатов нет" sub="Здесь появятся переписки с клиентами" /> : (
          <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            {list.map((c: any, i: number) => {
              const m = MSG[c.messenger];
              return (
                <button key={c.id} onClick={() => onOpen(c.lead_id)} className="flex w-full items-center gap-3 pl-3.5 text-left active:bg-slate-100">
                  <div className="relative shrink-0">
                    <Avatar name={c.name} src={c.avatar} size={50} />
                    {m && <span className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full ring-2 ring-white" style={{ background: m[1] }} />}
                  </div>
                  <div className={`min-w-0 flex-1 py-3 pr-3.5 ${i ? 'border-t border-slate-100' : ''}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="truncate text-[16px] font-semibold">{c.name || 'Клиент'}</div>
                      <div className="shrink-0 text-[12px] text-slate-400">{when(c.at)}</div>
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-[14px] leading-snug text-slate-500">{c.last ? <>{c.last.dir === 'out' && <span className="text-slate-400">Вы: </span>}{c.last.text}</> : c.lead_name}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ══════════ uCall ══════════ */
const KEYS: [string, string][] = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', '']];
type Dial = (p: string, leadId?: number | null, name?: string | null) => void;
function CallTab({ onOpen }: { onOpen: (id: number) => void }) {
  const [view, setView] = useState<'pad' | 'recent' | 'contacts'>('pad');
  const ph = usePhone();
  const dial: Dial = (phone, leadId, name) => {
    if (digits(phone).length < 5) return;
    haptic('medium');
    ph.dial(digits(phone).length >= 10 ? normalizePhone(phone) : digits(phone), { leadId: leadId ?? null, name: name ?? null });
  };
  return (
    <div className="anim-fade flex flex-col bg-[#0F172A] pb-[76px] text-white" style={{ minHeight: `calc(100dvh - ${SAFE_TOP})` }}>
      <div className="flex items-center gap-2.5 px-4 pb-3 pt-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10"><Svg d={ICO.phone} fill className="h-5 w-5" /></span>
        <div className="min-w-0">
          <div className="text-[20px] font-bold leading-tight">uCall</div>
          <div className="flex items-center gap-1.5 truncate text-[11.5px] text-white/60">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${ph.reg === 'ok' ? 'bg-emerald-400' : ph.reg === 'fail' ? 'bg-rose-400' : 'animate-pulse bg-amber-300'}`} />
            {ph.reg === 'ok' ? 'Линия компании · запись в сделку' : ph.reg === 'fail' ? ph.err || 'Линия недоступна' : 'Подключаем линию…'}
          </div>
        </div>
      </div>
      <div className="px-4"><Segmented dark value={view} onChange={setView} items={[['pad', 'Клавиши'], ['recent', 'Недавние'], ['contacts', 'Контакты']]} /></div>
      <div className="mt-2.5 flex items-center justify-between px-5 text-[12.5px] text-white/60">
        <span>Звук разговора</span>
        <div className="flex rounded-full bg-white/[0.08] p-0.5">
          {([[false, 'У уха'], [true, 'Динамик']] as const).map(([v, l]) => (
            <button key={l} onClick={() => { haptic('select'); ph.setSpeaker(v); }} className={`rounded-full px-3 py-1 font-semibold transition ${ph.speaker === v ? 'bg-white text-[#0F172A]' : 'text-white/60'}`}>{l}</button>
          ))}
        </div>
      </div>
      {view === 'pad' && <Dialer onDial={dial} onOpen={onOpen} ready={ph.reg === 'ok'} />}
      {view === 'recent' && <Recent onDial={dial} onOpen={onOpen} busy={!!ph.call} />}
      {view === 'contacts' && <Contacts onDial={dial} />}
    </div>
  );
}

function Dialer({ onDial, onOpen, ready }: { onDial: Dial; onOpen: (id: number) => void; ready: boolean }) {
  const [num, setNum] = useState('');
  const [who, setWho] = useState<any>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  useEffect(() => {
    setWho(null);
    if (digits(num).length < 10) return;
    const t = setTimeout(() => api('lookup', { phone: normalizePhone(num) }).then((j) => setWho(j.contact ? j : null)), 300);
    return () => clearTimeout(t);
  }, [num]);
  const down = (k: string) => {
    fired.current = false;
    hold.current = setTimeout(() => {
      fired.current = true;
      haptic('medium');
      if (k === '0') setNum((n) => (n + '+').slice(0, 18));
      if (k === 'del') setNum('');
    }, 500);
  };
  const up = (k: string) => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
    if (fired.current) return;
    haptic();
    setNum((n) => (k === 'del' ? n.slice(0, -1) : (n + k).slice(0, 18)));
  };
  const cancel = () => { if (hold.current) clearTimeout(hold.current); hold.current = null; fired.current = true; };
  const paste = async () => { try { const t = await navigator.clipboard.readText(); if (digits(t).length >= 5) { setNum(t.replace(/[^\d+]/g, '').slice(0, 18)); haptic('success'); } } catch { /* рұқсат жоқ */ } };
  const Key = ({ k, children, cls }: { k: string; children: React.ReactNode; cls: string }) => (
    <button onPointerDown={() => down(k)} onPointerUp={() => up(k)} onPointerLeave={cancel} onPointerCancel={cancel} onContextMenu={(e) => e.preventDefault()} className={cls}>{children}</button>
  );
  return (
    <div className="flex flex-1 flex-col px-6">
      <div className="flex min-h-[120px] flex-1 flex-col items-center justify-center py-2">
        <button onClick={paste} className="min-h-[52px] max-w-full truncate text-center text-[38px] font-light tabular-nums tracking-wide">
          {num ? fmtPhone(num) || num : <span className="text-[16px] font-normal text-white/35">Введите номер · нажмите, чтобы вставить</span>}
        </button>
        <div className="flex h-8 items-center">
          {who?.contact ? (
            <button onClick={() => who.lead && onOpen(who.lead.id)} className="flex max-w-[300px] items-center gap-1.5 truncate rounded-full bg-white/10 px-3 py-1 text-[13px] font-medium text-[#93C5FD] active:bg-white/20">
              <Svg d={ICO.user} className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{who.contact.name}{who.lead ? ` · ${who.lead.name}` : ''}</span>
            </button>
          ) : digits(num).length >= 10 ? <span className="text-[12px] text-white/40">Нет в CRM · звонок на {fmtPhone(num)}</span> : null}
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-[320px] grid-cols-3 justify-items-center gap-y-[14px] pb-3">
        {KEYS.map(([k, sub]) => (
          <Key key={k} k={k} cls="flex h-[76px] w-[76px] flex-col items-center justify-center rounded-full bg-white/[0.08] ring-1 ring-white/[0.06] transition-colors active:bg-white/25">
            <span className="text-[34px] font-light leading-none">{k}</span>
            {sub && <span className="mt-0.5 text-[10px] font-semibold tracking-[0.18em] text-white/50">{sub}</span>}
          </Key>
        ))}
        <span />
        <button onClick={() => onDial(num, who?.lead?.id, who?.contact?.name)} disabled={digits(num).length < 5 || !ready}
          className="flex h-[76px] w-[76px] items-center justify-center rounded-full shadow-lg shadow-none transition active:scale-90 disabled:opacity-35" style={{ background: GREEN }}>
          <Svg d={ICO.phone} fill className="h-9 w-9" />
        </button>
        <Key k="del" cls={`flex h-[76px] w-[76px] items-center justify-center text-white/70 transition active:opacity-40 ${num ? '' : 'invisible'}`}>
          <Svg d={ICO.del} className="h-8 w-8" />
        </Key>
      </div>
    </div>
  );
}

function Recent({ onDial, onOpen, busy }: { onDial: Dial; onOpen: (id: number) => void; busy: boolean }) {
  const [hist, setHist] = useState<any[] | null>(null);
  const [f, setF] = useState<'all' | 'missed'>('all');
  useEffect(() => { if (!busy) api('calls').then((j) => setHist(j.calls ?? [])); }, [busy]);
  const list = (hist ?? []).filter((c) => f === 'all' || c.status !== 'answered');
  return (
    <div className="px-4 pt-3">
      <div className="mb-3 flex gap-2">
        {(['all', 'missed'] as const).map((k) => <button key={k} onClick={() => { haptic('select'); setF(k); }} className={`rounded-full px-3.5 py-1 text-[13px] font-semibold ${f === k ? 'bg-white text-[#0F172A]' : 'bg-white/10 text-white/70'}`}>{k === 'all' ? 'Все' : 'Пропущенные'}</button>)}
      </div>
      {hist === null ? <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-white/5" />)}</div> : list.length === 0 ? (
        <div className="py-16 text-center text-white/50"><Svg d={ICO.clock} className="mx-auto mb-2 h-10 w-10" />Звонков нет</div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.04]">
          {list.map((c, i) => {
            const missed = c.status !== 'answered';
            return (
              <div key={c.id} className={`flex items-center gap-3 px-3.5 py-2.5 ${i ? 'border-t border-white/5' : ''}`}>
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[15px] ${missed ? 'bg-rose-500/20 text-rose-300' : c.direction === 'in' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sky-500/20 text-sky-300'}`}>{c.direction === 'in' ? '↙' : '↗'}</span>
                <button onClick={() => c.lead_id && onOpen(c.lead_id)} className="min-w-0 flex-1 text-left">
                  <div className={`truncate text-[15.5px] font-semibold ${missed ? 'text-rose-300' : ''}`}>{c.name || fmtPhone(c.phone)}</div>
                  <div className="truncate text-[12px] text-white/45">{c.name ? `${fmtPhone(c.phone)} · ` : ''}{when(c.created_at)}{c.duration_sec ? ` · ${dur(c.duration_sec)}` : missed ? ' · без ответа' : ''}</div>
                </button>
                <button onClick={() => onDial(c.phone, c.lead_id, c.name)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:scale-90" style={{ background: GREEN }}><Svg d={ICO.phone} fill className="h-5 w-5" /></button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Contacts({ onDial }: { onDial: Dial }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { const t = setTimeout(() => api('contacts', { q }).then((j) => setList(j.contacts ?? [])), q ? 300 : 0); return () => clearTimeout(t); }, [q]);
  return (
    <div className="px-4 pt-3">
      <div className="flex h-10 items-center gap-2 rounded-xl bg-white/10 px-3 text-white/60">
        <Svg d={ICO.search} className="h-[18px] w-[18px]" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Имя или номер" className="min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/40" />
      </div>
      <div className="mt-3">
        {list === null ? <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-white/5" />)}</div> : list.length === 0 ? <div className="py-16 text-center text-white/50">Не найдено</div> : (
          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.04]">
            {list.map((c, i) => (
              <div key={c.id} className={`flex items-center gap-3 px-3.5 py-2.5 ${i ? 'border-t border-white/5' : ''}`}>
                <Avatar name={c.name} size={38} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15.5px] font-semibold">{c.name || 'Без имени'}</div>
                  <div className="truncate text-[12px] text-white/45">{(c.phones ?? []).map(fmtPhone).join(', ')}</div>
                </div>
                <button onClick={() => onDial(c.phones[0], null, c.name)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:scale-90" style={{ background: GREEN }}><Svg d={ICO.phone} fill className="h-5 w-5" /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* Қоңырау экраны */
function Round({ on, label, d, onClick, disabled }: { on?: boolean; label: string; d: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={() => { haptic(); onClick(); }} disabled={disabled} className="flex flex-col items-center gap-1.5 disabled:opacity-30">
      <span className={`flex h-[72px] w-[72px] items-center justify-center rounded-full transition active:scale-90 ${on ? 'bg-white text-[#0F172A]' : 'bg-white/15 text-white'}`}><Svg d={d} className="h-7 w-7" /></span>
      <span className="text-[12px] text-white/80">{label}</span>
    </button>
  );
}
function CallScreen() {
  const p = usePhone();
  const c = p.call!;
  const [now, setNow] = useState(0);
  const [pad, setPad] = useState(false);
  const [digitsSent, setDigitsSent] = useState('');
  useEffect(() => { if (c.state !== 'talk') return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [c.state]);
  useEffect(() => {
    if (c.name || c.phone.length < 10) return;
    api('lookup', { phone: c.phone }).then((j) => j.contact && p.setWho(j.contact.name, j.lead?.id ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.phone]);
  const sec = c.state === 'talk' && c.startedAt ? Math.max(0, Math.floor(((now || Date.now()) - c.startedAt) / 1000)) : 0;
  const status = c.state === 'talk' ? dur(sec) : c.state === 'ringing' ? 'Входящий звонок' : c.state === 'calling' ? 'Вызов…' : c.reason || 'Звонок завершён';
  const Hang = () => <button onClick={() => { haptic('medium'); p.hangup(); }} className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-[#DC2626] shadow-xl shadow-rose-950/40 active:scale-90"><Svg d={ICO.phone} fill className="h-9 w-9 rotate-[135deg]" /></button>;
  return (
    <div className="anim-up fixed inset-0 z-50 flex flex-col items-center bg-[#0F172A] px-6 text-white" style={{ paddingTop: `calc(${SAFE_TOP} + 32px)`, paddingBottom: 'calc(env(safe-area-inset-bottom) + 32px)' }}>
      <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.2em] text-white/55"><Svg d={ICO.phone} fill className="h-3.5 w-3.5" />uCall · {c.dir === 'in' ? 'входящий' : 'исходящий'}</div>
      {pad && c.state === 'talk' ? (
        <div className="mt-6 text-center">
          <div className="text-[18px] font-semibold">{c.name || fmtPhone(c.phone)}</div>
          <div className="text-[14px] tabular-nums text-white/70">{status}</div>
          <div className="mt-3 h-10 text-[32px] font-light tracking-widest">{digitsSent}</div>
        </div>
      ) : (
        <>
          <div className="mt-7 rounded-full p-1.5 ring-1 ring-white/20"><Avatar name={c.name || c.phone} size={112} /></div>
          <div className="mt-5 max-w-full truncate text-center text-[28px] font-semibold">{c.name || fmtPhone(c.phone)}</div>
          {c.name && <div className="mt-0.5 text-[15px] tabular-nums text-white/60">{fmtPhone(c.phone)}</div>}
          <div className={`mt-3 text-[17px] ${c.state === 'talk' ? 'tabular-nums text-white/90' : c.state === 'ended' && c.reason ? 'rounded-full bg-rose-500/90 px-4 py-1 text-center text-[14px] font-semibold' : 'text-white/70'}`}>{status}</div>
          {c.state === 'talk' && <div className="mt-2 flex items-center gap-1.5 text-[11.5px] text-white/50"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />Идёт запись — сохранится в сделке</div>}
        </>
      )}
      <div className="flex-1" />
      {pad && c.state === 'talk' ? (
        <div className="mb-7 grid w-full max-w-[300px] grid-cols-3 justify-items-center gap-y-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((k) => (
            <button key={k} onClick={() => { haptic(); p.dtmf(k); setDigitsSent((s) => (s + k).slice(-14)); }} className="flex h-[70px] w-[70px] items-center justify-center rounded-full bg-white/15 text-[32px] font-light active:bg-white/35">{k}</button>
          ))}
        </div>
      ) : c.state === 'calling' || c.state === 'talk' ? (
        <div className="mb-9 w-full max-w-[300px]">
          <div className="grid grid-cols-3 justify-items-center">
            <Round on={c.muted} label={c.muted ? 'Микр. выкл.' : 'Микрофон'} onClick={p.mute} d={ICO.mic} />
            <Round on={pad} label="Клавиши" onClick={() => setPad(true)} disabled={c.state !== 'talk'} d={ICO.grid} />
            <Round on={p.speaker} label={p.speaker ? 'Динамик' : 'У уха'} onClick={() => p.setSpeaker(!p.speaker)} d={ICO.speaker} />
          </div>
          {p.routeOk === false && <div className="mt-3 text-center text-[11px] text-white/45">Этот телефон сам выбирает, куда выводить звук</div>}
        </div>
      ) : null}
      {c.state === 'ringing' ? (
        <div className="flex w-full max-w-[280px] justify-between">
          <div className="flex flex-col items-center gap-2"><Hang /><span className="text-[12px] text-white/80">Отклонить</span></div>
          <div className="flex flex-col items-center gap-2"><button onClick={() => { haptic('medium'); p.answer(); }} className="flex h-[76px] w-[76px] animate-bounce items-center justify-center rounded-full active:scale-90" style={{ background: GREEN }}><Svg d={ICO.phone} fill className="h-9 w-9" /></button><span className="text-[12px] text-white/80">Ответить</span></div>
        </div>
      ) : c.state === 'ended' ? <div className="h-[76px]" /> : (
        <div className="grid w-full max-w-[300px] grid-cols-3 items-center justify-items-center">
          <span />
          <Hang />
          {pad ? <button onClick={() => setPad(false)} className="text-[15px] text-white/80">Скрыть</button> : <span />}
        </div>
      )}
    </div>
  );
}

/* ══════════ Сделка ══════════ */
function LeadScreen({ id, initialTab, me, onBack }: { id: number; initialTab?: 'form' | 'chat' | 'events'; me: any; onBack: () => void }) {
  const [d, setD] = useState<any>(null);
  const [tab, setTab] = useState<'form' | 'chat' | 'events'>(initialTab ?? 'form');
  const [toast, show] = useToast();
  const phone = usePhone();
  const inCall = !!phone.call;
  const load = useCallback(async () => setD(await api('lead', { id })), [id]);
  useEffect(() => { if (!inCall) load(); }, [inCall, load]);
  if (!d) return <div className="anim-in min-h-[100dvh]"><NavBar title="Сделка" onBack={onBack} /><div className="p-4"><Skeleton n={4} /></div></div>;
  if (!d.ok) return <div className="anim-in"><NavBar title="Сделка" onBack={onBack} /><Center title="Нет доступа" text={d.error || ''} /></div>;
  const users = new Map((d.users ?? []).map((u: any) => [u.id, u.full_name]));
  const stage = d.stages.find((s: any) => s.id === d.lead.stage_id);
  const idx = d.stages.findIndex((x: any) => x.id === d.lead.stage_id);
  const main = d.contacts[0];
  const mainPhone = main?.phones?.[0];
  const call = (p: string, name?: string) => { haptic('medium'); phone.dial(p, { leadId: id, name: name || main?.name || d.lead.name }); };
  const wa = (p: string) => { const u = `https://wa.me/${digits(p)}`; if (W()?.openLink) W().openLink(u); else window.open(u); };
  const setStage = async (sid: number) => {
    if (sid === d.lead.stage_id) return;
    haptic('select');
    setD({ ...d, lead: { ...d.lead, stage_id: sid } });
    const j = await api('stage', { id, stage_id: sid });
    if (!j.ok) { haptic('error'); show(j.error || 'Ошибка'); load(); } else { haptic('success'); show('Этап изменён'); }
  };
  const evCount = d.notes.length + d.calls.length;
  return (
    <div className="anim-in min-h-[100dvh]">
      {toast}
      <NavBar title={d.lead.name || `Сделка #${id}`} sub={d.pipeline} onBack={onBack} />
      {/* Басы */}
      <div className="flex flex-col items-center px-4 pt-5">
        <Avatar name={main?.name || d.lead.name} size={76} />
        <div className="mt-3 max-w-full truncate text-center text-[22px] font-bold">{d.lead.name || `Сделка #${id}`}</div>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-1.5 text-[13.5px] text-slate-500">
          {main?.name && <span>{main.name} ·</span>}
          {money(d.lead.price) && <span className="font-semibold text-emerald-600">{money(d.lead.price)} ·</span>}
          <span>{String(users.get(d.lead.responsible_id) ?? '—')}</span>
        </div>
        <div className="mt-4 grid w-full max-w-sm grid-cols-4 gap-2">
          <Action label="uCall" disabled={!mainPhone} onClick={() => mainPhone && call(mainPhone)} color={GREEN} d={ICO.phone} fill />
          <Action label="Чат" onClick={() => setTab('chat')} color={BLUE} d={ICO.chat} />
          <Action label="WhatsApp" disabled={!mainPhone} onClick={() => mainPhone && wa(mainPhone)} color="#25D366" d={ICO.wa} />
          <Action label="Событие" onClick={() => setTab('events')} color="#f59e0b" d={ICO.note} />
        </div>
      </div>
      {/* Этап: прогресс + чиптер */}
      <div className="mt-5 px-4">
        <div className="mb-1.5 flex items-center justify-between px-1 text-[12px] font-medium uppercase tracking-wide text-slate-400"><span>Этап сделки</span>{stage && <span className="font-semibold normal-case tracking-normal text-[#0F172A]">{stage.name}</span>}</div>
        <div className="flex gap-1">
          {d.stages.map((s: any, i: number) => <button key={s.id} onClick={() => setStage(s.id)} className="h-2.5 flex-1 rounded-full transition" style={{ background: i <= idx ? stage?.color || s.color : '#e2e8f0' }} />)}
        </div>
        <div className="-mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {d.stages.map((s: any) => <Chip key={s.id} on={s.id === d.lead.stage_id} color={s.color} onClick={() => setStage(s.id)} label={s.name} />)}
        </div>
      </div>
      <div className="sticky top-12 z-20 mt-3 bg-[#F4F5F7]/90 px-4 py-2 backdrop-blur-xl">
        <Segmented value={tab} onChange={setTab} items={[['form', 'Карточка'], ['chat', 'Чат'], ['events', evCount ? `События ${evCount}` : 'События']]} />
      </div>
      <div className="px-4 pt-2">
        {tab === 'form' && <LeadForm d={d} me={me} onSaved={() => { show('Сохранено'); load(); }} onCall={call} onWa={wa} />}
        {tab === 'chat' && <ChatBox leadId={id} />}
        {tab === 'events' && <Events d={d} leadId={id} users={users} onAdded={() => { show('Добавлено'); load(); }} />}
      </div>
    </div>
  );
}
function Action({ label, onClick, color, d, fill, disabled }: { label: string; onClick: () => void; color: string; d: string; fill?: boolean; disabled?: boolean }) {
  return (
    <button onClick={() => { haptic(); onClick(); }} disabled={disabled} className="flex flex-col items-center gap-1 rounded-2xl border border-[#E5E7EB] bg-white py-2.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] active:bg-slate-100 disabled:opacity-35">
      <span className="flex h-9 w-9 items-center justify-center rounded-full text-white" style={{ background: color }}><Svg d={d} fill={fill} className="h-[18px] w-[18px]" /></span>
      <span className="text-[11.5px] font-semibold" style={{ color }}>{label}</span>
    </button>
  );
}

/* Формалар */
function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="mb-5">
      {title && <div className="mb-1.5 px-4 text-[12.5px] font-medium uppercase tracking-wide text-slate-400">{title}</div>}
      <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">{children}</div>
    </div>
  );
}
function Row({ label, children, first, required }: { label: string; children: React.ReactNode; first?: boolean; required?: boolean }) {
  return (
    <label className={`flex min-h-[50px] items-center gap-3 px-4 ${first ? '' : 'border-t border-slate-100'}`}>
      <span className="w-[38%] shrink-0 py-3 text-[14.5px] leading-tight text-slate-500">{label}{required && <span className="text-rose-500"> *</span>}</span>
      <div className="min-w-0 flex-1 py-2 text-right">{children}</div>
    </label>
  );
}
const inputCls = 'w-full bg-transparent text-right text-[16px] text-slate-900 outline-none placeholder:text-slate-300';

function FieldInput({ f, value, onChange }: { f: any; value: any; onChange: (v: any) => void }) {
  const opts: string[] = (Array.isArray(f.options) ? f.options : []).map((o: any) => (typeof o === 'string' ? o : o?.value ?? o?.name ?? o?.label ?? '')).filter(Boolean);
  switch (f.type) {
    case 'checkbox':
      return <button type="button" onClick={() => { haptic('select'); onChange(!value); }} className={`relative ml-auto block h-[31px] w-[51px] rounded-full transition ${value ? 'bg-[#16A34A]' : 'bg-slate-200'}`}><span className={`absolute top-0.5 h-[27px] w-[27px] rounded-full bg-white shadow transition-all ${value ? 'left-[22px]' : 'left-0.5'}`} /></button>;
    case 'select':
    case 'radiobutton':
      return (
        <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={`${inputCls} appearance-none [direction:rtl]`}>
          <option value="">Не выбрано</option>
          {opts.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    case 'multiselect': {
      const cur: string[] = Array.isArray(value) ? value : value ? [value] : [];
      return (
        <div className="flex flex-wrap justify-end gap-1.5">
          {opts.map((o) => {
            const on = cur.includes(o);
            return <button type="button" key={o} onClick={() => { haptic('select'); onChange(on ? cur.filter((x) => x !== o) : [...cur, o]); }} className={`rounded-full px-2.5 py-1 text-[13px] font-medium ${on ? 'bg-[#2563eb] text-white' : 'bg-slate-100 text-slate-600'}`}>{o}</button>;
          })}
        </div>
      );
    }
    case 'number':
    case 'price':
      return <input inputMode="decimal" value={value ?? ''} onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, '').replace(',', '.'))} placeholder="0" className={inputCls} />;
    case 'date':
    case 'birthday':
      return <input type="date" value={value ? String(value).slice(0, 10) : ''} onChange={(e) => onChange(e.target.value || null)} className={`${inputCls} [direction:rtl]`} />;
    case 'date_time':
      return <input type="datetime-local" value={value ? String(value).slice(0, 16) : ''} onChange={(e) => onChange(e.target.value || null)} className={`${inputCls} [direction:rtl]`} />;
    case 'textarea':
    case 'address':
      return <textarea rows={2} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="—" className={`${inputCls} resize-none`} />;
    case 'url':
      return <input type="url" inputMode="url" value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="https://" className={inputCls} />;
    default:
      return <input value={typeof value === 'object' && value ? JSON.stringify(value) : value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="—" className={inputCls} />;
  }
}

function LeadForm({ d, me, onSaved, onCall, onWa }: { d: any; me: any; onSaved: () => void; onCall: (p: string, n?: string) => void; onWa: (p: string) => void }) {
  const lf = (d.fields ?? []).filter((f: any) => f.entity === 'lead');
  const cf = (d.fields ?? []).filter((f: any) => f.entity === 'contact');
  const boss = me.me?.role === 'admin' || me.me?.role === 'rop';
  const init = useMemo(() => ({
    name: d.lead.name ?? '', price: d.lead.price ? String(d.lead.price) : '', responsible_id: d.lead.responsible_id ?? '', custom: { ...(d.lead.custom ?? {}) } as Record<string, any>,
    contacts: d.contacts.map((c: any) => ({ id: c.id, name: c.name ?? '', phones: [...(c.phones ?? [])] as string[], emails: [...(c.emails ?? [])] as string[], custom: { ...(c.custom ?? {}) } as Record<string, any> })),
  }), [d]);
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const [prev, setPrev] = useState(init);
  if (prev !== init) { setPrev(init); setF(init); }
  const dirty = JSON.stringify(f) !== JSON.stringify(init);
  const key = (x: any) => x.code ?? String(x.id);
  const setC = (i: number, patch: any) => setF((s) => ({ ...s, contacts: s.contacts.map((c: any, j: number) => (j === i ? { ...c, ...patch } : c)) }));
  async function save() {
    const miss = lf.find((x: any) => x.is_required && (f.custom[key(x)] === undefined || f.custom[key(x)] === '' || f.custom[key(x)] === null));
    if (miss) { haptic('error'); W()?.showAlert?.(`Заполните поле «${miss.name}»`); return; }
    setBusy(true);
    const r1 = await api('save_lead', { id: d.lead.id, name: f.name, price: f.price, responsible_id: f.responsible_id, custom: f.custom });
    const rs = await Promise.all(f.contacts.map((c: any, i: number) => (JSON.stringify(c) !== JSON.stringify(init.contacts[i]) ? api('save_contact', { lead_id: d.lead.id, ...c }) : Promise.resolve({ ok: true }))));
    setBusy(false);
    const bad = [r1, ...rs].find((r: any) => !r.ok);
    if (bad) { haptic('error'); W()?.showAlert?.(bad.error || 'Не сохранено'); return; }
    haptic('success');
    onSaved();
  }
  return (
    <div className="pb-28 pt-2">
      <Group title="Сделка">
        <Row first label="Название"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Название" className={inputCls} /></Row>
        <Row label="Бюджет, ₸"><input inputMode="numeric" value={f.price ? Number(f.price).toLocaleString('ru-RU') : ''} onChange={(e) => setF({ ...f, price: e.target.value.replace(/\D/g, '') })} placeholder="0" className={`${inputCls} font-semibold text-emerald-600`} /></Row>
        <Row label="Ответственный">
          {boss ? (
            <select value={f.responsible_id} onChange={(e) => setF({ ...f, responsible_id: e.target.value })} className={`${inputCls} appearance-none [direction:rtl]`}>
              {(d.team ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          ) : <span className="text-[16px]">{(d.team ?? []).find((u: any) => u.id === f.responsible_id)?.full_name ?? '—'}</span>}
        </Row>
        {lf.map((x: any) => <Row key={x.id} label={x.name} required={x.is_required}><FieldInput f={x} value={f.custom[key(x)]} onChange={(v) => setF({ ...f, custom: { ...f.custom, [key(x)]: v } })} /></Row>)}
      </Group>
      {f.contacts.length === 0 && <div className="mb-5 rounded-2xl bg-white p-4 text-center text-[14px] text-slate-400">К сделке не привязан контакт</div>}
      {f.contacts.map((c: any, i: number) => (
        <Group key={c.id} title={i === 0 ? 'Контакт' : `Контакт ${i + 1}`}>
          <Row first label="Имя"><input value={c.name} onChange={(e) => setC(i, { name: e.target.value })} placeholder="Имя" className={inputCls} /></Row>
          {[...c.phones, ''].map((p: string, k: number) => (
            <div key={`p${k}`} className="flex min-h-[50px] items-center gap-2 border-t border-slate-100 px-4">
              <span className="w-[30%] shrink-0 text-[14.5px] text-slate-500">{k === 0 ? 'Телефон' : ''}</span>
              <input type="tel" inputMode="tel" value={p ? fmtPhone(p) || p : ''} onChange={(e) => { const ph = [...c.phones]; const v = e.target.value.replace(/[^\d+]/g, ''); if (k < ph.length) { if (v) ph[k] = v; else ph.splice(k, 1); } else if (v) ph.push(v); setC(i, { phones: ph }); }} placeholder={k === c.phones.length ? '+ добавить номер' : ''} className={`${inputCls} min-w-0 flex-1 tabular-nums`} />
              {p && digits(p).length >= 10 && (
                <>
                  <button type="button" onClick={() => onWa(p)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#25D366]/15 text-[#128C4B]"><Svg d={ICO.wa} className="h-4 w-4" /></button>
                  <button type="button" onClick={() => onCall(p, c.name)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white" style={{ background: GREEN }}><Svg d={ICO.phone} fill className="h-4 w-4" /></button>
                </>
              )}
            </div>
          ))}
          <Row label="Email"><input type="email" inputMode="email" value={c.emails[0] ?? ''} onChange={(e) => setC(i, { emails: e.target.value ? [e.target.value, ...c.emails.slice(1)] : c.emails.slice(1) })} placeholder="—" className={inputCls} /></Row>
          {cf.map((x: any) => <Row key={x.id} label={x.name}><FieldInput f={x} value={c.custom[key(x)]} onChange={(v) => setC(i, { custom: { ...c.custom, [key(x)]: v } })} /></Row>)}
        </Group>
      ))}
      <div className="px-4 text-center text-[12px] text-slate-400">Создана {fullWhen(d.lead.created_at)} · #{d.lead.id}</div>
      {dirty && (
        <div className="anim-up fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-slate-200 bg-white/95 px-4 pt-2.5 backdrop-blur-xl" style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}>
          <button onClick={() => setF(init)} className="h-12 rounded-xl bg-slate-100 px-5 font-semibold text-slate-600 active:bg-slate-200">Отмена</button>
          <button onClick={save} disabled={busy} className="h-12 flex-1 rounded-xl font-semibold text-white shadow-lg shadow-blue-600/20 active:opacity-80 disabled:opacity-50" style={{ background: BLUE }}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        </div>
      )}
    </div>
  );
}

/* События: примечания + қоңыраулар (жазбамен) */
function Events({ d, leadId, users, onAdded }: { d: any; leadId: number; users: Map<unknown, unknown>; onAdded: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const items = [
    ...d.notes.map((n: any) => ({ k: `n${n.id}`, at: n.created_at, type: 'note', n })),
    ...d.calls.map((c: any) => ({ k: `c${c.id}`, at: c.created_at, type: 'call', c })),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  async function add() {
    if (!note.trim()) return;
    setBusy(true);
    const j = await api('note', { id: leadId, text: note });
    setBusy(false);
    if (j.ok) { haptic('success'); setNote(''); onAdded(); } else haptic('error');
  }
  return (
    <div className="pb-10 pt-2">
      <div className="mb-4 flex items-end gap-2 rounded-2xl border border-[#E5E7EB] bg-white p-2">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={Math.min(5, Math.max(1, note.split('\n').length))} placeholder="Добавить примечание…" className="min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-[16px] outline-none placeholder:text-slate-400" />
        <button disabled={busy || !note.trim()} onClick={add} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-30" style={{ background: BLUE }}><Svg d={ICO.check} className="h-5 w-5" /></button>
      </div>
      {items.length === 0 ? <Empty icon={ICO.note} text="Событий пока нет" /> : (
        <div className="relative space-y-3 pl-7 before:absolute before:bottom-3 before:left-[10px] before:top-3 before:w-0.5 before:bg-slate-200">
          {items.map((it: any) => it.type === 'call' ? (
            <div key={it.k} className="relative">
              <span className={`absolute -left-7 top-3 flex h-[22px] w-[22px] items-center justify-center rounded-full text-white ring-4 ring-[#F4F5F7] ${it.c.status === 'answered' ? 'bg-[#16A34A]' : 'bg-rose-500'}`}><Svg d={ICO.phone} fill className="h-3 w-3" /></span>
              <div className="rounded-2xl border border-[#E5E7EB] bg-white p-3">
                <div className="flex items-center justify-between gap-2 text-[14.5px]">
                  <span className="font-semibold">{it.c.direction === 'in' ? 'Входящий' : 'Исходящий'} звонок{it.c.status !== 'answered' ? <span className="font-normal text-rose-500"> · без ответа</span> : ''}</span>
                  <span className="shrink-0 text-[12px] text-slate-400">{fullWhen(it.at)}</span>
                </div>
                <div className="mt-0.5 text-[12.5px] text-slate-500">{fmtPhone(it.c.phone)}{it.c.duration_sec ? ` · ${dur(it.c.duration_sec)}` : ''}{it.c.user_id ? ` · ${String(users.get(it.c.user_id) ?? '')}` : ''}</div>
                {it.c.recording_url && <audio controls preload="none" src={it.c.recording_url} className="mt-2 h-10 w-full" />}
              </div>
            </div>
          ) : (
            <div key={it.k} className="relative">
              <span className="absolute -left-7 top-3 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-amber-400 text-white ring-4 ring-[#F4F5F7]"><Svg d={ICO.note} className="h-3 w-3" /></span>
              <div className="rounded-2xl border border-[#E5E7EB] bg-white p-3">
                <div className="whitespace-pre-wrap break-words text-[15px] leading-snug">{it.n.body || (String(it.n.kind).startsWith('call') ? '📞 Звонок' : '—')}</div>
                <div className="mt-1.5 text-[12px] text-slate-400">{String(users.get(it.n.created_by) ?? 'Система')} · {fullWhen(it.at)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Сделка чаты */
function ChatBox({ leadId }: { leadId: number }) {
  const [d, setD] = useState<any>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => setD(await api('chat', { id: leadId })), [leadId]);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  const count = d?.messages?.length ?? 0;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [count]);
  if (!d) return <div className="py-10 text-center text-slate-400">Загрузка…</div>;
  if (!d.conversation) return <Empty icon={ICO.chat} text="Чата с клиентом нет" sub="Переписка появится, когда клиент напишет" />;
  const m0 = MSG[d.conversation.messenger];
  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    const j = await api('send', { conversation_id: d.conversation.id, text });
    setBusy(false);
    if (j.ok) { haptic('success'); setText(''); load(); } else { haptic('error'); W()?.showAlert?.(j.error || 'Не отправлено'); }
  }
  let lastDay = '';
  return (
    <div className="pb-24 pt-1">
      <div className="mb-2 flex justify-center"><span className="rounded-full px-3 py-1 text-[12px] font-semibold text-white" style={{ background: m0?.[1] ?? '#64748b' }}>{m0?.[0] ?? d.conversation.messenger}{d.conversation.channel_label ? ` · ${d.conversation.channel_label}` : ''}</span></div>
      <div className="space-y-1">
        {d.messages.length === 0 && <div className="py-6 text-center text-[13px] text-slate-400">Сообщений нет</div>}
        {d.messages.map((m: any) => {
          const day = new Date(m.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
          const showDay = day !== lastDay;
          lastDay = day;
          const out = m.direction === 'out';
          return (
            <div key={m.id}>
              {showDay && <div className="my-2 text-center text-[12px] font-medium text-slate-400">{day}</div>}
              <div className={out ? 'flex justify-end' : 'flex'}>
                <div className={`max-w-[80%] select-text rounded-[18px] px-3.5 py-2 text-[15.5px] leading-snug ${out ? 'rounded-br-[6px] bg-[#2563eb] text-white' : 'rounded-bl-[6px] bg-white text-slate-900'}`}>
                  {m.body && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
                  {m.attachments?.map((a: any, i: number) => <button key={i} className="mt-0.5 block text-left text-[13px] underline opacity-90" onClick={() => a.url && W()?.openLink?.(a.url)}>📎 {a.name || 'файл'}</button>)}
                  <div className={`-mb-0.5 mt-0.5 text-right text-[10.5px] ${out ? 'text-white/70' : 'text-slate-400'}`}>{new Date(m.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</div>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-end gap-2 border-t border-slate-200 bg-[#f8f9fb]/95 px-3 pt-2 backdrop-blur-xl" style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(4, text.split('\n').length)} placeholder="Сообщение" className="min-h-[38px] min-w-0 flex-1 resize-none rounded-[20px] border border-slate-200 bg-white px-4 py-2 text-[16px] outline-none placeholder:text-slate-400" />
        <button disabled={busy || !text.trim()} onClick={send} className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full text-white transition disabled:opacity-30" style={{ background: BLUE }}><Svg d={ICO.send} fill className="h-[18px] w-[18px]" /></button>
      </div>
    </div>
  );
}

/* ══════════ Жаңа сделка ══════════ */
function NewLead({ onBack, onDone }: { onBack: () => void; onDone: (id: number) => void }) {
  const [f, setF] = useState({ contact: '', phone: '', name: '', price: '' });
  const [stages, setStages] = useState<any[]>([]);
  const [stage, setStage] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('leads', { mine: true }).then((j) => { setStages(j.chips ?? []); if (j.chips?.[0]) setStage(j.chips[0].id); }); }, []);
  const ok = !!(f.phone.trim() || f.contact.trim());
  async function save() {
    if (!ok) return;
    setBusy(true);
    const j = await api('create_lead', { ...f, stage_id: stage });
    setBusy(false);
    if (!j.ok) { haptic('error'); W()?.showAlert?.(j.error || 'Ошибка'); return; }
    haptic('success');
    onDone(j.id);
  }
  return (
    <div className="anim-up min-h-[100dvh] pb-10">
      <NavBar title="Новая сделка" onBack={onBack} right={<button onClick={save} disabled={!ok || busy} className="text-[16px] font-semibold text-[#2563eb] disabled:text-slate-300">{busy ? '…' : 'Готово'}</button>} />
      <div className="px-4 pt-5">
        <Group title="Клиент">
          <Row first label="Имя"><input value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} placeholder="Имя клиента" className={inputCls} /></Row>
          <Row label="Телефон"><input type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+7 7__ ___ __ __" className={`${inputCls} tabular-nums`} /></Row>
        </Group>
        <Group title="Сделка">
          <Row first label="Название"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Автоматически" className={inputCls} /></Row>
          <Row label="Бюджет, ₸"><input inputMode="numeric" value={f.price ? Number(f.price).toLocaleString('ru-RU') : ''} onChange={(e) => setF({ ...f, price: e.target.value.replace(/\D/g, '') })} placeholder="0" className={`${inputCls} font-semibold text-emerald-600`} /></Row>
        </Group>
        {stages.length > 0 && (
          <Group title="Этап">
            {stages.map((s: any, i: number) => (
              <button key={s.id} onClick={() => { haptic('select'); setStage(s.id); }} className={`flex h-[50px] w-full items-center gap-3 px-4 text-left active:bg-slate-50 ${i ? 'border-t border-slate-100' : ''}`}>
                <span className="h-3 w-3 rounded-full" style={{ background: s.color }} />
                <span className="flex-1 text-[16px]">{s.name}</span>
                {stage === s.id && <Svg d={ICO.check} className="h-5 w-5 text-[#2563eb]" />}
              </button>
            ))}
          </Group>
        )}
        <button onClick={save} disabled={!ok || busy} className="h-[52px] w-full rounded-2xl text-[16px] font-semibold text-white shadow-lg shadow-blue-600/20 active:opacity-80 disabled:opacity-40" style={{ background: BLUE }}>{busy ? 'Создаём…' : 'Создать сделку'}</button>
        <div className="mt-2 text-center text-[12px] text-slate-400">Достаточно имени или телефона</div>
      </div>
    </div>
  );
}
