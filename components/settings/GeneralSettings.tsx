'use client';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sb } from '@/lib/supabase/client';
import { useRefs } from '../RefsProvider';
import { AdminOnly, FormRow, SettingsShell } from './SettingsShell';
import { Button, Card, Input, Select, useToast } from '../ui';

const MENU_ITEMS: [string, string][] = [
  ['dashboard', 'Рабочий стол'],
  ['leads', 'Сделки'],
  ['imbox', 'Чаты'],
  ['lists', 'Списки'],
  ['stats', 'Аналитика'],
  ['settings', 'Настройки'],
];

export function GeneralSettings() {
  const refs = useRefs();
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [s, setS] = useState<any>(null);
  const [menus, setMenus] = useState<Record<string, string[]>>({});
  const [rules, setRules] = useState<any[]>([]);
  const [newRule, setNewRule] = useState<any>({ name: '', after_days: 90, mime_group: 'any', created_by: 'any' });

  useEffect(() => {
    const supabase = sb();
    supabase.from('account_settings').select('*').eq('id', 1).single().then(({ data }: any) => setS(data));
    supabase.from('left_menu_settings').select('*').then(({ data }: any) => setMenus(Object.fromEntries((data ?? []).map((r: any) => [r.role, r.items]))));
    supabase.from('file_delete_rules').select('*').then(({ data }: any) => setRules(data ?? []));
  }, []);

  async function save() {
    const supabase = sb();
    const { error } = await supabase.from('account_settings').update({ ...s, updated_at: new Date().toISOString() }).eq('id', 1);
    for (const [role, items] of Object.entries(menus)) await supabase.from('left_menu_settings').upsert({ role, items });
    toast(error ? error.message : 'Сохранено', !!error);
    router.refresh();
  }
  async function addRule() {
    const { data } = await sb().from('file_delete_rules').insert(newRule).select().single();
    if (data) setRules([...rules, data]);
    setNewRule({ name: '', after_days: 90, mime_group: 'any', created_by: 'any' });
  }
  async function delRule(id: number) {
    await ok(sb().from('file_delete_rules').delete().eq('id', id));
    setRules(rules.filter((r) => r.id !== id));
  }

  if (!s) return <SettingsShell title="Общие настройки"><div /></SettingsShell>;
  const set = (k: string, v: unknown) => setS({ ...s, [k]: v });
  return (
    <SettingsShell title="Общие настройки" actions={<Button variant="primary" onClick={save}>Сохранить</Button>}>
      <AdminOnly>
        <Card
          title="Основные настройки"
          description="Название и основные параметры вашей компании."
        >
          <div className="space-y-3">
            <FormRow label="Название аккаунта"><Input value={s.name} onChange={(e) => set('name', e.target.value)} /></FormRow>
            <FormRow label="Адрес компании">
              {/* Адрес (slug) тіркелгенде беріледі: файлдар папкасы мен субдомен осыған байланған, сондықтан өзгертілмейді */}
              <div className="py-1.5 text-sm">
                <b>{process.env.NEXT_PUBLIC_ROOT_DOMAIN ? `${refs.tenant.slug}.${process.env.NEXT_PUBLIC_ROOT_DOMAIN}` : refs.tenant.slug}</b>
                <span className="ml-2 text-xs text-amo-muted">задаётся при регистрации</span>
              </div>
            </FormRow>
            <FormRow label="Часовой пояс">
              <Select value={s.timezone} onChange={(e) => set('timezone', e.target.value)} options={[['Asia/Almaty', '(GMT +05:00) Алматы'], ['Asia/Aqtobe', '(GMT +05:00) Актобе'], ['Asia/Tashkent', '(GMT +05:00) Ташкент'], ['Europe/Moscow', '(GMT +03:00) Москва'], ['Asia/Bishkek', '(GMT +06:00) Бишкек']]} />
            </FormRow>
            <FormRow label="Страна"><Select value={s.country} onChange={(e) => set('country', e.target.value)} options={[['KZ', 'Казахстан'], ['UZ', 'Узбекистан'], ['KG', 'Кыргызстан'], ['RU', 'Россия']]} /></FormRow>
            <FormRow label="Формат даты"><Select value={s.date_format} onChange={(e) => set('date_format', e.target.value)} options={[['DD.MM.YYYY', '31.12.2026'], ['YYYY-MM-DD', '2026-12-31'], ['MM/DD/YYYY', '12/31/2026']]} /></FormRow>
            <FormRow label="Формат времени"><Select value={s.time_format} onChange={(e) => set('time_format', e.target.value)} options={[['24', '24 часа'], ['12', '12 часов']]} /></FormRow>
            <FormRow label="Валюта"><Select value={s.currency} onChange={(e) => set('currency', e.target.value)} options={[['KZT', 'Казахский тенге'], ['USD', 'Доллар США'], ['RUB', 'Российский рубль'], ['UZS', 'Узбекский сум']]} /></FormRow>
            <FormRow label="Порядок имен контактов"><Select value={s.name_order} onChange={(e) => set('name_order', e.target.value)} options={[['first_last', 'Имя, Фамилия'], ['last_first', 'Фамилия, Имя']]} /></FormRow>
          </div>
        </Card>
        <Card title="Настройка левого меню с учетом роли пользователя">
          <div className="grid grid-cols-3 gap-6">
            {(['admin', 'rop', 'manager'] as const).map((role) => (
              <div key={role}>
                <div className="mb-2 text-xs font-bold uppercase text-amo-muted">{role === 'admin' ? 'Администратор' : role === 'rop' ? 'РОП' : 'Менеджер'}</div>
                {MENU_ITEMS.map(([k, l]) => (
                  <label key={k} className="flex items-center gap-2 py-1 text-sm">
                    <input
                      type="checkbox"
                      checked={(menus[role] ?? MENU_ITEMS.map(([x]) => x)).includes(k)}
                      onChange={() => {
                        const cur = menus[role] ?? MENU_ITEMS.map(([x]) => x);
                        setMenus({ ...menus, [role]: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] });
                      }}
                    />
                    {l}
                  </label>
                ))}
              </div>
            ))}
          </div>
        </Card>
        <Card title="Удаление файлов" description="Вы можете указать правила, по которым будут удаляться файлы. Удаленные файлы можно будет восстановить через список файлов в течение 30 дней после удаления.">
          <table className="amo-table">
            <thead><tr><th>Название правила</th><th>Удалять через, дн</th><th>Размер от, МБ</th><th>Кем создан</th><th>Тип файла</th><th /></tr></thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id}><td>{r.name}</td><td>{r.after_days}</td><td>{r.min_size_mb ?? '—'}</td><td>{r.created_by}</td><td>{r.mime_group}</td><td><button className="text-red-500" onClick={() => delRule(r.id)}>×</button></td></tr>
              ))}
              <tr>
                <td><Input value={newRule.name} onChange={(e) => setNewRule({ ...newRule, name: e.target.value })} placeholder="Название" /></td>
                <td><Input type="number" value={newRule.after_days} onChange={(e) => setNewRule({ ...newRule, after_days: Number(e.target.value) })} /></td>
                <td><Input type="number" value={newRule.min_size_mb ?? ''} onChange={(e) => setNewRule({ ...newRule, min_size_mb: e.target.value ? Number(e.target.value) : null })} /></td>
                <td><Select value={newRule.created_by} onChange={(e) => setNewRule({ ...newRule, created_by: e.target.value })} options={[['any', 'Любой'], ['user', 'Пользователь'], ['integration', 'Интеграция']]} /></td>
                <td><Select value={newRule.mime_group} onChange={(e) => setNewRule({ ...newRule, mime_group: e.target.value })} options={[['any', 'Любой'], ['image', 'Изображения'], ['video', 'Видео'], ['audio', 'Аудио'], ['application', 'Документы']]} /></td>
                <td><Button disabled={!newRule.name} onClick={addRule}>Создать</Button></td>
              </tr>
            </tbody>
          </table>
        </Card>
        <div className="text-xs text-amo-muted">Аккаунт: {refs.account.name}</div>
      </AdminOnly>
      {toastNode}
    </SettingsShell>
  );
}
