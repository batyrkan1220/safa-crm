'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Button, Card, Field, Input, Modal, Select, Tabs, Textarea, TopBar, useToast } from '../ui';
import { ago, d, fileSize, money } from '@/lib/format';
import { CHANNEL_PRICE, SEAT_PLAN, seatMonthly, seatRate } from '@/lib/pricing';

type Tenant = {
  id: number; slug: string; name: string; plan: string; status: string; created_at: string;
  trial_ends_at: string | null; paid_until: string | null; max_users: number | null; notes: string | null; phone: string | null;
};
type Plan = { code: string; name: string; price: number; max_users: number | null; max_storage_mb: number | null; description: string | null; sort: number; is_active: boolean };
type Payment = { id: number; tenant_id: number; amount: number; months: number; plan: string | null; note: string | null; paid_at: string };
type Usage = {
  tenant_id: number; users_total: number; users_active: number; leads: number; contacts: number; messages: number; notes: number;
  conversations: number; calls: number; db_bytes: number; files_bytes: number; files_count: number; last_activity: string | null; owner_email: string | null;
};
type Req = { id: number; tenant_id: number; plan: string; months: number; users?: number | null; status: string; created_at: string };
type Data = { tenants: Tenant[]; plans: Plan[]; payments: Payment[]; usage: Usage[]; totals: any; disk: { total: number; free: number } | null; requests?: Req[]; extras?: Record<number, { wa: number; lines: number }>; kaspi?: { tenant_id: number; enabled: boolean; tole_connection_id: string | null }[]; kaspiConfigured?: boolean; kaspiSandbox?: boolean; error: string | null };

const ROOT = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
const tenantUrl = (slug: string) => (ROOT ? `https://${slug}.${ROOT}` : null);
const n = (v: number | null | undefined) => Number(v ?? 0).toLocaleString('ru-RU');
const dateInput = (v: string | null) => (v ? v.slice(0, 10) : '');
const days = (v: string | null) => (v ? Math.ceil((new Date(v).getTime() - Date.now()) / 864e5) : null);

/** Компания күйі: белсенді / пробный / мерзімі өтті / бұғатталған */
function stateOf(t: Tenant): { key: string; label: string; cls: string } {
  if (t.status === 'blocked') return { key: 'blocked', label: 'Заблокирована', cls: 'bg-red-500/12 text-red-600' };
  if (t.plan === 'unlimited') return { key: 'active', label: 'Безлимит', cls: 'bg-violet-500/12 text-violet-600' };
  if (t.plan === 'trial') {
    const left = days(t.trial_ends_at);
    if (left !== null && left <= 0) return { key: 'expired', label: 'Пробный истёк', cls: 'bg-amber-500/15 text-amber-700' };
    return { key: 'trial', label: left !== null ? `Пробный · ${left} дн.` : 'Пробный', cls: 'bg-sky-500/12 text-sky-700' };
  }
  const left = days(t.paid_until);
  if (left !== null && left < 0) return { key: 'expired', label: 'Не оплачено', cls: 'bg-amber-500/15 text-amber-700' };
  return { key: 'active', label: left !== null ? `Оплачено · ${left} дн.` : 'Активна', cls: 'bg-emerald-500/12 text-emerald-700' };
}

function Bar({ value, max, warn }: { value: number; max: number | null; warn?: boolean }) {
  if (!max) return null;
  const p = Math.min(100, Math.round((value / max) * 100));
  return (
    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-amo-text/[0.08]">
      <div className={clsx('h-full rounded-full', p >= 90 || warn ? 'bg-red-500' : p >= 70 ? 'bg-amber-500' : 'bg-amo-blue')} style={{ width: `${p}%` }} />
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl border border-amo-border bg-amo-panel p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div className="text-[11.5px] font-semibold uppercase tracking-wider text-amo-muted">{label}</div>
      <div className={clsx('mt-1.5 text-[26px] font-semibold leading-none tracking-tight tabular-nums', tone)}>{value}</div>
      {sub && <div className="mt-1.5 text-xs text-amo-muted">{sub}</div>}
    </div>
  );
}

/** Айлар бойынша бағаналы диаграмма (кітапханасыз) */
function MonthBars({ rows, fmt }: { rows: [string, number][]; fmt: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="flex h-44 items-end gap-1.5">
      {rows.map(([m, v]) => (
        <div key={m} className="group flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${m}: ${fmt(v)}`}>
          <div className="text-[10px] tabular-nums text-amo-muted opacity-0 transition group-hover:opacity-100">{fmt(v)}</div>
          <div className="w-full rounded-t-md bg-amo-blue/85 transition group-hover:bg-amo-blue" style={{ height: `${Math.max(v ? 4 : 1, (v / max) * 100)}%` }} />
          <div className="text-[10px] text-amo-muted">{m.slice(5)}</div>
        </div>
      ))}
    </div>
  );
}

const last12 = () => {
  const out: string[] = [];
  const t = new Date();
  for (let i = 11; i >= 0; i--) {
    const x = new Date(t.getFullYear(), t.getMonth() - i, 1);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
};

export function PlatformView() {
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState('overview');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [edit, setEdit] = useState<Tenant | null>(null);
  const [planEdit, setPlanEdit] = useState<Partial<Plan> | null>(null);
  const [payFor, setPayFor] = useState<Tenant | null>(null);
  const [payPreset, setPayPreset] = useState<{ plan: string; months: number; users?: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const { toast, toastNode } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch('/api/platform', { cache: 'no-store' });
    setLoading(false);
    if (r.status === 403) return setData({ tenants: [], plans: [], payments: [], usage: [], totals: null, disk: null, error: 'forbidden' });
    setData(await r.json());
  }, []);
  useEffect(() => { load(); }, [load]);

  async function api(body: Record<string, unknown>, okText = 'Сохранено') {
    const r = await fetch('/api/platform', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) { toast(j.error ?? 'Ошибка', true); return false; }
    toast(okText);
    await load();
    return true;
  }

  const usage = useMemo(() => new Map((data?.usage ?? []).map((u) => [u.tenant_id, u])), [data]);
  const plans = useMemo(() => new Map((data?.plans ?? []).map((p) => [p.code, p])), [data]);

  const stats = useMemo(() => {
    if (!data) return null;
    const st = data.tenants.map(stateOf);
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const mrr = data.tenants.reduce((s, t) => {
      const x = stateOf(t);
      if (x.key !== 'active' || ['trial', 'unlimited'].includes(t.plan)) return s;
      const ex = data.extras?.[t.id];
      return s + (t.plan === SEAT_PLAN ? seatMonthly(t.max_users ?? usage.get(t.id)?.users_active ?? 1) : Number(plans.get(t.plan)?.price ?? 0)) + ((ex?.wa ?? 0) + (ex?.lines ?? 0)) * CHANNEL_PRICE;
    }, 0);
    const months = last12();
    const signups = months.map((m) => [m, data.tenants.filter((t) => t.created_at.startsWith(m)).length] as [string, number]);
    const revenue = months.map((m) => [m, data.payments.filter((p) => p.paid_at.startsWith(m)).reduce((s, p) => s + Number(p.amount), 0)] as [string, number]);
    return {
      total: data.tenants.length,
      active: st.filter((x) => x.key === 'active').length,
      trial: st.filter((x) => x.key === 'trial').length,
      expired: st.filter((x) => x.key === 'expired').length,
      blocked: st.filter((x) => x.key === 'blocked').length,
      users: data.usage.reduce((s, u) => s + u.users_active, 0),
      leads: data.usage.reduce((s, u) => s + Number(u.leads), 0),
      messages: data.usage.reduce((s, u) => s + Number(u.messages), 0),
      mrr,
      monthPaid: data.payments.filter((p) => p.paid_at.startsWith(monthKey)).reduce((s, p) => s + Number(p.amount), 0),
      allPaid: data.payments.reduce((s, p) => s + Number(p.amount), 0),
      signups, revenue,
      soon: data.tenants.filter((t) => {
        const x = stateOf(t);
        const left = days(t.plan === 'trial' ? t.trial_ends_at : t.paid_until);
        return x.key !== 'blocked' && t.plan !== 'unlimited' && left !== null && left <= 7;
      }),
    };
  }, [data, plans, usage]);

  const rows = useMemo(() => {
    if (!data) return [];
    const s = q.trim().toLowerCase();
    return data.tenants.filter((t) => {
      if (filter && stateOf(t).key !== filter) return false;
      if (!s) return true;
      const u = usage.get(t.id);
      return [t.name, t.slug, u?.owner_email, t.phone].some((x) => x?.toLowerCase().includes(s));
    });
  }, [data, q, filter, usage]);

  if (data?.error === 'forbidden') {
    return <div className="p-10 text-center text-amo-muted">Раздел доступен только администратору платформы uCRM.</div>;
  }

  const disk = data?.disk;
  return (
    <div className="min-h-screen">
      <TopBar>
        <div className="page-title">Админ uCRM</div>
        <Tabs tabs={[['overview', 'Обзор'], ['tenants', `Компании${data ? ` (${data.tenants.length})` : ''}`], ['plans', 'Тарифы'], ['payments', 'Платежи']]} value={tab} onChange={setTab} />
        <div className="flex-1" />
        <Button variant="ghost" onClick={load} disabled={loading}>{loading ? 'Обновление…' : '↻ Обновить'}</Button>
      </TopBar>
      {!data || !stats ? (
        <div className="p-10 text-center text-amo-muted">Загрузка… (подсчёт объёмов может занять несколько секунд)</div>
      ) : (
        <div className="space-y-5 p-6">
          {data.error && <div className="rounded-lg bg-red-500/10 px-4 py-2 text-sm text-red-600">{data.error}</div>}

          {tab === 'overview' && (
            <>
              {(data.requests ?? []).filter((r) => r.status === 'new').length > 0 && (
                <Card title="🔔 Заявки на тариф" description="Компании выбрали тариф в разделе «Мой тариф». Свяжитесь, примите оплату и запишите её — срок продлится автоматически.">
                  <div className="divide-y divide-amo-border">
                    {(data.requests ?? []).filter((r) => r.status === 'new').map((r) => {
                      const t = data.tenants.find((x) => x.id === r.tenant_id);
                      const p = plans.get(r.plan);
                      return (
                        <div key={r.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                          <div className="min-w-0 flex-1">
                            <b>{t?.name ?? `#${r.tenant_id}`}</b> <span className="text-amo-muted">· {usage.get(r.tenant_id)?.owner_email ?? ''}{t?.phone ? ` · ${t.phone}` : ''}</span>
                            <div className="text-[13px] text-amo-muted">{r.users ? `${r.users} польз. × ${money(seatRate(r.users))}${r.users > 100 ? ' (больше 100 — по договорённости)' : ''}` : p?.name ?? r.plan} × {r.months} мес. = <b className="text-amo-text">{money(((r.users ? seatMonthly(r.users) : Number(p?.price ?? 0)) + ((data.extras?.[r.tenant_id]?.wa ?? 0) + (data.extras?.[r.tenant_id]?.lines ?? 0)) * CHANNEL_PRICE) * r.months)}</b>{(data.extras?.[r.tenant_id]?.wa || data.extras?.[r.tenant_id]?.lines) ? <span> (вкл. WhatsApp {data.extras?.[r.tenant_id]?.wa ?? 0} и линии {data.extras?.[r.tenant_id]?.lines ?? 0} × {money(CHANNEL_PRICE)})</span> : null} · {ago(r.created_at)}</div>
                          </div>
                          <Button variant="primary" onClick={() => { if (t) { setPayPreset({ plan: r.plan, months: r.months, users: r.users ?? undefined }); setPayFor(t); } }}>💳 Записать оплату</Button>
                          <Button variant="ghost" onClick={() => api({ action: 'request_status', id: r.id, status: 'rejected' }, 'Заявка закрыта')}>Закрыть</Button>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              )}
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
                <Kpi label="Компаний" value={stats.total} sub={`${stats.active} активных · ${stats.trial} на пробном`} />
                <Kpi label="Проблемные" value={stats.expired + stats.blocked} tone={stats.expired + stats.blocked ? 'text-amber-600' : ''} sub={`${stats.expired} не оплачено · ${stats.blocked} заблок.`} />
                <Kpi label="Пользователей" value={n(stats.users)} sub="активных во всех компаниях" />
                <Kpi label="MRR" value={money(stats.mrr)} tone="text-emerald-600" sub="ежемесячный доход по тарифам" />
                <Kpi label="Оплаты за месяц" value={money(stats.monthPaid)} sub={`всего ${money(stats.allPaid)}`} />
                <Kpi label="Сделок / сообщений" value={n(stats.leads)} sub={`${n(stats.messages)} сообщений`} />
              </div>

              <div className="grid gap-4 xl:grid-cols-3">
                <Card title="Сервер и хранилище">
                  <div className="space-y-4 text-sm">
                    <TgBotSetup toast={toast} />
                    {disk && (
                      <div>
                        <div className="flex justify-between"><span>Диск сервера</span><b className="tabular-nums">{fileSize(disk.total - disk.free)} из {fileSize(disk.total)}</b></div>
                        <Bar value={disk.total - disk.free} max={disk.total} />
                        <div className="mt-1 text-xs text-amo-muted">свободно {fileSize(disk.free)}</div>
                      </div>
                    )}
                    <div className="flex justify-between"><span>База данных</span><b className="tabular-nums">{fileSize(Number(data.totals?.db_bytes ?? 0))}</b></div>
                    <div className="flex justify-between"><span>Файлы ({n(data.totals?.files_count)})</span><b className="tabular-nums">{fileSize(Number(data.totals?.files_bytes ?? 0))}</b></div>
                    <div className="border-t border-amo-border pt-3">
                      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-amo-muted">Крупные таблицы</div>
                      {(data.totals?.tables ?? []).slice(0, 6).map((t: any) => (
                        <div key={t.name} className="flex justify-between py-0.5 text-[13px]"><span className="text-amo-muted">{t.name}</span><span className="tabular-nums">{fileSize(Number(t.bytes))} · {n(t.rows)} строк</span></div>
                      ))}
                    </div>
                  </div>
                </Card>
                <Card title="Новые компании по месяцам"><MonthBars rows={stats.signups} fmt={(v) => String(v)} /></Card>
                <Card title="Оплаты по месяцам"><MonthBars rows={stats.revenue} fmt={(v) => money(v)} /></Card>
              </div>

              <Card title="Скоро заканчивается (7 дней)" description="Пробный период или оплаченный срок истекает — стоит связаться с компанией.">
                {stats.soon.length === 0 ? <div className="text-sm text-amo-muted">Нет таких компаний</div> : (
                  <div className="divide-y divide-amo-border">
                    {stats.soon.map((t) => (
                      <button key={t.id} onClick={() => setEdit(t)} className="flex w-full items-center justify-between py-2 text-left text-sm hover:text-amo-link">
                        <span className="font-medium">{t.name} <span className="text-amo-muted">· {usage.get(t.id)?.owner_email ?? '—'}</span></span>
                        <span className={clsx('rounded-md px-2 py-0.5 text-xs font-semibold', stateOf(t).cls)}>{stateOf(t).label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            </>
          )}

          {tab === 'tenants' && (
            <Card>
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <div className="w-72"><Input placeholder="Поиск: название, адрес, email, телефон" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                <div className="w-52"><Select value={filter} onChange={(e) => setFilter(e.target.value)} options={[['active', 'Активные'], ['trial', 'Пробный'], ['expired', 'Не оплачено / истёк'], ['blocked', 'Заблокированные']]} placeholder="Все статусы" /></div>
                <div className="text-sm text-amo-muted">{rows.length} компаний</div>
              </div>
              <div className="overflow-x-auto">
                <table className="amo-table">
                  <thead>
                    <tr>
                      <th>Компания</th><th>Владелец</th><th>Тариф</th><th>Статус</th><th className="text-right">Пользователи</th>
                      <th className="text-right">Сделки</th><th className="text-right">Сообщения</th><th className="text-right">База</th><th>Файлы</th><th>Активность</th><th>Создана</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((t) => {
                      const u = usage.get(t.id);
                      const p = plans.get(t.plan);
                      const st = stateOf(t);
                      const maxU = t.max_users ?? p?.max_users ?? null;
                      const storeMax = p?.max_storage_mb ? p.max_storage_mb * 1024 * 1024 : null;
                      const used = Number(u?.files_bytes ?? 0) + Number(u?.db_bytes ?? 0);
                      return (
                        <tr key={t.id} className="cursor-pointer" onClick={() => setEdit(t)}>
                          <td>
                            <div className="font-semibold">{t.name}</div>
                            <div className="text-xs text-amo-muted">{ROOT ? `${t.slug}.${ROOT}` : t.slug} · #{t.id}</div>
                          </td>
                          <td className="text-[13px]">{u?.owner_email ?? '—'}{t.phone && <div className="text-xs text-amo-muted">{t.phone}</div>}</td>
                          <td><span className="rounded-md bg-amo-blue/10 px-2 py-0.5 text-xs font-semibold text-amo-link">{p?.name ?? t.plan}</span></td>
                          <td><span className={clsx('whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold', st.cls)}>{st.label}</span></td>
                          <td className="text-right tabular-nums">
                            {u?.users_active ?? 0}{maxU ? ` / ${maxU}` : ''}
                            <Bar value={u?.users_active ?? 0} max={maxU} />
                          </td>
                          <td className="text-right tabular-nums">{n(u?.leads)}</td>
                          <td className="text-right tabular-nums">{n(u?.messages)}</td>
                          <td className="text-right tabular-nums">{fileSize(Number(u?.db_bytes ?? 0))}</td>
                          <td className="min-w-[130px] tabular-nums">
                            {fileSize(Number(u?.files_bytes ?? 0))} <span className="text-xs text-amo-muted">({n(u?.files_count)})</span>
                            <Bar value={used} max={storeMax} />
                          </td>
                          <td className="whitespace-nowrap text-[13px]">{u?.last_activity ? ago(u.last_activity) : '—'}</td>
                          <td className="whitespace-nowrap text-[13px]">{d(t.created_at)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {tab === 'plans' && (
            <>
              <div className="flex justify-end"><Button variant="primary" onClick={() => setPlanEdit({ is_active: true, sort: 50, price: 0 })}>+ Тариф</Button></div>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.plans.map((p) => {
                  const cnt = data.tenants.filter((t) => t.plan === p.code).length;
                  return (
                    <Card key={p.code} className={clsx(!p.is_active && 'opacity-60')} title={p.name} titleExtra={<span className="text-xs font-normal text-amo-muted">{p.code}</span>}
                      actions={<Button variant="ghost" onClick={() => setPlanEdit(p)}>Изменить</Button>}>
                      <div className="text-[28px] font-semibold tracking-tight">{Number(p.price) ? money(p.price) : 'Бесплатно'}<span className="text-sm font-normal text-amo-muted">{Number(p.price) ? ' / мес' : ''}</span></div>
                      {p.description && <div className="mt-1 text-sm text-amo-muted">{p.description}</div>}
                      <div className="mt-4 space-y-1 text-sm">
                        <div className="flex justify-between"><span className="text-amo-muted">Пользователи</span><b>{p.max_users ?? '∞'}</b></div>
                        <div className="flex justify-between"><span className="text-amo-muted">Хранилище</span><b>{p.max_storage_mb ? fileSize(p.max_storage_mb * 1024 * 1024) : '∞'}</b></div>
                        <div className="flex justify-between"><span className="text-amo-muted">Компаний на тарифе</span><b>{cnt}</b></div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}

          {tab === 'payments' && (
            <Card title="История оплат" actions={<Button variant="primary" onClick={() => setPayFor(data.tenants[0] ?? null)}>+ Оплата</Button>}>
              {data.payments.length === 0 ? <div className="text-sm text-amo-muted">Оплат пока нет</div> : (
                <table className="amo-table">
                  <thead><tr><th>Дата</th><th>Компания</th><th className="text-right">Сумма</th><th>Период</th><th>Тариф</th><th>Комментарий</th><th /></tr></thead>
                  <tbody>
                    {data.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="whitespace-nowrap">{d(p.paid_at)}</td>
                        <td>{data.tenants.find((t) => t.id === p.tenant_id)?.name ?? `#${p.tenant_id}`}</td>
                        <td className="text-right font-semibold tabular-nums">{money(p.amount)}</td>
                        <td>{p.months ? `${p.months} мес.` : '—'}</td>
                        <td>{p.plan ? plans.get(p.plan)?.name ?? p.plan : '—'}</td>
                        <td className="text-[13px] text-amo-muted">{p.note}</td>
                        <td className="text-right"><button className="text-xs text-red-600 hover:underline" onClick={() => confirm('Удалить запись об оплате? Срок оплаты не изменится.') && api({ action: 'payment_delete', id: p.id }, 'Удалено')}>удалить</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}
        </div>
      )}

      {edit && data && (
        <TenantModal
          t={edit} plans={data.plans} usage={usage.get(edit.id)} payments={data.payments.filter((p) => p.tenant_id === edit.id)}
          onClose={() => setEdit(null)}
          onSave={async (patch) => { if (await api({ action: 'tenant', id: edit.id, ...patch })) setEdit(null); }}
          onPay={() => { setPayFor(edit); setEdit(null); }}
          kaspi={data.kaspi?.find((k) => k.tenant_id === edit.id) ?? null} kaspiConfigured={!!data.kaspiConfigured} kaspiSandbox={!!data.kaspiSandbox}
          onKaspi={async (b) => { await api({ action: 'kaspi', id: edit.id, ...b }, 'Kaspi счета сохранены'); }}
        />
      )}
      {payFor && data && <PaymentModal tenants={data.tenants} plans={data.plans} extras={data.extras ?? {}} initial={payFor} preset={payPreset} onClose={() => { setPayFor(null); setPayPreset(null); }} onSave={async (b) => { if (await api({ action: 'payment', ...b }, 'Оплата записана, срок продлён')) { setPayFor(null); setPayPreset(null); } }} />}
      {planEdit && (
        <PlanModal p={planEdit} onClose={() => setPlanEdit(null)}
          onSave={async (b) => { if (await api({ action: 'plan', ...b })) setPlanEdit(null); }}
          onDelete={planEdit.code ? async () => { if (confirm('Удалить тариф?') && (await api({ action: 'plan_delete', code: planEdit.code }, 'Тариф удалён'))) setPlanEdit(null); } : undefined}
        />
      )}
      {toastNode}
    </div>
  );
}

function TenantModal({ t, plans, usage, payments, onClose, onSave, onPay, kaspi, kaspiConfigured, kaspiSandbox, onKaspi }: {
  t: Tenant; plans: Plan[]; usage?: Usage; payments: Payment[]; onClose: () => void; onSave: (p: Record<string, unknown>) => void; onPay: () => void;
  kaspi: { enabled: boolean; tole_connection_id: string | null } | null; kaspiConfigured: boolean; kaspiSandbox: boolean; onKaspi: (b: { enabled: boolean; connection_id: string | null }) => void;
}) {
  const [kOn, setKOn] = useState(!!kaspi?.enabled);
  const [kConn, setKConn] = useState(kaspi?.tole_connection_id ?? '');
  const [f, setF] = useState({
    name: t.name, plan: t.plan, status: t.status, trial_ends_at: dateInput(t.trial_ends_at), paid_until: dateInput(t.paid_until),
    max_users: t.max_users ?? '', phone: t.phone ?? '', notes: t.notes ?? '',
  });
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const url = tenantUrl(t.slug);
  return (
    <Modal open onClose={onClose} title={<>{t.name} <span className="text-sm font-normal text-amo-muted">#{t.id} · {t.slug}</span></>} width={720}>
      <div className="mb-4 grid grid-cols-2 gap-2 rounded-lg bg-amo-text/[0.04] p-3 text-[13px] sm:grid-cols-4">
        <div><div className="text-amo-muted">Владелец</div><b className="break-all">{usage?.owner_email ?? '—'}</b></div>
        <div><div className="text-amo-muted">Пользователи</div><b>{usage?.users_active ?? 0} / {usage?.users_total ?? 0}</b></div>
        <div><div className="text-amo-muted">База / файлы</div><b>{fileSize(Number(usage?.db_bytes ?? 0))} / {fileSize(Number(usage?.files_bytes ?? 0))}</b></div>
        <div><div className="text-amo-muted">Последняя активность</div><b>{usage?.last_activity ? ago(usage.last_activity) : '—'}</b></div>
        <div><div className="text-amo-muted">Сделки</div><b>{n(usage?.leads)}</b></div>
        <div><div className="text-amo-muted">Контакты</div><b>{n(usage?.contacts)}</b></div>
        <div><div className="text-amo-muted">Сообщения</div><b>{n(usage?.messages)}</b></div>
        <div><div className="text-amo-muted">Звонки</div><b>{n(usage?.calls)}</b></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Название"><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Тариф"><Select value={f.plan} onChange={(e) => set('plan', e.target.value)} options={plans.map((p) => [p.code, `${p.name}${Number(p.price) ? ` — ${money(p.price)}` : ''}`])} /></Field>
        <Field label="Пробный период до"><Input type="date" value={f.trial_ends_at} onChange={(e) => set('trial_ends_at', e.target.value)} /></Field>
        <Field label="Оплачено до"><Input type="date" value={f.paid_until} onChange={(e) => set('paid_until', e.target.value)} /></Field>
        <Field label="Лимит пользователей (пусто — по тарифу)"><Input type="number" min={1} value={f.max_users} onChange={(e) => set('max_users', e.target.value)} /></Field>
        <Field label="Телефон для связи"><Input value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
      </div>
      <div className="mt-3"><Field label="Заметки"><Textarea rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field></div>
      <div className="mt-4 rounded-lg border p-3">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <span className="grid h-5 w-5 place-items-center rounded-md bg-[#F14635] text-[11px] font-black text-white">K</span>
          Kaspi счета (Tole)
          {kaspiSandbox && <span className="rounded bg-amber-100 px-1.5 text-[11px] font-normal text-amber-800">тестовый ключ</span>}
        </div>
        {!kaspiConfigured ? (
          <div className="text-xs text-amo-muted">На сервере не задан TOLE_API_KEY — добавьте его в /etc/safa-crm.env.</div>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={kOn} onChange={(e) => setKOn(e.target.checked)} className="accent-amo-blue" /> Включено</label>
            <div className="min-w-[280px] flex-1"><Input value={kConn} onChange={(e) => setKConn(e.target.value.trim())} placeholder="Connection ID компании в Tole (UUID)" /></div>
            <Button onClick={() => onKaspi({ enabled: kOn, connection_id: kConn || null })}>Сохранить</Button>
          </div>
        )}
      </div>
      {payments.length > 0 && (
        <div className="mt-4">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-amo-muted">Оплаты</div>
          {payments.slice(0, 5).map((p) => <div key={p.id} className="flex justify-between py-0.5 text-sm"><span>{d(p.paid_at)} · {p.months} мес.</span><b>{money(p.amount)}</b></div>)}
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => onSave({ ...f, trial_ends_at: f.trial_ends_at || null, paid_until: f.paid_until || null })}>Сохранить</Button>
        <Button onClick={onPay}>💳 Записать оплату</Button>
        {f.status === 'blocked' ? (
          <Button onClick={() => onSave({ status: 'active' })}>Разблокировать</Button>
        ) : (
          <Button variant="danger" onClick={() => confirm(`Заблокировать «${t.name}»? Сотрудники не смогут войти, данные сохранятся.`) && onSave({ status: 'blocked' })}>Заблокировать</Button>
        )}
        <div className="flex-1" />
        {url && <a href={url} target="_blank" rel="noreferrer" className="text-sm text-amo-link hover:underline">Открыть {t.slug}.{ROOT} ↗</a>}
      </div>
    </Modal>
  );
}

function PaymentModal({ tenants, plans, extras, initial, preset, onClose, onSave }: { tenants: Tenant[]; plans: Plan[]; extras: Record<number, { wa: number; lines: number }>; initial: Tenant; preset?: { plan: string; months: number; users?: number } | null; onClose: () => void; onSave: (b: Record<string, unknown>) => void }) {
  const [tid, setTid] = useState(initial.id);
  const t = tenants.find((x) => x.id === tid) ?? initial;
  const [plan, setPlan] = useState(preset?.plan ?? (t.plan === 'trial' ? plans.find((p) => Number(p.price) > 0)?.code ?? '' : t.plan));
  const [months, setMonths] = useState(preset?.months ?? 1);
  const [users, setUsers] = useState<number>(preset?.users ?? t.max_users ?? 10);
  const ex = extras[tid] ?? { wa: 0, lines: 0 };
  const chans = ex.wa + ex.lines;
  const price = (plan === SEAT_PLAN ? seatMonthly(users) : Number(plans.find((p) => p.code === plan)?.price ?? 0)) + chans * CHANNEL_PRICE;
  const [amount, setAmount] = useState<string>('');
  const [note, setNote] = useState('');
  const total = amount === '' ? price * months : Number(amount);
  return (
    <Modal open onClose={onClose} title="Записать оплату" width={520}>
      <div className="grid gap-3">
        <Field label="Компания"><Select value={tid} onChange={(e) => setTid(Number(e.target.value))} options={tenants.map((x) => [x.id, `${x.name} (${x.slug})`])} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Тариф"><Select value={plan} onChange={(e) => setPlan(e.target.value)} options={plans.map((p) => [p.code, p.name])} /></Field>
          <Field label="Месяцев"><Select value={months} onChange={(e) => setMonths(Number(e.target.value))} options={[1, 3, 6, 12].map((m) => [m, `${m} мес.`])} /></Field>
        </div>
        {plan === SEAT_PLAN && <Field label={`Пользователей (${money(seatRate(users))} за польз.${chans ? ` + WhatsApp ${ex.wa} и линии ${ex.lines} × ${money(CHANNEL_PRICE)}` : ''} → ${money(price)} / мес)`}><Input type="number" min={1} value={users} onChange={(e) => setUsers(Math.max(1, Number(e.target.value) || 1))} /></Field>}
        <Field label={`Сумма, ₸ (по тарифу: ${money(price * months)})`}><Input type="number" min={0} placeholder={String(price * months)} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Комментарий"><Input placeholder="Kaspi, счёт №…" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="rounded-lg bg-amo-blue/[0.07] px-3 py-2 text-sm">
          Будет записано <b>{money(total)}</b>, тариф «{plans.find((p) => p.code === plan)?.name ?? plan}», срок оплаты продлится на <b>{months} мес.</b>
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={() => onSave({ tenant_id: tid, plan, months, amount: total, note, users: plan === SEAT_PLAN ? users : undefined })}>Записать</Button>
        <Button onClick={onClose}>Отмена</Button>
      </div>
    </Modal>
  );
}

function PlanModal({ p, onClose, onSave, onDelete }: { p: Partial<Plan>; onClose: () => void; onSave: (b: Record<string, unknown>) => void; onDelete?: () => void }) {
  const [f, setF] = useState({
    code: p.code ?? '', name: p.name ?? '', price: p.price ?? 0, max_users: p.max_users ?? '', max_storage_gb: p.max_storage_mb ? p.max_storage_mb / 1024 : '',
    description: p.description ?? '', sort: p.sort ?? 50, is_active: p.is_active !== false,
  });
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal open onClose={onClose} title={p.code ? `Тариф «${p.name}»` : 'Новый тариф'} width={560}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Код (латиница)"><Input value={f.code} disabled={!!p.code} onChange={(e) => set('code', e.target.value)} /></Field>
        <Field label="Название"><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Цена в месяц, ₸"><Input type="number" min={0} value={f.price} onChange={(e) => set('price', e.target.value)} /></Field>
        <Field label="Порядок"><Input type="number" value={f.sort} onChange={(e) => set('sort', e.target.value)} /></Field>
        <Field label="Пользователей (пусто — без лимита)"><Input type="number" min={1} value={f.max_users} onChange={(e) => set('max_users', e.target.value)} /></Field>
        <Field label="Хранилище, ГБ (пусто — без лимита)"><Input type="number" min={0} step="0.5" value={f.max_storage_gb} onChange={(e) => set('max_storage_gb', e.target.value)} /></Field>
      </div>
      <div className="mt-3"><Field label="Описание"><Input value={f.description} onChange={(e) => set('description', e.target.value)} /></Field></div>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.is_active} onChange={(e) => set('is_active', e.target.checked)} /> Активен (доступен для выбора)</label>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={() => onSave({ ...f, max_storage_mb: f.max_storage_gb === '' ? null : Math.round(Number(f.max_storage_gb) * 1024) })}>Сохранить</Button>
        <Button onClick={onClose}>Отмена</Button>
        <div className="flex-1" />
        {onDelete && <Button variant="danger" onClick={onDelete}>Удалить</Button>}
      </div>
    </Modal>
  );
}

/** Telegram-бот (Mini App): токенді осында қоясыз — серверде сақталады, бот өзі бапталады */
function TgBotSetup({ toast }: { toast: (m: string, err?: boolean) => void }) {
  const [st, setSt] = useState<{ configured: boolean; bot: string } | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetch('/api/tg/setup').then((r) => r.json()).then(setSt).catch(() => {}); }, []);
  async function save() {
    setBusy(true);
    const r = await fetch('/api/tg/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(token.trim() ? { token: token.trim() } : {}) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!j.ok) return toast(j.error || 'Ошибка', true);
    setToken('');
    setSt({ configured: true, bot: j.bot });
    toast(`Telegram-бот @${j.bot} настроен ✓`);
  }
  return (
    <div className="rounded-lg border border-amo-border p-3">
      <div className="flex items-center justify-between">
        <div className="font-semibold">✈️ Telegram-бот (Mini App)</div>
        {st?.configured && <span className="text-xs text-emerald-600">✓ @{st.bot}</span>}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          type="password"
          autoComplete="off"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={st?.configured ? 'Новый токен (необязательно)' : 'Токен от @BotFather: 123456:AA…'}
          className="min-w-0 flex-1 rounded-md border border-amo-border px-2.5 py-1.5 text-sm"
        />
        <button onClick={save} disabled={busy || (!token.trim() && !st?.configured)} className="shrink-0 rounded-md bg-amo-blue px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? '…' : st?.configured && !token.trim() ? 'Перенастроить' : 'Сохранить'}
        </button>
      </div>
      <div className="mt-1.5 text-xs text-amo-muted">Токен хранится только на сервере и больше нигде не показывается. После сохранения бот сам получит вебхук и кнопку «uCRM».</div>
    </div>
  );
}
