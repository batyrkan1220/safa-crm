-- ЖЫЛДАМДЫҚ: «Цели», «Дубли», «Ошибки» — есептеу браузерде емес, базада (security invoker: RLS сақталады).
-- Бұрын API 1000 жолмен шектегендіктен, көп деректе «Цели» фактісі мен дубльдер толық саналмайтын.
set statement_timeout = 0;
create index if not exists leads_t_closed_idx on public.leads (tenant_id, closed_at) include (stage_id, responsible_id, price) where closed_at is not null;
create index if not exists messages_t_error_idx on public.messages (tenant_id, created_at) where status = 'error';

-- Ай бойынша факт: әр қызметкердің сатқан саны мен сомасы
create or replace function public.goals_fact(p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select l.responsible_id as id, count(*) cnt, coalesce(sum(l.price), 0) sum
    from leads l
    where l.closed_at >= p_from and l.closed_at < p_to and l.responsible_id is not null
      and l.stage_id in (select id from stages where kind = 'won')
    group by l.responsible_id) x
$$;
grant execute on function public.goals_fact(timestamptz, timestamptz) to authenticated;

-- Дубльдер: телефон/email бірдей контактілер. Топтар: [[контакт, …], …]
create or replace function public.duplicate_contacts(p_limit int default 400)
returns jsonb language sql stable security invoker set search_path = public set work_mem = '16MB' as $$
  with k as materialized (
    select c.id, u.key from contacts c cross join lateral unnest(coalesce(c.phones, '{}') || coalesce(c.emails, '{}')) u(key)
    where c.deleted_at is null and u.key <> ''
  ), g as (
    select key, array_agg(distinct id) ids from k group by key having count(distinct id) > 1 order by min(id) limit least(greatest(p_limit, 1), 1000)
  )
  select coalesce(jsonb_agg((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phones', c.phones, 'emails', c.emails,
           'created_at', c.created_at, 'responsible_id', c.responsible_id) order by c.created_at)
         from contacts c where c.id = any(g.ids)) order by g.ids[1]), '[]') from g
$$;
grant execute on function public.duplicate_contacts(int) to authenticated;

-- Дубльдер: бір контактіде бірнеше ашық сделка
create or replace function public.duplicate_leads(p_limit int default 200)
returns jsonb language sql stable security invoker set search_path = public set work_mem = '16MB' as $$
  with o as materialized (
    select l.id from leads l where l.deleted_at is null and l.stage_id in (select id from stages where kind in ('open','unsorted'))
  ), g as (
    select lc.contact_id, array_agg(lc.lead_id) ids from lead_contacts lc join o on o.id = lc.lead_id
    group by lc.contact_id having count(*) > 1 order by lc.contact_id limit least(greatest(p_limit, 1), 1000)
  )
  select coalesce(jsonb_agg((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'price', l.price, 'stage_id', l.stage_id,
           'created_at', l.created_at, 'deleted_at', l.deleted_at, 'responsible_id', l.responsible_id) order by l.created_at)
         from leads l where l.id = any(g.ids)) order by g.contact_id), '[]') from g
$$;
grant execute on function public.duplicate_leads(int) to authenticated;
