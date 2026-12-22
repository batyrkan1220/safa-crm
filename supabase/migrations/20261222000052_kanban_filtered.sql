-- Сүзгісі бар канбан: бүкіл тақта (әр этаптан p_limit) + этап санауыштары — БІР сұраныспен.
-- Бұрын әр этапқа бөлек сұраныс (count exact) жүретін — этап көп болса баяу.
set statement_timeout = 0;

create index if not exists leads_t_resp_stage_idx on public.leads (tenant_id, responsible_id, stage_id) where deleted_at is null;
create index if not exists leads_t_pipe_created_idx on public.leads (tenant_id, pipeline_id, created_at desc) where deleted_at is null;
create index if not exists leads_t_pipe_closed_idx on public.leads (tenant_id, pipeline_id, closed_at desc) where deleted_at is null;
create index if not exists leads_t_pipe_updated_idx on public.leads (tenant_id, pipeline_id, updated_at desc) where deleted_at is null;
create index if not exists entity_tags_t_tag_idx on public.entity_tags (tenant_id, entity, tag_id, entity_id);

/*
 p_f (бәрі міндетті емес):
   stages bigint[]   — қай этаптар (клиент есептейді)
   deleted bool      — «Удаленные»
   resp, created_by, updated_by uuid[]
   sources, loss bigint[];  unsorted text[]
   price_from, price_to numeric
   date_col 'created_at'|'closed_at'|'updated_at', date_from, date_to timestamptz
   q text (search_text ilike), q_id bigint, q_ids bigint[] (контакт арқылы табылғандар)
   ids bigint[]      — тег/контакт/беседа сүзгісінің нәтижесі (тек осылар)
*/
create or replace function public.kanban_filtered(p_pipeline bigint, p_f jsonb, p_limit int default 50)
returns jsonb language sql stable security invoker set search_path = public as $$
  with prm as (
    select
      (select coalesce(array_agg(x::bigint), '{}') from jsonb_array_elements_text(p_f->'stages') x) as stages,
      coalesce((p_f->>'deleted')::boolean, false) as deleted,
      (select array_agg(x::uuid) from jsonb_array_elements_text(p_f->'resp') x) as resp,
      (select array_agg(x::uuid) from jsonb_array_elements_text(p_f->'created_by') x) as cby,
      (select array_agg(x::uuid) from jsonb_array_elements_text(p_f->'updated_by') x) as uby,
      (select array_agg(x::bigint) from jsonb_array_elements_text(p_f->'sources') x) as sources,
      (select array_agg(x::bigint) from jsonb_array_elements_text(p_f->'loss') x) as loss,
      (select array_agg(x) from jsonb_array_elements_text(p_f->'unsorted') x) as unsorted,
      (p_f->>'price_from')::numeric as pf,
      (p_f->>'price_to')::numeric as pt,
      coalesce(p_f->>'date_col', 'created_at') as dcol,
      (p_f->>'date_from')::timestamptz as df,
      (p_f->>'date_to')::timestamptz as dt,
      nullif(p_f->>'q', '') as q,
      (p_f->>'q_id')::bigint as q_id,
      (select array_agg(x::bigint) from jsonb_array_elements_text(p_f->'q_ids') x) as q_ids,
      case when p_f ? 'ids' then (select coalesce(array_agg(x::bigint), '{}') from jsonb_array_elements_text(p_f->'ids') x) end as ids
  ),
  base as (
    select le.* from public.leads le, prm
    where le.tenant_id = (select public.current_tenant())
      and le.pipeline_id = p_pipeline
      and le.stage_id = any(prm.stages)
      and (case when prm.deleted then le.deleted_at is not null else le.deleted_at is null end)
      and (prm.resp is null or le.responsible_id = any(prm.resp))
      and (prm.cby is null or le.created_by = any(prm.cby))
      and (prm.uby is null or le.updated_by = any(prm.uby))
      and (prm.sources is null or le.source_id = any(prm.sources))
      and (prm.loss is null or le.loss_reason_id = any(prm.loss))
      and (prm.unsorted is null or le.unsorted_category = any(prm.unsorted))
      and (prm.pf is null or le.price >= prm.pf)
      and (prm.pt is null or le.price <= prm.pt)
      and (prm.df is null or (case prm.dcol when 'closed_at' then le.closed_at when 'updated_at' then le.updated_at else le.created_at end) >= prm.df)
      and (prm.dt is null or (case prm.dcol when 'closed_at' then le.closed_at when 'updated_at' then le.updated_at else le.created_at end) <= prm.dt)
      and (prm.q is null or le.search_text ilike '%' || prm.q || '%' or le.id = prm.q_id or le.id = any(coalesce(prm.q_ids, '{}')))
      and (prm.ids is null or le.id = any(prm.ids))
  ),
  st as (
    select stage_id, count(*)::bigint as cnt, coalesce(sum(price), 0) as total from base group by stage_id
  ),
  l as (
    select * from (
      select b.*, row_number() over (partition by b.stage_id order by b.stage_changed_at desc nulls last, b.created_at desc) as rn
      from base b
    ) z where z.rn <= least(greatest(p_limit, 1), 200)
  )
  select jsonb_build_object(
    'stats', coalesce((select jsonb_agg(jsonb_build_object('stage_id', stage_id, 'cnt', cnt, 'total', total)) from st), '[]'),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(l) - 'search_text' - 'rn' || jsonb_build_object('x', jsonb_build_object(
          'contactName', c.name, 'contactPhone', c.phones[1],
          'tags', coalesce((select jsonb_agg(t.name) from entity_tags et join tags t on t.id = et.tag_id where et.entity = 'lead' and et.entity_id = l.id), '[]'),
          'overdue', false,
          'avatar', cv.avatar_url, 'messenger', cv.messenger, 'lastText', cv.last_message_text,
          'lastAuthor', cv.last_message_author, 'lastAt', cv.last_message_at, 'needsReply', coalesce(cv.needs_reply, false), 'channel', cv.channel_label))
        order by l.stage_changed_at desc nulls last, l.created_at desc)
      from l
      left join lateral (select co.name, co.phones from lead_contacts lc join contacts co on co.id = lc.contact_id
                         where lc.lead_id = l.id order by lc.is_main desc limit 1) c on true
      left join lateral (select avatar_url, messenger, last_message_text, last_message_author, last_message_at, needs_reply, channel_label
                         from conversations where lead_id = l.id order by last_message_at desc nulls last limit 1) cv on true
    ), '[]')
  );
$$;
grant execute on function public.kanban_filtered(bigint, jsonb, int) to authenticated;
