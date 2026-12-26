-- «События» бетіне нақты аналитика: түрлер, менеджерлер, күндер бойынша саны,
-- жауаптының ауысуы (кімнен → кімге, неше рет), этап ауысулары, жиі ауыстырылған сделкалар.
-- security invoker — events кестесінің RLS-і (тенант, құқықтар) өзі қолданылады.
create or replace function public.events_summary(
  p_from timestamptz default null, p_to timestamptz default null,
  p_users uuid[] default null, p_entities text[] default null, p_types text[] default null,
  p_before text default null, p_after text default null,
  p_before_in text[] default null, p_after_in text[] default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with e as (
    select * from events
    where (p_from is null or created_at >= p_from) and (p_to is null or created_at <= p_to)
      and (p_users is null or author_id = any(p_users))
      and (p_entities is null or entity = any(p_entities))
      and (p_types is null or type = any(p_types))
      and (p_before is null or before_text ilike '%' || p_before || '%')
      and (p_after is null or after_text ilike '%' || p_after || '%')
      and (p_before_in is null or before_text = any(p_before_in))
      and (p_after_in is null or after_text = any(p_after_in))
  )
  select jsonb_build_object(
    'total', (select count(*) from e),
    'by_type', coalesce((select jsonb_agg(x order by x.n desc) from (select type, count(*) n from e group by type) x), '[]'),
    'by_author', coalesce((select jsonb_agg(x order by x.n desc) from (select author_id, count(*) n from e group by author_id order by n desc limit 30) x), '[]'),
    'by_day', coalesce((select jsonb_agg(x order by x.d) from (
        select (created_at at time zone 'Asia/Almaty')::date d, count(*) n from e group by 1) x), '[]'),
    'transfers', coalesce((select jsonb_agg(x order by x.n desc) from (
        select value_before #>> '{}' as "from", value_after #>> '{}' as "to", count(*) n,
               count(distinct entity_id) objects
        from e where type = 'responsible_changed' group by 1, 2 order by n desc limit 50) x), '[]'),
    'transfer_by_author', coalesce((select jsonb_agg(x order by x.n desc) from (
        select author_id, count(*) n from e where type = 'responsible_changed' group by 1 order by n desc limit 20) x), '[]'),
    'top_reassigned', coalesce((select jsonb_agg(x order by x.n desc) from (
        select entity, entity_id, max(entity_name) as name, count(*) n,
               (array_agg(value_after #>> '{}' order by created_at desc))[1] as last_to
        from e where type = 'responsible_changed' group by 1, 2 having count(*) > 1 order by n desc limit 15) x), '[]'),
    'stage_moves', coalesce((select jsonb_agg(x order by x.n desc) from (
        select value_before #>> '{}' as "from", value_after #>> '{}' as "to", count(*) n
        from e where type = 'stage_changed' group by 1, 2 order by n desc limit 40) x), '[]'),
    'fields', coalesce((select jsonb_agg(x order by x.n desc) from (
        select field, count(*) n from e where type = 'field_changed' and field is not null group by 1 order by n desc limit 15) x), '[]')
  )
$$;
revoke all on function public.events_summary(timestamptz, timestamptz, uuid[], text[], text[], text, text, text[], text[]) from public, anon;
grant execute on function public.events_summary(timestamptz, timestamptz, uuid[], text[], text[], text, text, text[], text[]) to authenticated;
create index if not exists events_type_at_idx on public.events (type, created_at desc);
