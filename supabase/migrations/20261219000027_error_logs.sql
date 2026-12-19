-- Қателер журналы: браузер мен сервер қателері бір жерге жиналады (бірдей қате — бір жол, санауышпен)
create table if not exists public.error_logs (
  id          bigint generated always as identity primary key,
  fingerprint text not null unique,          -- бірдей қатені біріктіру кілті
  source      text not null default 'client', -- client / server
  area        text,                           -- бөлім: wazzup, cron, deal, settings ...
  message     text not null,
  stack       text,
  url         text,
  user_id     uuid references public.profiles(id) on delete set null,
  context     jsonb not null default '{}',
  count       int not null default 1,
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  resolved    boolean not null default false
);
create index if not exists error_logs_last on public.error_logs (resolved, last_at desc);

alter table public.error_logs enable row level security;
drop policy if exists error_logs_admin_sel on public.error_logs;
create policy error_logs_admin_sel on public.error_logs for select to authenticated using (public.is_admin());
drop policy if exists error_logs_admin_upd on public.error_logs;
create policy error_logs_admin_upd on public.error_logs for update to authenticated using (public.is_admin());
drop policy if exists error_logs_admin_del on public.error_logs;
create policy error_logs_admin_del on public.error_logs for delete to authenticated using (public.is_admin());

-- Қатені жазу (тек сервер кілтімен шақырылады). Жаңа немесе «шешілген» қате қайталанса — әкімшілерге хабарлама.
create or replace function public.log_error(p_fp text, p_source text, p_area text, p_message text, p_stack text, p_url text, p_user uuid, p_context jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_new boolean; v_was_resolved boolean;
begin
  select resolved into v_was_resolved from public.error_logs where fingerprint = p_fp;
  v_new := not found;
  insert into public.error_logs (fingerprint, source, area, message, stack, url, user_id, context)
  values (p_fp, p_source, p_area, left(p_message, 2000), left(p_stack, 8000), left(p_url, 500), p_user, coalesce(p_context, '{}'))
  on conflict (fingerprint) do update
    set count = public.error_logs.count + 1, last_at = now(), resolved = false,
        url = excluded.url, user_id = coalesce(excluded.user_id, public.error_logs.user_id), context = excluded.context;
  if v_new or v_was_resolved then
    insert into public.notifications (user_id, title, body, link)
    select p.id, '⚠ Ошибка в CRM', left(coalesce(p_area || ': ', '') || p_message, 200), '/settings/errors'
    from public.profiles p where p.role = 'admin' and p.is_active;
  end if;
end $$;
revoke all on function public.log_error(text, text, text, text, text, text, uuid, jsonb) from public, authenticated;
grant execute on function public.log_error(text, text, text, text, text, text, uuid, jsonb) to service_role;

-- Жүйе тексеруі (тек әкімшіге): әр тексеру — {key, status: ok|warn|error, title, detail}
create or replace function public.system_health()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  out jsonb := '[]';
  v_cron timestamptz; v_wz timestamptz; v_n int; v_ch record; v_bad text[];
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  -- 1) Автоматтар (cron) жұмыс істей ме
  select (value->>'at')::timestamptz into v_cron from system_state where key = 'cron_last_run';
  out := out || jsonb_build_object('key','cron',
    'status', case when v_cron is null then 'warn' when v_cron < now() - interval '15 minutes' then 'error' else 'ok' end,
    'title', 'Автоматизация (фоновые задачи)',
    'detail', case when v_cron is null then 'Ещё не запускалась — триггеры и боты по времени не сработают'
                   when v_cron < now() - interval '15 minutes' then 'Не запускалась с ' || to_char(v_cron at time zone 'Asia/Almaty', 'DD.MM HH24:MI') || ' — проверьте pg_cron в Supabase'
                   else 'Последний запуск ' || to_char(v_cron at time zone 'Asia/Almaty', 'HH24:MI') end);

  -- 2) Wazzup нөмірлерінің күйі
  for v_ch in select id, name, config from channels where kind::text = 'wazzup' and is_active loop
    select array_agg(coalesce(c->>'plainId', c->>'name', '?') || ' (' || coalesce(c->>'state','?') || ')')
      into v_bad from jsonb_array_elements(coalesce(v_ch.config->'wz_channels', '[]')) c
      where coalesce(c->>'state','active') not in ('active','init');
    out := out || jsonb_build_object('key','wazzup_' || v_ch.id,
      'status', case when v_ch.config->>'api_key' is null then 'error' when v_bad is not null then 'error' else 'ok' end,
      'title', 'Wazzup: ' || v_ch.name,
      'detail', case when v_ch.config->>'api_key' is null then 'Не указан API-ключ'
                     when v_bad is not null then 'Номера не работают: ' || array_to_string(v_bad, ', ') || ' — откройте Wazzup и переподключите'
                     else 'Все номера подключены' end);
  end loop;

  -- 3) Wazzup-тан хабар келіп тұр ма
  if exists (select 1 from channels where kind::text = 'wazzup' and is_active) then
    select (value->>'at')::timestamptz into v_wz from system_state where key = 'wazzup_last_in';
    out := out || jsonb_build_object('key','wazzup_in',
      'status', case when v_wz is null or v_wz < now() - interval '24 hours' then 'warn' else 'ok' end,
      'title', 'Входящие сообщения Wazzup',
      'detail', case when v_wz is null then 'Ещё не было входящих сообщений через вебхук'
                     when v_wz < now() - interval '24 hours' then 'Нет входящих более суток (последнее ' || to_char(v_wz at time zone 'Asia/Almaty', 'DD.MM HH24:MI') || ') — проверьте вебхук'
                     else 'Последнее ' || to_char(v_wz at time zone 'Asia/Almaty', 'DD.MM HH24:MI') end);
  end if;

  -- 4) Жіберілмеген хабарлар
  select count(*) into v_n from messages where status = 'error' and created_at > now() - interval '24 hours';
  out := out || jsonb_build_object('key','msg_errors', 'status', case when v_n > 0 then 'error' else 'ok' end,
    'title', 'Неотправленные сообщения клиентам (24 ч)', 'detail', case when v_n > 0 then v_n || ' сообщ. не доставлено' else 'Нет' end);

  -- 5) Қате берген автоматтар
  select count(*) into v_n from automation_jobs where status = 'error' and created_at > now() - interval '7 days';
  out := out || jsonb_build_object('key','auto_errors', 'status', case when v_n > 0 then 'warn' else 'ok' end,
    'title', 'Ошибки триггеров и ботов (7 дней)', 'detail', case when v_n > 0 then v_n || ' не выполнено' else 'Нет' end);

  -- 6) Өшірілген менеджердегі ашық сделкалар
  select count(*) into v_n from leads l join stages s on s.id = l.stage_id join profiles p on p.id = l.responsible_id
   where l.deleted_at is null and s.kind = 'open' and not p.is_active;
  out := out || jsonb_build_object('key','inactive_resp', 'status', case when v_n > 0 then 'warn' else 'ok' end,
    'title', 'Сделки у отключённых сотрудников', 'detail', case when v_n > 0 then v_n || ' открытых сделок — передайте другому менеджеру' else 'Нет' end);

  -- 7) Жауапсыз сделкалар
  select count(*) into v_n from leads l join stages s on s.id = l.stage_id where l.deleted_at is null and s.kind = 'open' and l.responsible_id is null;
  out := out || jsonb_build_object('key','no_resp', 'status', case when v_n > 0 then 'warn' else 'ok' end,
    'title', 'Сделки без ответственного', 'detail', case when v_n > 0 then v_n || ' открытых сделок' else 'Нет' end);

  -- 8) Сделкасыз беседалар
  select count(*) into v_n from conversations where lead_id is null and last_message_at > now() - interval '7 days';
  out := out || jsonb_build_object('key','conv_no_lead', 'status', case when v_n > 0 then 'warn' else 'ok' end,
    'title', 'Чаты без сделки (7 дней)', 'detail', case when v_n > 0 then v_n || ' чатов — клиент пишет, но сделки нет' else 'Нет' end);

  -- 9) Шешілмеген қателер
  select count(*) into v_n from error_logs where not resolved;
  out := out || jsonb_build_object('key','errors', 'status', case when v_n > 0 then 'error' else 'ok' end,
    'title', 'Ошибки в журнале', 'detail', case when v_n > 0 then v_n || ' нерешённых' else 'Нет' end);

  return out;
end $$;
grant execute on function public.system_health() to authenticated;
