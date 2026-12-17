'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { d } from '@/lib/format';
import type { Profile } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { Button, Card, Field, Input, Modal, Select, Tabs, useToast } from '../ui';

const ROLES: [string, string][] = [['admin', 'Администратор'], ['rop', 'РОП'], ['manager', 'Менеджер']];
const ENTITIES: [string, string][] = [['lead', 'Сделки'], ['contact', 'Контакты'], ['company', 'Компании'], ['task', 'Задачи'], ['conversation', 'Беседы'], ['file', 'Файлы']];
const ACTIONS: [string, string][] = [['view', 'Просмотр'], ['add', 'Создание'], ['edit', 'Редактирование'], ['delete', 'Удаление'], ['export', 'Экспорт']];
const SCOPES: [string, string][] = [['all', 'Все'], ['group', 'Группа'], ['own', 'Только свои'], ['none', 'Запрещено']];

export function UsersSettings() {
  const refs = useRefs();
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState<Profile[]>(refs.profiles);
  const [groups, setGroups] = useState(refs.groups);
  const [filter, setFilter] = useState('active');
  const [edit, setEdit] = useState<any>(null);
  const [perms, setPerms] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');

  useEffect(() => {
    sb().from('role_permissions').select('*').then(({ data }: any) => {
      setPerms(Object.fromEntries((data ?? []).map((r: any) => [`${r.role}.${r.entity}.${r.action}`, r.scope])));
    });
  }, []);

  const shown = users.filter((u) =>
    (filter === 'active' ? u.is_active : filter === 'inactive' ? !u.is_active : filter === 'admin' ? u.role === 'admin' : filter === 'free' ? u.is_free : true) &&
    (u.full_name + (u.email ?? '')).toLowerCase().includes(q.toLowerCase()),
  );

  async function saveUser() {
    if (!edit.id) {
      const r = await fetch('/api/admin/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(edit) });
      const j = await r.json();
      if (!r.ok) return toast(j.error, true);
      toast('Пользователь создан');
    } else {
      const { error } = await sb()
        .from('profiles')
        .update({ full_name: edit.full_name, phone: edit.phone, role: edit.role, group_id: edit.group_id || null, is_active: edit.is_active, is_free: edit.is_free, deactivated_at: edit.is_active ? null : new Date().toISOString() })
        .eq('id', edit.id);
      if (error) return toast(error.message, true);
      if (edit.password) {
        const r = await fetch('/api/admin/users', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: edit.id, password: edit.password }) });
        if (!r.ok) return toast((await r.json()).error, true);
      }
    }
    const { data } = await sb().from('profiles').select('*').order('full_name');
    setUsers(data ?? []);
    setEdit(null);
    router.refresh();
  }

  async function addGroup() {
    const name = prompt('Название группы');
    if (!name) return;
    const { data } = await sb().from('user_groups').insert({ name, sort: groups.length }).select().single();
    if (data) setGroups([...groups, data]);
  }
  async function updateGroup(id: number, patch: any) {
    await sb().from('user_groups').update(patch).eq('id', id);
    setGroups(groups.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  }
  async function delGroup(id: number) {
    if (!confirm('Удалить группу?')) return;
    await sb().from('user_groups').delete().eq('id', id);
    setGroups(groups.filter((g) => g.id !== id));
  }
  async function savePerms() {
    const rows = Object.entries(perms).map(([k, scope]) => {
      const [role, entity, action] = k.split('.');
      return { role, entity, action, scope };
    });
    const { error } = await sb().from('role_permissions').upsert(rows);
    toast(error ? error.message : 'Права сохранены', !!error);
  }

  return (
    <SettingsShell title="Пользователи" actions={tab === 'users' && <Button variant="primary" onClick={() => setEdit({ role: 'manager', is_active: true })}>+ Добавить</Button>}>
      <AdminOnly>
        <Tabs tabs={[['users', 'Пользователи'], ['groups', 'Группы'], ['rights', 'Права доступа']]} value={tab} onChange={setTab} />
        {tab === 'users' && (
          <>
            <div className="flex gap-2">
              <Select className="w-64" value={filter} onChange={(e) => setFilter(e.target.value)} options={[['active', 'Активные пользователи'], ['inactive', 'Неактивные пользователи'], ['all', 'Все пользователи'], ['admin', 'Администратор'], ['free', 'Бесплатные пользователи']]} />
              <Input placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <table className="amo-table">
              <thead><tr><th>Имя</th><th>Группа</th><th>E-mail</th><th>Дата добавления / деактивации</th><th>Роль</th><th>Статус</th></tr></thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id} className="cursor-pointer" onClick={() => setEdit({ ...u })}>
                    <td className="text-amo-link">{u.full_name}</td>
                    <td>{groups.find((g) => g.id === u.group_id)?.name ?? '—'}</td>
                    <td>{u.email}</td>
                    <td>{d(u.created_at)}{u.deactivated_at ? ' / ' + d(u.deactivated_at) : ''}</td>
                    <td className={u.role === 'admin' ? 'text-lime-600' : ''}>{ROLES.find(([k]) => k === u.role)?.[1]}</td>
                    <td>{u.is_active ? (u.is_away ? 'Отсутствует' : 'Активен') : 'Неактивен'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {tab === 'groups' && (
          <Card title="Группы пользователей" actions={<Button onClick={addGroup}>+ Группа</Button>}>
            {groups.map((g) => (
              <div key={g.id} className="flex items-center gap-3 border-b py-2">
                <input type="color" value={g.color} onChange={(e) => updateGroup(g.id, { color: e.target.value })} />
                <Input defaultValue={g.name} onBlur={(e) => updateGroup(g.id, { name: e.target.value })} />
                <span className="w-32 text-sm text-amo-muted">{users.filter((u) => u.group_id === g.id).length} польз.</span>
                <button onClick={() => delGroup(g.id)} className="text-red-500">×</button>
              </div>
            ))}
          </Card>
        )}
        {tab === 'rights' && (
          <Card title="Права доступа по ролям" actions={<Button variant="primary" onClick={savePerms}>Сохранить</Button>}>
            <p className="mb-4 text-sm text-amo-muted">Администратор всегда имеет полный доступ. «Только свои» — где пользователь ответственный; «Группа» — записи сотрудников своей группы.</p>
            {(['rop', 'manager'] as const).map((role) => (
              <div key={role} className="mb-6">
                <div className="mb-2 font-semibold">{ROLES.find(([k]) => k === role)?.[1]}</div>
                <table className="amo-table">
                  <thead><tr><th />{ACTIONS.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
                  <tbody>
                    {ENTITIES.map(([e, el]) => (
                      <tr key={e}>
                        <td className="font-semibold">{el}</td>
                        {ACTIONS.map(([a]) => {
                          const key = `${role}.${e}.${a}`;
                          const v = perms[key] ?? 'all';
                          return (
                            <td key={a}>
                              <select value={v} onChange={(ev) => setPerms({ ...perms, [key]: ev.target.value })} className={clsx('rounded px-1 py-0.5 text-xs', v === 'none' ? 'bg-red-100' : v === 'own' ? 'bg-amber-100' : v === 'group' ? 'bg-sky-100' : 'bg-lime-100')}>
                                {SCOPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                              </select>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </Card>
        )}
        <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? edit.full_name : 'Новый пользователь'}>
          {edit && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Имя"><Input value={edit.full_name ?? ''} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></Field>
              <Field label="Телефон"><Input value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
              <Field label="Email"><Input value={edit.email ?? ''} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
              <Field label={edit.id ? 'Новый пароль (необязательно)' : 'Пароль'}><Input type="password" value={edit.password ?? ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></Field>
              <Field label="Роль"><Select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })} options={ROLES} /></Field>
              <Field label="Группа"><Select value={edit.group_id ?? ''} onChange={(e) => setEdit({ ...edit, group_id: e.target.value ? Number(e.target.value) : null })} placeholder="—" options={groups.map((g) => [g.id, g.name])} /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Активен</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!edit.is_free} onChange={(e) => setEdit({ ...edit, is_free: e.target.checked })} /> Бесплатный пользователь</label>
              <div className="col-span-2 flex gap-2 pt-2">
                <Button variant="primary" onClick={saveUser}>Сохранить</Button>
                <Button variant="ghost" onClick={() => setEdit(null)}>Отменить</Button>
              </div>
            </div>
          )}
        </Modal>
      </AdminOnly>
      {toastNode}
    </SettingsShell>
  );
}
