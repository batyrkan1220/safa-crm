-- Бағанды төмен айналдырғанда келесі 50 сделка: индекс бойынша реттелген оқу (санаусыз, бір сұраныс,
-- контакт/чат/тег бірге). Бұрын әр бетке бүкіл этап саналып (count), бөлек байыту сұраныстары жүретін.
create or replace function public.kanban_stage(p_stage bigint, p_offset int default 0, p_limit int default 50)
returns jsonb language sql stable security invoker set search_path = public as $$
  with l as (
    select le.* from public.leads le
    where le.deleted_at is null and le.stage_id = p_stage
      and le.tenant_id = (select public.current_tenant())
    order by le.stage_changed_at desc nulls last, le.created_at desc
    offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 200)
  )
  select coalesce(jsonb_agg(to_jsonb(l) - 'search_text' || jsonb_build_object('x', jsonb_build_object(
      'contactName', c.name, 'contactPhone', c.phones[1],
      'tags', coalesce((select jsonb_agg(t.name) from entity_tags et join tags t on t.id = et.tag_id where et.entity = 'lead' and et.entity_id = l.id), '[]'),
      'overdue', false,
      'avatar', cv.avatar_url, 'messenger', cv.messenger, 'lastText', cv.last_message_text,
      'lastAuthor', cv.last_message_author, 'lastAt', cv.last_message_at, 'needsReply', coalesce(cv.needs_reply, false), 'channel', cv.channel_label))
    order by l.stage_changed_at desc nulls last, l.created_at desc), '[]')
  from l
  left join lateral (select co.name, co.phones from lead_contacts lc join contacts co on co.id = lc.contact_id
                     where lc.lead_id = l.id order by lc.is_main desc limit 1) c on true
  left join lateral (select avatar_url, messenger, last_message_text, last_message_author, last_message_at, needs_reply, channel_label
                     from conversations where lead_id = l.id order by last_message_at desc nulls last limit 1) cv on true
$$;
grant execute on function public.kanban_stage(bigint, int, int) to authenticated;
