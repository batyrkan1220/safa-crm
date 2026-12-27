'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { dt, money, periodRange, PERIOD_OPTIONS } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { Select } from '../ui';
import { StatusPill } from '../card/KaspiInvoice';
import { StatsShell } from './StatsShell';

/** Kaspi шоттары: қай менеджер неше шот шығарды, нешеуі төленді, сомасы, конверсия */
export function InvoicesReport() {
  const refs = useRefs();
  const [period, setPeriod] = useState('month');
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    setD(null);
    const qs = new URLSearchParams();
    if (period) {
      const [a, b] = periodRange(period);
      qs.set('from', a.toISOString());
      qs.set('to', b.toISOString());
    }
    fetch(`/api/payments/report?${qs}`).then((r) => r.json()).then((j) => (j.error ? setErr(j.error === 'forbidden' ? 'Отчёт доступен администратору и РОП' : j.error) : setD(j))).catch(() => setErr('Нет ответа сервера'));
  }, [period]);

  const t = d?.total;
  const conv = (paid: number, issued: number) => (issued ? Math.round((paid / issued) * 100) : 0);

  return (
    <StatsShell title="Счета Kaspi" actions={<div className="w-56"><Select value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="За все время" options={PERIOD_OPTIONS} /></div>}>
      {err && <div className="rounded-xl border bg-white p-6 text-sm text-amo-muted">{err}</div>}
      {!err && !d && <div className="h-40 animate-pulse rounded-xl border bg-white" />}
      {d && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ['Выставлено счетов', t.issued, money(t.issued_sum)],
              ['Оплачено', t.paid, money(t.paid_sum)],
              ['Ждут оплаты', t.pending, money(t.pending_sum)],
              ['Конверсия в оплату', `${conv(t.paid, t.issued)}%`, `не оплачено: ${t.lost}`],
            ].map(([l, v, s]) => (
              <div key={String(l)} className="rounded-xl border bg-white p-4">
                <div className="text-xs text-amo-muted">{l}</div>
                <div className="mt-1 text-2xl font-bold tabular-nums">{v}</div>
                <div className="text-xs text-amo-muted">{s}</div>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="amo-table">
              <thead>
                <tr><th>Менеджер</th><th className="text-right">Выставил</th><th className="text-right">На сумму</th><th className="text-right">Оплатили</th><th className="text-right">Оплачено, ₸</th><th className="text-right">Ждут оплаты</th><th className="text-right">Не оплачены</th><th>Конверсия</th></tr>
              </thead>
              <tbody>
                {d.managers.map((m: any) => {
                  const c = conv(m.paid, m.issued);
                  return (
                    <tr key={m.user_id ?? 'none'}>
                      <td className="font-medium">{m.user_id ? refs.userName(m.user_id) : '—'}</td>
                      <td className="text-right tabular-nums">{m.issued}</td>
                      <td className="text-right tabular-nums">{money(m.issued_sum)}</td>
                      <td className="text-right font-semibold tabular-nums text-emerald-700">{m.paid}</td>
                      <td className="text-right font-semibold tabular-nums text-emerald-700">{money(m.paid_sum)}</td>
                      <td className="text-right tabular-nums">{m.pending} · {money(m.pending_sum)}</td>
                      <td className="text-right tabular-nums text-amo-muted">{m.lost}</td>
                      <td className="w-40">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${c}%` }} /></div>
                          <span className="w-9 text-right text-xs tabular-nums">{c}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!d.managers.length && <tr><td colSpan={8} className="py-10 text-center text-amo-muted">За этот период счетов не было</td></tr>}
              </tbody>
            </table>
          </div>

          {d.recent.length > 0 && (
            <div className="rounded-xl border bg-white p-4">
              <div className="mb-2 text-sm font-semibold">Последние счета</div>
              <table className="w-full text-sm">
                <tbody>
                  {d.recent.map((r: any) => (
                    <tr key={r.id} className="border-t first:border-0">
                      <td className="py-1.5 text-xs text-amo-muted">{dt(r.created_at)}</td>
                      <td>{r.created_by ? refs.userName(r.created_by) : '—'}</td>
                      <td className="text-right font-semibold tabular-nums">{money(r.amount)}</td>
                      <td className="pl-3"><StatusPill s={r.status} /></td>
                      <td className="text-right">{r.lead_id && <Link href={`/leads/${r.lead_id}`} className="link text-xs">Сделка</Link>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </StatsShell>
  );
}
