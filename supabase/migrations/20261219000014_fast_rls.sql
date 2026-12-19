-- =====================================================================
-- ЖЫЛДАМДЫҚ: RLS құқық тексеруі әр жолға емес, сұранысқа бір рет есептеледі.
-- Бұрын can_access()/stage_access() әр жол үшін profiles/roles-ке сұраныс жасайтын
-- (40 000 сделкада — 40 000 сұраныс). Енді (select ...) арқылы бір рет (initplan).
-- Құқық логикасы өзгермейді.
-- =====================================================================

-- Пайдаланушының сущность/әрекет бойынша аумағы: all | own | group | none
create or replace function public.acc_scope(p_entity text, p_action text)
returns text language plpgsql stable security definer set search_path = public as $$
declare e record; v text;
begin
  if auth.uid() is null then return 'none'; end if;
  select * into e from public.effective_rights(auth.uid());
  if e is null then return 'none'; end if;
  if e.is_admin then return 'all'; end if;
  v := coalesce(e.rights -> p_entity ->> p_action, 'all');
  return case when v in ('all','own','group','none') then v else 'all' end;
end $$;

-- Менің тобымдағы пайдаланушылар (өзім қоса)
create or replace function public.my_group_users()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id), array[auth.uid()])
  from public.profiles me join public.profiles p on p.group_id = me.group_id
  where me.id = auth.uid() and me.group_id is not null
$$;

-- Осы әрекетке тыйым салынған этаптар (особые права на этапы)
create or replace function public.denied_stages(p_action text)
returns bigint[] language plpgsql stable security definer set search_path = public as $$
declare e record; k text; v jsonb; out bigint[] := '{}';
begin
  select * into e from public.effective_rights(auth.uid());
  if e is null or e.is_admin or e.stage_rights is null then return out; end if;
  for k, v in select * from jsonb_each(e.stage_rights) loop
    continue when k !~ '^[0-9]+$';
    if jsonb_typeof(v) = 'string' then
      if (v #>> '{}') = 'none' or ((v #>> '{}') = 'view' and p_action <> 'view') then out := out || k::bigint; end if;
    elsif jsonb_typeof(v) = 'object' and coalesce((v ->> p_action)::boolean, true) = false then
      out := out || k::bigint;
    end if;
  end loop;
  return out;
end $$;

grant execute on function public.acc_scope(text, text) to authenticated;
grant execute on function public.my_group_users() to authenticated;
grant execute on function public.denied_stages(text) to authenticated;

-- leads
drop policy if exists leads_sel on public.leads;
create policy leads_sel on public.leads for select to authenticated using (
  ( (select public.acc_scope('lead','view')) = 'all'
    or ((select public.acc_scope('lead','view')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
    or ((select public.acc_scope('lead','view')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))) )
  and stage_id not in (select unnest(public.denied_stages('view'))));
drop policy if exists leads_upd on public.leads;
create policy leads_upd on public.leads for update to authenticated using (
  ( (select public.acc_scope('lead','edit')) = 'all'
    or ((select public.acc_scope('lead','edit')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
    or ((select public.acc_scope('lead','edit')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))) )
  and stage_id not in (select unnest(public.denied_stages('edit'))));
drop policy if exists leads_del on public.leads;
create policy leads_del on public.leads for delete to authenticated using (
  ( (select public.acc_scope('lead','delete')) = 'all'
    or ((select public.acc_scope('lead','delete')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
    or ((select public.acc_scope('lead','delete')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))) )
  and stage_id not in (select unnest(public.denied_stages('delete'))));

-- contacts / companies / tasks
drop policy if exists contacts_sel on public.contacts;
create policy contacts_sel on public.contacts for select to authenticated using (
  (select public.acc_scope('contact','view')) = 'all'
  or ((select public.acc_scope('contact','view')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
  or ((select public.acc_scope('contact','view')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))));
drop policy if exists contacts_upd on public.contacts;
create policy contacts_upd on public.contacts for update to authenticated using (
  (select public.acc_scope('contact','edit')) = 'all'
  or ((select public.acc_scope('contact','edit')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
  or ((select public.acc_scope('contact','edit')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))));
drop policy if exists contacts_del on public.contacts;
create policy contacts_del on public.contacts for delete to authenticated using (
  (select public.acc_scope('contact','delete')) = 'all'
  or ((select public.acc_scope('contact','delete')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
  or ((select public.acc_scope('contact','delete')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))));

drop policy if exists companies_sel on public.companies;
create policy companies_sel on public.companies for select to authenticated using (
  (select public.acc_scope('company','view')) = 'all'
  or ((select public.acc_scope('company','view')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
  or ((select public.acc_scope('company','view')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))));
drop policy if exists companies_upd on public.companies;
create policy companies_upd on public.companies for update to authenticated using (
  (select public.acc_scope('company','edit')) = 'all'
  or ((select public.acc_scope('company','edit')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
  or ((select public.acc_scope('company','edit')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))));
drop policy if exists companies_del on public.companies;
create policy companies_del on public.companies for delete to authenticated using (
  (select public.acc_scope('company','delete')) = 'all'
  or ((select public.acc_scope('company','delete')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
  or ((select public.acc_scope('company','delete')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))));

drop policy if exists tasks_sel on public.tasks;
create policy tasks_sel on public.tasks for select to authenticated using (
  (select public.acc_scope('task','view')) = 'all'
  or ((select public.acc_scope('task','view')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
  or ((select public.acc_scope('task','view')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))));
drop policy if exists tasks_upd on public.tasks;
create policy tasks_upd on public.tasks for update to authenticated using (
  created_by = (select auth.uid())
  or (select public.acc_scope('task','edit')) = 'all'
  or ((select public.acc_scope('task','edit')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
  or ((select public.acc_scope('task','edit')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))));
drop policy if exists tasks_del on public.tasks;
create policy tasks_del on public.tasks for delete to authenticated using (
  (select public.acc_scope('task','delete')) = 'all'
  or ((select public.acc_scope('task','delete')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
  or ((select public.acc_scope('task','delete')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))));

-- Жиі қолданылатын сүзгілерге индекстер
create index if not exists leads_pipe_stage_created on public.leads (pipeline_id, stage_id, created_at desc) where deleted_at is null;
create index if not exists leads_resp on public.leads (responsible_id) where deleted_at is null;
create index if not exists tasks_entity_open on public.tasks (entity, entity_id) where not is_completed and deleted_at is null;
create index if not exists entity_tags_ent on public.entity_tags (entity, entity_id);
create index if not exists lead_contacts_contact on public.lead_contacts (contact_id);
create index if not exists contacts_created on public.contacts (created_at desc) where deleted_at is null;
create index if not exists companies_created on public.companies (created_at desc) where deleted_at is null;

-- Канбан бір сұраныспен: әр этаптан алғашқы N сделка + контакт, телефон, тегтер, ең жақын задача
-- (security invoker — RLS сақталады)
create or replace function public.kanban_board(p_pipeline bigint, p_limit int default 50)
returns jsonb language sql stable security invoker set search_path = public as $$
  with st as (
    select id from stages where pipeline_id = p_pipeline and kind in ('open','unsorted')
  ), l as (
    select * from (
      select le.*, row_number() over (partition by le.stage_id order by le.created_at desc) rn
      from leads le where le.pipeline_id = p_pipeline and le.deleted_at is null and le.stage_id in (select id from st)
    ) z where rn <= p_limit
  )
  select coalesce(jsonb_agg(to_jsonb(l) - 'rn' - 'search_text' || jsonb_build_object('x', jsonb_build_object(
      'contactName', c.name, 'contactPhone', c.phones[1],
      'tags', coalesce((select jsonb_agg(t.name) from entity_tags et join tags t on t.id = et.tag_id where et.entity = 'lead' and et.entity_id = l.id), '[]'),
      'nextTaskAt', nt.due_at, 'overdue', coalesce(nt.due_at < now(), false)))
    order by l.created_at desc), '[]')
  from l
  left join lateral (select co.name, co.phones from lead_contacts lc join contacts co on co.id = lc.contact_id
                     where lc.lead_id = l.id order by lc.is_main desc limit 1) c on true
  left join lateral (select due_at from tasks tk where tk.entity = 'lead' and tk.entity_id = l.id and not tk.is_completed and tk.deleted_at is null
                     order by due_at limit 1) nt on true
$$;
grant execute on function public.kanban_board(bigint, int) to authenticated;
