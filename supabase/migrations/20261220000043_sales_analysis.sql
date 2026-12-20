-- «Анализ продаж» (amo-дағыдай) — бүкіл есеп базада бір сұраныспен (RLS бойынша: әркім өз көретінін).
-- p_by: 'created' — кезеңде құрылған сделкалар, 'closed' — кезеңде жабылғандар.
create index if not exists events_lead_stage_at on public.events (created_at, entity_id) where entity = 'lead' and type in ('stage_changed', 'created');

create or replace function public.sales_analysis(
  p_pipeline bigint, p_from timestamptz, p_to timestamptz, p_by text default 'created', p_users uuid[] default null
) returns jsonb language sql stable security invoker set search_path = public as $$
  with st as (
    select id, sort, kind from stages where pipeline_id = p_pipeline
  ),
  base as (            -- воронканың сделкалары (менеджер сүзгісімен)
    select l.id, l.stage_id, l.price, l.created_at, l.closed_at, l.stage_changed_at
    from leads l
    where l.pipeline_id = p_pipeline and l.deleted_at is null
      and (p_users is null or l.responsible_id = any(p_users))
  ),
  scoped as (          -- кезеңге түсетін сделкалар (құрылған/жабылған)
    select b.* from base b
    where case when p_by = 'closed' then b.closed_at between p_from and p_to else b.created_at between p_from and p_to end
  ),
  ev as (              -- кезеңдегі этап ауысулары
    select e.entity_id as lead_id,
           case when e.type = 'created' then (e.value_after->>'stage_id')::bigint else (e.value_after #>> '{}')::bigint end as to_stage,
           case when e.type = 'stage_changed' then (e.value_before #>> '{}')::bigint end as from_stage
    from events e
    where e.entity = 'lead' and e.type in ('stage_changed', 'created') and e.created_at between p_from and p_to
  ),
  moved as (           -- этапқа кезеңде кіргендер (әр сделка бір этапқа бір рет)
    select distinct x.lead_id, x.stage_id from (
      select ev.lead_id, ev.to_stage as stage_id from ev
      union all
      select b.id, b.stage_id from base b where b.stage_changed_at between p_from and p_to   -- импортталған сделкалар (тарихсыз)
    ) x join base b on b.id = x.lead_id
  ),
  lost as (            -- этаптан «Закрыто и не реализовано»-ға кеткендер
    select distinct ev.lead_id, ev.from_stage as stage_id
    from ev join st s on s.id = ev.to_stage and s.kind = 'lost'
    join base b on b.id = ev.lead_id
  ),
  reach as (           -- воронка: кезеңдегі сделка қай этапқа дейін жеткен (ең үлкен sort)
    select sc.id, sc.price,
           case when cs.kind = 'won' then 1e9 else greatest(
             coalesce(case when cs.kind in ('open','unsorted') then cs.sort end, -1),
             coalesce((select max(s2.sort) from events e2 join st s2 on s2.id in (
                         case when e2.type = 'created' then (e2.value_after->>'stage_id')::bigint else (e2.value_after #>> '{}')::bigint end,
                         case when e2.type = 'stage_changed' then (e2.value_before #>> '{}')::bigint end)
                       where e2.entity = 'lead' and e2.entity_id = sc.id and e2.type in ('stage_changed','created') and s2.kind in ('open','unsorted')), -1)
           ) end as max_sort,
           case when cs.kind in ('won','lost') then 'closed' else 'active' end as state
    from scoped sc join st cs on cs.id = sc.stage_id
  )
  select jsonb_build_object(
    'new', jsonb_build_object('cnt', (select count(*) from scoped), 'sum', (select coalesce(sum(price),0) from scoped)),
    'won', jsonb_build_object('cnt', (select count(*) from base b join st s on s.id = b.stage_id and s.kind = 'won' where b.closed_at between p_from and p_to),
                              'sum', (select coalesce(sum(b.price),0) from base b join st s on s.id = b.stage_id and s.kind = 'won' where b.closed_at between p_from and p_to)),
    'lost', jsonb_build_object('cnt', (select count(*) from base b join st s on s.id = b.stage_id and s.kind = 'lost' where b.closed_at between p_from and p_to),
                               'sum', (select coalesce(sum(b.price),0) from base b join st s on s.id = b.stage_id and s.kind = 'lost' where b.closed_at between p_from and p_to)),
    'stages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'now_cnt',   (select count(*) from base b where b.stage_id = s.id),
        'now_sum',   (select coalesce(sum(b.price),0) from base b where b.stage_id = s.id),
        'moved_cnt', (select count(*) from moved m where m.stage_id = s.id),
        'moved_sum', (select coalesce(sum(b.price),0) from moved m join base b on b.id = m.lead_id where m.stage_id = s.id),
        'lost_cnt',  (select count(*) from lost x where x.stage_id = s.id),
        'lost_sum',  (select coalesce(sum(b.price),0) from lost x join base b on b.id = x.lead_id where x.stage_id = s.id),
        'avg_days',  (select round(avg(extract(epoch from now() - coalesce(b.stage_changed_at, b.created_at)) / 86400)::numeric, 1) from base b where b.stage_id = s.id),
        'f_all_cnt',    (select count(*) from reach r where r.max_sort >= s.sort),
        'f_all_sum',    (select coalesce(sum(r.price),0) from reach r where r.max_sort >= s.sort),
        'f_active_cnt', (select count(*) from reach r where r.state = 'active' and r.max_sort >= s.sort),
        'f_active_sum', (select coalesce(sum(r.price),0) from reach r where r.state = 'active' and r.max_sort >= s.sort),
        'f_closed_cnt', (select count(*) from reach r where r.state = 'closed' and r.max_sort >= s.sort),
        'f_closed_sum', (select coalesce(sum(r.price),0) from reach r where r.state = 'closed' and r.max_sort >= s.sort)
      ) order by s.sort) from st s where s.kind in ('open','unsorted')), '[]')
  )
$$;
grant execute on function public.sales_analysis(bigint, timestamptz, timestamptz, text, uuid[]) to authenticated;
