-- Supabase admin.createUser алдымен app_metadata-сыз INSERT жасап, tenant_id-ді кейін UPDATE арқылы қояды.
-- Сондықтан профиль INSERT-те де, app_metadata жаңарғанда да жасалады (бар болса — өзгермейді).
create or replace function public.ensure_profile_from_auth() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_tid bigint := nullif(new.raw_app_meta_data->>'tenant_id', '')::bigint;
  v_role text := coalesce(nullif(new.raw_app_meta_data->>'role', ''), 'manager');
begin
  if v_tid is null or exists (select 1 from public.profiles where id = new.id) then return new; end if;
  if v_role not in ('admin', 'rop', 'manager') then v_role := 'manager'; end if;
  insert into public.profiles (id, full_name, email, role, role_id, tenant_id)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), new.email, v_role::public.user_role,
          (select id from public.roles where tenant_id = v_tid and name = case v_role when 'admin' then 'Администратор' when 'rop' then 'РОП' else 'Менеджер' end),
          v_tid)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_app_meta on auth.users;
create trigger on_auth_user_app_meta after update of raw_app_meta_data on auth.users
  for each row execute function public.ensure_profile_from_auth();

-- Осы қатеге дейін тіркелгендер (профилі жоқ, бірақ компаниясы бар) — профиль жасалады
insert into public.profiles (id, full_name, email, role, role_id, tenant_id)
select u.id, coalesce(u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1)), u.email,
       (case when u.raw_app_meta_data->>'role' in ('admin','rop','manager') then u.raw_app_meta_data->>'role' else 'manager' end)::public.user_role,
       (select r.id from public.roles r where r.tenant_id = (u.raw_app_meta_data->>'tenant_id')::bigint
          and r.name = case u.raw_app_meta_data->>'role' when 'admin' then 'Администратор' when 'rop' then 'РОП' else 'Менеджер' end),
       (u.raw_app_meta_data->>'tenant_id')::bigint
from auth.users u
where nullif(u.raw_app_meta_data->>'tenant_id', '') is not null
  and exists (select 1 from public.tenants t where t.id = (u.raw_app_meta_data->>'tenant_id')::bigint)
  and not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;
