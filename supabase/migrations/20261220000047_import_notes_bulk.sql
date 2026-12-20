-- Импорт жылдамдығы: «дела» мен комментарийлерді бір INSERT-пен жазу (бұрын әр жол жеке субтранзакциямен — Micro дискіде өте баяу).
-- Бұрын импортталғандары өткізіледі (import_map), жаңалары бір сұраныспен қосылып, картаға бірден жазылады.
create or replace function public.import_notes_bulk(p_tenant bigint, p_source text, p_entity text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_out jsonb;
begin
  perform set_config('app.importing', '1', true);
  perform set_config('app.tenant', p_tenant::text, true);
  with src as (
    select x->>'_ext' as ext, x
    from jsonb_array_elements(p_rows) x
    where not exists (select 1 from import_map m where m.tenant_id = p_tenant and m.source = p_source and m.entity = p_entity and m.ext_id = x->>'_ext')
  ),
  ins as (
    insert into notes (tenant_id, entity, entity_id, kind, body, params, created_by, created_at)
    select p_tenant, x->>'entity', (x->>'entity_id')::bigint, (x->>'kind')::note_kind, coalesce(x->>'body', ''),
           coalesce(x->'params', '{}'::jsonb) || jsonb_build_object('b24_ext', ext),
           nullif(x->>'created_by', '')::uuid, coalesce((x->>'created_at')::timestamptz, now())
    from src
    returning id, params->>'b24_ext' as ext
  ),
  mp as (
    insert into import_map (tenant_id, source, entity, ext_id, local_id)
    select p_tenant, p_source, p_entity, ext, id::text from ins
    on conflict (tenant_id, source, entity, ext_id) do update set local_id = excluded.local_id
    returning ext_id, local_id
  )
  select coalesce(jsonb_object_agg(ext_id, local_id), '{}'::jsonb) into v_out from mp;
  -- Бұрын импортталғандарды да нәтижеге қосамыз (прогресс дұрыс саналуы үшін)
  select v_out || coalesce(jsonb_object_agg(m.ext_id, m.local_id), '{}'::jsonb) into v_out
  from import_map m
  where m.tenant_id = p_tenant and m.source = p_source and m.entity = p_entity
    and m.ext_id in (select x->>'_ext' from jsonb_array_elements(p_rows) x)
    and not (v_out ? m.ext_id);
  return v_out;
end $$;
revoke all on function public.import_notes_bulk(bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.import_notes_bulk(bigint, text, text, jsonb) to service_role;
