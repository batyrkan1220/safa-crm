-- Тариф: аккаунт (қолданушы) санына қарай төлем — 10-ға дейін 3 800 ₸, 50-ге дейін 3 500 ₸, 100-ге дейін және одан көп 3 000 ₸.
-- Баға кодта есептеледі (lib/pricing.ts): price = 0, max_users = null (лимит — tenants.max_users, яғни төленген орын саны).
insert into public.plans (code, name, price, max_users, max_storage_mb, description, sort, is_active) values
  ('standard', 'uCRM', 0, null, null, 'Все функции uCRM · оплата за каждого пользователя', 20, true)
on conflict (code) do update set name = excluded.name, price = excluded.price, max_users = excluded.max_users,
  max_storage_mb = excluded.max_storage_mb, description = excluded.description, sort = excluded.sort, is_active = true;

-- Ескі пакеттер (10 / 50 / 100) енді сатылмайды; оларда тұрған компаниялар жаңа тарифке ауысады
update public.tenants t set max_users = coalesce(t.max_users, p.max_users), plan = 'standard'
  from public.plans p where p.code = t.plan and t.plan in ('start', 'business', 'pro');
update public.plans set is_active = false where code in ('start', 'business', 'pro');

-- Өтінімде қанша қолданушыға төлейтіні
alter table public.plan_requests add column if not exists users int check (users is null or users between 1 and 10000);
alter table public.tenant_payments add column if not exists users int;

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
      from plans where (is_active and code not in ('unlimited', 'trial')) or code = t.plan), '[]'::jsonb),
    'users_active', (select count(*) from profiles where tenant_id = tid and is_active),
    'files_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where split_part(name, '/', 1) = t.slug), 0),
    'payments', coalesce((select jsonb_agg(x order by x.paid_at desc) from (
        select amount, months, plan, users, paid_at from tenant_payments where tenant_id = tid order by paid_at desc limit 24) x), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select id, plan, months, users, status, created_at from plan_requests where tenant_id = tid order by created_at desc limit 10) x), '[]'::jsonb)
  );
end $$;
revoke all on function public.my_billing() from public, anon;
grant execute on function public.my_billing() to authenticated;
