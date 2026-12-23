-- search_lead_ids: тек id қайтарады (сделкалардың өз RLS-і негізгі сұраныста бәрібір тексеріледі),
-- сондықтан контактілердің жолма-жол құқық тексерісін айналып өтеміз; компания шегі — анық.
-- Алдымен триграмма индексімен сәйкестерді табамыз (materialized), сосын компания бойынша сүземіз.
set statement_timeout = 0;
create or replace function public.search_lead_ids(p_q text, p_limit int default 2000)
returns setof bigint language sql stable security definer set search_path = public as $$
  with t as (select public.current_tenant() as id),
  m as materialized (
    select co.id from public.contacts co, t
    where co.search_text ilike '%' || p_q || '%'
      and co.tenant_id = t.id and co.deleted_at is null
  )
  select distinct lc.lead_id
  from m join public.lead_contacts lc on lc.contact_id = m.id
  where length(coalesce(p_q, '')) >= 2
  limit least(greatest(coalesce(p_limit, 2000), 1), 5000);
$$;
revoke all on function public.search_lead_ids(text, int) from public;
grant execute on function public.search_lead_ids(text, int) to authenticated;
