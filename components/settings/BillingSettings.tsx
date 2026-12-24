'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { SettingsShell } from './SettingsShell';
import { Button, Card, Select, useToast } from '../ui';
import { d, fileSize, money } from '@/lib/format';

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
  const [pick, setPick] = useState<string | null>(null);
  const [months, setMonths] = useState(1);
  const { toast, toastNode } = useToast();

  const load = useCallback(async () => {
    const { data, error } = await sb().rpc('my_billing');
    if (error) setErr(error.message.includes('forbidden') ? 'Раздел доступен только администратору компании.' : error.message);
    else setB(data);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function request(code: string) {
    const { error } = await sb().from('plan_requests').insert({ plan: code, months });
    if (error) return toast(error.message, true);
    toast('Заявка отправлена — мы свяжемся с вами для оплаты');
    setPick(null);
    load();
  }

  const t = b?.tenant;
  const plans: any[] = b?.plans ?? [];
  const cur = plans.find((p) => p.code === t?.plan);
  const maxUsers = t?.max_users ?? cur?.max_users ?? null;
  const isTrial = t?.plan === 'trial';
  const left = days(isTrial ? t?.trial_ends_at : t?.paid_until);
  const pending = (b?.requests ?? []).find((r: any) => r.status === 'new');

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
                  <div className="text-sm text-amo-muted">{Number(cur?.price) ? `${money(cur.price)} в месяц` : isTrial ? 'Бесплатно' : 'Индивидуальные условия'}</div>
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
                  ⏳ Заявка на тариф «{plans.find((p) => p.code === pending.plan)?.name ?? pending.plan}» на {pending.months} мес. отправлена {d(pending.created_at)} — мы свяжемся с вами.
                </div>
              )}
            </Card>
            <Card title="История оплат">
              {(b.payments ?? []).length === 0 ? <div className="text-sm text-amo-muted">Оплат пока нет</div> : (
                <div className="divide-y divide-amo-border">
                  {b.payments.map((p: any, i: number) => (
                    <div key={i} className="flex justify-between py-2 text-sm">
                      <span>{d(p.paid_at)} · {p.months} мес.</span><b className="tabular-nums">{money(p.amount)}</b>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card title="Тарифы" description="Во всех тарифах доступны все функции uCRM — тарифы отличаются только количеством пользователей.">
            <div className="grid gap-4 md:grid-cols-3">
              {plans.filter((p) => !['trial', 'unlimited'].includes(p.code)).map((p) => {
                const on = p.code === t.plan;
                const fits = !p.max_users || Number(b.users_active) <= p.max_users;
                return (
                  <div key={p.code} className={clsx('relative flex flex-col rounded-2xl border p-5 transition', on ? 'border-amo-blue bg-amo-blue/[0.04] ring-1 ring-amo-blue' : 'border-amo-border hover:border-amo-blue/50')}>
                    {on && <span className="absolute -top-2.5 left-5 rounded-full bg-amo-blue px-2.5 py-0.5 text-[11px] font-bold text-white">Ваш тариф</span>}
                    <div className="text-lg font-bold">{p.name}</div>
                    <div className="mt-2 text-[28px] font-bold tracking-tight tabular-nums">{money(p.price)}<span className="text-sm font-normal text-amo-muted"> / мес</span></div>
                    <div className="text-sm text-amo-muted">до {p.max_users} пользователей · {money(Math.round(p.price / p.max_users))} за пользователя</div>
                    <div className="mt-4 flex-1 space-y-1.5 text-sm">
                      {['Все функции uCRM', 'WhatsApp и Instagram', 'Телефония uCall', 'Salesbot и автоматизации', 'Аналитика и API', p.max_storage_mb ? `${fileSize(p.max_storage_mb * 1024 * 1024)} для файлов` : 'Файлы без лимита'].map((f) => (
                        <div key={f} className="flex gap-2"><span className="text-amo-blue">✓</span>{f}</div>
                      ))}
                    </div>
                    <div className="mt-5">
                      {on && !isTrial ? (
                        <Button className="w-full" onClick={() => setPick(p.code)}>Продлить</Button>
                      ) : (
                        <Button variant="primary" className="w-full" disabled={!fits} onClick={() => setPick(p.code)}>{fits ? 'Выбрать' : `Нужно ≤ ${p.max_users} пользователей`}</Button>
                      )}
                    </div>
                    {pick === p.code && (
                      <div className="mt-3 space-y-2 rounded-xl bg-amo-text/[0.04] p-3">
                        <Select value={months} onChange={(e) => setMonths(Number(e.target.value))} options={[1, 3, 6, 12].map((m) => [m, `${m} мес. — ${money(p.price * m)}`])} />
                        <div className="flex gap-2">
                          <Button variant="primary" className="flex-1" onClick={() => request(p.code)}>Отправить заявку</Button>
                          <Button onClick={() => setPick(null)}>Отмена</Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}
      {toastNode}
    </SettingsShell>
  );
}
