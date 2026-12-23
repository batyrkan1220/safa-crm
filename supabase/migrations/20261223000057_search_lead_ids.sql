-- Сделканы контакт аты/телефоны бойынша іздеу — бір сұраныспен, компания ішінде (бұрын 2 сұраныс, ~2.5 сек)
set statement_timeout = 0;
create or replace function public.search_lead_ids(p_q text, p_limit int default 2000)
returns setof bigint language sql stable security invoker set search_path = public as $$
  select distinct lc.lead_id
  from public.contacts co
  join public.lead_contacts lc on lc.contact_id = co.id
  where co.tenant_id = (select public.current_tenant())
    and co.deleted_at is null
    and co.search_text ilike '%' || p_q || '%'
  limit least(greatest(coalesce(p_limit, 2000), 1), 5000);
$$;
grant execute on function public.search_lead_ids(text, int) to authenticated;
