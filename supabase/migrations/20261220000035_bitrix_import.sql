-- Битрикс24-тен толық көшіру (импорт): жұмыс күйі, ID сәйкестігі, қателер журналы.
-- Импорт кезінде автоматтандыру / Salesbot / тарих триггерлері іске қосылмайды (app.importing = '1').

create table if not exists public.import_jobs (
  id            bigint generated always as identity primary key,
  source        text not null default 'bitrix24',
  portal        text,                                   -- портал домені (тек көрсету үшін)
  status        text not null default 'new',            -- new / running / paused / done / error
  step          text,
  state         jsonb not null default '{}',            -- курсорлар
  totals        jsonb not null default '{}',            -- Битрикстегі саны: {deals: 50000, ...}
  done          jsonb not null default '{}',            -- көшірілгені
  log           jsonb not null default '[]',            -- соңғы оқиғалар
  errors_count  int not null default 0,
  locked_until  timestamptz,
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  finished_at   timestamptz
);

create table if not exists public.import_errors (
  id         bigint generated always as identity primary key,
  job_id     bigint not null references public.import_jobs(id) on delete cascade,
  entity     text not null,
  ext_id     text,
  message    text not null,
  resolved   boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists import_errors_job on public.import_errors (job_id, resolved);

-- Битрикс ID → SAFA ID: қайта іске қосқанда екі рет түспейді, тек жаңартылады
create table if not exists public.import_map (
  source   text not null,
  entity   text not null,
  ext_id   text not null,
  local_id text not null,
  primary key (source, entity, ext_id)
);

-- Вебхук сілтемесі — тек сервер оқиды (клиентке ешқашан берілмейді)
create table if not exists public.import_secrets (
  job_id  bigint primary key references public.import_jobs(id) on delete cascade,
  webhook text not null
);

alter table public.import_jobs enable row level security;
alter table public.import_errors enable row level security;
alter table public.import_map enable row level security;
alter table public.import_secrets enable row level security;
drop policy if exists import_jobs_admin on public.import_jobs;
create policy import_jobs_admin on public.import_jobs for select to authenticated using (public.is_admin());
drop policy if exists import_errors_admin on public.import_errors;
create policy import_errors_admin on public.import_errors for select to authenticated using (public.is_admin());
revoke all on public.import_secrets, public.import_map from anon, authenticated;

-- Импорт кезінде жанама әсері бар триггерлер өшеді (автоматтандыру, хабарлама, тарих жазбалары)
do $$
declare
  w text := 'when (coalesce(current_setting(''app.importing'', true), '''') <> ''1'')';
  t record;
begin
  for t in select * from (values
    ('t_leads_autom',      'leads',         'after insert or update',           'enqueue_automations()'),
    ('t_leads_log',        'leads',         'after insert or update or delete', 'log_entity_changes(''lead'')'),
    ('t_contacts_log',     'contacts',      'after insert or update or delete', 'log_entity_changes(''contact'')'),
    ('t_companies_log',    'companies',     'after insert or update or delete', 'log_entity_changes(''company'')'),
    ('t_tasks_log',        'tasks',         'after insert or update or delete', 'log_entity_changes(''task'')'),
    ('t_files_log',        'files',         'after insert or update or delete', 'log_entity_changes(''file'')'),
    ('t_tasks_notify',     'tasks',         'after insert or update',           'notify_task()'),
    ('t_lead_contacts_ev', 'lead_contacts', 'after insert or delete',           'log_link_events()'),
    ('t_notes_ev',         'notes',         'after insert',                     'log_link_events()'),
    ('t_messages_ev',      'messages',      'after insert',                     'log_link_events()'),
    ('t_calls_ev',         'calls',         'after insert',                     'log_link_events()'),
    ('t_conv_ev',          'conversations', 'after update',                     'log_link_events()'),
    ('t_messages_ai',      'messages',      'after insert',                     'messages_after_insert()'),
    ('t_messages_last_in', 'messages',      'after insert',                     'conv_last_in()')
  ) as x(name, tbl, timing, fn) loop
    if exists (select 1 from pg_trigger tr join pg_class c on c.oid = tr.tgrelid where tr.tgname = t.name and c.relname = t.tbl and not tr.tgisinternal) then
      execute format('drop trigger %I on public.%I', t.name, t.tbl);
      execute format('create trigger %I %s on public.%I for each row %s execute function public.%s', t.name, t.timing, t.tbl, w, t.fn);
    end if;
  end loop;
end $$;

-- Жалпы upsert: әр жолда "_ext" = Битрикс ID. Бар болса жаңартады, жоқ болса қосады.
-- Қайтарады: {"<ext>": "<local id>", ..., "_errors": {"<ext>": "мәтін"}}
create or replace function public.import_upsert(p_source text, p_entity text, p_table text, p_rows jsonb, p_update boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_ext text; v_id text; v_cols text; v_out jsonb := '{}'; v_err jsonb := '{}';
begin
  if p_table not in ('leads','contacts','companies','notes','tasks','messages','conversations','calls','user_groups',
                     'pipelines','stages','custom_fields','field_groups','lead_sources','files') then
    raise exception 'import_upsert: table % not allowed', p_table;
  end if;
  perform set_config('app.importing', '1', true);
  for r in select value from jsonb_array_elements(p_rows) loop
    v_ext := r->>'_ext';
    begin
      select local_id into v_id from public.import_map where source = p_source and entity = p_entity and ext_id = v_ext;
      select string_agg(quote_ident(k), ',') into v_cols from jsonb_object_keys(r) k where left(k, 1) <> '_';
      if v_id is null then
        execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning id::text',
                       p_table, v_cols, v_cols, p_table) using r into v_id;
        insert into public.import_map (source, entity, ext_id, local_id) values (p_source, p_entity, v_ext, v_id)
          on conflict (source, entity, ext_id) do update set local_id = excluded.local_id;
      elsif p_update and v_cols is not null then
        execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id::text = $2',
                       p_table, v_cols, v_cols, p_table) using r, v_id;
      end if;
      -- Сделка: этап өзгерген уақыт пен жабылған күн Битрикстегідей (триггер now() қоймасын)
      if p_table = 'leads' then
        update public.leads set
          stage_changed_at = coalesce((r->>'stage_changed_at')::timestamptz, stage_changed_at),
          closed_at = case when r ? 'closed_at' then (r->>'closed_at')::timestamptz else closed_at end
        where id = v_id::bigint;
      end if;
      v_out := v_out || jsonb_build_object(v_ext, v_id);
    exception when others then
      v_err := v_err || jsonb_build_object(coalesce(v_ext, '?'), sqlerrm);
    end;
  end loop;
  return v_out || jsonb_build_object('_errors', v_err);
end $$;

-- Сделка ↔ контакт байланыстары
create or replace function public.import_links(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform set_config('app.importing', '1', true);
  insert into public.lead_contacts (lead_id, contact_id, is_main)
  select (x->>'lead_id')::bigint, (x->>'contact_id')::bigint, coalesce((x->>'is_main')::boolean, false)
  from jsonb_array_elements(p_rows) x
  where exists (select 1 from public.leads where id = (x->>'lead_id')::bigint)
    and exists (select 1 from public.contacts where id = (x->>'contact_id')::bigint)
  on conflict (lead_id, contact_id) do update set is_main = public.lead_contacts.is_main or excluded.is_main;
  get diagnostics n = row_count;
  return n;
end $$;

-- Импортталған чаттардың соңғы хабарын, «ждёт ответа» күйін есептеу
create or replace function public.import_finish_conversations(p_ids bigint[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform set_config('app.importing', '1', true);
  update public.conversations c set
    last_message_at = (select max(created_at) from public.messages x where x.conversation_id = c.id),
    last_message_text = (select left(body, 300) from public.messages x where x.conversation_id = c.id order by created_at desc, id desc limit 1),
    last_message_author = (select coalesce(author_name, '') from public.messages x where x.conversation_id = c.id order by created_at desc, id desc limit 1),
    last_in_at = (select max(created_at) from public.messages x where x.conversation_id = c.id and x.direction = 'in'),
    needs_reply = false
  where c.id = any(p_ids);
  get diagnostics n = row_count;
  return n;
end $$;

-- Импортты бір уақытта бір ғана өңдеуші жүргізеді (құлып)
create or replace function public.import_lock(p_id bigint, p_seconds int) returns setof public.import_jobs
language sql security definer set search_path = public as $$
  update public.import_jobs set locked_until = now() + make_interval(secs => p_seconds)
  where id = p_id and status = 'running' and (locked_until is null or locked_until < now())
  returning *
$$;

revoke all on function public.import_upsert(text, text, text, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.import_links(jsonb) from public, anon, authenticated;
revoke all on function public.import_finish_conversations(bigint[]) from public, anon, authenticated;
revoke all on function public.import_lock(bigint, int) from public, anon, authenticated;
grant execute on function public.import_lock(bigint, int) to service_role;
grant execute on function public.import_upsert(text, text, text, jsonb, boolean) to service_role;
grant execute on function public.import_links(jsonb) to service_role;
grant execute on function public.import_finish_conversations(bigint[]) to service_role;
grant all on public.import_jobs, public.import_errors, public.import_map, public.import_secrets to service_role;
