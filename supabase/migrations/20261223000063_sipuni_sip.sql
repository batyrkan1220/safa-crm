-- Сипуни SIP-линиясы CRM браузеріне: әр лицензиялы қызметкердің SIP деректері (пароль тек серверде)
set statement_timeout = 0;

alter table public.binotel_employees add column if not exists sip_server text;
alter table public.binotel_employees add column if not exists sip_login text;
alter table public.binotel_employees add column if not exists sip_password text;

-- Пароль браузерге қайтпайды: бағандар бойынша рұқсат
revoke select on public.binotel_employees from authenticated;
grant select (tenant_id, employee_id, name, email, department, internal_number, line_status, user_id, raw, synced_at, provider, sip_server, sip_login)
  on public.binotel_employees to authenticated;

-- SIP пароль қойылған линиялар (мәнін көрсетпей)
create or replace function public.sipuni_sip_ready() returns setof text
language sql stable security definer set search_path = public as $$
  select employee_id from public.binotel_employees
  where tenant_id = public.current_tenant() and public.is_admin() and coalesce(sip_password, '') <> ''
$$;
grant execute on function public.sipuni_sip_ready() to authenticated;

-- Менің телефония режимім: webrtc = браузерден сөйлесу (өз сервер немесе Сипуни SIP)
drop function if exists public.my_phone_line();
create function public.my_phone_line() returns table (provider text, enabled boolean, binotel_internal text, webrtc boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(s.provider, 'own'), coalesce(s.enabled, false), e.internal_number,
    coalesce(s.provider, 'own') = 'own' or (s.provider = 'sipuni' and coalesce(e.sip_password, '') <> '')
  from (select 1) x
  left join public.pbx_settings s on s.tenant_id = public.current_tenant()
  left join lateral (
    select b.internal_number, b.sip_password from public.binotel_employees b
    where b.tenant_id = public.current_tenant() and b.user_id = auth.uid() and b.provider = coalesce(s.provider, 'own') limit 1
  ) e on true
$$;
grant execute on function public.my_phone_line() to authenticated;

-- Браузер телефоны: өз сервер, немесе Сипуни SIP деректері бар пайдаланушы
create or replace function public.pbx_my_extension() returns table (ext text, secret text)
language plpgsql security definer set search_path = public as $$
declare v_tid bigint := public.current_tenant();
begin
  if auth.uid() is null or not exists (
    select 1 from public.pbx_settings s where s.tenant_id = v_tid and s.enabled and (
      coalesce(s.provider, 'own') = 'own'
      or (s.provider = 'sipuni' and exists (select 1 from public.binotel_employees b where b.tenant_id = v_tid and b.provider = 'sipuni' and b.user_id = auth.uid() and coalesce(b.sip_password, '') <> ''))
    )
  ) then return; end if;
  insert into public.pbx_extensions (tenant_id, user_id) values (v_tid, auth.uid()) on conflict (user_id) do nothing;
  return query select e.ext, e.secret from public.pbx_extensions e where e.user_id = auth.uid() and e.tenant_id = v_tid and e.enabled;
end $$;
grant execute on function public.pbx_my_extension() to authenticated;
