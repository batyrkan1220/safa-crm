-- =====================================================================
-- Salesbot (amoCRM сияқты): блок-схема (graph), триггерлер, жұмыс уақыты,
-- әр сделкадағы бот жүрісі (salesbot_runs) — жауап күту, таймер, тарих.
-- =====================================================================

alter table public.salesbots
  add column if not exists graph       jsonb not null default '{}',
  add column if not exists triggers    jsonb not null default '[]',
  add column if not exists hours       jsonb not null default '{"mode":"always"}',
  add column if not exists keep_unread boolean not null default false,
  add column if not exists updated_at  timestamptz not null default now();

create table if not exists public.salesbot_runs (
  id              bigint generated always as identity primary key,
  bot_id          bigint not null references public.salesbots(id) on delete cascade,
  lead_id         bigint references public.leads(id) on delete cascade,
  conversation_id bigint references public.conversations(id) on delete set null,
  -- running (қазір орындалып жатыр) / waiting (жауап күтеді) / sleeping (пауза) / done / stopped / error
  status          text not null default 'running',
  step            text,
  state           jsonb not null default '{}',
  wake_at         timestamptz,
  log             jsonb not null default '[]',
  trigger         text,
  started_by      uuid references public.profiles(id) on delete set null,
  stop_reason     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists salesbot_runs_lead on public.salesbot_runs (lead_id, status);
create index if not exists salesbot_runs_wake on public.salesbot_runs (status, wake_at);
create index if not exists salesbot_runs_bot on public.salesbot_runs (bot_id, created_at desc);

alter table public.salesbot_runs enable row level security;
drop policy if exists salesbot_runs_read on public.salesbot_runs;
create policy salesbot_runs_read on public.salesbot_runs for select to authenticated using (true);
drop policy if exists salesbot_runs_admin on public.salesbot_runs;
create policy salesbot_runs_admin on public.salesbot_runs for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$ begin
  alter publication supabase_realtime add table public.salesbot_runs;
exception when duplicate_object then null; end $$;

-- Этап / жауапты ауысқанда: бұрынғы автоматтар + бот триггерлері кезекке
create or replace function public.enqueue_automations() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record; b record;
begin
  for a in
    select * from public.automations
    where is_active and pipeline_id = new.pipeline_id
      and (stage_id is null or stage_id = new.stage_id)
      and (
        (tg_op = 'INSERT' and trigger in ('on_create','on_enter_or_create'))
        or (tg_op = 'UPDATE' and new.stage_id is distinct from old.stage_id and trigger in ('on_enter','on_enter_or_create'))
        or (tg_op = 'UPDATE' and new.responsible_id is distinct from old.responsible_id and trigger = 'on_responsible_change')
      )
  loop
    insert into public.automation_jobs(automation_id, lead_id, run_at)
    values (a.id, new.id, now() + make_interval(mins => a.delay_minutes));
  end loop;

  if new.deleted_at is null then
    for b in
      select s.id, t
      from public.salesbots s, jsonb_array_elements(coalesce(s.triggers, '[]'::jsonb)) t
      where s.is_active
        and (t->>'pipeline_id' is null or (t->>'pipeline_id')::bigint = new.pipeline_id)
        and (t->>'stage_id' is null or (t->>'stage_id')::bigint = new.stage_id)
        and (
          (tg_op = 'INSERT' and t->>'type' in ('stage_create','stage_enter_or_create'))
          or (tg_op = 'UPDATE' and new.stage_id is distinct from old.stage_id and t->>'type' in ('stage_enter','stage_enter_or_create'))
          or (tg_op = 'UPDATE' and new.responsible_id is distinct from old.responsible_id and t->>'type' = 'responsible_change')
        )
    loop
      -- step_index = -1: граф-бот (жаңа Salesbot); trigger атауы last_error-да емес, бөлек сақталмайды
      insert into public.automation_jobs(salesbot_id, lead_id, step_index, run_at)
      values (b.id, new.id, -1, now() + make_interval(mins => coalesce((b.t->>'delay_min')::int, 0)));
    end loop;
  end if;
  return new;
end $$;
