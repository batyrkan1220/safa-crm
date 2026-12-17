-- =====================================================================
-- amoCRM-дегідей рөлдер: әкімші өзі атау беріп жасайды (Менеджер, РОП, ...).
-- Әр рөл: сделка/контакт/компания/тапсырма × просмотр/создание/редактирование/удаление/экспорт
-- × (Полный доступ | Группа | Только свои | Запрещено) + этап бойынша сделка құқығы.
-- =====================================================================
create table if not exists public.roles (
  id          bigint generated always as identity primary key,
  name        text not null unique,
  is_admin    boolean not null default false,
  rights      jsonb not null default '{}',   -- {"lead":{"view":"all",...},"contact":{...},"company":{...},"task":{...},"extra":{"analytics":true,...}}
  stage_rights jsonb not null default '{}', -- {"<stage_id>": "all" | "view" | "none"}
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.profiles add column if not exists role_id bigint references public.roles(id) on delete set null;

alter table public.roles enable row level security;
drop policy if exists roles_read on public.roles;
drop policy if exists roles_admin on public.roles;
create policy roles_read on public.roles for select to authenticated using (true);
create policy roles_admin on public.roles for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant all on public.roles to authenticated, service_role;

create trigger t_roles_log after insert or update or delete on public.roles for each row execute function public.log_entity_changes('role');

-- Әдепкі рөлдер
insert into public.roles (name, is_admin, sort, rights) values
  ('Администратор', true, 0, '{}'),
  ('Менеджер', false, 1, '{
    "lead":{"view":"own","add":"all","edit":"own","delete":"none","export":"none"},
    "contact":{"view":"own","add":"all","edit":"own","delete":"none","export":"none"},
    "company":{"view":"own","add":"all","edit":"own","delete":"none","export":"none"},
    "task":{"view":"own","add":"all","edit":"own","delete":"none","export":"none"},
    "extra":{"analytics":false,"imbox_all":false,"files":true}}'),
  ('РОП', false, 2, '{
    "lead":{"view":"group","add":"all","edit":"group","delete":"group","export":"group"},
    "contact":{"view":"group","add":"all","edit":"group","delete":"group","export":"group"},
    "company":{"view":"group","add":"all","edit":"group","delete":"group","export":"group"},
    "task":{"view":"group","add":"all","edit":"group","delete":"group","export":"group"},
    "extra":{"analytics":true,"imbox_all":true,"files":true}}')
on conflict (name) do nothing;

update public.profiles p set role_id = r.id
from public.roles r
where p.role_id is null and r.name = case p.role when 'admin' then 'Администратор' when 'rop' then 'РОП' else 'Менеджер' end;

-- Құқық тексеру: енді рөл кестесінен
create or replace function public.can_access(p_entity text, p_action text, p_owner uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_prof  record;
  v_role  record;
  v_scope text;
begin
  if auth.uid() is null then return false; end if;
  select * into v_prof from public.profiles where id = auth.uid() and is_active;
  if v_prof is null then return false; end if;
  if v_prof.role = 'admin' then return true; end if;
  select * into v_role from public.roles where id = v_prof.role_id;
  if v_role.is_admin then return true; end if;
  v_scope := coalesce(v_role.rights -> p_entity ->> p_action,
                      (select scope::text from public.role_permissions where role = v_prof.role and entity = p_entity and action = p_action),
                      'all');
  return case v_scope
    when 'all' then true
    when 'none' then false
    when 'own' then p_owner is null or p_owner = auth.uid()
    when 'group' then p_owner is null or p_owner = auth.uid()
                     or exists (select 1 from public.profiles where id = p_owner and group_id = v_prof.group_id)
    else true
  end;
end $$;

-- Этап бойынша сделка құқығы: none — көрінбейді, view — тек көру
create or replace function public.stage_access(p_stage bigint, p_action text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  select r.stage_rights ->> p_stage::text into v
  from public.profiles p join public.roles r on r.id = p.role_id
  where p.id = auth.uid() and not r.is_admin and p.role <> 'admin';
  if v is null or v = 'all' then return true; end if;
  if v = 'none' then return false; end if;
  return p_action = 'view';   -- 'view'
end $$;

drop policy if exists leads_sel on public.leads;
drop policy if exists leads_ins on public.leads;
drop policy if exists leads_upd on public.leads;
drop policy if exists leads_del on public.leads;
create policy leads_sel on public.leads for select to authenticated using (public.can_access('lead','view',responsible_id) and public.stage_access(stage_id,'view'));
create policy leads_ins on public.leads for insert to authenticated with check (public.can_access('lead','add',responsible_id) and public.stage_access(stage_id,'edit'));
create policy leads_upd on public.leads for update to authenticated using (public.can_access('lead','edit',responsible_id) and public.stage_access(stage_id,'edit'));
create policy leads_del on public.leads for delete to authenticated using (public.can_access('lead','delete',responsible_id));

grant execute on function public.can_access(text,text,uuid), public.stage_access(bigint,text) to authenticated, service_role;

-- Жаңа пайдаланушыға рөл тағайындау (біріншісі — Администратор)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_first boolean := (select count(*) from public.profiles) = 0;
begin
  insert into public.profiles (id, full_name, email, role, role_id)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), new.email,
          case when v_first then 'admin'::public.user_role else 'manager'::public.user_role end,
          (select id from public.roles where name = case when v_first then 'Администратор' else 'Менеджер' end))
  on conflict (id) do nothing;
  return new;
end $$;
