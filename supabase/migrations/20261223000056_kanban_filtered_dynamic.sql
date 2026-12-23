-- kanban_filtered: тек қойылған шарттармен динамикалық SQL — жоспарлаушы дұрыс индексті таңдайды
-- (бұрын «x is null or …» шарттары индексті өлтіріп, сүзгі 3+ секунд жүретін).
set statement_timeout = 0;

create or replace function public.kanban_filtered(p_pipeline bigint, p_f jsonb, p_limit int default 50)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  w text := 'le.tenant_id = $1 and le.pipeline_id = $2 and le.stage_id = any($3)';
  stages bigint[] := (select coalesce(array_agg(x::bigint), '{}') from jsonb_array_elements_text(coalesce(p_f->'stages', '[]')) x);
  resp uuid[] := (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_f->'resp', '[]')) x);
  cby uuid[] := (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_f->'created_by', '[]')) x);
  uby uuid[] := (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_f->'updated_by', '[]')) x);
  sources bigint[] := (select array_agg(x::bigint) from jsonb_array_elements_text(coalesce(p_f->'sources', '[]')) x);
  loss bigint[] := (select array_agg(x::bigint) from jsonb_array_elements_text(coalesce(p_f->'loss', '[]')) x);
  uns text[] := (select array_agg(x) from jsonb_array_elements_text(coalesce(p_f->'unsorted', '[]')) x);
  ids bigint[] := case when p_f ? 'ids' then (select coalesce(array_agg(x::bigint), '{}') from jsonb_array_elements_text(p_f->'ids') x) end;
  q_ids bigint[] := (select array_agg(x::bigint) from jsonb_array_elements_text(coalesce(p_f->'q_ids', '[]')) x);
  q text := nullif(p_f->>'q', '');
  dcol text := case p_f->>'date_col' when 'closed_at' then 'closed_at' when 'updated_at' then 'updated_at' else 'created_at' end;
  lim int := least(greatest(coalesce(p_limit, 50), 1), 200);
  res jsonb;
begin
  w := w || case when coalesce((p_f->>'deleted')::boolean, false) then ' and le.deleted_at is not null' else ' and le.deleted_at is null' end;
  if resp is not null then w := w || ' and le.responsible_id = any($4)'; end if;
  if cby is not null then w := w || ' and le.created_by = any($5)'; end if;
  if uby is not null then w := w || ' and le.updated_by = any($6)'; end if;
  if sources is not null then w := w || ' and le.source_id = any($7)'; end if;
  if loss is not null then w := w || ' and le.loss_reason_id = any($8)'; end if;
  if uns is not null then w := w || ' and le.unsorted_category = any($9)'; end if;
  if p_f->>'price_from' is not null then w := w || ' and le.price >= ($10->>''price_from'')::numeric'; end if;
  if p_f->>'price_to' is not null then w := w || ' and le.price <= ($10->>''price_to'')::numeric'; end if;
  if p_f->>'date_from' is not null then w := w || format(' and le.%I >= ($10->>''date_from'')::timestamptz', dcol); end if;
  if p_f->>'date_to' is not null then w := w || format(' and le.%I <= ($10->>''date_to'')::timestamptz', dcol); end if;
  if ids is not null then w := w || ' and le.id = any($11)'; end if;
  if q is not null then
    w := w || ' and (le.search_text ilike ''%'' || $12 || ''%'''
            || ' or le.id = ($10->>''q_id'')::bigint'
            || ' or le.id = any(coalesce($13, ''{}''))'
            || ' or le.id in (select lc.lead_id from public.contacts co join public.lead_contacts lc on lc.contact_id = co.id'
            || '   where co.tenant_id = $1 and co.deleted_at is null and co.search_text ilike ''%'' || $12 || ''%''))';
  end if;

  execute format($q$
    with base as (select le.* from public.leads le where %s),
    st as (select stage_id, count(*)::bigint as cnt, coalesce(sum(price), 0) as total from base group by stage_id),
    l as (
      select * from (
        select b.*, row_number() over (partition by b.stage_id order by b.stage_changed_at desc nulls last, b.created_at desc) as rn
        from base b
      ) z where z.rn <= %s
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
      ), '[]'))
  $q$, w, lim)
  into res
  using public.current_tenant(), p_pipeline, stages, resp, cby, uby, sources, loss, uns, p_f, ids, q, q_ids;
  return res;
end;
$$;
grant execute on function public.kanban_filtered(bigint, jsonb, int) to authenticated;
