-- Массалық өріс өзгерту: бір сұраныспен (RLS сақталады — security invoker)
create or replace function public.bulk_set_custom(p_entity text, p_ids bigint[], p_key text, p_value jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare v_table text; n int;
begin
  v_table := case p_entity when 'lead' then 'leads' when 'contact' then 'contacts' when 'company' then 'companies' end;
  if v_table is null then raise exception 'bad entity'; end if;
  execute format('update public.%I set custom = case when $2 is null or $2 = ''null''::jsonb then custom - $1 else custom || jsonb_build_object($1, $2) end where id = any($3)', v_table)
    using p_key, p_value, p_ids;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.bulk_set_custom(text, bigint[], text, jsonb) to authenticated;
