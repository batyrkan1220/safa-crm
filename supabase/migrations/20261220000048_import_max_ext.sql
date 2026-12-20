-- Импорт keyset-ке көшкенде: берілген түрдің ең үлкен Битрикс ID-і
create index if not exists import_map_num_ext on public.import_map (tenant_id, source, entity, ((ext_id)::bigint)) where ext_id ~ '^[0-9]+$';
create or replace function public.import_max_ext(p_tenant bigint, p_source text, p_entity text)
returns bigint language sql stable security definer set search_path = public as $$
  select max(ext_id::bigint) from import_map
  where tenant_id = p_tenant and source = p_source and entity = p_entity and ext_id ~ '^[0-9]+$'
$$;
revoke all on function public.import_max_ext(bigint, text, text) from public, anon, authenticated;
grant execute on function public.import_max_ext(bigint, text, text) to service_role;
