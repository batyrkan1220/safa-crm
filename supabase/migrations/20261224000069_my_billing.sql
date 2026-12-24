-- «Мой тариф»: компания әкімшісі өз тарифін, лимиттерін, төлемдерін көреді және тариф ауыстыруға өтінім береді

create table if not exists public.plan_requests (
  id         bigint generated always as identity primary key,
  tenant_id  bigint not null default public.current_tenant() references public.tenants(id) on delete cascade,
  plan       text not null,
  months     int not null default 1 check (months between 1 and 24),
  note       text,
  status     text not null default 'new' check (status in ('new', 'done', 'rejected')),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists plan_requests_tenant_idx on public.plan_requests (tenant_id, created_at desc);
alter table public.plan_requests enable row level security;

drop policy if exists plan_requests_select on public.plan_requests;
create policy plan_requests_select on public.plan_requests for select to authenticated
  using (tenant_id = public.current_tenant() and public.is_admin());
drop policy if exists plan_requests_insert on public.plan_requests;
create policy plan_requests_insert on public.plan_requests for insert to authenticated
  with check (tenant_id = public.current_tenant() and public.is_admin() and status = 'new');
grant select, insert on public.plan_requests to authenticated;

-- Өз компаниямның тарифі мен ресурсы (тек әкімшіге)
create or replace function public.my_billing()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tid bigint := public.current_tenant();
  t record;
begin
  if tid is null or not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from tenants where id = tid;
  return jsonb_build_object(
    'tenant', jsonb_build_object('name', t.name, 'slug', t.slug, 'plan', t.plan, 'status', t.status,
      'trial_ends_at', t.trial_ends_at, 'paid_until', t.paid_until, 'max_users', t.max_users, 'created_at', t.created_at),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'price', price, 'max_users', max_users,
        'max_storage_mb', max_storage_mb, 'description', description) order by sort)
      from plans where is_active and (code not in ('unlimited', 'trial') or code = t.plan)), '[]'::jsonb),
    'users_active', (select count(*) from profiles where tenant_id = tid and is_active),
    'files_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where split_part(name, '/', 1) = t.slug), 0),
    'payments', coalesce((select jsonb_agg(x order by x.paid_at desc) from (
        select amount, months, plan, paid_at from tenant_payments where tenant_id = tid order by paid_at desc limit 24) x), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select id, plan, months, status, created_at from plan_requests where tenant_id = tid order by created_at desc limit 10) x), '[]'::jsonb)
  );
end $$;
revoke all on function public.my_billing() from public, anon;
grant execute on function public.my_billing() to authenticated;
