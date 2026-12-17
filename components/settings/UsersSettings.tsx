'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { d } from '@/lib/format';
import type { Profile, RoleDef, Scope, UserGroup } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { AdminOnly } from './SettingsShell';
import { Button, Checkbox, Dropdown, Field, Input, MenuItem, Modal, Select, useToast } from '../ui';
import { IconDots, IconSearch } from '../icons';

const ENTITIES: [string, string][] = [['lead', 'Сделки'], ['contact', 'Контакты'], ['company', 'Компании'], ['task', 'Задачи']];
const ACTIONS: [string, string][] = [['view', 'Просмотр'], ['add', 'Создание'], ['edit', 'Редактирование'], ['delete', 'Удаление'], ['export', 'Экспорт']];
const SCOPES: [Scope, string, string][] = [
  ['all', 'Полный доступ', 'bg-lime-200'],
  ['group', 'Группа', 'bg-sky-200'],
  ['own', 'Только свои', 'bg-amber-200'],
  ['none', 'Запрещено', 'bg-red-200'],
];
const EXTRA: [string, string][] = [
  ['analytics', 'Доступ к аналитике'],
  ['imbox_all', 'Видит все беседы imBox'],
  ['files', 'Доступ к файлам'],
  ['settings', 'Доступ к настройкам'],
];
const PRESETS: [string, string][] = [
  ['active', 'Активные пользователи'],
  ['inactive', 'Неактивные пользователи'],
  ['all', 'Все пользователи'],
  ['admin', 'Администратор'],
  ['free', 'Бесплатные пользователи'],
];

/** Пользователи — amoCRM-дегідей: кесте, сүзгі, «...» (Настройка групп, Роли), пайдаланушы карточкасы, рөл редакторы */
export function UsersSettings() {
  const refs = useRefs();
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [users, setUsers] = useState<Profile[]>(refs.profiles);
  const [groups, setGroups] = useState<UserGroup[]>(refs.groups);
  const [roles, setRoles] = useState<RoleDef[]>(refs.roles);
  const [preset, setPreset] = useState('active');
  const [fGroups, setFGroups] = useState<number[]>([]);
  const [fRoles, setFRoles] = useState<number[]>([]);
  const [q, setQ] = useState('');
  const [panel, setPanel] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [role, setRole] = useState<RoleDef | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    const supabase = sb();
    const [u, g, r] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at'),
      supabase.from('user_groups').select('*').order('sort'),
      supabase.from('roles').select('*').order('sort'),
    ]);
    setUsers(u.data ?? []);
    setGroups(g.data ?? []);
    setRoles(r.data ?? []);
    router.refresh();
  }, [router]);

  useEffect(() => {
    const h = (e: MouseEvent) => panelRef.current && !panelRef.current.contains(e.target as Node) && setPanel(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const roleOf = (u: Profile) => roles.find((r) => r.id === u.role_id);
  const isAdmin = (u: Profile) => u.role === 'admin' || !!roleOf(u)?.is_admin;
  const shown = users.filter(
    (u) =>
      (preset === 'active' ? u.is_active : preset === 'inactive' ? !u.is_active : preset === 'admin' ? isAdmin(u) : preset === 'free' ? u.is_free : true) &&
      (!fGroups.length || fGroups.includes(u.group_id ?? -1)) &&
      (!fRoles.length || fRoles.includes(u.role_id ?? -1)) &&
      (u.full_name + (u.email ?? '')).toLowerCase().includes(q.toLowerCase()),
  );

  async function saveUser() {
    const r = roles.find((x) => x.id === Number(edit.role_id));
    const enumRole = r?.is_admin ? 'admin' : r && Object.values(r.rights ?? {}).some((x: any) => x?.view === 'group') ? 'rop' : 'manager';
    if (!edit.id) {
      const res = await fetch('/api/admin/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...edit, role: enumRole }) });
      const j = await res.json();
      if (!res.ok) return toast(j.error, true);
    } else {
      const { error } = await sb()
        .from('profiles')
        .update({
          full_name: edit.full_name,
          phone: edit.phone,
          role: enumRole,
          role_id: edit.role_id || null,
          group_id: edit.group_id || null,
          is_active: edit.is_active,
          is_free: edit.is_free,
          deactivated_at: edit.is_active ? null : new Date().toISOString(),
        })
        .eq('id', edit.id);
      if (error) return toast(error.message, true);
      if (edit.password) {
        const res = await fetch('/api/admin/users', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: edit.id, password: edit.password }) });
        if (!res.ok) return toast((await res.json()).error, true);
      }
    }
    setEdit(null);
    toast('Сохранено');
    reload();
  }

  return (
    <AdminOnly>
      <div className="sticky top-0 z-30 flex h-16 items-center border-b border-amo-border bg-white">
        <a href="/settings" className="flex h-full items-center border-r px-6 text-xl">☰</a>
        <div className="relative flex h-full flex-1 items-center gap-2 px-4" ref={panelRef}>
          <IconSearch size={18} className="text-amo-muted" />
          <input className="flex-1 outline-none" placeholder="Поиск и фильтр" value={q} onFocus={() => setPanel(true)} onChange={(e) => setQ(e.target.value)} />
          <span className="text-sm text-amo-muted">{shown.length} польз.</span>
          {panel && (
            <div className="absolute left-0 top-16 z-40 flex w-[640px] rounded-b border bg-white shadow-xl">
              <div className="w-56 border-r py-2">
                {PRESETS.map(([k, l]) => (
                  <button key={k} onClick={() => { setPreset(k); setPanel(false); }} className={clsx('block w-full px-5 py-2.5 text-left text-sm hover:bg-gray-50', preset === k && 'font-semibold text-amo-blue')}>
                    {l}
                  </button>
                ))}
              </div>
              <div className="flex-1 space-y-2 p-4">
                <MultiSelect placeholder="Все группы" options={groups.map((g) => [g.id, g.name])} value={fGroups} onChange={setFGroups} />
                <MultiSelect placeholder="Все роли" options={roles.map((r) => [r.id, r.name])} value={fRoles} onChange={setFRoles} />
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 px-4">
          <Dropdown trigger={<button className="p-2 text-amo-muted"><IconDots /></button>}>
            {(close) => (
              <>
                <MenuItem onClick={() => { close(); setGroupsOpen(true); }}>Настройка групп</MenuItem>
                <MenuItem onClick={() => { close(); setRolesOpen(true); }}>Роли и права доступа</MenuItem>
                <MenuItem onClick={() => { close(); router.push('/stats/events'); }}>Мониторинг активности</MenuItem>
              </>
            )}
          </Dropdown>
          <Button variant="primary" className="uppercase" onClick={() => setEdit({ is_active: true, role_id: roles.find((r) => r.name === 'Менеджер')?.id })}>
            Добавить
          </Button>
        </div>
      </div>

      <div className="p-4">
        <table className="amo-table">
          <thead>
            <tr>
              <th>Имя</th><th>Группа</th><th>E-mail</th><th>Дата добавления / деактивации</th>
              <th>Сделки</th><th>Контакты</th><th>Компании</th><th>Задачи</th><th>Этапы</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => {
              const r = roleOf(u);
              const cell = (ent: string) =>
                isAdmin(u) ? <span className="text-lime-600">Администратор</span> : (
                  <button onClick={() => r && setRole(r)} className="hover:underline">
                    {r?.name ?? '—'}
                    <span className="ml-1 text-[11px] text-amo-muted">{SCOPES.find(([k]) => k === (r?.rights?.[ent] as any)?.view)?.[1] ?? ''}</span>
                  </button>
                );
              const denied = Object.values(r?.stage_rights ?? {}).filter((x) => x !== 'all').length;
              return (
                <tr key={u.id}>
                  <td><button className="text-amo-link hover:underline" onClick={() => setEdit({ ...u })}>{u.full_name}</button>{u.is_away && <span className="ml-1 text-xs text-amo-muted">(отсутствует)</span>}</td>
                  <td>{groups.find((g) => g.id === u.group_id)?.name ?? '—'}</td>
                  <td>{u.email}</td>
                  <td className={u.is_active ? '' : 'text-red-500'}>{d(u.created_at)}{u.deactivated_at ? ' / ' + d(u.deactivated_at) : ''}</td>
                  <td>{cell('lead')}</td>
                  <td>{cell('contact')}</td>
                  <td>{cell('company')}</td>
                  <td>{cell('task')}</td>
                  <td>{isAdmin(u) ? 'Все' : denied ? `Ограничено: ${denied}` : 'Все'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? edit.full_name : 'Новый пользователь'} width={620}>
        {edit && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Имя"><Input value={edit.full_name ?? ''} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></Field>
            <Field label="Телефон"><Input value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
            <Field label="Email (логин)"><Input value={edit.email ?? ''} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
            <Field label={edit.id ? 'Новый пароль (необязательно)' : 'Пароль'}><Input type="password" value={edit.password ?? ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></Field>
            <Field label="Группа"><Select value={edit.group_id ?? ''} onChange={(e) => setEdit({ ...edit, group_id: e.target.value ? Number(e.target.value) : null })} placeholder="Без группы" options={groups.map((g) => [g.id, g.name])} /></Field>
            <Field label="Роль (права доступа)"><Select value={edit.role_id ?? ''} onChange={(e) => setEdit({ ...edit, role_id: e.target.value ? Number(e.target.value) : null })} options={roles.map((r) => [r.id, r.name])} /></Field>
            <Checkbox label="Активен" checked={!!edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} />
            <Checkbox label="Бесплатный пользователь" checked={!!edit.is_free} onChange={(e) => setEdit({ ...edit, is_free: e.target.checked })} />
            <div className="col-span-2 flex gap-2 pt-2">
              <Button variant="primary" onClick={saveUser}>Сохранить</Button>
              <Button variant="ghost" onClick={() => setEdit(null)}>Отмена</Button>
              {edit.role_id && <Button variant="link" className="ml-auto" onClick={() => setRole(roles.find((r) => r.id === Number(edit.role_id)) ?? null)}>Права роли →</Button>}
            </div>
          </div>
        )}
      </Modal>

      <GroupsModal open={groupsOpen} onClose={() => setGroupsOpen(false)} groups={groups} users={users} onChanged={reload} />

      <Modal open={rolesOpen} onClose={() => setRolesOpen(false)} title="Роли" width={560}>
        <div className="space-y-1">
          {roles.map((r) => (
            <div key={r.id} className="flex items-center justify-between border-b py-2">
              <button className="text-amo-link hover:underline" onClick={() => setRole(r)}>{r.name}</button>
              <span className="text-xs text-amo-muted">{users.filter((u) => u.role_id === r.id).length} польз.{r.is_admin ? ' · полный доступ' : ''}</span>
            </div>
          ))}
          <Button
            className="mt-3"
            onClick={() => setRole({ id: 0, name: 'Новая роль', is_admin: false, sort: roles.length, stage_rights: {}, rights: Object.fromEntries(ENTITIES.map(([e]) => [e, Object.fromEntries(ACTIONS.map(([a]) => [a, 'own']))])) as any })}
          >
            + Добавить роль
          </Button>
        </div>
      </Modal>

      <RoleEditor role={role} onClose={() => setRole(null)} onSaved={() => { setRole(null); reload(); }} usersCount={role ? users.filter((u) => u.role_id === role.id).length : 0} />
      {toastNode}
    </AdminOnly>
  );
}

function GroupsModal({ open, onClose, groups, users, onChanged }: { open: boolean; onClose: () => void; groups: UserGroup[]; users: Profile[]; onChanged: () => void }) {
  const [draft, setDraft] = useState<UserGroup[]>([]);
  const [removed, setRemoved] = useState<number[]>([]);
  useEffect(() => {
    if (open) {
      setDraft(groups.map((g) => ({ ...g })));
      setRemoved([]);
    }
  }, [open, groups]);
  async function save() {
    const supabase = sb();
    for (const id of removed) await supabase.from('user_groups').delete().eq('id', id);
    for (const [i, g] of draft.entries()) {
      if (g.id > 0) await supabase.from('user_groups').update({ name: g.name, color: g.color, sort: i }).eq('id', g.id);
      else if (g.name.trim()) await supabase.from('user_groups').insert({ name: g.name, color: g.color, sort: i });
    }
    onClose();
    onChanged();
  }
  const move = (i: number, dir: -1 | 1) => {
    const n = [...draft];
    const j = i + dir;
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j], n[i]];
    setDraft(n);
  };
  return (
    <Modal open={open} onClose={onClose} title="Настройка групп" width={560}>
      <p className="mb-3 text-sm text-amo-muted">Группы используются в правах «Группа», в распределении заявок, в фильтрах и отчетах.</p>
      <div className="space-y-2">
        {draft.map((g, i) => (
          <div key={g.id || 'n' + i} className="flex items-center gap-2">
            <div className="flex flex-col text-[10px] text-amo-muted">
              <button onClick={() => move(i, -1)}>▲</button>
              <button onClick={() => move(i, 1)}>▼</button>
            </div>
            <input type="color" value={g.color} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} />
            <Input value={g.name} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <span className="w-16 text-right text-xs text-amo-muted">{users.filter((u) => u.group_id === g.id).length} польз.</span>
            <button className="text-red-500" onClick={() => { if (g.id > 0) setRemoved([...removed, g.id]); setDraft(draft.filter((_, j) => j !== i)); }}>🗑</button>
          </div>
        ))}
        <button className="text-sm text-amo-link" onClick={() => setDraft([...draft, { id: -Date.now(), name: '', color: '#99ccfd', sort: draft.length }])}>+ Добавить группу</button>
      </div>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={save}>Сохранить</Button>
        <Button variant="ghost" onClick={onClose}>Отмена</Button>
      </div>
    </Modal>
  );
}

function RoleEditor({ role, onClose, onSaved, usersCount }: { role: RoleDef | null; onClose: () => void; onSaved: () => void; usersCount: number }) {
  const refs = useRefs();
  const [r, setR] = useState<RoleDef | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setR(role ? JSON.parse(JSON.stringify(role)) : null);
    setErr('');
  }, [role]);
  if (!r) return null;
  const scope = (e: string, a: string) => ((r.rights?.[e] as any)?.[a] ?? 'all') as Scope;
  const setScope = (e: string, a: string, v: Scope) => setR({ ...r, rights: { ...r.rights, [e]: { ...(r.rights?.[e] ?? {}), [a]: v } } });
  const setAll = (v: Scope) => setR({ ...r, rights: { ...r.rights, ...Object.fromEntries(ENTITIES.map(([e]) => [e, Object.fromEntries(ACTIONS.map(([a]) => [a, v]))])) } });

  async function save() {
    const row = { name: r!.name, is_admin: r!.is_admin, rights: r!.rights, stage_rights: r!.stage_rights, sort: r!.sort };
    const { error } = r!.id ? await sb().from('roles').update(row).eq('id', r!.id) : await sb().from('roles').insert(row);
    if (error) return setErr(error.message);
    onSaved();
  }
  async function remove() {
    if (usersCount) return setErr(`Роль назначена ${usersCount} пользователям — сначала смените им роль`);
    if (!confirm(`Удалить роль «${r!.name}»?`)) return;
    await sb().from('roles').delete().eq('id', r!.id);
    onSaved();
  }

  return (
    <Modal open onClose={onClose} title="Права доступа" width={860}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Input className="max-w-xs font-semibold" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} />
          <Checkbox label="Администратор (полный доступ ко всему, включая настройки)" checked={r.is_admin} onChange={(e) => setR({ ...r, is_admin: e.target.checked })} />
        </div>
        {!r.is_admin && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-amo-muted">Установить всем:</span>
              {SCOPES.map(([k, l, c]) => (
                <button key={k} onClick={() => setAll(k)} className={clsx('rounded px-2 py-0.5', c)}>{l}</button>
              ))}
            </div>
            <table className="amo-table">
              <thead>
                <tr><th />{ACTIONS.map(([k, l]) => <th key={k}>{l}</th>)}</tr>
              </thead>
              <tbody>
                {ENTITIES.map(([e, el]) => (
                  <tr key={e}>
                    <td className="font-semibold">{el}</td>
                    {ACTIONS.map(([a]) => {
                      const v = scope(e, a);
                      return (
                        <td key={a}>
                          <select value={v} onChange={(ev) => setScope(e, a, ev.target.value as Scope)} className={clsx('w-full rounded px-1 py-1 text-xs', SCOPES.find(([k]) => k === v)?.[2])}>
                            {SCOPES.filter(([k]) => !(a === 'add' && (k === 'own' || k === 'group'))).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="grid grid-cols-2 gap-2">
              {EXTRA.map(([k, l]) => (
                <Checkbox key={k} label={l} checked={!!(r.rights?.extra as any)?.[k]} onChange={(e) => setR({ ...r, rights: { ...r.rights, extra: { ...(r.rights?.extra ?? {}), [k]: e.target.checked } as any } })} />
              ))}
            </div>
            <div>
              <div className="mb-2 font-semibold">Доступ к этапам сделок</div>
              <div className="grid gap-4 md:grid-cols-2">
                {refs.pipelines.map((p) => (
                  <div key={p.id} className="rounded border p-3">
                    <div className="mb-2 text-xs font-bold uppercase text-amo-muted">{p.name}</div>
                    {refs.stagesOf(p.id).map((s) => {
                      const v = r.stage_rights?.[String(s.id)] ?? 'all';
                      return (
                        <div key={s.id} className="flex items-center justify-between gap-2 py-0.5 text-sm">
                          <span className="truncate rounded px-1.5" style={{ background: s.color }}>{s.name}</span>
                          <select value={v} onChange={(e) => setR({ ...r, stage_rights: { ...r.stage_rights, [String(s.id)]: e.target.value as any } })} className={clsx('rounded px-1 text-xs', v === 'all' ? 'bg-lime-200' : v === 'view' ? 'bg-amber-200' : 'bg-red-200')}>
                            <option value="all">Полный доступ</option>
                            <option value="view">Только просмотр</option>
                            <option value="none">Запрещено</option>
                          </select>
                        </div>
                      );
                    })}
                    {refs.stagesOf(p.id).length === 0 && <div className="text-xs text-amo-muted">Нет этапов</div>}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
        {err && <div className="text-sm text-red-600">{err}</div>}
        <div className="flex gap-2">
          <Button variant="primary" disabled={!r.name.trim()} onClick={save}>Сохранить</Button>
          <Button variant="ghost" onClick={onClose}>Отмена</Button>
          {r.id > 0 && <Button variant="ghost" className="ml-auto text-red-500" onClick={remove}>Удалить роль</Button>}
        </div>
      </div>
    </Modal>
  );
}
