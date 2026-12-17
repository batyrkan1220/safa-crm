'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { amoConfirm } from '@/lib/confirm';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { d } from '@/lib/format';
import type { Profile, RoleDef, StageRights, UserGroup } from '@/lib/types';
import { RightsEditor, defaultRights, type Rights } from './RightsEditor';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { AdminOnly } from './SettingsShell';
import { Button, Dropdown, Input, MenuItem, Modal, Select, Toggle, useToast } from '../ui';
import { IconDots, IconSearch } from '../icons';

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
                <MenuItem onClick={() => { close(); setRolesOpen(true); }}>Роли</MenuItem>
                <MenuItem onClick={() => { close(); router.push('/stats/events'); }}>Мониторинг активности</MenuItem>
              </>
            )}
          </Dropdown>
          <Button variant="primary" className="uppercase" onClick={() => setEdit({ is_active: true, role_id: roles.find((r) => r.name === 'Менеджер')?.id ?? null })}>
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
                  <button onClick={() => setEdit({ ...u })} className="hover:underline">
                    {r ? r.name : <Dots rights={u.rights} ent={ent} />}
                  </button>
                );
              const denied = Object.keys((r ? r.stage_rights : u.stage_rights) ?? {}).length;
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
                  <td>{isAdmin(u) || !denied ? '' : <span className="text-amo-blue">● {denied}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <UserPanel user={edit} onClose={() => setEdit(null)} groups={groups} roles={roles} onSaved={() => { setEdit(null); reload(); }} toast={toast} />

      <GroupsModal open={groupsOpen} onClose={() => setGroupsOpen(false)} groups={groups} users={users} onChanged={reload} />

      <RolesModal open={rolesOpen} onClose={() => setRolesOpen(false)} roles={roles} users={users} onChanged={reload} />
      {toastNode}
    </AdminOnly>
  );
}

/** Рөлсіз пайдаланушы үшін — 5 түсті нүкте (amo кестесіндегідей) */
function Dots({ rights, ent }: { rights: any; ent: string }) {
  const color: Record<string, string> = { none: '#f37575', own: '#ffc34d', group: '#4c8bf7', all: '#8bc34a' };
  if (!rights) return <span className="text-amo-muted">—</span>;
  return (
    <span className="inline-flex gap-0.5">
      {['add', 'view', 'edit', 'delete', 'export'].map((a) => (
        <span key={a} className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color[rights?.[ent]?.[a] ?? 'all'] }} />
      ))}
    </span>
  );
}

/** Пайдаланушы карточкасы — оң жақтан шығатын панель (amo-дағыдай) */
function UserPanel({ user, onClose, groups, roles, onSaved, toast }: { user: any; onClose: () => void; groups: UserGroup[]; roles: RoleDef[]; onSaved: () => void; toast: (t: string, e?: boolean) => void }) {
  const [u, setU] = useState<any>(null);
  const [roleId, setRoleId] = useState<number | null>(null);
  const [rights, setRights] = useState<Rights>(defaultRights());
  const [stageRights, setStageRights] = useState<StageRights>({});
  useEffect(() => {
    if (!user) return setU(null);
    setU({ ...user });
    const r = roles.find((x) => x.id === user.role_id);
    setRoleId(user.role_id ?? null);
    setRights(JSON.parse(JSON.stringify(r?.rights ?? user.rights ?? defaultRights())));
    setStageRights(JSON.parse(JSON.stringify(r?.stage_rights ?? user.stage_rights ?? {})));
  }, [user, roles]);
  if (!u) return null;
  const role = roles.find((r) => r.id === roleId);

  function pickRole(r: RoleDef | null) {
    setRoleId(r?.id ?? null);
    if (r) {
      setRights(JSON.parse(JSON.stringify(r.rights ?? {})));
      setStageRights(JSON.parse(JSON.stringify(r.stage_rights ?? {})));
    }
  }
  // Слайдерді өзгерткенде amo-дағыдай «Свои права» таңдалады
  const own = (fn: () => void) => {
    if (roleId) setRoleId(null);
    fn();
  };

  async function saveAsRole() {
    const name = prompt('Название роли');
    if (!name) return;
    const { data, error } = await sb().from('roles').insert({ name, rights, stage_rights: stageRights, sort: roles.length }).select('id').single();
    if (error) return toast(error.message, true);
    setRoleId(data.id);
    toast(`Роль «${name}» сохранена`);
  }

  async function save() {
    const isAdm = !!role?.is_admin;
    const enumRole = isAdm ? 'admin' : Object.values(rights ?? {}).some((x: any) => x?.view === 'group') ? 'rop' : 'manager';
    const body: any = {
      full_name: u.full_name,
      phone: u.phone,
      group_id: u.group_id || null,
      is_active: u.is_active,
      role: enumRole,
      role_id: roleId,
      rights: roleId ? null : rights,
      stage_rights: roleId ? null : stageRights,
      deactivated_at: u.is_active ? null : new Date().toISOString(),
    };
    if (!u.id) {
      const res = await fetch('/api/admin/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, email: u.email, password: u.password }) });
      const j = await res.json();
      if (!res.ok) return toast(j.error, true);
    } else {
      const { error } = await sb().from('profiles').update(body).eq('id', u.id);
      if (error) return toast(error.message, true);
      if (u.password) {
        const res = await fetch('/api/admin/users', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: u.id, password: u.password }) });
        if (!res.ok) return toast((await res.json()).error, true);
      }
    }
    toast('Сохранено');
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onMouseDown={onClose}>
      <div className="h-full w-[780px] max-w-[calc(100vw-65px)] overflow-y-auto bg-amo-bg" onMouseDown={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-20 flex h-16 items-center justify-end gap-3 border-b bg-white px-6">
          <Button variant="ghost" onClick={onClose}>Отменить</Button>
          <Button variant="primary" onClick={save}>Сохранить</Button>
        </div>
        <div className="space-y-6 p-8">
          <div className="flex gap-8 rounded border bg-white p-6">
            <div className="flex h-32 w-32 shrink-0 items-center justify-center overflow-hidden rounded-full bg-sky-100 text-4xl text-sky-700">
              {u.avatar_url ? <img src={u.avatar_url} alt="" className="h-full w-full object-cover" /> : (u.full_name?.[0] ?? '+')}
            </div>
            <div className="grid flex-1 grid-cols-[100px_1fr] items-center gap-3 text-sm">
              <span>Активность</span>
              <span><Toggle checked={!!u.is_active} onChange={(v) => setU({ ...u, is_active: v })} /></span>
              <span>Имя</span>
              <Input value={u.full_name ?? ''} onChange={(e) => setU({ ...u, full_name: e.target.value })} />
              <span>Email</span>
              <Input value={u.email ?? ''} disabled={!!u.id} onChange={(e) => setU({ ...u, email: e.target.value })} />
              <span>Пароль</span>
              <Input type="password" placeholder={u.id ? 'Оставьте пустым, чтобы не менять' : ''} value={u.password ?? ''} onChange={(e) => setU({ ...u, password: e.target.value })} />
              <span>Телефон</span>
              <Input value={u.phone ?? ''} onChange={(e) => setU({ ...u, phone: e.target.value })} />
              <span>Группа</span>
              <Select value={u.group_id ?? ''} onChange={(e) => setU({ ...u, group_id: e.target.value ? Number(e.target.value) : null })} placeholder="Без группы" options={groups.map((g) => [g.id, g.name])} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-0">
            {roles.map((r) => (
              <button key={r.id} onClick={() => pickRole(r)} className={clsx('-ml-px border px-4 py-2 text-sm font-semibold', roleId === r.id ? 'relative z-10 border-amo-blue bg-white text-amo-text' : 'border-amo-border bg-white/60 text-amo-muted hover:text-amo-text')}>
                {r.is_admin && '♛ '}{r.name}
              </button>
            ))}
            <button onClick={() => pickRole(null)} className={clsx('-ml-px border px-4 py-2 text-sm font-semibold', roleId === null ? 'relative z-10 border-amo-blue bg-white' : 'border-amo-border bg-white/60 text-amo-muted')}>
              Свои права
            </button>
            {roleId === null && <button onClick={saveAsRole} className="ml-4 text-sm text-amo-link underline">Сохранить как роль</button>}
          </div>

          {role?.is_admin ? (
            <div className="rounded border bg-white p-6 text-sm text-amo-muted">Администратор имеет полный доступ ко всем разделам, данным и настройкам.</div>
          ) : (
            <RightsEditor rights={rights} stageRights={stageRights} onChange={(r) => own(() => setRights(r))} onStageChange={(s) => own(() => setStageRights(s))} />
          )}
        </div>
      </div>
    </div>
  );
}

/** «Управление группами пользователей» — amo-дағыдай: атаулар, 🗑, бос өріс арқылы қосу */
function GroupsModal({ open, onClose, groups, users, onChanged }: { open: boolean; onClose: () => void; groups: UserGroup[]; users: Profile[]; onChanged: () => void }) {
  const [draft, setDraft] = useState<UserGroup[]>([]);
  const [removed, setRemoved] = useState<number[]>([]);
  const [newName, setNewName] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (open) {
      setDraft(groups.map((g) => ({ ...g })));
      setRemoved([]);
      setNewName('');
      setErr('');
    }
  }, [open, groups]);
  function del(g: UserGroup) {
    const n = users.filter((u) => u.group_id === g.id).length;
    if (n) return setErr(`В группе «${g.name}» ${n} польз. — сначала перенесите их в другую группу`);
    setRemoved([...removed, g.id]);
    setDraft(draft.filter((x) => x.id !== g.id));
  }
  async function save() {
    const supabase = sb();
    for (const id of removed) await supabase.from('user_groups').delete().eq('id', id);
    for (const [i, g] of draft.entries()) await supabase.from('user_groups').update({ name: g.name, sort: i }).eq('id', g.id);
    if (newName.trim()) await supabase.from('user_groups').insert({ name: newName.trim(), sort: draft.length });
    onClose();
    onChanged();
  }
  return (
    <Modal open={open} onClose={onClose} title="Управление группами пользователей" width={420}>
      <div className="space-y-2">
        {draft.map((g, i) => (
          <div key={g.id} className="flex items-center gap-2">
            <Input value={g.name} onChange={(e) => setDraft(draft.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x)))} />
            {i > 0 ? <button className="text-red-500" onClick={() => del(g)}>🗑</button> : <span className="w-5" />}
          </div>
        ))}
        <div className="flex items-center gap-2">
          <Input placeholder="Название группы" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <span className="w-5" />
        </div>
      </div>
      {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
      <div className="mt-5 flex gap-2">
        <Button onClick={save}>Сохранить</Button>
        <Button variant="ghost" onClick={onClose}>Отменить</Button>
      </div>
    </Modal>
  );
}

/** Рөлдер тізімі: атауын өзгерту, жою */
function RolesModal({ open, onClose, roles, users, onChanged }: { open: boolean; onClose: () => void; roles: RoleDef[]; users: Profile[]; onChanged: () => void }) {
  const [err, setErr] = useState('');
  async function rename(r: RoleDef, name: string) {
    if (name && name !== r.name) await sb().from('roles').update({ name }).eq('id', r.id);
    onChanged();
  }
  async function remove(r: RoleDef) {
    const n = users.filter((u) => u.role_id === r.id).length;
    if (n) return setErr(`Роль «${r.name}» назначена ${n} польз.`);
    if (!(await amoConfirm(`Удалить роль «${r.name}»?`))) return;
    await sb().from('roles').delete().eq('id', r.id);
    onChanged();
  }
  return (
    <Modal open={open} onClose={onClose} title="Роли" width={480}>
      <p className="mb-3 text-sm text-amo-muted">Новая роль создается в карточке пользователя: «Свои права» → «Сохранить как роль».</p>
      <div className="space-y-2">
        {roles.map((r) => (
          <div key={r.id} className="flex items-center gap-2">
            <Input defaultValue={r.name} disabled={r.is_admin} onBlur={(e) => rename(r, e.target.value.trim())} />
            <span className="w-16 text-right text-xs text-amo-muted">{users.filter((u) => u.role_id === r.id).length} польз.</span>
            {!r.is_admin && <button className="text-red-500" onClick={() => remove(r)}>🗑</button>}
          </div>
        ))}
      </div>
      {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
    </Modal>
  );
}
