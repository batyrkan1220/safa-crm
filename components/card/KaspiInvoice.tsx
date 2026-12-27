'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { dt, money, phoneFmt } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { Button, Input, Modal, useToast } from '../ui';

type Inv = {
  id: number; amount: number; comment: string | null; items: { name: string; price: number; quantity: number }[] | null;
  status: string; phone_last4: string; receipt_url: string | null; error_message: string | null; environment: string | null;
  paid_at: string | null; created_at: string; created_by: string | null;
};

export const INVOICE_STATUS: Record<string, [string, string]> = {
  creating: ['Отправляется…', 'bg-slate-100 text-slate-600'],
  in_progress: ['Отправляется…', 'bg-slate-100 text-slate-600'],
  pending: ['Ждёт оплаты', 'bg-amber-100 text-amber-700'],
  paid: ['Оплачен', 'bg-emerald-100 text-emerald-700'],
  partially_refunded: ['Частичный возврат', 'bg-sky-100 text-sky-700'],
  refunded: ['Возвращён', 'bg-sky-100 text-sky-700'],
  cancelled: ['Отменён', 'bg-gray-100 text-gray-500'],
  expired: ['Истёк', 'bg-gray-100 text-gray-500'],
  failed: ['Не оплачен', 'bg-red-100 text-red-700'],
  outcome_unknown: ['Проверяем статус…', 'bg-violet-100 text-violet-700'],
  error: ['Ошибка', 'bg-red-100 text-red-700'],
};
export const StatusPill = ({ s }: { s: string }) => {
  const [l, c] = INVOICE_STATUS[s] ?? [s, 'bg-gray-100 text-gray-600'];
  return <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-semibold', c)}>{l}</span>;
};

const KaspiLogo = () => (
  <span className="grid h-5 w-5 place-items-center rounded-md bg-[#F14635] text-[11px] font-black text-white">K</span>
);

/** Сделка ішіндегі «Счёт Kaspi»: бір басумен клиентке төлем шоты, күйі тірі жаңарады */
export function KaspiInvoiceBar({ leadId, phones, price, title }: { leadId: number; phones: string[]; price: number; title: string }) {
  const refs = useRefs();
  const { toast, toastNode } = useToast();
  const [enabled, setEnabled] = useState(false);
  const [sandbox, setSandbox] = useState(false);
  const [list, setList] = useState<Inv[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [items, setItems] = useState<{ name: string; price: string; quantity: string }[]>([]);

  const load = useCallback(async () => {
    const r = await fetch(`/api/payments?lead_id=${leadId}`).then((x) => x.json()).catch(() => null);
    if (!r) return;
    setEnabled(!!r.enabled);
    setSandbox(!!r.sandbox);
    setList(r.invoices ?? []);
  }, [leadId]);
  useEffect(() => { load(); }, [load]);
  // Төленбеген шот бар болса — 15 секунд сайын жаңартамыз (клиент төлегенін бірден көреміз)
  const waiting = list.some((i) => ['creating', 'in_progress', 'pending', 'outcome_unknown'].includes(i.status));
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [waiting, load]);

  if (!enabled && !list.length) return null;

  function start() {
    setPhone(phones[0] ? phoneFmt(phones[0]) : '');
    setAmount(price ? String(Math.round(price)) : '');
    setComment(title.slice(0, 200));
    setItems([]);
    setOpen(true);
  }
  const itemsTotal = items.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);
  const total = items.length ? itemsTotal : Number(amount) || 0;

  async function send() {
    if (total < 1) return toast('Укажите сумму', true);
    setBusy(true);
    try {
      const r = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          lead_id: leadId, phone, amount: total, comment,
          items: items.length ? items.map((i) => ({ name: i.name, price: Number(i.price), quantity: Number(i.quantity) })) : undefined,
        }),
      }).then((x) => x.json()).catch(() => ({ error: 'Нет ответа сервера' }));
      if (r.error) {
        toast(r.error, true);
        if (r.invoice) load();
        return;
      }
      toast(r.invoice?.status === 'outcome_unknown' ? 'Счёт отправлен — проверяем статус в Kaspi' : 'Счёт отправлен в Kaspi клиенту');
      setOpen(false);
      load();
    } finally {
      setBusy(false);
    }
  }
  async function refresh(id: number) {
    await fetch(`/api/payments/${id}`, { method: 'POST' }).catch(() => null);
    load();
  }

  const last = list[0];
  const paidSum = list.filter((i) => i.status === 'paid').reduce((s, i) => s + i.amount, 0);

  return (
    <>
      <div className="mt-2 flex items-center gap-2 rounded-xl bg-white/10 p-2 ring-1 ring-white/10">
        <KaspiLogo />
        <div className="min-w-0 flex-1 text-xs text-white/80">
          {last ? (
            <button onClick={() => setOpen(true)} className="flex min-w-0 items-center gap-2 text-left hover:text-white">
              <span className="font-semibold tabular-nums text-white">{money(last.amount)}</span>
              <StatusPill s={last.status} />
              {list.length > 1 && <span className="text-white/50">ещё {list.length - 1}</span>}
              {paidSum > 0 && last.status !== 'paid' && <span className="text-emerald-300">оплачено {money(paidSum)}</span>}
            </button>
          ) : (
            <span>Счёт на оплату через Kaspi</span>
          )}
        </div>
        {enabled && (
          <button onClick={start} className="h-8 shrink-0 rounded-full bg-[#F14635] px-3.5 text-xs font-semibold text-white shadow-lg shadow-red-500/20 transition hover:brightness-110 active:scale-95">
            Выставить счёт
          </button>
        )}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Счёт Kaspi" width={620}>
        {enabled && (
          <div className="space-y-3">
            {sandbox && <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Тестовый режим: счёт не уйдёт в настоящий Kaspi.</div>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-amo-muted">Телефон клиента в Kaspi</span>
                <Input className="mt-1" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 7XX XXX XX XX" list="kaspi-phones" />
                <datalist id="kaspi-phones">{phones.map((p) => <option key={p} value={phoneFmt(p)} />)}</datalist>
              </label>
              <label className="block text-sm">
                <span className="text-amo-muted">Сумма, ₸</span>
                <Input className="mt-1" type="number" min={1} value={items.length ? String(itemsTotal) : amount} disabled={items.length > 0} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
              </label>
            </div>
            <label className="block text-sm">
              <span className="text-amo-muted">Комментарий (клиент увидит в Kaspi)</span>
              <Input className="mt-1" value={comment} maxLength={200} onChange={(e) => setComment(e.target.value)} />
            </label>

            <div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-amo-muted">Позиции чека (необязательно)</span>
                <button onClick={() => setItems([...items, { name: '', price: '', quantity: '1' }])} className="text-xs text-amo-link hover:underline">+ Добавить позицию</button>
              </div>
              {items.map((it, i) => (
                <div key={i} className="mt-1.5 grid grid-cols-[1fr_110px_70px_24px] gap-1.5">
                  <Input placeholder="Название" maxLength={100} value={it.name} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <Input placeholder="Цена" type="number" min={1} value={it.price} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
                  <Input placeholder="Кол." type="number" min={1} value={it.quantity} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
                  <button onClick={() => setItems(items.filter((_, j) => j !== i))} className="text-amo-muted hover:text-red-500">×</button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between rounded-xl bg-gray-50 px-4 py-3">
              <span className="text-sm text-amo-muted">К оплате</span>
              <span className="text-2xl font-bold tabular-nums">{money(total)}</span>
            </div>
            <Button variant="primary" className="w-full !bg-[#F14635] hover:!brightness-110" disabled={busy || total < 1} onClick={send}>
              {busy ? 'Отправляем в Kaspi…' : 'Отправить счёт клиенту'}
            </Button>
            <p className="text-xs text-amo-muted">Клиенту придёт push в Kaspi.kz — он оплачивает в приложении, статус здесь обновится сам.</p>
          </div>
        )}

        {list.length > 0 && (
          <div className={clsx(enabled && 'mt-5 border-t pt-4')}>
            <div className="mb-2 text-sm font-semibold">Счета по сделке</div>
            <div className="space-y-1.5">
              {list.map((i) => (
                <div key={i.id} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm">
                  <span className="w-24 shrink-0 font-semibold tabular-nums">{money(i.amount)}</span>
                  <StatusPill s={i.status} />
                  <span className="min-w-0 flex-1 truncate text-xs text-amo-muted">
                    {dt(i.created_at)} · ***{i.phone_last4} · {i.created_by ? refs.userName(i.created_by) : ''}
                    {i.error_message && i.status === 'error' ? ` · ${i.error_message}` : ''}
                  </span>
                  {i.receipt_url && i.status === 'paid' && <a href={i.receipt_url} target="_blank" rel="noreferrer" className="text-xs text-amo-link hover:underline">Чек</a>}
                  {['pending', 'outcome_unknown', 'in_progress'].includes(i.status) && <button onClick={() => refresh(i.id)} className="text-xs text-amo-link hover:underline">Обновить</button>}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
      {toastNode}
    </>
  );
}
