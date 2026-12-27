-- Kaspi счёт (Tole Payments) — сделка ішінен клиентке төлем шотын шығару.
-- Кілттер тек серверде (TOLE_API_KEY, TOLE_WEBHOOK_SECRET); әр компанияның Kaspi қосылымы — tole_connection_id.
-- Клиент кестелерге тікелей қол жеткізе алмайды: бәрі сервер API арқылы (tdb, tenant шартымен) жүреді.

-- Компания бойынша баптау: платформа әкімшісі қосады
create table if not exists public.payment_settings (
  tenant_id          bigint primary key references public.tenants(id) on delete cascade,
  enabled            boolean not null default false,
  tole_connection_id uuid,
  updated_at         timestamptz not null default now()
);
alter table public.payment_settings enable row level security;
revoke all on public.payment_settings from anon, authenticated;

-- Шығарылған шоттар
create table if not exists public.payment_invoices (
  id              bigint generated always as identity primary key,
  tenant_id       bigint not null references public.tenants(id) on delete cascade,
  lead_id         bigint references public.leads(id) on delete set null,
  contact_id      bigint references public.contacts(id) on delete set null,
  created_by      uuid references public.profiles(id) on delete set null,
  phone           text not null,               -- 7XXXXXXXXXX (логқа жазылмайды)
  amount          integer not null check (amount between 1 and 100000000),
  comment         text,                        -- клиентке Kaspi-де көрінеді (≤200)
  items           jsonb,                       -- cartItems [{name, price, quantity}]
  -- creating → pending → paid | cancelled | expired | failed | partially_refunded | refunded
  -- in_progress / outcome_unknown — Tole нәтижесі әлі белгісіз (reconcile); error — Tole қабылдамады
  status          text not null default 'creating',
  idempotency_key text not null unique,        -- тұрақты: ucrm.invoice.<id>
  tole_id         uuid,                        -- Tole жергілікті id (paymentIntentId)
  command_id      uuid,                        -- Tole commandId
  environment     text,                        -- live | sandbox
  receipt_url     text,
  error_code      text,
  error_message   text,
  paid_at         timestamptz,
  last_checked_at timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists payment_invoices_lead_idx on public.payment_invoices (tenant_id, lead_id, created_at desc);
create index if not exists payment_invoices_tole_idx on public.payment_invoices (tole_id);
create index if not exists payment_invoices_stats_idx on public.payment_invoices (tenant_id, created_at);
alter table public.payment_invoices enable row level security;
revoke all on public.payment_invoices from anon, authenticated;

-- Вебхук оқиғалары: webhook-id бойынша қайталанбайды, өңдеуден бұрын сақталады.
-- Провайдердің шикі денесі сақталмайды — тек өңдеуге керек өрістер.
create table if not exists public.tole_webhook_events (
  webhook_id        uuid primary key,
  event_id          uuid,
  type              text not null,
  payment_intent_id uuid,
  connection_id     uuid,
  external_order_id text,
  environment       text,
  event_created_at  timestamptz,
  received_at       timestamptz not null default now(),
  processed_at      timestamptz,
  process_error     text
);
alter table public.tole_webhook_events enable row level security;
revoke all on public.tole_webhook_events from anon, authenticated;
