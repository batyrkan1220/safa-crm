-- ЖЫЛДАМДЫҚ: Рабочий стол, чаттар (менеджерлерде), аналитика және кіріс вебхуктар.
-- Құқық логикасы мен есеп нәтижелері ӨЗГЕРМЕЙДІ — тек есептеу жолы.
set statement_timeout = 0;
set lock_timeout = '15s';

-- ── 1. Жетіспейтін индекстер ────────────────────────────────────────────
-- Кіріс хабар/статус вебхугі external_id бойынша бүкіл messages кестесін қарап шығатын
create index if not exists messages_t_external_idx on public.messages (tenant_id, external_id) where external_id is not null;
-- Жаңа хабарда клиентті messenger_ids арқылы іздеу
create index if not exists contacts_messenger_gin on public.contacts using gin (messenger_ids jsonb_path_ops);
-- Кезең бойынша санау (Рабочий стол, Отчет по сотрудникам)
create index if not exists notes_t_created_idx on public.notes (tenant_id, created_at) include (created_by, deleted_at);
create index if not exists messages_t_created_idx on public.messages (tenant_id, created_at) include (direction, author_id, conversation_id);
create index if not exists tasks_t_resp_idx on public.tasks (tenant_id, responsible_id) include (is_completed, due_at, completed_at) where deleted_at is null;
-- Есептер кең жолдарды (custom өрістерімен) емес, осы шағын индексті оқиды
create index if not exists leads_t_report_idx on public.leads (tenant_id, responsible_id)
  include (id, pipeline_id, stage_id, price, source_id, created_at, closed_at, stage_changed_at) where deleted_at is null;

-- events/notes/calls құқық тексеруі кең leads/contacts кестесін емес, осы шағын индекстерді оқиды
create index if not exists leads_t_acl_idx on public.leads (tenant_id, id) include (responsible_id, stage_id);
create index if not exists contacts_t_acl_idx on public.contacts (tenant_id, id) include (responsible_id, deleted_at);

-- Үлкен кестелер жиірек тазалансын: index-only оқу жылдам болып қалады
alter table public.leads         set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
alter table public.contacts      set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
alter table public.conversations set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
alter table public.messages      set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.02);
alter table public.notes         set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.02);

-- ── 2. Чат көрінуі: құқық деңгейі сұранысқа БІР рет есептеледі ──────────
-- Бұрын conv_visible() әр чатқа chat_scope()-ты қайта есептейтін (19 000 чат = 19 000 рет).
-- Логика conv_visible()-пен бірдей; деңгей сырттан беріледі (саясаттағы initplan).
create or replace function public.conv_visible_as(p_scope text, p_lead bigint, p_conv bigint)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare r uuid;
begin
  if p_scope = 'all' then return true; end if;
  if p_scope is null or p_scope not in ('own', 'group') then return false; end if;
  if p_lead is null then return true; end if;
  select responsible_id into r from public.leads where id = p_lead;
  if r is null or r = auth.uid() then return true; end if;
  if p_scope = 'group' and r = any(public.my_group_users()) then return true; end if;
  return exists (select 1 from public.conversation_participants cp where cp.conversation_id = p_conv and cp.user_id = auth.uid());
end $$;
revoke all on function public.conv_visible_as(text, bigint, bigint) from public, anon;
grant execute on function public.conv_visible_as(text, bigint, bigint) to authenticated, service_role;

alter policy conv_sel on public.conversations
  using ((select public.chat_scope()) = 'all' or public.conv_visible_as((select public.chat_scope()), lead_id, id));
alter policy conv_upd on public.conversations
  using ((select public.chat_scope()) = 'all' or public.conv_visible_as((select public.chat_scope()), lead_id, id));
alter policy msg_sel on public.messages
  using ((select public.chat_scope()) = 'all'
         or exists (select 1 from public.conversations c where c.id = conversation_id and public.conv_visible_as((select public.chat_scope()), c.lead_id, c.id)));
alter policy msg_ins on public.messages
  with check ((select public.chat_scope()) = 'all'
         or exists (select 1 from public.conversations c where c.id = conversation_id and public.conv_visible_as((select public.chat_scope()), c.lead_id, c.id)));
alter policy msg_upd on public.messages
  using ((select public.chat_scope()) = 'all'
         or exists (select 1 from public.conversations c where c.id = conversation_id and public.conv_visible_as((select public.chat_scope()), c.lead_id, c.id)));

-- ── 3. Рабочий стол: бір өтумен санау ───────────────────────────────────
-- Бұрын әр менеджерге барлық тапсырма қайта қаралатын (600+ профиль × 75 000 тапсырма).
create or replace function public.dashboard_stats2(p_from timestamptz, p_to timestamptz, p_users uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_scope jsonb := public.dashboard_scope();
  v_tid bigint := public.current_tenant();
  u uuid[];
  r jsonb;
  v_tz text := coalesce((select timezone from account_settings where tenant_id = public.current_tenant() limit 1), 'Asia/Almaty');
  v_month timestamptz;
  v_tomorrow timestamptz;
begin
  -- Ай мен күн шекаралары аккаунт уақыт белдеуімен (Алматы), UTC емес
  v_month := date_trunc('month', now() at time zone v_tz) at time zone v_tz;
  v_tomorrow := (date_trunc('day', now() at time zone v_tz) + interval '1 day') at time zone v_tz;
  select array_agg(x::uuid) into u from jsonb_array_elements_text(v_scope->'users') x;
  if p_users is not null and cardinality(p_users) > 0 then
    u := array(select unnest(u) intersect select unnest(p_users));
  end if;
  u := coalesce(u, '{}');

  with l as materialized (       -- тек керек бағандар
    select l.id, l.price, l.source_id, l.responsible_id, l.created_at, l.closed_at, l.stage_changed_at, s.kind
    from leads l join stages s on s.id = l.stage_id
    where l.tenant_id = v_tid and l.deleted_at is null and l.responsible_id = any(u)
  ), la as (
    select
      count(*) filter (where kind = 'open') open_leads, coalesce(sum(price) filter (where kind = 'open'),0) open_sum,
      count(*) filter (where kind = 'unsorted') unsorted,
      count(*) filter (where created_at between p_from and p_to) new_leads, coalesce(sum(price) filter (where created_at between p_from and p_to),0) new_sum,
      count(*) filter (where kind = 'won' and closed_at between p_from and p_to) won_leads, coalesce(sum(price) filter (where kind = 'won' and closed_at between p_from and p_to),0) won_sum,
      count(*) filter (where kind = 'lost' and closed_at between p_from and p_to) lost_leads, coalesce(sum(price) filter (where kind = 'lost' and closed_at between p_from and p_to),0) lost_sum,
      count(*) filter (where kind = 'open' and stage_changed_at < now() - interval '7 days') stale_leads,
      count(*) filter (where kind = 'won' and closed_at >= v_month and closed_at <= now()) month_won_count,
      coalesce(sum(price) filter (where kind = 'won' and closed_at >= v_month and closed_at <= now()),0) month_won_sum
    from l
  ), nt as (                     -- ашық тапсырмасы жоқ сделкалар
    select count(*) c, coalesce(sum(l.price),0) s from l
    where l.kind in ('open','unsorted')
      and not exists (select 1 from tasks x where x.tenant_id = v_tid and x.entity = 'lead' and x.entity_id = l.id and not x.is_completed and x.deleted_at is null)
  ), tg as (
    select responsible_id rid,
      count(*) filter (where not is_completed and due_at < now()) overdue,
      count(*) filter (where not is_completed and due_at >= (v_tomorrow - interval '1 day') and due_at < v_tomorrow) today,
      count(*) filter (where not is_completed) todo,
      count(*) filter (where is_completed and completed_at between p_from and p_to) done
    from tasks where tenant_id = v_tid and deleted_at is null and responsible_id = any(u) group by 1
  ), lg as (
    select responsible_id rid,
      count(*) filter (where kind = 'open') open_cnt, coalesce(sum(price) filter (where kind = 'open'),0) open_sum,
      count(*) filter (where kind = 'won' and closed_at between p_from and p_to) won_cnt,
      coalesce(sum(price) filter (where kind = 'won' and closed_at between p_from and p_to),0) won_sum,
      count(*) filter (where kind = 'lost' and closed_at between p_from and p_to) lost_cnt
    from l group by 1
  ), ca as (
    select count(*) filter (where direction = 'in') i, count(*) filter (where direction = 'out') o
    from calls where tenant_id = v_tid and user_id = any(u) and created_at between p_from and p_to
  )
  select jsonb_build_object(
    'scope', v_scope->>'scope', 'group', v_scope->>'group', 'users_count', cardinality(u),
    'open_leads', la.open_leads, 'open_sum', la.open_sum, 'unsorted', la.unsorted,
    'new_leads', la.new_leads, 'new_sum', la.new_sum,
    'won_leads', la.won_leads, 'won_sum', la.won_sum, 'lost_leads', la.lost_leads, 'lost_sum', la.lost_sum,
    'stale_leads', la.stale_leads,
    'leads_without_tasks', nt.c, 'leads_without_tasks_sum', nt.s,
    'overdue_tasks', (select coalesce(sum(overdue),0) from tg), 'today_tasks', (select coalesce(sum(today),0) from tg),
    'todo_tasks', (select coalesce(sum(todo),0) from tg), 'done_tasks', (select coalesce(sum(done),0) from tg),
    'notes', (select count(*) from notes where tenant_id = v_tid and created_by = any(u) and created_at between p_from and p_to and deleted_at is null),
    'incoming_calls', ca.i, 'outgoing_calls', ca.o,
    'outgoing_messages', (select count(*) from messages where tenant_id = v_tid and direction = 'out' and author_id = any(u) and created_at between p_from and p_to),
    'incoming_messages', (select count(*) from messages m join conversations c on c.id = m.conversation_id left join leads ll on ll.id = c.lead_id
                           where m.tenant_id = v_tid and m.direction = 'in' and m.created_at between p_from and p_to
                             and ((v_scope->>'scope') = 'all' or ll.responsible_id = any(u))),
    'sources', (select coalesce(jsonb_agg(x), '[]') from (
        select coalesce(ls.name, 'Без источника') name, count(*) cnt, coalesce(sum(l.price),0) total
        from l left join lead_sources ls on ls.id = l.source_id
        where l.created_at between p_from and p_to group by 1 order by 2 desc limit 10) x),
    'managers', (select coalesce(jsonb_agg(x order by x.won_sum desc, x.open_cnt desc), '[]') from (
        select p.id, p.full_name name,
               coalesce(lg.open_cnt,0) open_cnt, coalesce(lg.open_sum,0) open_sum,
               coalesce(lg.won_cnt,0) won_cnt, coalesce(lg.won_sum,0) won_sum, coalesce(lg.lost_cnt,0) lost_cnt,
               coalesce(tg.overdue,0) overdue, coalesce(tg.done,0) done
        from profiles p left join lg on lg.rid = p.id left join tg on tg.rid = p.id
        where p.id = any(u)) x),
    'my_tasks', (select coalesce(jsonb_agg(x order by x.due_at), '[]') from (
        select tt.id, tt.text, tt.due_at, tt.entity, tt.entity_id, ty.name type_name,
               case when tt.entity = 'lead' then (select name from leads where id = tt.entity_id)
                    when tt.entity = 'contact' then (select name from contacts where id = tt.entity_id) end entity_name
        from tasks tt left join task_types ty on ty.id = tt.type_id
        where tt.deleted_at is null and not tt.is_completed and tt.responsible_id = auth.uid()
          and tt.due_at < v_tomorrow
        order by tt.due_at limit 12) x),
    'goal_sum', (select coalesce(sum(target_sum),0) from goals where month = (v_month at time zone v_tz)::date and user_id = any(u)),
    'goal_count', (select coalesce(sum(target_count),0) from goals where month = (v_month at time zone v_tz)::date and user_id = any(u)),
    'month_won_sum', la.month_won_sum, 'month_won_count', la.month_won_count
  ) into r from la, nt, ca;
  return r;
end $$;
grant execute on function public.dashboard_stats2(timestamptz, timestamptz, uuid[]) to authenticated;

-- ── 4. Есептерге көбірек жұмыс жады (2 МБ жетпей, дискіге жазатын) ───────
alter function public.dashboard_stats2(timestamptz, timestamptz, uuid[]) set work_mem = '16MB';
alter function public.consolidated_report(text, timestamptz, timestamptz, uuid[]) set work_mem = '16MB';
alter function public.employees_report(timestamptz, timestamptz) set work_mem = '16MB';
alter function public.sales_analysis(bigint, timestamptz, timestamptz, text, uuid[]) set work_mem = '16MB';

-- ── 5. Realtime: «Задачи» бөлімі жоқ, оны ешкім тыңдамайды ──────────────
do $$ begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tasks') then
    alter publication supabase_realtime drop table public.tasks;
  end if;
end $$;

analyze public.leads; analyze public.contacts; analyze public.tasks; analyze public.messages; analyze public.conversations; analyze public.notes;
reset lock_timeout;
