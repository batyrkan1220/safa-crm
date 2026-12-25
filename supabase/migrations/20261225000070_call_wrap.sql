-- «Итог звонка» міндетті ме: сәтті (жауап берілген) қоңыраудан кейін менеджер қысқаша қорытынды жазбай өте алмайды
alter table public.pbx_settings add column if not exists wrap_required boolean not null default false;
grant select (wrap_required) on public.pbx_settings to authenticated;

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
    wrap_required   = coalesce((p->>'wrap_required')::boolean, s.wrap_required),
    updated_at      = now()
  where s.tenant_id = v_tid;
end $$;
revoke all on function public.pbx_save_settings(jsonb) from public;
grant execute on function public.pbx_save_settings(jsonb) to authenticated;

-- Кез келген қызметкерге (әкімші емес) қоңырау баптауларының қауіпсіз бөлігі
create or replace function public.pbx_call_prefs() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('wrap_required', coalesce((select wrap_required from public.pbx_settings where tenant_id = public.current_tenant()), false));
$$;
revoke all on function public.pbx_call_prefs() from public;
grant execute on function public.pbx_call_prefs() to authenticated;
