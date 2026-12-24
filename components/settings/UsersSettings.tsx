'use client';
import { DateRangeInput } from '../DateRangePicker';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { amoConfirm } from '@/lib/confirm';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { d, initials } from '@/lib/format';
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

/** Импорттан жасалған қызметкер (уақытша e-mail, кіру рұқсаты жоқ) */
const isImported = (e?: string | null) => !!e && /@import\.ucrm\.kz$/i.test(e);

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
  const [fStatus, setFStatus] = useState<'' | 'active' | 'inactive'>('');
  const [fFrom, setFFrom] = useState('');
  const [fTo, setFTo] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [panel, setPanel] = useState(false);
  const [offboard, setOffboard] = useState<{ ids: string[]; mode: 'deactivate' | 'delete' } | null>(null);
  const [groupFor, setGroupFor] = useState(false);
  const [roleFor, setRoleFor] = useState(false);
  const [pick, setPick] = useState('');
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
      (!fStatus || (fStatus === 'active' ? u.is_active : !u.is_active)) &&
      (!fFrom || (u.created_at ?? '').slice(0, 10) >= fFrom || (u.deactivated_at ?? '').slice(0, 10) >= fFrom) &&
      (!fTo || (u.created_at ?? '').slice(0, 10) <= fTo) &&
      (u.full_name + (u.email ?? '') + (u.phone ?? '')).toLowerCase().includes(q.toLowerCase()),
  );
  const filtersOn = fGroups.length + fRoles.length + (fStatus ? 1 : 0) + (fFrom || fTo ? 1 : 0);
  const presetLabel = PRESETS.find(([k]) => k === preset)?.[1] ?? '';
  const allSel = shown.length > 0 && shown.every((u) => sel.includes(u.id));

  async function bulk(patch: Record<string, unknown>, label: string) {
    const ids = sel.filter((id) => id !== refs.me.id || patch.is_active !== false);
    if (!ids.length) return;
    const { error } = await sb().from('profiles').update(patch).in('id', ids);
    if (error) return toast(error.message, true);
    toast(`${label}: ${ids.length} польз.`);
    setSel([]);
    reload();
  }
  function bulkOffboard(mode: 'deactivate' | 'delete') {
    const ids = sel.filter((id) => id !== refs.me.id && (mode === 'delete' || users.find((u) => u.id === id)?.is_active));
    if (!ids.length) return toast(mode === 'delete' ? 'Нельзя удалить самого себя' : 'Нет активных пользователей для деактивации', true);
    setOffboard({ ids, mode });
  }
  function bulkRole(roleIdV: number) {
    const role = roles.find((x) => x.id === roleIdV);
    if (!role) return;
    const enumRole = role.is_admin ? 'admin' : Object.values(role.rights ?? {}).some((x: any) => x?.view === 'group') ? 'rop' : 'manager';
    bulk({ role_id: role.id, role: enumRole, rights: null, stage_rights: null }, `Роль «${role.name}»`);
  }

  return (
    <AdminOnly>
      <div className="page-head sticky top-0 z-30 flex h-16 items-center border-b border-amo-border bg-white">
        <a href="/settings" title="Настройки" className="flex h-full w-16 shrink-0 items-center justify-center border-r border-amo-border text-xl text-amo-text/70 transition hover:bg-gray-50 hover:text-amo-text">☰</a>
        <div className="relative flex h-full flex-1 items-center gap-2 px-4" ref={panelRef}>
          <IconSearch size={18} className="text-amo-muted" />
          {(preset !== 'active' || filtersOn > 0) && (
            <button onClick={() => { setPreset('active'); setFGroups([]); setFRoles([]); setFStatus(''); setFFrom(''); setFTo(''); }} title="Сбросить фильтр" className="flex shrink-0 items-center gap-1 rounded-md bg-amo-blue/10 px-2 py-1 text-[12.5px] font-medium text-amo-link hover:bg-amo-blue/20">
              {presetLabel}{filtersOn ? ` +${filtersOn}` : ''} <span className="text-amo-muted">×</span>
            </button>
          )}
          <input className="h-full flex-1 bg-transparent text-[14px] outline-none placeholder:text-amo-muted" placeholder="Поиск и фильтр" value={q} onFocus={() => setPanel(true)} onChange={(e) => setQ(e.target.value)} />
          <span className="shrink-0 text-sm text-amo-muted">{shown.length} польз.</span>
          {panel && (
            <div className="modal-pop absolute left-0 top-[64px] z-40 flex w-[min(720px,calc(100vw-100px))] overflow-hidden rounded-b-xl border border-amo-border bg-white shadow-2xl">
              <div className="w-60 shrink-0 border-r border-amo-border py-2">
                {PRESETS.map(([k, l]) => (
                  <button key={k} onClick={() => { setPreset(k); setPanel(false); }} className={clsx('block w-full border-b border-amo-border/60 px-5 py-3 text-left text-sm transition last:border-b-0 hover:bg-gray-50', preset === k ? 'font-semibold text-amo-link' : 'text-amo-text')}>
                    {l}
                  </button>
                ))}
              </div>
              <div className="flex-1 space-y-2.5 p-4">
                <div className="flex items-center gap-2">
                  <span className="w-28 shrink-0 text-[12.5px] text-amo-muted">Дата добавления</span>
                  <div className="flex-1"><DateRangeInput from={fFrom} to={fTo} onChange={(r) => { setFFrom(r.from); setFTo(r.to); }} /></div>
                </div>
                <MultiSelect placeholder="Все группы" options={groups.map((g) => [g.id, g.name])} value={fGroups} onChange={setFGroups} />
                <MultiSelect placeholder="Все роли" options={roles.map((r) => [r.id, r.name])} value={fRoles} onChange={setFRoles} />
                <Select value={fStatus} onChange={(e) => setFStatus(e.target.value as '' | 'active' | 'inactive')} options={[['', 'Активные и неактивные'], ['active', 'Активные пользователи'], ['inactive', 'Неактивные пользователи']]} />
                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="ghost" onClick={() => { setFGroups([]); setFRoles([]); setFStatus(''); setFFrom(''); setFTo(''); }}>Сбросить</Button>
                  <Button variant="primary" onClick={() => setPanel(false)}>Применить</Button>
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 px-4">
          <Dropdown trigger={<button className="flex h-9 w-9 items-center justify-center rounded-lg text-amo-muted transition hover:bg-gray-100 hover:text-amo-text"><IconDots /></button>}>
            {(close) => (
              <>
                <MenuItem onClick={() => { close(); setGroupsOpen(true); }}>Настройка групп</MenuItem>
                <MenuItem onClick={() => { close(); setRolesOpen(true); }}>Роли</MenuItem>
                <MenuItem onClick={() => { close(); router.push('/settings/users/log'); }}>Лог авторизаций</MenuItem>
                <MenuItem onClick={() => { close(); router.push('/stats/events'); }}>Лог активности</MenuItem>
              </>
            )}
          </Dropdown>
          <Button variant="primary" onClick={() => setEdit({ is_active: true, role_id: roles.find((r) => r.name === 'Менеджер')?.id ?? null })}>
            + Добавить
          </Button>
        </div>
      </div>

      <div className="p-4">
        <div className="overflow-x-auto rounded-xl border border-amo-border bg-white">
        <table className="amo-table">
          <thead>
            {sel.length > 0 ? (
              <tr>
                <th className="w-10 !bg-blue-50"><input type="checkbox" checked onChange={() => setSel([])} title="Снять выделение" /></th>
                <th colSpan={9} className="!bg-blue-50 !py-2 !text-sm !font-normal !normal-case !tracking-normal !text-amo-text">
                  {/* amo-дағыдай: белгіленгенде тақырып орнында әрекеттер */}
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-3 font-semibold">Выбрано: {sel.length}</span>
                    {([
                      ['⇄', 'изменить группу', () => { setPick(''); setGroupFor(true); }, false],
                      ['♛', 'назначить роль', () => { setPick(''); setRoleFor(true); }, false],
                      ['●', 'активировать', () => bulk({ is_active: true, deactivated_at: null }, 'Активированы'), false],
                      ['◌', 'деактивировать', () => bulkOffboard('deactivate'), false],
                      ['🗑', 'удалить пользователей', () => bulkOffboard('delete'), true],
                    ] as [string, string, () => void, boolean][]).map(([ic, l, fn, danger]) => (
                      <button key={l} onClick={fn} className={clsx('flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] transition', danger ? 'text-red-500 hover:bg-red-50' : 'text-amo-text/80 hover:bg-white hover:text-amo-text')}>
                        <span className="text-[12px] opacity-70">{ic}</span>{l}
                      </button>
                    ))}
                  </div>
                </th>
              </tr>
            ) : (
              <tr>
                <th className="w-10"><input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? [] : shown.map((u) => u.id))} title="Выбрать все" /></th>
                <th>Имя</th><th>Группа</th><th>E-mail</th><th>Дата добавления / деактивации</th>
                <th>Сделки</th><th>Контакты</th><th>Компании</th><th>Задачи</th><th>Этапы</th>
              </tr>
            )}
          </thead>
          <tbody>
            {shown.map((u) => {
              const r = roleOf(u);
              const denied = Object.keys((r ? r.stage_rights : u.stage_rights) ?? {}).length;
              const open = () => setEdit({ ...u });
              return (
                <tr key={u.id} className={clsx(!u.is_active && 'opacity-60')}>
                  <td><input type="checkbox" checked={sel.includes(u.id)} onChange={() => setSel(sel.includes(u.id) ? sel.filter((x) => x !== u.id) : [...sel, u.id])} /></td>
                  <td>
                    <button className="flex max-w-[240px] items-center gap-2.5 text-left" onClick={open}>
                      {u.avatar_url ? (
                        <img src={u.avatar_url} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amo-blue/[0.12] text-[10.5px] font-semibold text-amo-blue">{initials(u.full_name || u.email || '?')}</span>
                      )}
                      <span className="truncate font-medium text-amo-link hover:underline">{u.full_name}</span>
                    </button>
                  </td>
                  <td>{groups.find((g) => g.id === u.group_id)?.name ?? <span className="text-amo-muted">—</span>}</td>
                  <td className="max-w-[220px] truncate text-amo-text/80">{isImported(u.email) ? <span className="text-amo-muted">из импорта · без доступа</span> : u.email}</td>
                  <td className="tabular-nums">
                    {d(u.created_at)}
                    {u.deactivated_at && <span className="text-red-500"> / {d(u.deactivated_at)}</span>}
                  </td>
                  {isAdmin(u) ? (
                    <td colSpan={4}><button onClick={open} className="font-medium text-lime-600 hover:underline">♛ Администратор</button></td>
                  ) : r ? (
                    <td colSpan={4}><button onClick={open} className="hover:text-amo-link hover:underline">{r.name}</button></td>
                  ) : (
                    ['lead', 'contact', 'company', 'task'].map((ent) => (
                      <td key={ent}><button onClick={open} title="Свои права"><Dots rights={u.rights} ent={ent} /></button></td>
                    ))
                  )}
                  <td>{isAdmin(u) || !denied ? '' : <span className="inline-flex items-center gap-1 text-amo-blue" title="Особые права на этапы"><span className="h-2 w-2 rounded-full bg-amo-blue" />{denied}</span>}</td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr><td colSpan={10} className="py-14 text-center text-amo-muted">Пользователи не найдены</td></tr>
            )}
          </tbody>
        </table>
        </div>
      </div>

      <UserPanel user={edit} users={users} onClose={() => setEdit(null)} groups={groups} roles={roles} onSaved={() => { setEdit(null); reload(); }} toast={toast} />
      <OffboardModal users={users} ids={offboard?.ids ?? null} mode={offboard?.mode ?? 'deactivate'} onClose={() => setOffboard(null)} onDone={() => { toast(offboard?.mode === 'delete' ? 'Пользователи удалены' : 'Пользователи деактивированы'); setOffboard(null); setSel([]); reload(); }} />
      <Modal open={groupFor} onClose={() => setGroupFor(false)} title="Изменить группу" width={440}>
        <div className="space-y-4">
          <Select value={pick} onChange={(e) => setPick(e.target.value)} placeholder="Выберите группу…" options={[['0', 'Без группы'], ...groups.map((g) => [String(g.id), g.name] as [string, string])]} />
          <div className="flex gap-2">
            <Button variant="primary" disabled={!pick} onClick={() => { setGroupFor(false); bulk({ group_id: pick === '0' ? null : Number(pick) }, 'Группа изменена'); }}>Сохранить</Button>
            <Button variant="ghost" onClick={() => setGroupFor(false)}>Отменить</Button>
          </div>
        </div>
      </Modal>
      <Modal open={roleFor} onClose={() => setRoleFor(false)} title="Назначить роль" width={440}>
        <div className="space-y-4">
          <Select value={pick} onChange={(e) => setPick(e.target.value)} placeholder="Выберите роль…" options={roles.map((x) => [String(x.id), x.name] as [string, string])} />
          <div className="flex gap-2">
            <Button variant="primary" disabled={!pick} onClick={() => { setRoleFor(false); bulkRole(Number(pick)); }}>Сохранить</Button>
            <Button variant="ghost" onClick={() => setRoleFor(false)}>Отменить</Button>
          </div>
        </div>
      </Modal>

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
      {(ent === 'task' ? ['view', 'edit', 'delete'] : ['add', 'view', 'edit', 'delete', 'export']).map((a) => (
        <span key={a} className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color[rights?.[ent]?.[a] ?? 'all'] }} />
      ))}
    </span>
  );
}

/** Пайдаланушы карточкасы — оң жақтан шығатын панель (amo-дағыдай) */
function UserPanel({ user, users, onClose, groups, roles, onSaved, toast }: { user: any; users: Profile[]; onClose: () => void; groups: UserGroup[]; roles: RoleDef[]; onSaved: () => void; toast: (t: string, e?: boolean) => void }) {
  const [u, setU] = useState<any>(null);
  const [roleId, setRoleId] = useState<number | null>(null);
  const [rights, setRights] = useState<Rights>(defaultRights());
  const [stageRights, setStageRights] = useState<StageRights>({});
  const [transfer, setTransfer] = useState<string[] | null>(null);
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

  async function save(skipCheck = false) {
    // Белсенді пайдаланушыны сөндіру: алдымен оның деректерін басқаға беру керек
    if (!skipCheck && u.id && user?.is_active && !u.is_active) {
      const o = await ownedOf(u.id);
      if (ownedTotal(o)) return setTransfer([u.id]);
    }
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
    if (u.id && u.is_active && isImported(user?.email) && (isImported(u.email) || !u.email?.trim())) return toast('Сотрудник создан при импорте: укажите его настоящий e-mail и пароль, чтобы дать доступ', true);
    if (u.id && u.is_active && isImported(user?.email) && !u.password) return toast('Задайте пароль для входа сотрудника', true);
    if (!u.id) {
      const res = await fetch('/api/admin/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, email: u.email, password: u.password }) });
      const j = await res.json();
      if (!res.ok) return toast(j.error, true);
    } else {
      const { error } = await sb().from('profiles').update(body).eq('id', u.id);
      if (error) return toast(error.message, true);
      const newEmail = (u.email ?? '').trim().toLowerCase() !== (user?.email ?? '').toLowerCase() ? (u.email ?? '').trim() : '';
      if (u.password || newEmail) {
        const res = await fetch('/api/admin/users', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: u.id, password: u.password || undefined, email: newEmail || undefined }) });
        if (!res.ok) return toast((await res.json()).error, true);
      }
    }
    toast('Сохранено');
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]" onMouseDown={onClose}>
      <div className="slide-in h-full w-[820px] max-w-[calc(100vw-65px)] overflow-y-auto bg-amo-bg shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-20 flex h-16 items-center justify-end gap-3 border-b border-amo-border bg-white px-6">
          <div className="mr-auto truncate text-[16px] font-semibold">{u.id ? u.full_name : 'Новый пользователь'}</div>
          <Button variant="ghost" onClick={onClose}>Отменить</Button>
          <Button variant="primary" onClick={() => save()}>Сохранить</Button>
        </div>
        <OffboardModal users={users} ids={transfer} mode="deactivate" selfSave onClose={() => setTransfer(null)} onDone={() => { setTransfer(null); save(true); }} />
        <div className="space-y-6 p-8">
          <div className="flex gap-8 rounded-xl border border-amo-border bg-white p-6">
            <div className="flex h-32 w-32 shrink-0 items-center justify-center overflow-hidden rounded-full bg-amo-blue/[0.12] text-4xl font-semibold text-amo-blue">
              {u.avatar_url ? <img src={u.avatar_url} alt="" className="h-full w-full object-cover" /> : (u.full_name?.[0] ?? '+')}
            </div>
            <div className="grid flex-1 grid-cols-[110px_1fr] items-center gap-3 text-sm">
              <span>Активность</span>
              <span><Toggle checked={!!u.is_active} onChange={(v) => setU({ ...u, is_active: v })} /></span>
              <span>Имя</span>
              <Input value={u.full_name ?? ''} onChange={(e) => setU({ ...u, full_name: e.target.value })} />
              <span>Email</span>
              <div>
                <Input value={isImported(u.email) ? '' : u.email ?? ''} placeholder={isImported(u.email) ? 'Создан при импорте — укажите e-mail для входа' : ''} disabled={!!u.id && !isImported(user?.email)} onChange={(e) => setU({ ...u, email: e.target.value })} />
                {isImported(user?.email) && <div className="mt-1 text-xs text-amo-muted">Сотрудник добавлен из импорта без доступа. Укажите e-mail и пароль и включите его, чтобы он мог входить.</div>}
              </div>
              <span>Пароль</span>
              <Input type="password" placeholder={u.id ? 'Оставьте пустым, чтобы не менять' : ''} value={u.password ?? ''} onChange={(e) => setU({ ...u, password: e.target.value })} />
              <span>Телефон</span>
              <Input value={u.phone ?? ''} onChange={(e) => setU({ ...u, phone: e.target.value })} />
              <span>Группа</span>
              <Select value={u.group_id ?? ''} onChange={(e) => setU({ ...u, group_id: e.target.value ? Number(e.target.value) : null })} placeholder="Без группы" options={groups.map((g) => [g.id, g.name])} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {roles.map((r) => (
              <button key={r.id} onClick={() => pickRole(r)} className={clsx('rounded-lg border px-3.5 py-2 text-sm font-semibold transition', roleId === r.id ? 'border-amo-blue bg-amo-blue text-white shadow-sm' : 'border-amo-border bg-white text-amo-muted hover:border-amo-blue/50 hover:text-amo-text')}>
                {r.is_admin && '♛ '}{r.name}
              </button>
            ))}
            <button onClick={() => pickRole(null)} className={clsx('rounded-lg border px-3.5 py-2 text-sm font-semibold transition', roleId === null ? 'border-amo-blue bg-amo-blue text-white shadow-sm' : 'border-amo-border bg-white text-amo-muted hover:border-amo-blue/50 hover:text-amo-text')}>
              Свои права
            </button>
            {roleId === null && <button onClick={saveAsRole} className="ml-3 text-sm text-amo-link underline">Сохранить как роль</button>}
          </div>

          {role?.is_admin ? (
            <div className="rounded-xl border border-amo-border bg-white p-6 text-sm text-amo-muted">Администратор имеет полный доступ ко всем разделам, данным и настройкам.</div>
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
  /** Ішінде адам бар топты өшіру: алдымен оларды басқа топқа ауыстыру */
  const [moving, setMoving] = useState<{ g: UserGroup; n: number } | null>(null);
  const [moveTo, setMoveTo] = useState<string>('');
  useEffect(() => {
    if (open) {
      setMoving(null);
      setDraft(groups.map((g) => ({ ...g })));
      setRemoved([]);
      setNewName('');
      setErr('');
    }
  }, [open, groups]);
  function del(g: UserGroup) {
    const n = users.filter((u) => u.group_id === g.id).length;
    if (n) { setErr(''); setMoveTo(''); return setMoving({ g, n }); }
    setRemoved([...removed, g.id]);
    setDraft(draft.filter((x) => x.id !== g.id));
  }
  async function save() {
    const supabase = sb();
    for (const id of removed) {
      const { error } = await supabase.from('user_groups').delete().eq('id', id);
      if (error) return setErr(error.message);
    }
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
      {moving && (
        <div className="mt-4 space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          <div>В группе «{moving.g.name}» <b>{moving.n}</b> польз. Перед удалением переведите их в другую группу:</div>
          <select className="h-9 w-full rounded-lg border border-amo-border bg-white px-2.5 text-sm" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
            <option value="">Выберите группу…</option>
            {draft.filter((x) => x.id !== moving.g.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <div className="flex gap-2">
            <Button variant="danger" disabled={!moveTo} onClick={async () => {
              const { error } = await sb().from('profiles').update({ group_id: Number(moveTo) }).eq('group_id', moving.g.id);
              if (error) return setErr(error.message);
              setRemoved([...removed, moving.g.id]);
              setDraft(draft.filter((x) => x.id !== moving.g.id));
              setMoving(null);
              onChanged();
            }}>Перевести и удалить</Button>
            <Button variant="ghost" onClick={() => setMoving(null)}>Отмена</Button>
          </div>
        </div>
      )}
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
    await ok(sb().from('roles').delete().eq('id', r.id));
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

type Owned = { leads: number; contacts: number; companies: number; tasks: number };
const ownedTotal = (o?: Owned | null) => (o ? o.leads + o.contacts + o.companies + o.tasks : 0);
async function ownedOf(id: string): Promise<Owned> {
  const { data } = await sb().rpc('user_owned_counts', { p_user: id });
  return (data ?? { leads: 0, contacts: 0, companies: 0, tasks: 0 }) as Owned;
}

/**
 * amo-дағыдай «Вы действительно хотите деактивировать/удалить …?» —
 * пайдаланушының барлық нысандары (сделка, контакт, компания, тапсырма) басқа белсенді қызметкерге беріледі.
 * Деректері бар болса — алушыны таңдамай жалғастыру мүмкін емес.
 */
function OffboardModal({ users, ids, mode, onClose, onDone, selfSave }: { users: Profile[]; ids: string[] | null; mode: 'deactivate' | 'delete'; onClose: () => void; onDone: () => void; selfSave?: boolean }) {
  const [to, setTo] = useState('');
  const [owned, setOwned] = useState<Record<string, Owned> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    setTo(''); setErr(''); setOwned(null);
    if (!ids?.length) return;
    let alive = true;
    (async () => {
      const o: Record<string, Owned> = {};
      await Promise.all(ids.map(async (id) => (o[id] = await ownedOf(id))));
      if (alive) setOwned(o);
    })();
    return () => { alive = false; };
  }, [ids]);
  if (!ids?.length) return null;
  const sum = (k: keyof Owned) => ids.reduce((a, id) => a + (owned?.[id]?.[k] ?? 0), 0);
  const total = sum('leads') + sum('contacts') + sum('companies') + sum('tasks');
  const names = ids.map((id) => users.find((u) => u.id === id)?.full_name).filter(Boolean);
  const title = `Вы действительно хотите ${mode === 'delete' ? 'удалить' : 'деактивировать'} ${names.length > 3 ? names.length + ' польз.' : names.join(', ')}?`;
  const needTo = mode === 'delete' || total > 0;
  async function go() {
    if (needTo && !to) return setErr('Выберите сотрудника, которому передать данные');
    setBusy(true); setErr('');
    try {
      for (const id of ids!) {
        if (mode === 'delete') {
          const res = await fetch('/api/admin/users', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, to }) });
          if (!res.ok) throw new Error((await res.json()).error);
        } else {
          if (to && ownedTotal(owned?.[id])) {
            const { error } = await sb().rpc('transfer_user_data', { p_from: id, p_to: to });
            if (error) throw error;
          }
          if (!selfSave) {
            const { error } = await sb().from('profiles').update({ is_active: false, deactivated_at: new Date().toISOString() }).eq('id', id);
            if (error) throw error;
          }
        }
      }
      onDone();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={title} width={520}>
      <div className="space-y-4 text-sm">
        {owned && total > 0 && (
          <div className="grid grid-cols-4 gap-2 text-center">
            {([['leads', 'Сделки'], ['contacts', 'Контакты'], ['companies', 'Компании'], ['tasks', 'Задачи']] as const).map(([k, l]) => (
              <div key={k} className="rounded-lg border border-amo-border py-2">
                <div className="text-lg font-semibold tabular-nums">{sum(k)}</div>
                <div className="text-[12px] text-amo-muted">{l}</div>
              </div>
            ))}
          </div>
        )}
        <div>
          <div className="mb-1.5">Переведите все объекты данного пользователя на другого активного{needTo ? '' : ' (необязательно — объектов нет)'}:</div>
          <Select value={to} onChange={(e) => setTo(e.target.value)} placeholder="Не выбран" options={users.filter((u) => u.is_active && !ids.includes(u.id)).map((u) => [u.id, u.full_name])} />
        </div>
        {!owned && <div className="text-amo-muted">Считаем объекты пользователя…</div>}
        {err && <div className="text-red-600">{err}</div>}
        <div className="flex gap-2">
          <Button variant="danger" disabled={busy || !owned || (needTo && !to)} onClick={go}>{busy ? 'Подождите…' : mode === 'delete' ? 'Удалить' : 'Отключить'}</Button>
          <Button variant="ghost" onClick={onClose}>Отменить</Button>
        </div>
      </div>
    </Modal>
  );
}
