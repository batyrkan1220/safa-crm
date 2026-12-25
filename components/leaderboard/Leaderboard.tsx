'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { BrandMark } from '@/components/Brand';

/**
 * Лидерборд — офис/ТВ экраны: призы, касса (күн/ай), «Битва секторов», «Топ-10 сегодня» (пьедестал), «Топ-10 месяца».
 * Дизайн — uCRM (Slate & Blue): #F4F5F7 фон, ақ карточкалар, #E5E7EB шекара.
 */

const fmt = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('ru-RU')} ₸`;
const short = (n: number) => {
  const v = Number(n) || 0;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1).replace(/\.0$/, '')} млн`;
  if (v >= 1e3) return `${Math.round(v / 1e3)} тыс`;
  return String(Math.round(v));
};
const initials = (s?: string) => (String(s ?? '').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?');
const PALETTE = ['#2563EB', '#0EA5E9', '#16A34A', '#F59E0B', '#E11D48', '#7C3AED', '#475569'];
const colorOf = (s?: string) => PALETTE[[...String(s ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
const MEDAL = ['#F5B301', '#94A3B8', '#C2410C'];

function Avatar({ name, src, size = 40, ring }: { name?: string; src?: string | null; size?: number; ring?: string }) {
  const st = { width: size, height: size, boxShadow: ring ? `0 0 0 3px ${ring}` : undefined };
  if (src) return <img src={src} alt="" className="shrink-0 rounded-full bg-slate-100 object-cover" style={st} />;
  return <span className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white" style={{ ...st, background: colorOf(name), fontSize: size * 0.38 }}>{initials(name)}</span>;
}

function Ring({ pct, size = 76 }: { pct: number | null; size?: number }) {
  const p = pct ?? 0;
  const r = (size - 10) / 2, c = 2 * Math.PI * r;
  const done = p >= 100;
  const col = pct === null ? '#CBD5E1' : done ? '#16A34A' : p >= 70 ? '#2563EB' : p >= 40 ? '#F59E0B' : '#E11D48';
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EEF2F7" strokeWidth="8" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(p, 100) / 100)} style={{ transition: 'stroke-dashoffset .8s' }} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[17px] font-bold tabular-nums" style={{ color: pct === null ? '#94A3B8' : col }}>{pct === null ? '—' : `${p}%`}</span>
    </div>
  );
}

function Bar({ pct, color = '#2563EB' }: { pct: number; color?: string }) {
  return <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color }} /></div>;
}

function Panel({ title, icon, children, className }: { title: string; icon: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={clsx('flex min-h-0 flex-col rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]', className)}>
      <div className="flex items-center gap-2.5 border-b border-[#E5E7EB] px-5 py-3.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB]">{icon}</span>
        <h2 className="text-[17px] font-bold tracking-tight text-slate-900">{title}</h2>
      </div>
      <div className="min-h-0 flex-1 p-3 xl:overflow-hidden">{children}</div>
    </section>
  );
}

const I = {
  bars: <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>,
  bolt: <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>,
  cup: <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg>,
};

export function Leaderboard({ token, embedded }: { token?: string; embedded?: boolean }) {
  const [d, setD] = useState<any>(undefined);
  const [now, setNow] = useState(() => new Date());
  const load = useCallback(async () => {
    const { data } = await sb().rpc('lb_data', { p_token: token ?? null });
    setD(data ?? null);
  }, [token]);
  useEffect(() => { load(); const t = setInterval(() => document.visibilityState === 'visible' && load(), 30_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);

  if (d === undefined) return <div className="flex h-screen items-center justify-center bg-[#F4F5F7]"><BrandMark size={56} className="animate-pulse" /></div>;
  if (d === null) return (
    <div className="flex h-screen flex-col items-center justify-center gap-3 bg-[#F4F5F7] text-center">
      <BrandMark size={56} />
      <div className="text-xl font-bold text-slate-800">Лидерборд недоступен</div>
      <div className="text-sm text-slate-500">Ссылка устарела или лидерборд выключен в настройках</div>
    </div>
  );

  const tz = d.tz || 'Asia/Almaty';
  const dayPct = d.day_plan > 0 ? Math.round((d.day_sum / d.day_plan) * 100) : null;
  const monPct = d.month_plan > 0 ? Math.round((d.month_sum / d.month_plan) * 100) : null;
  const fcPct = d.month_plan > 0 ? Math.round((d.forecast / d.month_plan) * 100) : null;
  const prizes: any[] = (d.prizes ?? []).filter((p: any) => p?.title);
  const podium = [d.top_day[1], d.top_day[0], d.top_day[2]];

  return (
    <div className={clsx('flex min-h-screen flex-col gap-3 bg-[#F4F5F7] p-4 text-slate-900 antialiased', !embedded && 'xl:h-screen xl:overflow-hidden', embedded && 'xl:h-screen')}>
      {/* ── Басы ── */}
      <header className="flex shrink-0 flex-wrap gap-3">
        <div className="flex min-w-[220px] flex-1 items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <BrandMark size={44} />
          <div className="min-w-0">
            <div className="truncate text-[18px] font-extrabold leading-tight">{d.title}</div>
            <div className="text-[12px] font-medium text-slate-500">Лидерборд продаж</div>
          </div>
        </div>
        {prizes.length > 0 ? (
          <div className={clsx('grid min-w-[340px] flex-[2] gap-3', prizes.length === 1 ? 'grid-cols-1' : prizes.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
            {prizes.slice(0, 3).map((p, i) => (
              <div key={i} className="flex min-w-0 items-center gap-2.5 rounded-2xl border border-[#E5E7EB] bg-white px-3 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white" style={{ background: MEDAL[i] }}>{i + 1}</span>
                {p.image ? <img src={p.image} alt="" className="h-11 w-11 shrink-0 rounded-xl border border-[#E5E7EB] object-cover" /> : null}
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-bold leading-tight">{p.title}</div>
                  {p.subtitle && <div className="truncate text-[12px] text-slate-500">{p.subtitle}</div>}
                </div>
              </div>
            ))}
          </div>
        ) : null}
        <div className="min-w-[200px] flex-1 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <div className="text-[12px] font-medium text-slate-500">Касса сегодня{d.day_plan > 0 ? ` · план ${short(d.day_plan)} ₸` : ''}</div>
          <div className="mt-0.5 text-[26px] font-extrabold leading-tight tabular-nums">{fmt(d.day_sum)}</div>
          {dayPct !== null && <div className="mt-1.5 flex items-center gap-2"><div className="flex-1"><Bar pct={dayPct} color={dayPct >= 100 ? '#16A34A' : '#2563EB'} /></div><span className="text-[12px] font-bold tabular-nums text-slate-600">{dayPct}%</span></div>}
        </div>
        <div className="min-w-[260px] flex-[1.3] rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <div className="text-[12px] font-medium text-slate-500">Касса за месяц{d.month_plan > 0 ? ` · план ${short(d.month_plan)} ₸` : ''}</div>
          <div className="mt-0.5 text-[26px] font-extrabold leading-tight tabular-nums">{fmt(d.month_sum)}</div>
          {monPct !== null && <div className="mt-1.5 flex items-center gap-2"><div className="flex-1"><Bar pct={monPct} color={monPct >= 100 ? '#16A34A' : '#2563EB'} /></div><span className="text-[12px] font-bold tabular-nums text-slate-600">{monPct}%</span></div>}
          <div className="mt-1 text-[11.5px] text-slate-500">Прогноз: <b className="text-slate-700">{short(d.forecast)} ₸</b>{fcPct !== null ? ` · ${fcPct}% плана` : ''}</div>
        </div>
        <div className="flex w-[132px] shrink-0 flex-col items-center justify-center rounded-2xl bg-[#0F172A] px-2 py-3 text-white">
          <div className="text-[11px] font-medium text-white/55">{now.toLocaleDateString('ru-RU', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' })}</div>
          <div className="text-[24px] font-bold tabular-nums leading-tight">{now.toLocaleTimeString('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit' })}</div>
        </div>
      </header>

      {/* ── Үш баған ── */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {/* Битва секторов */}
        <Panel title="Битва секторов" icon={I.bars}>
          {d.sectors.length === 0 ? <Empty text="Создайте группы пользователей (сектора) в настройках" /> : (
            <div className="flex h-full flex-col gap-2 pr-1 xl:overflow-y-auto [scrollbar-width:none]">
              {d.sectors.map((s: any, i: number) => (
                <div key={s.id} className={clsx('flex items-center gap-3 rounded-xl border px-4 py-3', i === 0 && s.month_sum > 0 ? 'border-blue-200 bg-blue-50/60' : 'border-[#E5E7EB] bg-white')}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[12px] font-bold" style={i < 3 ? { background: MEDAL[i], color: '#fff' } : { background: '#F1F5F9', color: '#64748B' }}>{i + 1}</span>
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                      <span className="min-w-0 truncate text-[17px] font-bold">{s.name}</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-[22px] font-extrabold tabular-nums">{fmt(s.day_sum)}</span>
                      <span className="text-[12px] text-slate-400">сегодня</span>
                    </div>
                    <div className="mt-0.5 text-[12.5px] leading-snug text-slate-500">
                      {s.managers} менеджеров · за месяц <b className="text-slate-800">{short(s.month_sum)}</b>{s.plan > 0 ? <> из {short(s.plan)} ₸ · осталось <b className={s.month_sum >= s.plan ? 'text-[#16A34A]' : 'text-slate-800'}>{s.month_sum >= s.plan ? 0 : short(s.plan - s.month_sum)}</b></> : ' ₸ · план не задан'}
                    </div>
                  </div>
                  <Ring pct={s.pct} />
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* Топ-10 сегодня */}
        <Panel title="Топ-10 сегодня" icon={I.bolt}>
          <div className="flex h-full flex-col">
            <div className="grid shrink-0 grid-cols-3 items-end gap-3 px-2 pt-2">
              {podium.map((u: any, k: number) => {
                const place = k === 1 ? 1 : k === 0 ? 2 : 3;
                const h = place === 1 ? 92 : place === 2 ? 66 : 50;
                return (
                  <div key={k} className="flex flex-col items-center">
                    {place === 1 && <svg viewBox="0 0 24 24" className="mb-1 h-6 w-6" fill={MEDAL[0]}><path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5z" /></svg>}
                    {u ? <Avatar name={u.name} src={u.avatar} size={place === 1 ? 72 : 58} ring={MEDAL[place - 1]} /> : <span className="flex items-center justify-center rounded-full border-2 border-dashed border-slate-200 text-slate-300" style={{ width: place === 1 ? 72 : 58, height: place === 1 ? 72 : 58 }}>?</span>}
                    <div className="mt-2 w-full truncate text-center text-[14px] font-bold">{u?.name ?? '—'}</div>
                    <div className="text-[13px] font-semibold tabular-nums text-slate-600">{u ? fmt(u.sum) : '—'}</div>
                    <div className="mt-2 flex w-full items-start justify-center rounded-t-xl pt-2 text-[26px] font-extrabold text-white" style={{ height: h, background: MEDAL[place - 1] }}>{place}</div>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 min-h-0 flex-1 space-y-1.5 xl:overflow-y-auto [scrollbar-width:none]">
              {d.top_day.length === 0 && <Empty text="Сегодня продаж пока нет — первая сделка займёт 1 место" />}
              {d.top_day.slice(3).map((u: any, i: number) => <Row key={u.id} u={u} place={i + 4} />)}
            </div>
          </div>
        </Panel>

        {/* Топ-10 месяца */}
        <Panel title="Топ-10 месяца" icon={I.cup}>
          <div className="flex h-full flex-col gap-1.5 xl:overflow-y-auto [scrollbar-width:none]">
            {d.top_month.length === 0 && <Empty text="В этом месяце продаж пока нет" />}
            {d.top_month.map((u: any, i: number) => <Row key={u.id} u={u} place={i + 1} big={i === 0} />)}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Row({ u, place, big }: { u: any; place: number; big?: boolean }) {
  return (
    <div className={clsx('flex items-center gap-3 rounded-xl border px-3', big ? 'border-amber-200 bg-amber-50/70 py-3' : 'border-[#E5E7EB] bg-white py-2')}>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold" style={place <= 3 ? { background: MEDAL[place - 1], color: '#fff' } : { background: '#F1F5F9', color: '#64748B' }}>{place}</span>
      <Avatar name={u.name} src={u.avatar} size={big ? 46 : 38} />
      <div className="min-w-0 flex-1">
        <div className={clsx('truncate font-bold', big ? 'text-[17px]' : 'text-[15px]')}>{u.name}</div>
        {u.grp && <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] px-2 py-px text-[11px] font-medium text-slate-500"><span className="h-1.5 w-1.5 rounded-full" style={{ background: u.grp_color || '#94A3B8' }} />{u.grp}</span>}
      </div>
      <div className="shrink-0 text-right">
        <div className={clsx('font-extrabold tabular-nums', big ? 'text-[19px]' : 'text-[16px]')}>{fmt(u.sum)}</div>
        {u.cnt > 0 && <div className="text-[11px] text-slate-400">{u.cnt} сделок</div>}
      </div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="flex h-full min-h-[120px] items-center justify-center px-6 text-center text-[14px] text-slate-400">{text}</div>;
}
