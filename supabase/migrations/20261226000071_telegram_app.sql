-- Telegram Mini App: қызметкердің Telegram аккаунты және байланыстыру кодтары
alter table public.profiles add column if not exists telegram_id bigint;
create unique index if not exists profiles_telegram_id_uq on public.profiles(telegram_id) where telegram_id is not null;

create table if not exists public.tg_link_codes (
  code       text primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  tenant_id  bigint not null,
  expires_at timestamptz not null default now() + interval '15 minutes'
);
alter table public.tg_link_codes enable row level security;
revoke all on public.tg_link_codes from anon, authenticated;
