'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sb } from '@/lib/supabase/client';
import { amoConfirm } from '@/lib/confirm';
import { useRefs } from '../RefsProvider';
import { AdminOnly, FormRow, SettingsShell } from './SettingsShell';
import { Button, Card, Field, Input, Select, Toggle, useToast } from '../ui';

const MENU_ITEMS: [string, string][] = [
  ['dashboard', 'Рабочий стол'],
  ['leads', 'Сделки'],
  ['imbox', 'imBox'],
  ['tasks', 'Задачи'],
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
    await sb().from('file_delete_rules').delete().eq('id', id);
    setRules(rules.filter((r) => r.id !== id));
  }
  async function backup() {
    const r = await fetch('/api/admin/backup');
    if (!r.ok) return toast('Ошибка резервного копирования', true);
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `safa-crm-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  }

  if (!s) return <SettingsShell title="Общие настройки"><div /></SettingsShell>;
  const set = (k: string, v: unknown) => setS({ ...s, [k]: v });
  return (
    <SettingsShell title="Общие настройки" actions={<Button variant="primary" onClick={save}>Сохранить</Button>}>
      <AdminOnly>
        <Card
          title="Основные настройки"
          description="Вы можете изменить адрес cубдомена для вашего аккаунта. Используйте только буквы и цифры. Специальные символы и пробелы не допускаются."
        >
          <div className="space-y-3">
            <FormRow label="Название аккаунта"><Input value={s.name} onChange={(e) => set('name', e.target.value)} /></FormRow>
            <FormRow label="Адрес"><Input value={s.subdomain} onChange={(e) => set('subdomain', e.target.value.replace(/[^a-z0-9]/gi, ''))} /></FormRow>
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
        <Card
          title="Периодические покупки"
          titleExtra={<Toggle checked={s.periodic_sales} onChange={(v) => set('periodic_sales', v)} />}
          description="Включите, чтобы попробовать механизм работы с повторными и периодическими продажами."
        />
        <Card
          title="Товары"
          titleExtra={<Toggle checked={s.products_enabled} onChange={(v) => set('products_enabled', v)} />}
          description="Включите, чтобы использовать каталог товаров и анализировать продажи по каждому товару."
        />
        <Card title="Личные чаты" description="Вы можете запретить использование личных чатов для пользователей, а также ограничить возможность создания групповых чатов.">
          <FormRow label="Создание группового чата">
            <Select value={s.group_chats} onChange={(e) => set('group_chats', e.target.value)} options={[['all', 'Все'], ['admins', 'Администратор'], ['none', 'Никто']]} />
          </FormRow>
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
        <Card
          title="Автоматическая загрузка больших файлов"
          description="Чтобы контролировать место в файловом хранилище, настройте параметры автоматической загрузки файлов из подключенных источников чатов (для файлов больше 5 МБ)."
        >
          <div className="space-y-2 text-sm">
            {[
              ['none', 'Для всех источников — не загружать файлы автоматически'],
              ['all', 'Для всех источников — загружать файлы автоматически'],
              ['auto_if_source_not_stores', 'Если источник не хранит файлы — загружать автоматически, иначе — нет'],
            ].map(([k, l]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="radio" checked={s.large_files === k} onChange={() => set('large_files', k)} /> {l}
              </label>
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
        <Card title="Тестовые данные">
          <div className="mb-3 text-sm text-amo-muted">
            Удаляет все записи с тегом «ТЕСТ» (сделки, контакты, компании, их задачи, примечания и историю). Ваши настоящие данные не затрагиваются.
          </div>
          <Button
            onClick={async () => {
              if (!(await amoConfirm('Удалить все тестовые данные без возможности восстановления?', 'Удалить'))) return;
              const { data, error } = await sb().rpc('delete_test_data');
              if (error) toast(error.message);
              else toast(`Удалено: сделок ${data?.leads ?? 0}, контактов ${data?.contacts ?? 0}, компаний ${data?.companies ?? 0}`);
              router.refresh();
            }}
          >
            Удалить тестовые данные
          </Button>
        </Card>
        <div className="text-xs text-amo-muted">Аккаунт: {refs.account.name}</div>
      </AdminOnly>
      {toastNode}
    </SettingsShell>
  );
}
