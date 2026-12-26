'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { SettingsShell } from './SettingsShell';
import { Button, Card, Input, Select, useToast } from '../ui';
import { d, fileSize, money } from '@/lib/format';
import { CHANNEL_PRICE, PRICE_TIERS, SEAT_PLAN, isCustom, seatMonthly, seatRate } from '@/lib/pricing';

const days = (v: string | null) => (v ? Math.ceil((new Date(v).getTime() - Date.now()) / 864e5) : null);

function Meter({ label, used, max, fmt }: { label: string; used: number; max: number | null; fmt: (v: number) => string }) {
  const p = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm"><span className="text-amo-muted">{label}</span><b className="tabular-nums">{fmt(used)}{max ? ` из ${fmt(max)}` : ' · без лимита'}</b></div>
      {max ? (
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-amo-text/[0.08]">
          <div className={clsx('h-full rounded-full', p >= 90 ? 'bg-red-500' : p >= 70 ? 'bg-amber-500' : 'bg-amo-blue')} style={{ width: `${Math.max(2, p)}%` }} />
        </div>
      ) : null}
    </div>
  );
}

/** «Мой тариф»: ағымдағы тариф, лимиттер, мерзім, тарифтер және ауыстыру өтінімі */
export function BillingSettings() {
  const [b, setB] = useState<any>(null);
  const [err, setErr] = useState('');
  const [seats, setSeats] = useState<number | ''>('');
  const [months, setMonths] = useState(1);
  const { toast, toastNode } = useToast();

  const load = useCallback(async () => {
    const { data, error } = await sb().rpc('my_billing');
    if (error) setErr(error.message.includes('forbidden') ? 'Раздел доступен только администратору компании.' : error.message);
    else setB(data);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function request(users: number) {
    const { error } = await sb().from('plan_requests').insert({ plan: SEAT_PLAN, months, users });
    if (error) return toast(error.message, true);
    toast('Заявка отправлена — мы свяжемся с вами для оплаты');
    load();
  }

  const t = b?.tenant;
  const plans: any[] = b?.plans ?? [];
  const cur = plans.find((p) => p.code === t?.plan);
  const maxUsers = t?.max_users ?? cur?.max_users ?? null;
  const isTrial = t?.plan === 'trial';
  const left = days(isTrial ? t?.trial_ends_at : t?.paid_until);
  const pending = (b?.requests ?? []).find((r: any) => r.status === 'new');
  const isSeat = t?.plan === SEAT_PLAN;
  const active = Number(b?.users_active ?? 0);
  // Қанша қолданушыға төлейді — өзі таңдайды (кемінде қазір белсенді қолданушылар саны)
  const n = seats === '' ? Math.max(active, isSeat ? Number(t?.max_users ?? 0) : 0, 1) : Math.max(1, Number(seats));
  const tooFew = n < active;
  const wa = Number(b?.wa_channels ?? 0);
  const lines = Number(b?.pbx_lines ?? 0);
  const extras = (wa + lines) * CHANNEL_PRICE;
  const monthly = seatMonthly(n) + extras;

  return (
    <SettingsShell title="Мой тариф">
      {err && <Card><div className="text-sm text-amo-muted">{err}</div></Card>}
      {!b && !err && <Card><div className="text-sm text-amo-muted">Загрузка…</div></Card>}
      {b && (
        <>
          <div className="grid gap-5 lg:grid-cols-3">
            <Card className="lg:col-span-2" title="Текущий тариф">
              <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
                <div>
                  <div className="text-[28px] font-bold tracking-tight">{cur?.name ?? t.plan}</div>
                  <div className="text-sm text-amo-muted">{isSeat && t.max_users ? (isCustom(t.max_users) ? `${t.max_users} польз. · индивидуальные условия` : `${t.max_users} польз. × ${money(seatRate(t.max_users))}${wa + lines ? ` + ${wa + lines} канал(а) × ${money(CHANNEL_PRICE)}` : ''} = ${money(seatMonthly(t.max_users) + extras)} в месяц`) : Number(cur?.price) ? `${money(cur.price)} в месяц` : isTrial ? 'Бесплатно' : 'Индивидуальные условия'}</div>
                </div>
                <div className="flex-1" />
                {t.status === 'blocked' ? (
                  <span className="rounded-lg bg-red-500/10 px-3 py-1.5 text-sm font-semibold text-red-600">Аккаунт приостановлен</span>
                ) : left !== null ? (
                  <span className={clsx('rounded-lg px-3 py-1.5 text-sm font-semibold', left <= 3 ? 'bg-red-500/10 text-red-600' : left <= 7 ? 'bg-amber-500/15 text-amber-700' : 'bg-emerald-500/10 text-emerald-700')}>
                    {isTrial ? 'Пробный период' : 'Оплачено'} до {d(isTrial ? t.trial_ends_at : t.paid_until)} · {left > 0 ? `осталось ${left} дн.` : 'срок истёк'}
                  </span>
                ) : (
                  <span className="rounded-lg bg-emerald-500/10 px-3 py-1.5 text-sm font-semibold text-emerald-700">Активен</span>
                )}
              </div>
              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                <Meter label="Пользователи" used={Number(b.users_active)} max={maxUsers} fmt={(v) => String(v)} />
                <Meter label="Файлы" used={Number(b.files_bytes)} max={cur?.max_storage_mb ? cur.max_storage_mb * 1024 * 1024 : null} fmt={(v) => fileSize(v)} />
              </div>
              {pending && (
                <div className="mt-5 rounded-lg bg-amo-blue/[0.07] px-4 py-3 text-sm">
                  ⏳ Заявка{pending.users ? ` на ${pending.users} польз.` : ` на тариф «${plans.find((p) => p.code === pending.plan)?.name ?? pending.plan}»`} на {pending.months} мес. отправлена {d(pending.created_at)} — мы свяжемся с вами.
                </div>
              )}
            </Card>
            <Card title="История оплат">
              {(b.payments ?? []).length === 0 ? <div className="text-sm text-amo-muted">Оплат пока нет</div> : (
                <div className="divide-y divide-amo-border">
                  {b.payments.map((p: any, i: number) => (
                    <div key={i} className="flex justify-between py-2 text-sm">
                      <span>{d(p.paid_at)} · {p.months} мес.{p.users ? ` · ${p.users} польз.` : ''}</span><b className="tabular-nums">{money(p.amount)}</b>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card title="Оплата за пользователя" description={`Все функции uCRM в одном тарифе. Вы сами выбираете, сколько пользователей подключить — чем больше, тем дешевле каждый. WhatsApp-номер и линия телефонии — ${money(CHANNEL_PRICE)} в месяц за каждый.`}>
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="grid grid-cols-2 gap-3">
                {PRICE_TIERS.map((x) => {
                  const on = x === PRICE_TIERS.find((y) => y.upTo === null || n <= y.upTo);
                  return (
                    <div key={x.label} className={clsx('rounded-2xl border p-4 transition', on ? 'border-amo-blue bg-amo-blue/[0.05] ring-1 ring-amo-blue' : 'border-amo-border')}>
                      <div className="text-[13px] text-amo-muted">{x.label}</div>
                      <div className="mt-1 text-[22px] font-bold tabular-nums tracking-tight">{x.custom ? 'Индивидуально' : money(x.rate)}</div>
                      <div className="text-xs text-amo-muted">{x.custom ? 'по договорённости' : 'за пользователя в месяц'}</div>
                    </div>
                  );
                })}
              </div>
              <div className="rounded-2xl bg-amo-text/[0.04] p-5">
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm">
                    <span className="text-amo-muted">Пользователей</span>
                    <Input className="mt-1" type="number" min={1} max={10000} value={seats === '' ? n : seats} onChange={(e) => setSeats(e.target.value === '' ? '' : Math.max(1, Math.min(10000, Number(e.target.value))))} />
                  </label>
                  <label className="block text-sm">
                    <span className="text-amo-muted">Срок</span>
                    <div className="mt-1"><Select value={months} onChange={(e) => setMonths(Number(e.target.value))} options={[1, 3, 6, 12].map((m) => [m, `${m} мес.`])} /></div>
                  </label>
                </div>
                {isCustom(n) ? (
                  <div className="mt-4 rounded-lg bg-amo-blue/[0.07] px-3 py-2.5 text-sm">Более 100 пользователей — стоимость по договорённости. Отправьте заявку, мы свяжемся и предложим условия.</div>
                ) : (
                  <>
                    <div className="mt-4 space-y-1 text-sm">
                      <div className="flex justify-between"><span className="text-amo-muted">Цена за пользователя</span><b className="tabular-nums">{money(seatRate(n))} / мес</b></div>
                      <div className="flex justify-between"><span className="text-amo-muted">Пользователи</span><b className="tabular-nums">{n} × {money(seatRate(n))} = {money(seatMonthly(n))}</b></div>
                      {wa > 0 && <div className="flex justify-between"><span className="text-amo-muted">WhatsApp-номера</span><b className="tabular-nums">{wa} × {money(CHANNEL_PRICE)} = {money(wa * CHANNEL_PRICE)}</b></div>}
                      {lines > 0 && <div className="flex justify-between"><span className="text-amo-muted">Телефония (линии)</span><b className="tabular-nums">{lines} × {money(CHANNEL_PRICE)} = {money(lines * CHANNEL_PRICE)}</b></div>}
                      <div className="flex justify-between border-t border-amo-border pt-1"><span className="text-amo-muted">В месяц</span><b className="tabular-nums">{money(monthly)}</b></div>
                    </div>
                    <div className="mt-3 flex items-end justify-between border-t border-amo-border pt-3">
                      <span className="text-sm text-amo-muted">Итого за {months} мес.</span>
                      <span className="text-[26px] font-bold tabular-nums tracking-tight">{money(monthly * months)}</span>
                    </div>
                  </>
                )}
                {tooFew && <div className="mt-2 text-xs text-red-600">Сейчас активно {active} польз. — укажите не меньше {active} или отключите лишних сотрудников.</div>}
                <Button variant="primary" className="mt-4 w-full" disabled={tooFew || !!pending} onClick={() => request(n)}>
                  {pending ? 'Заявка уже отправлена' : isSeat && !isTrial ? 'Продлить / изменить' : 'Отправить заявку'}
                </Button>
              </div>
            </div>
          </Card>
        </>
      )}
      {toastNode}
    </SettingsShell>
  );
}
