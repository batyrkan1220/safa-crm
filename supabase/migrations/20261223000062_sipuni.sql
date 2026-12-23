-- Сипуни телефониясы: Binotel-мен бірдей құрылым (кілттер binotel_settings-те, қызметкерлер binotel_employees-те provider бойынша)
set statement_timeout = 0;

alter table public.pbx_settings drop constraint if exists pbx_settings_provider_check;
alter table public.pbx_settings add constraint pbx_settings_provider_check check (provider in ('own', 'binotel', 'sipuni'));

alter table public.binotel_employees add column if not exists provider text not null default 'binotel';
create index if not exists binotel_employees_provider_idx on public.binotel_employees (tenant_id, provider);

-- Менің телефония режимім: провайдер және сол провайдердегі ішкі нөмірім
create or replace function public.my_phone_line() returns table (provider text, enabled boolean, binotel_internal text)
language sql stable security definer set search_path = public as $$
  select coalesce(s.provider, 'own'), coalesce(s.enabled, false),
    (select e.internal_number from public.binotel_employees e
      where e.tenant_id = public.current_tenant() and e.user_id = auth.uid() and e.provider = coalesce(s.provider, 'own') limit 1)
  from (select 1) x left join public.pbx_settings s on s.tenant_id = public.current_tenant()
$$;
grant execute on function public.my_phone_line() to authenticated;
