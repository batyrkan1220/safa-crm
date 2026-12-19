-- «Безопасность»: IP ақ тізімі (amo-дағыдай)
alter table public.account_settings add column if not exists ip_whitelist_enabled boolean not null default false;
alter table public.account_settings add column if not exists ip_whitelist text[] not null default '{}';
