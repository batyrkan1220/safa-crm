'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { amoConfirm } from '@/lib/confirm';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { dt } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { Button, Card, Checkbox, Field, Input, Select, Tabs, useToast } from '../ui';

/** Қарапайым анықтамалық редакторы */
function ListEditor({ table, title, extra }: { table: string; title: string; extra?: { key: string; label: string; type?: string; options?: [string, string][] }[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<any[]>([]);
  const [draft, setDraft] = useState<any>({ name: '' });
  const load = useCallback(async () => {
    const { data } = await sb().from(table).select('*').order('id');
    setRows(data ?? []);
  }, [table]);
  useEffect(() => {
    load();
  }, [load]);
  async function upd(id: number, patch: any) {
    await sb().from(table).update(patch).eq('id', id);
    router.refresh();
  }
  async function add() {
    const { error } = await sb().from(table).insert(draft);
    if (error) return alert(error.message);
    setDraft({ name: '' });
    load();
    router.refresh();
  }
  async function del(id: number) {
    const { error } = await sb().from(table).delete().eq('id', id);
    if (error) return alert('Нельзя удалить: значение используется');
    load();
    router.refresh();
  }
  return (
    <Card title={title}>
      {rows.map((r) => (
        <div key={r.id} className="flex items-center gap-2 border-b py-1.5">
          <Input defaultValue={r.name} onBlur={(e) => upd(r.id, { name: e.target.value })} />
          {extra?.map((x) =>
            x.options ? (
              <Select key={x.key} className="w-48" defaultValue={r[x.key]} onChange={(e) => upd(r.id, { [x.key]: e.target.value })} options={x.options} />
            ) : (
              <Input key={x.key} className="w-40" type={x.type} placeholder={x.label} defaultValue={r[x.key] ?? ''} onBlur={(e) => upd(r.id, { [x.key]: x.type === 'number' ? Number(e.target.value) : e.target.value })} />
            ),
          )}
          {!r.is_system && <button className="text-red-500" onClick={() => del(r.id)}>×</button>}
        </div>
      ))}
      <div className="mt-3 flex gap-2">
        <Input placeholder="Новое значение" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        {extra?.map((x) =>
          x.options ? (
            <Select key={x.key} className="w-48" value={draft[x.key] ?? x.options[0][0]} onChange={(e) => setDraft({ ...draft, [x.key]: e.target.value })} options={x.options} />
          ) : (
            <Input key={x.key} className="w-40" type={x.type} placeholder={x.label} value={draft[x.key] ?? ''} onChange={(e) => setDraft({ ...draft, [x.key]: x.type === 'number' ? Number(e.target.value) : e.target.value })} />
          ),
        )}
        <Button variant="primary" disabled={!draft.name} onClick={add}>Добавить</Button>
      </div>
    </Card>
  );
}

export function DictionariesSettings() {
  const [tab, setTab] = useState('sources');
  return (
    <SettingsShell title="Справочники">
      <AdminOnly>
        <Tabs tabs={[['sources', 'Источники сделок'], ['loss', 'Причины отказа'], ['types', 'Типы задач'], ['products', 'Товары']]} value={tab} onChange={setTab} />
        {tab === 'sources' && <ListEditor table="lead_sources" title="Источники сделок" extra={[{ key: 'kind', label: 'Тип', options: [['manual', 'Вручную'], ['phone', 'Телефон'], ['chat', 'Чат'], ['form', 'Форма'], ['email', 'Почта'], ['api', 'API'], ['import', 'Импорт']] }]} />}
        {tab === 'loss' && <ListEditor table="loss_reasons" title="Причины отказа" />}
        {tab === 'types' && <ListEditor table="task_types" title="Типы задач" extra={[{ key: 'color', label: 'Цвет', type: 'color' }]} />}
        {tab === 'products' && <ListEditor table="products" title="Товары" extra={[{ key: 'sku', label: 'Артикул' }, { key: 'price', label: 'Цена', type: 'number' }]} />}
      </AdminOnly>
    </SettingsShell>
  );
}

export function TagsSettings() {
  const router = useRouter();
  const [entity, setEntity] = useState('lead');
  const [tags, setTags] = useState<any[]>([]);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    const { data } = await sb().from('tags').select('*').eq('entity', entity).order('name');
    setTags(data ?? []);
    const { data: et } = await sb().from('entity_tags').select('tag_id').eq('entity', entity).limit(100000);
    const c: Record<number, number> = {};
    (et ?? []).forEach((r: any) => (c[r.tag_id] = (c[r.tag_id] ?? 0) + 1));
    setCounts(c);
  }, [entity]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <SettingsShell title="Управление тегами">
      <AdminOnly>
        <Tabs tabs={[['lead', 'Сделки'], ['contact', 'Контакты'], ['company', 'Компании']]} value={entity} onChange={setEntity} />
        <Input placeholder="Найти тег" value={q} onChange={(e) => setQ(e.target.value)} />
        <Card>
          {tags.filter((t) => t.name.toLowerCase().includes(q.toLowerCase())).map((t) => (
            <div key={t.id} className="flex items-center gap-2 border-b py-1.5">
              <Input defaultValue={t.name} onBlur={async (e) => { await sb().from('tags').update({ name: e.target.value }).eq('id', t.id); router.refresh(); }} />
              <span className="w-20 text-right text-sm text-amo-muted">{counts[t.id] ?? 0}</span>
              <button className="text-red-500" onClick={async () => { if (await amoConfirm('Удалить тег у всех записей?')) { await sb().from('tags').delete().eq('id', t.id); load(); router.refresh(); } }}>×</button>
            </div>
          ))}
        </Card>
      </AdminOnly>
    </SettingsShell>
  );
}

export function ApiSettings() {
  const { toast, toastNode } = useToast();
  const [keys, setKeys] = useState<any[]>([]);
  const [hooks, setHooks] = useState<any[]>([]);
  const [newKey, setNewKey] = useState('');
  const [hook, setHook] = useState<{ url: string; events: string[] }>({ url: '', events: ['lead.created', 'lead.stage_changed'] });
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([sb().from('api_keys').select('id,name,prefix,created_at,last_used_at'), sb().from('webhooks').select('*')]);
    setKeys(a.data ?? []);
    setHooks(b.data ?? []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  async function createKey() {
    const name = prompt('Название ключа (например: Сайт, Форма Tilda, АТС)');
    if (!name) return;
    const r = await fetch('/api/admin/api-keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    const j = await r.json();
    if (!r.ok) return toast(j.error, true);
    setNewKey(j.key);
    load();
  }
  async function addHook() {
    const { error } = await sb().from('webhooks').insert(hook);
    if (error) return toast(error.message, true);
    setHook({ url: '', events: hook.events });
    load();
  }
  const EVENTS = ['lead.created', 'lead.updated', 'lead.stage_changed', 'lead.deleted', 'contact.created', 'contact.updated', 'task.created', 'task.completed', 'message.incoming', 'message.outgoing', 'call.created'];
  return (
    <SettingsShell title="API и вебхуки">
      <AdminOnly>
        <Card title="API ключи" actions={<Button variant="primary" onClick={createKey}>+ Создать ключ</Button>}>
          {newKey && (
            <div className="mb-3 rounded bg-lime-50 p-3 text-sm">
              Скопируйте ключ — он показывается один раз: <code className="select-all font-bold">{newKey}</code>
            </div>
          )}
          {keys.map((k) => (
            <div key={k.id} className="flex items-center justify-between border-b py-2 text-sm">
              <span><b>{k.name}</b> · {k.prefix}… · создан {dt(k.created_at)} · исп. {dt(k.last_used_at) || 'никогда'}</span>
              <button className="text-red-500" onClick={async () => { await sb().from('api_keys').delete().eq('id', k.id); load(); }}>Удалить</button>
            </div>
          ))}
          <div className="mt-4 space-y-1 rounded bg-gray-50 p-3 text-xs">
            <div><b>Создать сделку (форма сайта, лендинг):</b> POST <code>{base}/api/v1/leads</code> · Header <code>x-api-key</code></div>
            <div>JSON: {'{ "name", "price", "pipeline_id", "stage_id", "contact": {"name","phone","email"}, "company", "tags": [], "custom": {}, "utm": {"utm_source": ""}, "note" }'}</div>
            <div><b>Звонки (любая АТС):</b> POST <code>{base}/api/v1/calls</code> · {'{ "direction": "in|out", "phone", "duration", "status", "recording_url", "user_email", "external_id" }'}</div>
            <div><b>Чтение:</b> GET <code>{base}/api/v1/leads?id=…</code>, <code>/api/v1/contacts?phone=…</code></div>
          </div>
        </Card>
        <Card title="Исходящие вебхуки">
          {hooks.map((h) => (
            <div key={h.id} className="flex items-center justify-between border-b py-2 text-sm">
              <span><code>{h.url}</code> · {h.events.join(', ')}</span>
              <div className="flex gap-3">
                <Checkbox label="Активен" checked={h.is_active} onChange={async (e) => { await sb().from('webhooks').update({ is_active: e.target.checked }).eq('id', h.id); load(); }} />
                <button className="text-red-500" onClick={async () => { await sb().from('webhooks').delete().eq('id', h.id); load(); }}>×</button>
              </div>
            </div>
          ))}
          <div className="mt-3 space-y-2">
            <Input placeholder="https://example.com/hook" value={hook.url} onChange={(e) => setHook({ ...hook, url: e.target.value })} />
            <div className="flex flex-wrap gap-3">
              {EVENTS.map((ev) => (
                <Checkbox key={ev} label={ev} checked={hook.events.includes(ev)} onChange={() => setHook({ ...hook, events: hook.events.includes(ev) ? hook.events.filter((x) => x !== ev) : [...hook.events, ev] })} />
              ))}
            </div>
            <Button variant="primary" disabled={!hook.url} onClick={addHook}>Добавить вебхук</Button>
          </div>
        </Card>
      </AdminOnly>
      {toastNode}
    </SettingsShell>
  );
}

export function ProfileSettings() {
  const refs = useRefs();
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [p, setP] = useState<any>({ ...refs.me });
  const [pass, setPass] = useState('');
  async function save() {
    const { error } = await sb()
      .from('profiles')
      .update({ full_name: p.full_name, phone: p.phone, language: p.language, note: p.note, notify_tasks: p.notify_tasks, notify_unsorted: p.notify_unsorted })
      .eq('id', refs.me.id);
    if (pass) {
      const r = await sb().auth.updateUser({ password: pass });
      if (r.error) return toast(r.error.message, true);
      setPass('');
    }
    toast(error ? error.message : 'Сохранено', !!error);
    router.refresh();
  }
  async function avatar(f: File) {
    const path = `avatars/${refs.me.id}_${Date.now()}`;
    const { error } = await sb().storage.from('crm-files').upload(path, f);
    if (error) return toast(error.message, true);
    const { data } = await sb().storage.from('crm-files').createSignedUrl(path, 60 * 60 * 24 * 365 * 5);
    await sb().from('profiles').update({ avatar_url: data?.signedUrl }).eq('id', refs.me.id);
    setP({ ...p, avatar_url: data?.signedUrl });
  }
  async function signOutAll() {
    await sb().auth.signOut({ scope: 'global' });
    router.push('/login');
  }
  return (
    <SettingsShell title="Настройки профиля" actions={<Button variant="primary" onClick={save}>Сохранить</Button>}>
      <Card>
        <div className="flex gap-8">
          <label className="cursor-pointer">
            {p.avatar_url ? <img src={p.avatar_url} alt="" className="h-28 w-28 rounded-full object-cover" /> : <div className="flex h-28 w-28 items-center justify-center rounded-full bg-sky-200 text-3xl">{p.full_name?.[0]}</div>}
            <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && avatar(e.target.files[0])} />
          </label>
          <div className="grid max-w-md flex-1 gap-3">
            <Field label="ID пользователя"><code className="text-xs">{refs.me.id}</code></Field>
            <Field label="Тема оформления">
              <Select
                value={typeof window !== 'undefined' && localStorage.getItem('crm-theme') === 'light' ? 'light' : 'dark'}
                onChange={(e) => {
                  try { localStorage.setItem('crm-theme', e.target.value); } catch {}
                  document.documentElement.classList.toggle('theme-dark', e.target.value === 'dark');
                }}
                options={[['dark', 'Темная (как в amoCRM)'], ['light', 'Светлая']]}
              />
            </Field>
            <Field label="Language / Язык"><Select value={p.language} onChange={(e) => setP({ ...p, language: e.target.value })} options={[['ru', 'Русский'], ['kk', 'Қазақша'], ['en', 'English']]} /></Field>
            <Field label="Имя"><Input value={p.full_name} onChange={(e) => setP({ ...p, full_name: e.target.value })} /></Field>
            <Field label="Телефон"><Input value={p.phone ?? ''} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
            <Field label="Email"><Input value={p.email ?? ''} disabled /></Field>
            <Field label="Новый пароль"><Input type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
            <Field label="Примечание"><Input value={p.note ?? ''} onChange={(e) => setP({ ...p, note: e.target.value })} /></Field>
            <Checkbox label="Уведомлять о новых задачах" checked={p.notify_tasks} onChange={(e) => setP({ ...p, notify_tasks: e.target.checked })} />
            <Checkbox label="Получать уведомления о новом неразобранном" checked={p.notify_unsorted} onChange={(e) => setP({ ...p, notify_unsorted: e.target.checked })} />
          </div>
        </div>
      </Card>
      <Card title="Безопасность" actions={<Button onClick={signOutAll}>Выйти на всех устройствах</Button>}>
        <p className="text-sm text-amo-muted">Двухэтапную проверку (TOTP) можно включить в Supabase Auth → MFA. Сеансы завершаются кнопкой выше.</p>
      </Card>
      {toastNode}
    </SettingsShell>
  );
}
