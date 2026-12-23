-- Телефония (өз Asterisk серверіміз): баптау CRM-нен, серверде агент оларды оқып Asterisk-ке жазады.
set statement_timeout = 0;

create table if not exists public.pbx_settings (
  tenant_id      bigint primary key references public.tenants(id) on delete cascade default public.current_tenant(),
  enabled        boolean not null default false,
  sip_server     text not null default 'almpbx.tele2.kz',
  sip_number     text,                 -- 7000264290
  sip_login      text,                 -- бос болса = sip_number
  sip_password   text,                 -- тек жазуға; оқуға рұқсат жоқ (төмендегі grant)
  inbound_mode   text not null default 'all' check (inbound_mode in ('all','list')),
  inbound_users  uuid[] not null default '{}',
  inbound_timeout int not null default 40 check (inbound_timeout between 10 and 180),
  record_calls   boolean not null default true,
  status         jsonb not null default '{}',   -- агент жазады: {registration, online:[ext], at}
  updated_at     timestamptz not null default now()
);

create sequence if not exists public.pbx_ext_seq start 101;
create table if not exists public.pbx_extensions (
  id         bigint generated always as identity primary key,
  tenant_id  bigint not null references public.tenants(id) on delete cascade default public.current_tenant(),
  user_id    uuid not null unique references public.profiles(id) on delete cascade,
  ext        text not null unique default nextval('public.pbx_ext_seq')::text,
  secret     text not null default replace(gen_random_uuid()::text, '-', ''),
  enabled    boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists pbx_extensions_tenant_idx on public.pbx_extensions (tenant_id);

alter table public.pbx_settings enable row level security;
alter table public.pbx_extensions enable row level security;

drop policy if exists tenant_isolation on public.pbx_settings;
create policy tenant_isolation on public.pbx_settings as restrictive for all to authenticated
  using (tenant_id = (select public.current_tenant())) with check (tenant_id = (select public.current_tenant()));
drop policy if exists pbx_settings_admin on public.pbx_settings;
create policy pbx_settings_admin on public.pbx_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists tenant_isolation on public.pbx_extensions;
create policy tenant_isolation on public.pbx_extensions as restrictive for all to authenticated
  using (tenant_id = (select public.current_tenant())) with check (tenant_id = (select public.current_tenant()));
drop policy if exists pbx_ext_read on public.pbx_extensions;
create policy pbx_ext_read on public.pbx_extensions for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists pbx_ext_admin on public.pbx_extensions;
create policy pbx_ext_admin on public.pbx_extensions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Құпия сөз браузерге ешқашан қайтпайды: бағандар бойынша рұқсат
revoke all on public.pbx_settings from authenticated, anon;
grant select (tenant_id, enabled, sip_server, sip_number, sip_login, inbound_mode, inbound_users, inbound_timeout, record_calls, status, updated_at)
  on public.pbx_settings to authenticated;
grant insert, update on public.pbx_settings to authenticated;
revoke all on public.pbx_extensions from anon;
grant select, insert, update, delete on public.pbx_extensions to authenticated;
grant usage on sequence public.pbx_ext_seq to authenticated;

-- Құпия сөз қойылған ба (мәнін көрсетпей)
create or replace function public.pbx_has_password() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() and coalesce((select sip_password is not null and sip_password <> '' from public.pbx_settings where tenant_id = public.current_tenant()), false)
$$;
grant execute on function public.pbx_has_password() to authenticated;

-- Өз ішкі нөмірім (телефония қосулы болса — жоқ болса жасайды)
create or replace function public.pbx_my_extension() returns table (ext text, secret text)
language plpgsql security definer set search_path = public as $$
declare v_tid bigint := public.current_tenant();
begin
  if auth.uid() is null or not exists (select 1 from public.pbx_settings s where s.tenant_id = v_tid and s.enabled) then return; end if;
  insert into public.pbx_extensions (tenant_id, user_id) values (v_tid, auth.uid()) on conflict (user_id) do nothing;
  return query select e.ext, e.secret from public.pbx_extensions e where e.user_id = auth.uid() and e.tenant_id = v_tid and e.enabled;
end $$;
grant execute on function public.pbx_my_extension() to authenticated;

-- Әкімші: барлық белсенді қызметкерге ішкі нөмір
create or replace function public.pbx_ensure_extensions() returns int
language plpgsql security definer set search_path = public as $$
declare v_tid bigint := public.current_tenant(); n int;
begin
  if not public.is_admin() then raise exception 'Только для администратора'; end if;
  insert into public.pbx_extensions (tenant_id, user_id)
  select v_tid, p.id from public.profiles p where p.tenant_id = v_tid and p.is_active
  on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.pbx_ensure_extensions() to authenticated;

-- Әкімші баптауды сақтайды (пароль бос болса — ескісі қалады)
create or replace function public.pbx_save_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_tid bigint := public.current_tenant();
begin
  if not public.is_admin() then raise exception 'Только для администратора'; end if;
  insert into public.pbx_settings (tenant_id) values (v_tid) on conflict (tenant_id) do nothing;
  update public.pbx_settings s set
    enabled         = coalesce((p->>'enabled')::boolean, s.enabled),
    sip_server      = coalesce(nullif(trim(p->>'sip_server'), ''), s.sip_server),
    sip_number      = case when p ? 'sip_number' then nullif(regexp_replace(p->>'sip_number', '\D', '', 'g'), '') else s.sip_number end,
    sip_login       = case when p ? 'sip_login' then nullif(trim(p->>'sip_login'), '') else s.sip_login end,
    sip_password    = case when coalesce(p->>'sip_password', '') <> '' then p->>'sip_password' else s.sip_password end,
    inbound_mode    = coalesce(p->>'inbound_mode', s.inbound_mode),
    inbound_users   = case when p ? 'inbound_users' then array(select jsonb_array_elements_text(p->'inbound_users')::uuid) else s.inbound_users end,
    inbound_timeout = coalesce((p->>'inbound_timeout')::int, s.inbound_timeout),
    record_calls    = coalesce((p->>'record_calls')::boolean, s.record_calls),
    updated_at      = now()
  where s.tenant_id = v_tid;
end $$;
revoke all on function public.pbx_save_settings(jsonb) from public;
grant execute on function public.pbx_save_settings(jsonb) to authenticated;
revoke insert, update on public.pbx_settings from authenticated;
