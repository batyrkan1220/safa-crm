-- «Сводный отчет» (amo-дағыдай) — бір RPC: график + этап/менеджер бойынша бөлу + контактілер + тапсырмалар
create or replace function public.consolidated_report(p_gran text, p_from timestamptz, p_to timestamptz, p_users uuid[] default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with b as (
    select g::date as d from generate_series(
      date_trunc(case p_gran when 'day' then 'day' when 'month' then 'month' else 'week' end, p_from),
      p_to, case p_gran when 'day' then interval '1 day' when 'month' then interval '1 month' else interval '1 week' end) g
  ),
  l as (
    select l.id, l.price, l.stage_id, l.responsible_id, l.created_at, l.closed_at, s.kind
    from leads l join stages s on s.id = l.stage_id
    where l.deleted_at is null and (p_users is null or l.responsible_id = any(p_users))
  ),
  tr as (select case p_gran when 'day' then 'day' when 'month' then 'month' else 'week' end as u)
  select jsonb_build_object(
    'series', coalesce((select jsonb_agg(jsonb_build_object('d', b.d, 'created', coalesce(c.n,0), 'won', coalesce(w.n,0), 'won_sum', coalesce(w.s,0), 'lost', coalesce(x.n,0)) order by b.d)
      from b
      left join (select date_trunc((select u from tr), created_at)::date d, count(*) n from l group by 1) c on c.d = b.d
      left join (select date_trunc((select u from tr), closed_at)::date d, count(*) n, sum(price) s from l where kind = 'won' group by 1) w on w.d = b.d
      left join (select date_trunc((select u from tr), closed_at)::date d, count(*) n from l where kind = 'lost' group by 1) x on x.d = b.d), '[]'),
    'deals', jsonb_build_object('cnt', (select count(*) from l), 'sum', (select coalesce(sum(price),0) from l)),
    'by_stage', coalesce((select jsonb_agg(x order by x.cnt desc) from (select stage_id as id, count(*) cnt, coalesce(sum(price),0) sum from l group by stage_id) x), '[]'),
    'by_manager', coalesce((select jsonb_agg(x order by x.cnt desc) from (select responsible_id as id, count(*) cnt, coalesce(sum(price),0) sum from l group by responsible_id) x), '[]'),
    'contacts', (select count(*) from contacts c where c.deleted_at is null and (p_users is null or c.responsible_id = any(p_users))),
    'companies', (select count(*) from companies c where c.deleted_at is null and (p_users is null or c.responsible_id = any(p_users))),
    'contacts_by_manager', coalesce((select jsonb_agg(x order by x.cnt desc) from (
        select responsible_id as id, count(*) cnt from contacts c where c.deleted_at is null and (p_users is null or c.responsible_id = any(p_users)) group by responsible_id) x), '[]'),
    'tasks', (select count(*) from tasks t where (p_users is null or t.responsible_id = any(p_users))),
    'tasks_by_type', coalesce((select jsonb_agg(x order by x.cnt desc) from (
        select type_id as id, count(*) cnt from tasks t where (p_users is null or t.responsible_id = any(p_users)) group by type_id) x), '[]'),
    'tasks_by_manager', coalesce((select jsonb_agg(x order by x.cnt desc) from (
        select responsible_id as id, count(*) cnt from tasks t where (p_users is null or t.responsible_id = any(p_users)) group by responsible_id) x), '[]')
  )
$$;
grant execute on function public.consolidated_report(text, timestamptz, timestamptz, uuid[]) to authenticated;
