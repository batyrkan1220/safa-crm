-- Salesbot триггері бірнеше этапқа: stage_ids (массив). Ескі stage_id да жұмыс істей береді.
create or replace function public.enqueue_automations() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record; b record;
begin
  for a in
    select * from public.automations
    where is_active and pipeline_id = new.pipeline_id
      and (stage_id is null or stage_id = new.stage_id)
      and (
        (tg_op = 'INSERT' and trigger in ('on_create','on_enter_or_create'))
        or (tg_op = 'UPDATE' and new.stage_id is distinct from old.stage_id and trigger in ('on_enter','on_enter_or_create'))
        or (tg_op = 'UPDATE' and new.responsible_id is distinct from old.responsible_id and trigger = 'on_responsible_change')
      )
  loop
    insert into public.automation_jobs(automation_id, lead_id, run_at)
    values (a.id, new.id, now() + make_interval(mins => a.delay_minutes));
  end loop;

  if new.deleted_at is null then
    for b in
      select s.id, t
      from public.salesbots s, jsonb_array_elements(coalesce(s.triggers, '[]'::jsonb)) t
      where s.is_active
        and (t->>'pipeline_id' is null or (t->>'pipeline_id')::bigint = new.pipeline_id)
        and (
          case
            when jsonb_typeof(t->'stage_ids') = 'array' and jsonb_array_length(t->'stage_ids') > 0
              then (t->'stage_ids') @> to_jsonb(new.stage_id)
            else (t->>'stage_id' is null or (t->>'stage_id')::bigint = new.stage_id)
          end
        )
        and (
          (tg_op = 'INSERT' and t->>'type' in ('stage_create','stage_enter_or_create'))
          or (tg_op = 'UPDATE' and new.stage_id is distinct from old.stage_id and t->>'type' in ('stage_enter','stage_enter_or_create'))
          or (tg_op = 'UPDATE' and new.responsible_id is distinct from old.responsible_id and t->>'type' = 'responsible_change')
        )
    loop
      insert into public.automation_jobs(salesbot_id, lead_id, step_index, run_at, bot_trigger)
      values (b.id, new.id, -1, now() + make_interval(mins => coalesce((b.t->>'delay_min')::int, 0)), b.t->>'id');
    end loop;
  end if;
  return new;
end $$;
