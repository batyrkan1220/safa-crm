-- Звонки: amo-дағыдай есеп (топтап санау) + «Записи» беті үшін тыңдау/бағалау (разбор)
alter table public.calls add column if not exists reviewed_by uuid references public.profiles(id) on delete set null;
alter table public.calls add column if not exists reviewed_at timestamptz;
alter table public.calls add column if not exists review_score smallint check (review_score between 1 and 5);
alter table public.calls add column if not exists review_comment text;
create index if not exists calls_tenant_at on public.calls (tenant_id, created_at desc);
create index if not exists calls_user_at on public.calls (user_id, created_at desc);
create index if not exists calls_lead on public.calls (lead_id);

-- Есеп: әр сотрудник бойынша кіріс/шығыс саны мен ұзақтығы
create or replace function public.calls_stats(p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select user_id as id,
      count(*) filter (where direction = 'in') in_cnt, count(*) filter (where direction = 'out') out_cnt,
      coalesce(sum(duration_sec) filter (where direction = 'in'),0) in_sec, coalesce(sum(duration_sec) filter (where direction = 'out'),0) out_sec
    from calls where created_at between p_from and p_to group by user_id
  ) x
$$;
grant execute on function public.calls_stats(timestamptz, timestamptz) to authenticated;

-- Разбор: тек әкімші мен РОП бағалайды
create or replace function public.review_call(p_id bigint, p_score smallint, p_comment text)
returns void language plpgsql security definer set search_path = public as $$
declare r text;
begin
  select role::text into r from profiles where id = auth.uid() and tenant_id = public.current_tenant();
  if r not in ('admin','rop') then raise exception 'Оценивать звонки может только администратор или РОП'; end if;
  update calls set review_score = p_score, review_comment = nullif(trim(p_comment), ''), reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id and tenant_id = public.current_tenant();
end $$;
grant execute on function public.review_call(bigint, smallint, text) to authenticated;

-- «Записи» бетіндегі жоғарғы көрсеткіштер (сүзгімен)
create or replace function public.calls_summary(p_from timestamptz, p_to timestamptz, p_users uuid[] default null, p_dir text default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'total', count(*),
    'recorded', count(*) filter (where recording_url is not null),
    'answered', count(*) filter (where status = 'answered'),
    'missed', count(*) filter (where status <> 'answered'),
    'avg_sec', coalesce(round(avg(duration_sec) filter (where duration_sec > 0)), 0),
    'total_sec', coalesce(sum(duration_sec), 0),
    'reviewed', count(*) filter (where reviewed_at is not null),
    'avg_score', round(avg(review_score)::numeric, 1)
  )
  from calls
  where created_at between p_from and p_to
    and (p_users is null or user_id = any(p_users))
    and (p_dir is null or direction = p_dir)
$$;
grant execute on function public.calls_summary(timestamptz, timestamptz, uuid[], text) to authenticated;
