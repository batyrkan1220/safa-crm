-- «Лог авторизаций» (amo-дағыдай): кім, қашан, қайдан (IP, браузер), қай бетке кірді
create table if not exists public.auth_log (
  id         bigint generated always as identity primary key,
  tenant_id  bigint not null references public.tenants(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete set null,
  at         timestamptz not null default now(),
  kind       text not null default 'web',   -- web | api | login
  page       text,
  ip         text,
  user_agent text
);
create index if not exists auth_log_tenant_at on public.auth_log (tenant_id, at desc);
create index if not exists auth_log_user_at on public.auth_log (user_id, at desc);
alter table public.auth_log enable row level security;
drop policy if exists auth_log_admin_read on public.auth_log;
create policy auth_log_admin_read on public.auth_log for select to authenticated
  using (tenant_id = (select public.current_tenant()) and (select public.is_admin()));
-- Жазу тек сервер арқылы (service role); 90 күннен ескісі cron-да тазаланады
create or replace function public.auth_log_cleanup() returns void language sql security definer set search_path = public as $$
  delete from public.auth_log where at < now() - interval '90 days'
$$;
