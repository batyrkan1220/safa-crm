'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { tenantFile } from '@/lib/crud';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { Button, Card, Field, Input, Toggle, useToast } from '../ui';

type Prize = { title: string; subtitle: string; image: string };
const num = (v: string) => Number(String(v).replace(/[^\d]/g, '')) || 0;
const show = (n: number) => (n ? Number(n).toLocaleString('ru-RU') : '');

/** «Настройки → Лидерборд»: призы, жоспарлар (күн/ай/сектор), көрсетілетін секторлар, ТВ сілтемесі */
export function LeaderboardSettings() {
  const { toast, toastNode } = useToast();
  const [s, setS] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [upl, setUpl] = useState<number | null>(null);

  useEffect(() => {
    sb().rpc('lb_get_settings').then(({ data, error }: any) => {
      if (error) return toast(error.message, true);
      const prizes: Prize[] = [0, 1, 2].map((i) => ({ title: data.prizes?.[i]?.title ?? '', subtitle: data.prizes?.[i]?.subtitle ?? '', image: data.prizes?.[i]?.image ?? '' }));
      setS({ ...data, prizes });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(extra: Record<string, unknown> = {}) {
    setBusy(true);
    const { error } = await sb().rpc('lb_save_settings', {
      p: {
        enabled: s.enabled, title: s.title ?? '', day_plan: s.day_plan || 0, month_plan: s.month_plan || 0,
        prizes: s.prizes.filter((p: Prize) => p.title.trim()), sector_plans: s.sector_plans ?? {}, hidden_groups: s.hidden_groups ?? [], ...extra,
      },
    });
    setBusy(false);
    if (error) return toast(error.message, true);
    if (extra.new_token) {
      const { data } = await sb().rpc('lb_get_settings');
      setS((x: any) => ({ ...x, public_token: data?.public_token }));
      return toast('Создана новая ссылка — старая больше не работает');
    }
    toast('Сохранено');
  }

  async function upload(i: number, f?: File) {
    if (!f) return;
    if (!f.type.startsWith('image/')) return toast('Выберите изображение', true);
    if (f.size > 5 * 1024 * 1024) return toast('Изображение больше 5 МБ', true);
    setUpl(i);
    const path = await tenantFile(`common/lb_prize_${i + 1}_${Date.now()}`);
    const { error } = await sb().storage.from('crm-files').upload(path, f, { contentType: f.type });
    if (error) { setUpl(null); return toast(error.message, true); }
    const { data } = await sb().storage.from('crm-files').createSignedUrl(path, 60 * 60 * 24 * 365 * 5);
    setUpl(null);
    setPrize(i, { image: data?.signedUrl ?? '' });
  }
  const setPrize = (i: number, p: Partial<Prize>) => setS((x: any) => ({ ...x, prizes: x.prizes.map((q: Prize, j: number) => (j === i ? { ...q, ...p } : q)) }));
  const tvUrl = s ? `${typeof window !== 'undefined' ? window.location.origin : ''}/tv/${s.public_token}` : '';
  const hidden: number[] = s?.hidden_groups ?? [];

  return (
    <SettingsShell title="Лидерборд" actions={s?.public_token ? <a href={`/tv/${s.public_token}`} target="_blank" rel="noreferrer"><Button variant="primary">▶ Открыть на ТВ</Button></a> : null}>
      <AdminOnly>
        {toastNode}
        {!s ? <div className="p-10 text-center text-amo-muted">Загрузка…</div> : (
          <div className="max-w-4xl space-y-4">
            <Card title="Лидерборд" titleExtra={<Toggle checked={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} />}
              description="Экран рейтинга продаж для офиса и ТВ: касса за день и месяц, битва секторов, топ-10 менеджеров за сегодня и за месяц. Считаются суммы успешных сделок (по дате закрытия). Обновляется каждые 30 секунд.">
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Название на экране"><Input value={s.title ?? ''} onChange={(e) => setS({ ...s, title: e.target.value })} placeholder="Название компании" /></Field>
                <Field label="План кассы на день, ₸"><Input inputMode="numeric" value={show(s.day_plan)} onChange={(e) => setS({ ...s, day_plan: num(e.target.value) })} placeholder="0" /></Field>
                <Field label="План кассы на месяц, ₸"><Input inputMode="numeric" value={show(s.month_plan)} onChange={(e) => setS({ ...s, month_plan: num(e.target.value) })} placeholder="Сумма планов секторов" /></Field>
              </div>
            </Card>

            <Card title="Призы" description="До трёх призов за 1, 2 и 3 место — показываются в шапке лидерборда. Пустые не показываются.">
              <div className="grid gap-3 md:grid-cols-3">
                {s.prizes.map((p: Prize, i: number) => (
                  <div key={i} className="space-y-2.5 rounded-xl border border-amo-border p-3">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: ['#F5B301', '#94A3B8', '#C2410C'][i] }}>{i + 1}</span> место
                    </div>
                    <label className="flex h-24 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed border-amo-border bg-amo-bg text-xs text-amo-muted hover:border-amo-blue">
                      {p.image ? <img src={p.image} alt="" className="h-full w-full object-contain" /> : upl === i ? 'Загрузка…' : '+ Фото приза'}
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => upload(i, e.target.files?.[0])} />
                    </label>
                    {p.image && <button onClick={() => setPrize(i, { image: '' })} className="text-xs text-amo-muted hover:text-red-600">Удалить фото</button>}
                    <Input value={p.title} onChange={(e) => setPrize(i, { title: e.target.value })} placeholder="Напр.: 10 млн ₸" />
                    <Input value={p.subtitle} onChange={(e) => setPrize(i, { subtitle: e.target.value })} placeholder="Напр.: iPhone 17 Pro" />
                  </div>
                ))}
              </div>
            </Card>

            <Card title="Битва секторов" description="Сектора — это группы пользователей (Настройки → Пользователи). Укажите план на месяц для каждого сектора, проценты считаются от него.">
              {s.groups.length === 0 ? <div className="text-sm text-amo-muted">Групп пока нет. <Link href="/settings/users" className="link">Создать группы</Link></div> : (
                <div className="divide-y divide-amo-border rounded-xl border border-amo-border">
                  {s.groups.map((g: any) => {
                    const off = hidden.includes(g.id);
                    return (
                      <div key={g.id} className="flex items-center gap-3 px-4 py-2.5">
                        <Toggle checked={!off} onChange={(v) => setS({ ...s, hidden_groups: v ? hidden.filter((x) => x !== g.id) : [...hidden, g.id] })} />
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.color }} />
                        <span className={off ? 'flex-1 text-amo-muted line-through' : 'flex-1 font-medium'}>{g.name}</span>
                        <span className="text-xs text-amo-muted">{g.managers} менеджеров</span>
                        <div className="w-44"><Input inputMode="numeric" disabled={off} value={show(s.sector_plans?.[g.id] ?? 0)} onChange={(e) => setS({ ...s, sector_plans: { ...(s.sector_plans ?? {}), [g.id]: num(e.target.value) } })} placeholder="План на месяц, ₸" /></div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card title="Ссылка для ТВ" description="Откройте эту ссылку на телевизоре или мониторе в офисе — вход в CRM не нужен. Если ссылка попала не тем людям, создайте новую.">
              <div className="flex gap-2">
                <Input readOnly value={tvUrl} onFocus={(e) => e.target.select()} />
                <Button onClick={() => { navigator.clipboard?.writeText(tvUrl); toast('Ссылка скопирована'); }}>Копировать</Button>
                <a href={tvUrl} target="_blank" rel="noreferrer"><Button>Открыть</Button></a>
                <Button variant="ghost" onClick={() => confirm('Создать новую ссылку? Старая перестанет работать.') && save({ new_token: true })}>Новая ссылка</Button>
              </div>
            </Card>

            <div className="flex justify-end"><Button variant="primary" disabled={busy} onClick={() => save()}>{busy ? 'Сохраняем…' : 'Сохранить'}</Button></div>
          </div>
        )}
      </AdminOnly>
    </SettingsShell>
  );
}
