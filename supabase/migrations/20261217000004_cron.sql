-- =====================================================================
-- Автоматтандыру таймері: Supabase pg_cron әр 2 минут сайын Render-дегі
-- /api/cron/automations шақырады (Salesbot, триггерлер, вебхуктар, файл ережелері).
-- Құпия кілт тек базада жасалады — репозиторийде жоқ.
-- =====================================================================
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

insert into public.system_state (key, value)
values ('cron_secret', jsonb_build_object('s', encode(extensions.gen_random_bytes(24), 'hex')))
on conflict (key) do nothing;

insert into public.system_state (key, value)
values ('app_url', jsonb_build_object('url', 'https://safa-crm.onrender.com'))
on conflict (key) do update set value = excluded.value;

select cron.unschedule(jobid) from cron.job where jobname = 'safa-crm-automations';

select cron.schedule(
  'safa-crm-automations',
  '*/2 * * * *',
  $job$
  select net.http_post(
    url := (select value->>'url' from public.system_state where key = 'app_url') || '/api/cron/automations',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select value->>'s' from public.system_state where key = 'cron_secret'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $job$
);
