-- =====================================================================
-- Рабочий стол рөлге қарай: әкімші — бүкіл компания, РОП — өз тобы, менеджер — тек өзі.
-- Көлем серверде анықталады (клиент басқа біреудің деректерін сұрай алмайды).
-- =====================================================================

-- Ағымдағы пайдаланушы көре алатын менеджерлер: scope = all | group | own
create or replace function public.dashboard_scope()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e record; p record; v_scope text; v_users uuid[]; v_group text;
begin
  if auth.uid() is null then return jsonb_build_object('scope','own','users','[]'::jsonb); end if;
  select * into e from public.effective_rights(auth.uid());
  select * into p from public.profiles where id = auth.uid();
  if coalesce(e.is_admin, false) then
    v_scope := 'all';
  elsif p.role = 'rop' or coalesce(e.rights -> 'lead' ->> 'view', '') = 'group' then
    v_scope := case when p.group_id is null then 'own' else 'group' end;
  elsif coalesce(e.rights -> 'lead' ->> 'view', '') = 'all' and p.role <> 'manager' then
    v_scope := 'all';
  else
    v_scope := 'own';
  end if;

  if v_scope = 'all' then
    select array_agg(id) into v_users from profiles where is_active;
  elsif v_scope = 'group' then
    select array_agg(id) into v_users from profiles where is_active and group_id = p.group_id;
    select name into v_group from user_groups where id = p.group_id;
  else
    v_users := array[auth.uid()];
  end if;
  return jsonb_build_object('scope', v_scope, 'users', to_jsonb(coalesce(v_users, array[auth.uid()])), 'group', v_group);
end $$;

-- Негізгі көрсеткіштер. p_users — сүзгі (көлем ішінде ғана қолданылады).
create or replace function public.dashboard_stats2(p_from timestamptz, p_to timestamptz, p_users uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_scope jsonb := public.dashboard_scope();
  u uuid[];
  r jsonb;
begin
  select array_agg(x::uuid) into u from jsonb_array_elements_text(v_scope->'users') x;
  if p_users is not null and cardinality(p_users) > 0 then
    u := array(select unnest(u) intersect select unnest(p_users));
  end if;
  u := coalesce(u, '{}');

  with l as (
    select l.*, s.kind from leads l join stages s on s.id = l.stage_id
    where l.deleted_at is null and l.responsible_id = any(u)
  ), t as (
    select * from tasks where deleted_at is null and responsible_id = any(u)
  )
  select jsonb_build_object(
    'scope', v_scope->>'scope', 'group', v_scope->>'group', 'users_count', cardinality(u),
    -- Воронка
    'open_leads', (select count(*) from l where kind = 'open'),
    'open_sum', (select coalesce(sum(price),0) from l where kind = 'open'),
    'unsorted', (select count(*) from l where kind = 'unsorted'),
    'new_leads', (select count(*) from l where created_at between p_from and p_to),
    'new_sum', (select coalesce(sum(price),0) from l where created_at between p_from and p_to),
    'won_leads', (select count(*) from l where kind = 'won' and closed_at between p_from and p_to),
    'won_sum', (select coalesce(sum(price),0) from l where kind = 'won' and closed_at between p_from and p_to),
    'lost_leads', (select count(*) from l where kind = 'lost' and closed_at between p_from and p_to),
    'lost_sum', (select coalesce(sum(price),0) from l where kind = 'lost' and closed_at between p_from and p_to),
    'stale_leads', (select count(*) from l where kind = 'open' and stage_changed_at < now() - interval '7 days'),
    'leads_without_tasks', (select count(*) from l where kind in ('open','unsorted')
                              and not exists (select 1 from tasks x where x.entity = 'lead' and x.entity_id = l.id and not x.is_completed and x.deleted_at is null)),
    'leads_without_tasks_sum', (select coalesce(sum(price),0) from l where kind in ('open','unsorted')
                              and not exists (select 1 from tasks x where x.entity = 'lead' and x.entity_id = l.id and not x.is_completed and x.deleted_at is null)),
    -- Задачалар
    'overdue_tasks', (select count(*) from t where not is_completed and due_at < now()),
    'today_tasks', (select count(*) from t where not is_completed and due_at >= date_trunc('day', now()) and due_at < date_trunc('day', now()) + interval '1 day'),
    'todo_tasks', (select count(*) from t where not is_completed),
    'done_tasks', (select count(*) from t where is_completed and completed_at between p_from and p_to),
    -- Белсенділік
    'notes', (select count(*) from notes where created_by = any(u) and created_at between p_from and p_to and deleted_at is null),
    'incoming_calls', (select count(*) from calls where direction = 'in' and user_id = any(u) and created_at between p_from and p_to),
    'outgoing_calls', (select count(*) from calls where direction = 'out' and user_id = any(u) and created_at between p_from and p_to),
    'outgoing_messages', (select count(*) from messages where direction = 'out' and author_id = any(u) and created_at between p_from and p_to),
    'incoming_messages', (select count(*) from messages m join conversations c on c.id = m.conversation_id left join leads ll on ll.id = c.lead_id
                           where m.direction = 'in' and m.created_at between p_from and p_to
                             and ((v_scope->>'scope') = 'all' or ll.responsible_id = any(u))),
    -- Көздер
    'sources', (select coalesce(jsonb_agg(x), '[]') from (
        select coalesce(ls.name, 'Без источника') name, count(*) cnt, coalesce(sum(l.price),0) total
        from l left join lead_sources ls on ls.id = l.source_id
        where l.created_at between p_from and p_to group by 1 order by 2 desc limit 10) x),
    -- Менеджерлер рейтингі (РОП/әкімші үшін)
    'managers', (select coalesce(jsonb_agg(x order by x.won_sum desc, x.open_cnt desc), '[]') from (
        select p.id, p.full_name name,
               count(*) filter (where l.kind = 'open') open_cnt,
               coalesce(sum(l.price) filter (where l.kind = 'open'),0) open_sum,
               count(*) filter (where l.kind = 'won' and l.closed_at between p_from and p_to) won_cnt,
               coalesce(sum(l.price) filter (where l.kind = 'won' and l.closed_at between p_from and p_to),0) won_sum,
               count(*) filter (where l.kind = 'lost' and l.closed_at between p_from and p_to) lost_cnt,
               (select count(*) from t where t.responsible_id = p.id and not t.is_completed and t.due_at < now()) overdue,
               (select count(*) from t where t.responsible_id = p.id and t.is_completed and t.completed_at between p_from and p_to) done
        from profiles p left join l on l.responsible_id = p.id
        where p.id = any(u) group by p.id, p.full_name) x),
    -- Менің жақын задачаларым (тек өзімдікі)
    'my_tasks', (select coalesce(jsonb_agg(x order by x.due_at), '[]') from (
        select tt.id, tt.text, tt.due_at, tt.entity, tt.entity_id, ty.name type_name,
               case when tt.entity = 'lead' then (select name from leads where id = tt.entity_id)
                    when tt.entity = 'contact' then (select name from contacts where id = tt.entity_id) end entity_name
        from tasks tt left join task_types ty on ty.id = tt.type_id
        where tt.deleted_at is null and not tt.is_completed and tt.responsible_id = auth.uid()
          and tt.due_at < date_trunc('day', now()) + interval '1 day'
        order by tt.due_at limit 12) x),
    -- Айлық жоспар
    'goal_sum', (select coalesce(sum(target_sum),0) from goals where month = date_trunc('month', now())::date and user_id = any(u)),
    'goal_count', (select coalesce(sum(target_count),0) from goals where month = date_trunc('month', now())::date and user_id = any(u)),
    'month_won_sum', (select coalesce(sum(price),0) from l where kind = 'won' and closed_at >= date_trunc('month', now())),
    'month_won_count', (select count(*) from l where kind = 'won' and closed_at >= date_trunc('month', now()))
  ) into r;
  return r;
end $$;

grant execute on function public.dashboard_scope() to authenticated;
grant execute on function public.dashboard_stats2(timestamptz, timestamptz, uuid[]) to authenticated;
