-- Лидерборд: әр компанияның өз рейтинг экраны (ТВ/офис үшін). Баптау — «Настройки → Лидерборд».
-- Көрсеткіш: сәтті (won) сделкалардың сомасы, жабылған күні бойынша (компания уақыт белдеуімен).
create table if not exists public.leaderboard_settings (
  tenant_id     bigint primary key references public.tenants(id) on delete cascade,
  enabled       boolean not null default true,
  title         text,
  day_plan      numeric(14,2) not null default 0,
  month_plan    numeric(14,2) not null default 0,
  prizes        jsonb not null default '[]',   -- [{title, subtitle, image}] — 1-3 орын
  sector_plans  jsonb not null default '{}',   -- {"<group_id>": жоспар/ай}
  hidden_groups jsonb not null default '[]',   -- көрсетілмейтін топтар
  public_token  text unique not null default md5(random()::text || clock_timestamp()::text),
  updated_at    timestamptz not null default now()
);
alter table public.leaderboard_settings enable row level security;
-- Тікелей қолжетімділік жоқ: тек төмендегі функциялар арқылы
revoke all on public.leaderboard_settings from anon, authenticated;

-- Әкімші: баптауларды оқу (топтар тізімімен)
create or replace function public.lb_get_settings() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_tid bigint := public.current_tenant(); s public.leaderboard_settings;
begin
  if not public.is_admin() then raise exception 'Только для администратора'; end if;
  insert into public.leaderboard_settings (tenant_id) values (v_tid) on conflict (tenant_id) do nothing;
  select * into s from public.leaderboard_settings where tenant_id = v_tid;
  return jsonb_build_object(
    'enabled', s.enabled, 'title', s.title, 'day_plan', s.day_plan, 'month_plan', s.month_plan,
    'prizes', s.prizes, 'sector_plans', s.sector_plans, 'hidden_groups', s.hidden_groups, 'public_token', s.public_token,
    'groups', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'color', g.color,
                 'managers', (select count(*) from public.profiles p where p.tenant_id = v_tid and p.group_id = g.id and p.is_active)) order by g.sort, g.id), '[]')
               from public.user_groups g where g.tenant_id = v_tid)
  );
end $$;

create or replace function public.lb_save_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_tid bigint := public.current_tenant();
begin
  if not public.is_admin() then raise exception 'Только для администратора'; end if;
  insert into public.leaderboard_settings (tenant_id) values (v_tid) on conflict (tenant_id) do nothing;
  update public.leaderboard_settings s set
    enabled       = coalesce((p->>'enabled')::boolean, s.enabled),
    title         = case when p ? 'title' then nullif(trim(p->>'title'), '') else s.title end,
    day_plan      = coalesce((p->>'day_plan')::numeric, s.day_plan),
    month_plan    = coalesce((p->>'month_plan')::numeric, s.month_plan),
    prizes        = coalesce(p->'prizes', s.prizes),
    sector_plans  = coalesce(p->'sector_plans', s.sector_plans),
    hidden_groups = coalesce(p->'hidden_groups', s.hidden_groups),
    public_token  = case when (p->>'new_token')::boolean then md5(random()::text || clock_timestamp()::text) else s.public_token end,
    updated_at    = now()
  where s.tenant_id = v_tid;
end $$;

-- Деректер: ішкі бет (кірген қызметкер) немесе ТВ сілтемесі (токен)
create or replace function public.lb_data(p_token text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tid bigint; s public.leaderboard_settings; v_tz text;
  v_day timestamptz; v_month timestamptz; v_next timestamptz; v_mdate date; v_frac numeric;
  r jsonb;
begin
  if coalesce(p_token, '') <> '' then
    select * into s from public.leaderboard_settings where public_token = p_token and enabled;
    if not found then return null; end if;
    v_tid := s.tenant_id;
  else
    if auth.uid() is null then return null; end if;
    v_tid := public.current_tenant();
    select * into s from public.leaderboard_settings where tenant_id = v_tid;
  end if;
  v_tz := coalesce((select timezone from public.account_settings where tenant_id = v_tid limit 1), 'Asia/Almaty');
  v_day := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
  v_month := date_trunc('month', now() at time zone v_tz) at time zone v_tz;
  v_next := (date_trunc('month', now() at time zone v_tz) + interval '1 month') at time zone v_tz;
  v_mdate := date_trunc('month', now() at time zone v_tz)::date;
  v_frac := greatest(extract(epoch from now() - v_month) / extract(epoch from v_next - v_month), 0.01);

  with w as materialized (
    select l.responsible_id rid, l.price, l.closed_at
    from public.leads l join public.stages st on st.id = l.stage_id
    where l.tenant_id = v_tid and l.deleted_at is null and st.kind = 'won'
      and l.closed_at >= v_month and l.closed_at < v_next and l.responsible_id is not null
  ), pu as (
    select p.id, p.full_name, p.avatar_url, p.group_id,
           coalesce(sum(w.price) filter (where w.closed_at >= v_day), 0) day_sum,
           count(w.rid) filter (where w.closed_at >= v_day) day_cnt,
           coalesce(sum(w.price), 0) month_sum, count(w.rid) month_cnt
    from public.profiles p left join w on w.rid = p.id
    where p.tenant_id = v_tid and p.is_active
    group by p.id
  ), g as (
    select ug.id, ug.name, ug.color, count(pu.id) managers,
           coalesce(sum(pu.day_sum), 0) day_sum, coalesce(sum(pu.month_sum), 0) month_sum,
           coalesce(nullif((coalesce(s.sector_plans, '{}'::jsonb)->>ug.id::text)::numeric, 0),
                    (select nullif(sum(gg.target_sum), 0) from public.goals gg where gg.tenant_id = v_tid and gg.group_id = ug.id and gg.month = v_mdate), 0) plan
    from public.user_groups ug left join pu on pu.group_id = ug.id
    where ug.tenant_id = v_tid and not (coalesce(s.hidden_groups, '[]'::jsonb) @> to_jsonb(ug.id))
    group by ug.id
  ), tot as (
    select coalesce(sum(day_sum), 0) day_sum, coalesce(sum(month_sum), 0) month_sum from pu
  )
  select jsonb_build_object(
    'title', coalesce(s.title, (select name from public.tenants where id = v_tid)),
    'company', (select name from public.tenants where id = v_tid),
    'tz', v_tz, 'now', now(),
    'prizes', coalesce(s.prizes, '[]'::jsonb),
    'day_plan', coalesce(s.day_plan, 0),
    'month_plan', coalesce(nullif(s.month_plan, 0), (select coalesce(sum(plan), 0) from g)),
    'day_sum', tot.day_sum, 'month_sum', tot.month_sum,
    'forecast', round(tot.month_sum / v_frac),
    'sectors', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color, 'managers', managers,
                   'day_sum', day_sum, 'month_sum', month_sum, 'plan', plan,
                   'pct', case when plan > 0 then round(month_sum * 100 / plan) else null end)
                 order by case when plan > 0 then month_sum / plan else 0 end desc, month_sum desc), '[]')
               from g where managers > 0 or month_sum > 0),
    'top_day', (select coalesce(jsonb_agg(x order by x.sum desc), '[]') from (
        select pu.id, pu.full_name name, pu.avatar_url avatar, ug.name grp, ug.color grp_color, pu.day_sum sum, pu.day_cnt cnt
        from pu left join public.user_groups ug on ug.id = pu.group_id
        where pu.day_sum > 0 order by pu.day_sum desc limit 10) x),
    'top_month', (select coalesce(jsonb_agg(x order by x.sum desc), '[]') from (
        select pu.id, pu.full_name name, pu.avatar_url avatar, ug.name grp, ug.color grp_color, pu.month_sum sum, pu.month_cnt cnt
        from pu left join public.user_groups ug on ug.id = pu.group_id
        where pu.month_sum > 0 order by pu.month_sum desc limit 10) x)
  ) into r from tot;
  return r;
end $$;

revoke all on function public.lb_get_settings() from public;
revoke all on function public.lb_save_settings(jsonb) from public;
revoke all on function public.lb_data(text) from public;
grant execute on function public.lb_get_settings() to authenticated;
grant execute on function public.lb_save_settings(jsonb) to authenticated;
grant execute on function public.lb_data(text) to anon, authenticated;
