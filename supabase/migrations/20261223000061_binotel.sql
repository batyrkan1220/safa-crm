-- Binotel телефониясы: API кілттері (тек серверде оқылады), Binotel қызметкерлері ↔ CRM пайдаланушылары
set statement_timeout = 0;

-- Қай телефония қолданылады: өз сервер (Altel) немесе Binotel
alter table public.pbx_settings add column if not exists provider text not null default 'own' check (provider in ('own', 'binotel'));
grant select (provider) on public.pbx_settings to authenticated;

create table if not exists public.binotel_settings (
  tenant_id      bigint primary key references public.tenants(id) on delete cascade default public.current_tenant(),
  api_key        text,
  api_secret     text,
  hook_secret    text not null default replace(gen_random_uuid()::text, '-', ''),
  create_leads   boolean not null default true,   -- белгісіз нөмірден кіріс → жаңа сделка
  status         jsonb not null default '{}',     -- {ok, error, at, employees}
  updated_at     timestamptz not null default now()
);

create table if not exists public.binotel_employees (
  tenant_id       bigint not null references public.tenants(id) on delete cascade default public.current_tenant(),
  employee_id     text not null,
  name            text not null default '',
  email           text,
  department      text,
  internal_number text,
  line_status     text,          -- online / offline / busy ... (Binotel endpointData.status)
  user_id         uuid references public.profiles(id) on delete set null,
  raw             jsonb not null default '{}',
  synced_at       timestamptz not null default now(),
  primary key (tenant_id, employee_id)
);
create index if not exists binotel_employees_user_idx on public.binotel_employees (user_id);
create index if not exists binotel_employees_int_idx on public.binotel_employees (tenant_id, internal_number);

alter table public.binotel_settings enable row level security;
alter table public.binotel_employees enable row level security;

drop policy if exists tenant_isolation on public.binotel_settings;
create policy tenant_isolation on public.binotel_settings as restrictive for all to authenticated
  using (tenant_id = (select public.current_tenant())) with check (tenant_id = (select public.current_tenant()));
drop policy if exists binotel_settings_admin on public.binotel_settings;
create policy binotel_settings_admin on public.binotel_settings for select to authenticated using (public.is_admin());

drop policy if exists tenant_isolation on public.binotel_employees;
create policy tenant_isolation on public.binotel_employees as restrictive for all to authenticated
  using (tenant_id = (select public.current_tenant())) with check (tenant_id = (select public.current_tenant()));
drop policy if exists binotel_employees_read on public.binotel_employees;
create policy binotel_employees_read on public.binotel_employees for select to authenticated using (true);
drop policy if exists binotel_employees_admin on public.binotel_employees;
create policy binotel_employees_admin on public.binotel_employees for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Кілттер браузерге ешқашан қайтпайды; сақтау — тек серверлік API арқылы (service role)
revoke all on public.binotel_settings from authenticated, anon;
grant select (tenant_id, create_leads, status, updated_at) on public.binotel_settings to authenticated;
revoke all on public.binotel_employees from anon;
grant select on public.binotel_employees to authenticated;
grant update (user_id) on public.binotel_employees to authenticated;

-- Кілттер қойылған ба (мәнін көрсетпей)
create or replace function public.binotel_has_keys() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() and coalesce((select coalesce(api_key, '') <> '' and coalesce(api_secret, '') <> '' from public.binotel_settings where tenant_id = public.current_tenant()), false)
$$;
grant execute on function public.binotel_has_keys() to authenticated;

-- Менің телефония режимім (кез келген қызметкер үшін): провайдер және Binotel ішкі нөмірім
create or replace function public.my_phone_line() returns table (provider text, enabled boolean, binotel_internal text)
language sql stable security definer set search_path = public as $$
  select coalesce(s.provider, 'own'), coalesce(s.enabled, false),
    (select e.internal_number from public.binotel_employees e where e.tenant_id = public.current_tenant() and e.user_id = auth.uid() limit 1)
  from (select 1) x left join public.pbx_settings s on s.tenant_id = public.current_tenant()
$$;
grant execute on function public.my_phone_line() to authenticated;

-- Өз сервер режимі тек provider = 'own' болғанда ішкі нөмір береді
create or replace function public.pbx_my_extension() returns table (ext text, secret text)
language plpgsql security definer set search_path = public as $$
declare v_tid bigint := public.current_tenant();
begin
  if auth.uid() is null or not exists (select 1 from public.pbx_settings s where s.tenant_id = v_tid and s.enabled and coalesce(s.provider, 'own') = 'own') then return; end if;
  insert into public.pbx_extensions (tenant_id, user_id) values (v_tid, auth.uid()) on conflict (user_id) do nothing;
  return query select e.ext, e.secret from public.pbx_extensions e where e.user_id = auth.uid() and e.tenant_id = v_tid and e.enabled;
end $$;
grant execute on function public.pbx_my_extension() to authenticated;
