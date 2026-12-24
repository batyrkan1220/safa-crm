-- uCRM платформа әкімшісі: компаниялар, тарифтер, төлемдер, ресурс есебі
-- Бұл кестелер тек сервер (service_role) арқылы оқылады — қарапайым қолданушыларға жабық.

create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;

-- Платформа иесі (ucrm иесі)
insert into public.platform_admins (user_id)
select id from auth.users where lower(email) = 'batyrkhan.aff@gmail.com'
on conflict do nothing;

create table if not exists public.plans (
  code           text primary key check (code ~ '^[a-z0-9_-]{2,30}$'),
  name           text not null,
  price          numeric(14,2) not null default 0,   -- айына, ₸
  max_users      int,                                 -- null = шексіз
  max_storage_mb int,                                 -- null = шексіз
  description    text,
  sort           int not null default 100,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);
alter table public.plans enable row level security;

insert into public.plans (code, name, price, max_users, max_storage_mb, description, sort) values
  ('trial',     'Пробный',            0,     5,    2048,  '14 дней бесплатно', 10),
  ('start',     'Старт',              15000, 5,    5120,  'Для небольших команд', 20),
  ('business',  'Бизнес',             35000, 15,   20480, 'Отдел продаж', 30),
  ('pro',       'Про',                70000, 50,   51200, 'Большие команды и колл-центры', 40),
  ('unlimited', 'Безлимит (внутр.)',  0,     null, null,  'Собственные компании, без ограничений', 90)
on conflict (code) do nothing;

alter table public.tenants add column if not exists paid_until timestamptz;
alter table public.tenants add column if not exists max_users  int;
alter table public.tenants add column if not exists notes      text;
alter table public.tenants add column if not exists phone      text;

create table if not exists public.tenant_payments (
  id         bigint generated always as identity primary key,
  tenant_id  bigint not null references public.tenants(id) on delete cascade,
  amount     numeric(14,2) not null check (amount >= 0),
  months     int not null default 1 check (months between 0 and 60),
  plan       text,
  note       text,
  paid_at    timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
create index if not exists tenant_payments_tenant_idx on public.tenant_payments (tenant_id, paid_at desc);
alter table public.tenant_payments enable row level security;

-- Мәзірде «Платформа» бөлімін көрсету үшін
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;
revoke all on function public.is_platform_admin() from public;
grant execute on function public.is_platform_admin() to authenticated;

-- Әр компанияның ресурсы: қолданушылар, деректер саны, база (шамамен) және файлдар көлемі
create or replace function public.platform_usage()
returns table (
  tenant_id bigint, users_total int, users_active int, leads bigint, contacts bigint,
  messages bigint, notes bigint, conversations bigint, calls bigint,
  db_bytes bigint, files_bytes bigint, files_count bigint,
  last_activity timestamptz, owner_email text
)
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  per_row numeric;
begin
  create temp table if not exists _pu (tid bigint, rows bigint, bytes numeric) on commit drop;
  truncate _pu;
  -- tenant_id бағаны бар әр кесте: жол саны × орташа жол көлемі
  for r in
    select c.relname, c.oid, greatest(c.reltuples, 1) as tup
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and exists (select 1 from information_schema.columns k
                  where k.table_schema = 'public' and k.table_name = c.relname and k.column_name = 'tenant_id')
  loop
    per_row := pg_total_relation_size(r.oid)::numeric / r.tup;
    execute format('insert into _pu select tenant_id, count(*), count(*) * %s from public.%I where tenant_id is not null group by tenant_id', per_row, r.relname);
  end loop;

  return query
  select t.id,
    (select count(*)::int from profiles p where p.tenant_id = t.id),
    (select count(*)::int from profiles p where p.tenant_id = t.id and p.is_active),
    (select count(*) from leads x where x.tenant_id = t.id),
    (select count(*) from contacts x where x.tenant_id = t.id),
    (select count(*) from messages x where x.tenant_id = t.id),
    (select count(*) from notes x where x.tenant_id = t.id),
    (select count(*) from conversations x where x.tenant_id = t.id),
    (select count(*) from calls x where x.tenant_id = t.id),
    coalesce((select sum(bytes) from _pu where tid = t.id), 0)::bigint,
    coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o where split_part(o.name, '/', 1) = t.slug), 0)::bigint,
    coalesce((select count(*) from storage.objects o where split_part(o.name, '/', 1) = t.slug), 0),
    (select max(e.created_at) from events e where e.tenant_id = t.id),
    (select u.email::text from profiles p join auth.users u on u.id = p.id
      where p.tenant_id = t.id and p.role = 'admin' order by p.created_at nulls last limit 1)
  from tenants t;
end $$;
revoke all on function public.platform_usage() from public, anon, authenticated;
grant execute on function public.platform_usage() to service_role;

-- Жалпы сервер ресурсы
create or replace function public.platform_totals()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'files_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects), 0),
    'files_count', (select count(*) from storage.objects),
    'tables', (select jsonb_agg(x) from (
      select c.relname as name, pg_total_relation_size(c.oid) as bytes, c.reltuples::bigint as rows
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by pg_total_relation_size(c.oid) desc limit 12) x)
  );
$$;
revoke all on function public.platform_totals() from public, anon, authenticated;
grant execute on function public.platform_totals() to service_role;

-- app_bootstrap: компания мәліметіне paid_until қосу (төлем мерзімі біткенде CRM жабылады)
do $$
declare def text;
begin
  def := pg_get_functiondef('public.app_bootstrap()'::regprocedure);
  if position('''paid_until''' in def) = 0 and position('''status'', status)' in def) > 0 then
    execute replace(def, '''status'', status)', '''status'', status, ''paid_until'', paid_until)');
  end if;
end $$;
