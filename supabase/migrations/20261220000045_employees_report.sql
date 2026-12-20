-- «Отчет по сотрудникам» (amo-дағыдай) — бір RPC, топтап санау (көп сделкада да жылдам)
create or replace function public.employees_report(p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security invoker set search_path = public as $$
  with l as (
    select l.responsible_id r,
      count(*) filter (where s.kind in ('open','unsorted')) work_cnt,
      coalesce(sum(l.price) filter (where s.kind in ('open','unsorted')),0) work_sum,
      count(*) filter (where l.created_at between p_from and p_to) created_cnt,
      coalesce(sum(l.price) filter (where l.created_at between p_from and p_to),0) created_sum,
      count(*) filter (where s.kind = 'won' and l.closed_at between p_from and p_to) won_cnt,
      coalesce(sum(l.price) filter (where s.kind = 'won' and l.closed_at between p_from and p_to),0) won_sum,
      count(*) filter (where s.kind = 'lost' and l.closed_at between p_from and p_to) lost_cnt
    from leads l join stages s on s.id = l.stage_id where l.deleted_at is null group by 1
  ),
  n as (select created_by r, count(*) c from notes where created_at between p_from and p_to group by 1),
  t as (select responsible_id r, count(*) c from tasks where is_completed and updated_at between p_from and p_to group by 1),
  c as (select user_id r, count(*) c, coalesce(sum(duration_sec),0) d from calls where created_at between p_from and p_to group by 1),
  m as (select author_id r, count(*) c from messages where direction = 'out' and created_at between p_from and p_to group by 1)
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'work_cnt', coalesce(l.work_cnt,0), 'work_sum', coalesce(l.work_sum,0),
    'created_cnt', coalesce(l.created_cnt,0), 'created_sum', coalesce(l.created_sum,0),
    'won_cnt', coalesce(l.won_cnt,0), 'won_sum', coalesce(l.won_sum,0), 'lost_cnt', coalesce(l.lost_cnt,0),
    'notes', coalesce(n.c,0), 'tasks_done', coalesce(t.c,0), 'calls', coalesce(c.c,0), 'call_sec', coalesce(c.d,0), 'messages', coalesce(m.c,0)
  ) order by p.full_name), '[]')
  from profiles p
  left join l on l.r = p.id left join n on n.r = p.id left join t on t.r = p.id left join c on c.r = p.id left join m on m.r = p.id
$$;
grant execute on function public.employees_report(timestamptz, timestamptz) to authenticated;
