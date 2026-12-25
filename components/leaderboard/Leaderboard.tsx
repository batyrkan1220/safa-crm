'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { BrandMark } from '@/components/Brand';

/**
 * Лидерборд — ТВ / офис экраны, LIVE режим (15 с сайын жаңарады).
 * Дизайн — uCRM: slate (#0F172A) басты жолақ, #F4F5F7 канвас, ақ карточкалар, логодағы көк (#2563EB).
 * Жаңа сатылым болса — жоғарыда «🎉 Новая продажа» хабары шығып, менеджер жолы жасыл жарқырайды.
 */

const REFRESH = 15_000;
const fmt = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('ru-RU')} ₸`;
const short = (n: number) => {
  const v = Number(n) || 0;
  if (v >= 1e9) return `${(v / 1e9).toFixed(1).replace(/\.0$/, '')} млрд`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1).replace(/\.0$/, '')} млн`;
  if (v >= 1e3) return `${Math.round(v / 1e3)} тыс`;
  return String(Math.round(v));
};
const initials = (s?: string) => (String(s ?? '').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?');
const PALETTE = ['#5B7BB8', '#5A9AAE', '#6A9C7E', '#B79A5E', '#B07272', '#8A7BB0', '#6B7A90'];
const colorOf = (s?: string) => PALETTE[[...String(s ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
const MEDAL = ['#C9A227', '#94A0B2', '#B7794A'];
/** Медаль түсінің жұмсақ фоны */
const tint = (c: string, a = '1F') => `${c}${a}`;
const pctColor = (p: number | null) => (p === null ? '#CBD5E1' : p >= 100 ? '#3F9A6B' : p >= 70 ? '#4A6FB5' : p >= 40 ? '#C29545' : '#C06464');

/** Сан біртіндеп өзгереді (count-up) */
function Num({ v, format = fmt }: { v: number; format?: (n: number) => string }) {
  const [x, setX] = useState(v);
  const from = useRef(v);
  useEffect(() => {
    const a = from.current, b = Number(v) || 0;
    if (a === b) return;
    const t0 = performance.now(), dur = 1200;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      setX(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(step); else from.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [v]);
  return <>{format(x)}</>;
}

function Avatar({ name, src, size = 40, ring }: { name?: string; src?: string | null; size?: number; ring?: string }) {
  const st = { width: size, height: size, boxShadow: ring ? `0 0 0 3px #fff, 0 0 0 5px ${ring}99` : undefined };
  if (src) return <img src={src} alt="" className="shrink-0 rounded-full bg-slate-100 object-cover" style={st} />;
  return <span className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white" style={{ ...st, background: colorOf(name), fontSize: size * 0.36 }}>{initials(name)}</span>;
}

function Ring({ pct, size = 72 }: { pct: number | null; size?: number }) {
  const p = pct ?? 0;
  const r = (size - 9) / 2, c = 2 * Math.PI * r, col = pctColor(pct);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#F1F3F6" strokeWidth="6" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(p, 100) / 100)} style={{ transition: 'stroke-dashoffset 1s ease' }} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-bold tabular-nums" style={{ color: pct === null ? '#94A3B8' : col, fontSize: size * 0.23 }}>{pct === null ? '—' : `${p}%`}</span>
    </div>
  );
}

function Bar({ pct, dark }: { pct: number; dark?: boolean }) {
  const col = pct >= 100 ? '#4FAF80' : '#6B8FD6';
  return <div className={clsx('h-2.5 overflow-hidden rounded-full', dark ? 'bg-white/[0.08]' : 'bg-slate-100')}><div className="h-full rounded-full transition-all duration-1000" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: col }} /></div>;
}

function Panel({ title, icon, right, children }: { title: string; icon: React.ReactNode; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
      <div className="flex items-center gap-3 border-b border-[#E5E7EB] px-5 py-3.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-500">{icon}</span>
        <h2 className="text-[19px] font-bold tracking-tight text-slate-900 2xl:text-[22px]">{title}</h2>
        <div className="ml-auto">{right}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden p-3">{children}</div>
    </section>
  );
}

const I = {
  bars: <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M5 20V11M12 20V4M19 20v-6" /></svg>,
  bolt: <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>,
  cup: <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg>,
  full: <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>,
};

export function Leaderboard({ token, demo }: { token?: string; demo?: any }) {
  const [d, setD] = useState<any>(demo ?? undefined);
  const [now, setNow] = useState(() => new Date());
  const [updated, setUpdated] = useState<Date | null>(null);
  const [online, setOnline] = useState(true);
  const [flash, setFlash] = useState<Record<string, number>>({});
  const [news, setNews] = useState<{ name: string; avatar?: string; delta: number; grp?: string } | null>(null);
  const [idle, setIdle] = useState(false);
  const prev = useRef<Map<string, number> | null>(null);

  const load = useCallback(async () => {
    if (demo) return;
    const { data, error } = await sb().rpc('lb_data', { p_token: token ?? null });
    if (error) { setOnline(false); return; }
    setOnline(true);
    setUpdated(new Date());
    setD(data ?? null);
    if (!data) return;
    // Жаңа сатылымды табу: менеджердің айлық сомасы өссе
    const cur = new Map<string, number>((data.top_month ?? []).map((u: any) => [u.id, Number(u.sum)]));
    for (const u of data.top_day ?? []) if (!cur.has(u.id)) cur.set(u.id, Number(u.sum));
    if (prev.current) {
      const fresh: Record<string, number> = {};
      let best: any = null, bestDelta = 0;
      cur.forEach((v, id) => {
        const was = prev.current!.get(id) ?? 0;
        if (v > was) {
          fresh[id] = Date.now();
          if (v - was > bestDelta) { bestDelta = v - was; best = [...(data.top_month ?? []), ...(data.top_day ?? [])].find((x: any) => x.id === id); }
        }
      });
      if (Object.keys(fresh).length) setFlash((f) => ({ ...f, ...fresh }));
      if (best) { setNews({ name: best.name, avatar: best.avatar, delta: bestDelta, grp: best.grp }); setTimeout(() => setNews(null), 9000); }
    }
    prev.current = cur;
  }, [token, demo]);

  useEffect(() => { load(); const t = setInterval(load, REFRESH); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  // ТВ: тінтуір 3 с қозғалмаса — курсор мен батырма жасырылады
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => { setIdle(false); clearTimeout(t); t = setTimeout(() => setIdle(true), 3000); };
    wake();
    window.addEventListener('mousemove', wake);
    window.addEventListener('touchstart', wake);
    return () => { clearTimeout(t); window.removeEventListener('mousemove', wake); window.removeEventListener('touchstart', wake); };
  }, []);
  // Экран сөнбесін (Wake Lock)
  useEffect(() => {
    let lock: any = null;
    const req = async () => { try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* */ } };
    req();
    const vis = () => document.visibilityState === 'visible' && req();
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); try { lock?.release(); } catch { /* */ } };
  }, []);
  const isFlash = (id: string) => (flash[id] ?? 0) > now.getTime() - 12_000;
  const goFull = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else document.documentElement.requestFullscreen?.().catch(() => {}); };

  if (d === undefined) return <div className="flex h-screen items-center justify-center bg-[#F4F5F7]"><BrandMark size={64} className="animate-pulse" /></div>;
  if (d === null) return (
    <div className="flex h-screen flex-col items-center justify-center gap-3 bg-[#F4F5F7] text-center">
      <BrandMark size={64} />
      <div className="text-2xl font-bold text-slate-800">Лидерборд недоступен</div>
      <div className="text-slate-500">Ссылка устарела или лидерборд выключен в настройках CRM</div>
    </div>
  );

  const tz = d.tz || 'Asia/Almaty';
  const dayPct = d.day_plan > 0 ? Math.round((d.day_sum / d.day_plan) * 100) : null;
  const monPct = d.month_plan > 0 ? Math.round((d.month_sum / d.month_plan) * 100) : null;
  const fcPct = d.month_plan > 0 ? Math.round((d.forecast / d.month_plan) * 100) : null;
  const prizes: any[] = (d.prizes ?? []).filter((p: any) => p?.title);
  const podium = [d.top_day[1], d.top_day[0], d.top_day[2]];
  const monthName = now.toLocaleDateString('ru-RU', { timeZone: tz, month: 'long' });

  return (
    <div onDoubleClick={goFull} className={clsx('flex h-screen flex-col gap-3 overflow-hidden bg-[#F4F5F7] p-3 text-slate-900 antialiased 2xl:gap-4 2xl:p-5', idle && 'cursor-none')}>
      <style>{`@keyframes lbIn{from{transform:translateY(-120%);opacity:0}to{transform:none;opacity:1}}@keyframes lbGlow{0%,100%{box-shadow:0 0 0 0 rgba(22,163,74,0)}50%{box-shadow:0 0 0 3px rgba(79,175,128,.22)}}.lb-new{animation:lbIn .5s cubic-bezier(.2,.8,.2,1)}.lb-flash{animation:lbGlow 1.6s ease-in-out 5;border-color:#BFE3CF!important;background:#F5FBF7!important}`}</style>

      {/* ── Басты жолақ (slate) ── */}
      <header className="flex shrink-0 items-stretch gap-3 rounded-2xl bg-[#1E293B] p-3 text-white 2xl:gap-4 2xl:p-4">
        <div className="flex min-w-0 items-center gap-3 pr-2">
          <BrandMark size={52} />
          <div className="min-w-0">
            <div className="truncate text-[22px] font-extrabold leading-tight 2xl:text-[26px]">{d.title}</div>
            <div className="mt-0.5 flex items-center gap-2 text-[12.5px] text-white/55">
              <span className={clsx('flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold tracking-wider', online ? 'bg-white/[0.08] text-white/80' : 'bg-white/[0.06] text-white/45')}>
                <span className={clsx('h-1.5 w-1.5 rounded-full', online ? 'animate-pulse bg-[#F08A8A]' : 'bg-white/40')} />{online ? 'LIVE' : 'НЕТ СВЯЗИ'}
              </span>
              Лидерборд продаж
            </div>
          </div>
        </div>
        <div className="mx-1 w-px bg-white/10" />
        <div className="flex min-w-[210px] flex-1 flex-col justify-center">
          <div className="text-[12.5px] font-medium text-white/55">Касса сегодня{d.day_plan > 0 ? ` · план ${short(d.day_plan)} ₸` : ''}</div>
          <div className="text-[30px] font-bold leading-tight tabular-nums 2xl:text-[36px]"><Num v={d.day_sum} /></div>
          {dayPct !== null && <div className="mt-1 flex items-center gap-2"><div className="flex-1"><Bar pct={dayPct} dark /></div><span className="w-11 text-right text-[13px] font-bold tabular-nums">{dayPct}%</span></div>}
        </div>
        <div className="mx-1 w-px bg-white/10" />
        <div className="flex min-w-[260px] flex-[1.3] flex-col justify-center">
          <div className="text-[12.5px] font-medium text-white/55">Касса за {monthName}{d.month_plan > 0 ? ` · план ${short(d.month_plan)} ₸` : ''}</div>
          <div className="text-[30px] font-bold leading-tight tabular-nums 2xl:text-[36px]"><Num v={d.month_sum} /></div>
          {monPct !== null && <div className="mt-1 flex items-center gap-2"><div className="flex-1"><Bar pct={monPct} dark /></div><span className="w-11 text-right text-[13px] font-bold tabular-nums">{monPct}%</span></div>}
          <div className="mt-0.5 text-[12px] text-white/55">Прогноз на конец месяца: <b className="text-white/85">{short(d.forecast)} ₸</b>{fcPct !== null ? <> · <b style={{ color: fcPct >= 100 ? '#8FD1AE' : '#E3C68A' }}>{fcPct}%</b> плана</> : ''}</div>
        </div>
        <div className="mx-1 w-px bg-white/10" />
        <div className="flex w-[150px] shrink-0 flex-col items-center justify-center 2xl:w-[180px]">
          <div className="text-[38px] font-bold leading-none tabular-nums 2xl:text-[46px]">{now.toLocaleTimeString('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit' })}</div>
          <div className="mt-1.5 text-[12.5px] text-white/55">{now.toLocaleDateString('ru-RU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'long' })}</div>
        </div>
      </header>

      {/* ── Призы ── */}
      {prizes.length > 0 && (
        <div className={clsx('grid shrink-0 gap-3 2xl:gap-4', prizes.length === 1 ? 'grid-cols-1' : prizes.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
          {prizes.slice(0, 3).map((p, i) => (
            <div key={i} className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[16px] font-bold" style={{ background: tint(MEDAL[i]), color: MEDAL[i] }}>{i + 1}</span>
              {p.image ? <img src={p.image} alt="" className="h-12 w-12 shrink-0 rounded-xl border border-[#E5E7EB] bg-white object-contain" /> : null}
              <div className="min-w-0">
                <div className="truncate text-[18px] font-bold leading-tight 2xl:text-[21px]">{p.title}</div>
                {p.subtitle && <div className="truncate text-[13px] text-slate-500">{p.subtitle}</div>}
              </div>
              <span className="ml-auto shrink-0 text-[12px] font-semibold uppercase tracking-wider text-slate-400">{i + 1} место</span>
            </div>
          ))}
        </div>
      )}

      {/* ── Үш баған ── */}
      <div className="grid min-h-0 flex-1 grid-cols-3 gap-3 2xl:gap-4">
        <Panel title="Битва секторов" icon={I.bars} right={<span className="text-[12.5px] text-slate-400">план на {monthName}</span>}>
          {d.sectors.length === 0 ? <Empty text="Создайте группы пользователей (сектора) в настройках CRM" /> : (
            <div className="flex h-full flex-col gap-2">
              {d.sectors.map((s: any, i: number) => (
                <div key={s.id} className={clsx('flex min-h-0 flex-1 items-center gap-3 rounded-xl border px-4 py-2', 'border-[#E5E7EB] bg-white')} style={{ maxHeight: 118 }}>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[15px] font-bold" style={i < 3 ? { background: tint(MEDAL[i]), color: MEDAL[i] } : { background: '#F1F5F9', color: '#94A3B8' }}>{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                      <span className="truncate text-[18px] font-bold 2xl:text-[20px]">{s.name}</span>
                      <span className="shrink-0 text-[12px] text-slate-400">· {s.managers} чел.</span>
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-1.5">
                      <span className="text-[22px] font-bold tabular-nums text-slate-800 2xl:text-[26px]"><Num v={s.day_sum} /></span>
                      <span className="text-[12px] text-slate-400">сегодня</span>
                    </div>
                    <div className="truncate text-[12.5px] text-slate-500">
                      месяц <b className="text-slate-800">{short(s.month_sum)} ₸</b>{s.plan > 0 ? <> из {short(s.plan)} · {s.month_sum >= s.plan ? <b className="text-[#3F9A6B]">план выполнен ✓</b> : <>осталось <b className="text-slate-800">{short(s.plan - s.month_sum)}</b></>}</> : ''}
                    </div>
                  </div>
                  <Ring pct={s.pct} />
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Топ-10 сегодня" icon={I.bolt}>
          <div className="flex h-full flex-col">
            <div className="grid shrink-0 grid-cols-3 items-end gap-3 px-3 pt-1">
              {podium.map((u: any, k: number) => {
                const place = k === 1 ? 1 : k === 0 ? 2 : 3;
                const size = place === 1 ? 84 : 66;
                return (
                  <div key={k} className="flex min-w-0 flex-col items-center">
                    {place === 1 ? <svg viewBox="0 0 24 24" className="mb-1.5 h-6 w-6" fill={MEDAL[0]}><path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5z" /></svg> : <span className="h-2" />}
                    {u ? <Avatar name={u.name} src={u.avatar} size={size} ring={MEDAL[place - 1]} /> : <span className="flex items-center justify-center rounded-full border-2 border-dashed border-slate-200 text-xl text-slate-300" style={{ width: size, height: size }}>?</span>}
                    <div className={clsx('mt-3 w-full truncate text-center font-bold', place === 1 ? 'text-[17px]' : 'text-[15px]')}>{u?.name ?? '—'}</div>
                    <div className={clsx('font-extrabold tabular-nums', place === 1 ? 'text-[18px] text-slate-800' : 'text-[15px] text-slate-600')}>{u ? <Num v={u.sum} /> : '—'}</div>
                    <div className="mt-2 flex w-full flex-col items-center justify-start rounded-t-2xl border border-b-0 pt-2" style={{ height: place === 1 ? 96 : place === 2 ? 70 : 52, background: tint(MEDAL[place - 1], '18'), borderColor: tint(MEDAL[place - 1], '40') }}>
                      <span className="text-[28px] font-bold leading-none" style={{ color: MEDAL[place - 1] }}>{place}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="-mx-3 h-px bg-[#E5E7EB]" />
            <div className="mt-2.5 flex min-h-0 flex-1 flex-col gap-1.5">
              {d.top_day.length === 0 && <Empty text="Сегодня продаж пока нет — первая сделка займёт 1 место 🚀" />}
              {d.top_day.slice(3, 10).map((u: any, i: number) => <Row key={u.id} u={u} place={i + 4} flash={isFlash(u.id)} />)}
            </div>
          </div>
        </Panel>

        <Panel title={`Топ-10 · ${monthName}`} icon={I.cup}>
          <div className="flex h-full flex-col gap-1.5">
            {d.top_month.length === 0 && <Empty text="В этом месяце продаж пока нет" />}
            {d.top_month.slice(0, 10).map((u: any, i: number) => <Row key={u.id} u={u} place={i + 1} big={i === 0} flash={isFlash(u.id)} />)}
          </div>
        </Panel>
      </div>

      {/* Жаңа сатылым хабары */}
      {news && (
        <div className="lb-new pointer-events-none fixed inset-x-0 top-6 z-50 flex justify-center">
          <div className="flex items-center gap-4 rounded-2xl border border-[#E5E7EB] bg-white py-3 pl-3 pr-6 text-slate-900 shadow-[0_12px_32px_-12px_rgba(16,24,40,0.25)]">
            <Avatar name={news.name} src={news.avatar} size={56} ring="#4FAF80" />
            <div>
              <div className="text-[12.5px] font-semibold uppercase tracking-wider text-[#3F9A6B]">🎉 Новая продажа{news.grp ? ` · ${news.grp}` : ''}</div>
              <div className="text-[21px] font-bold">{news.name} <span className="text-[#3F9A6B]">+{fmt(news.delta)}</span></div>
            </div>
          </div>
        </div>
      )}

      {/* Төменгі ақпарат + толық экран (тінтуір қозғалғанда ғана) */}
      <div className={clsx('fixed bottom-4 right-4 z-40 flex items-center gap-2 transition-opacity duration-500', idle ? 'pointer-events-none opacity-0' : 'opacity-100')}>
        <span className="rounded-full border border-[#E5E7EB] bg-white/95 px-3 py-1.5 text-[12px] text-slate-500 shadow-sm">Обновлено {updated?.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · каждые 15 сек</span>
        <button onClick={goFull} className="flex items-center gap-2 rounded-full border border-[#E5E7EB] bg-white px-4 py-2 text-[13px] font-semibold text-slate-700 shadow-sm hover:border-slate-300">{I.full} На весь экран</button>
      </div>
    </div>
  );
}

function Row({ u, place, big, flash }: { u: any; place: number; big?: boolean; flash?: boolean }) {
  return (
    <div className={clsx('flex min-h-0 flex-1 items-center gap-3 rounded-xl border px-3 transition-colors', big ? 'border-[#E8DDBB] bg-[#FCFAF3]' : 'border-[#E5E7EB] bg-white', flash && 'lb-flash')} style={{ maxHeight: big ? 76 : 64 }}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[14px] font-bold" style={place <= 3 ? { background: tint(MEDAL[place - 1]), color: MEDAL[place - 1] } : { background: '#F1F5F9', color: '#94A3B8' }}>{place}</span>
      <Avatar name={u.name} src={u.avatar} size={big ? 46 : 38} />
      <div className="min-w-0 flex-1">
        <div className={clsx('truncate font-bold', big ? 'text-[18px] 2xl:text-[20px]' : 'text-[15.5px] 2xl:text-[17px]')}>{u.name}</div>
        {u.grp && <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-slate-500"><span className="h-1.5 w-1.5 rounded-full" style={{ background: u.grp_color || '#94A3B8' }} />{u.grp}{u.cnt > 0 ? ` · ${u.cnt} сделок` : ''}</span>}
      </div>
      <div className={clsx('shrink-0 text-right font-bold tabular-nums text-slate-800', big ? 'text-[20px] 2xl:text-[23px]' : 'text-[16.5px] 2xl:text-[19px]', flash && '!text-[#3F9A6B]')}><Num v={u.sum} /></div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="flex h-full min-h-[120px] items-center justify-center px-6 text-center text-[15px] text-slate-400">{text}</div>;
}
