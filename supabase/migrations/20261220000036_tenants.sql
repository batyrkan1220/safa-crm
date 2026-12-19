-- =====================================================================
-- Көп компаниялы SaaS (multi-tenant): әр компанияның деректері қатаң бөлек.
--  • tenants — компаниялар (slug → safa.domain.com, файлдар safa/ папкасында)
--  • Барлық кестеге tenant_id. Бұрынғы деректердің бәрі «safa» компаниясына беріледі.
--  • RLS: RESTRICTIVE саясат — пайдаланушы тек өз компаниясының жолдарын көреді/өзгертеді
--    (бұрынғы құқық саясаттарына ЖӘНЕ шарты ретінде қосылады).
--  • tenant_id өздігінен толтырылады: пайдаланушы сессиясынан, app.tenant баптауынан
--    немесе ата-жолдан (stage → pipeline, message → conversation, note → lead, ...).
-- =====================================================================

create table if not exists public.tenants (
  id            bigint generated always as identity primary key,
  slug          text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$'),
  name          text not null,
  plan          text not null default 'trial',          -- trial / unlimited / paid
  trial_ends_at timestamptz,
  status        text not null default 'active',         -- active / blocked
  created_at    timestamptz not null default now()
);
alter table public.tenants enable row level security;

insert into public.tenants (slug, name, plan, trial_ends_at)
select 'safa', coalesce((select nullif(name, '') from public.account_settings limit 1), 'SAFA'), 'unlimited', null
where not exists (select 1 from public.tenants where slug = 'safa');

-- ── 1. tenant_id бағаны: бар деректер — safa ───────────────────────────
do $$
declare
  t text;
  v_safa bigint := (select id from public.tenants where slug = 'safa');
  tbls text[] := array[
    'account_settings','api_keys','automation_jobs','automations','calls','channels','companies','contacts',
    'conversation_favorites','conversation_participants','conversations','custom_fields','dashboard_settings',
    'duplicate_settings','entity_tags','error_logs','events','field_groups','file_delete_rules','files','goals',
    'import_errors','import_jobs','import_map','lead_contacts','lead_products','lead_sources','leads',
    'left_menu_settings','loss_reasons','messages','notes','notifications','pipelines','products','profiles',
    'reply_templates','role_permissions','roles','salesbot_runs','salesbots','saved_filters','stages',
    'table_settings','tags','task_types','tasks','user_groups','webhooks'];
begin
  foreach t in array tbls loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table public.%I add column if not exists tenant_id bigint references public.tenants(id) on delete cascade', t);
    -- Үлкен кестелерде триггерлерсіз (тарих жазбасы, автоматтар іске қосылмасын)
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set tenant_id = %s where tenant_id is null', t, v_safa);
    execute format('alter table public.%I enable trigger user', t);
    if t not in ('error_logs', 'events') then
      execute format('alter table public.%I alter column tenant_id set not null', t);
    end if;
    execute format('create index if not exists %I on public.%I (tenant_id)', t || '_tenant_idx', t);
  end loop;
end $$;

-- ── 2. Компания ішіндегі бірегейлік (бұрын бүкіл базада бірегей болған) ──
do $$
declare c text;
begin
  -- tags (entity, name) → (tenant_id, entity, name)
  select conname into c from pg_constraint where conrelid = 'public.tags'::regclass and contype = 'u';
  if c is not null then execute format('alter table public.tags drop constraint %I', c); end if;
  -- roles (name) → (tenant_id, name)
  select conname into c from pg_constraint where conrelid = 'public.roles'::regclass and contype = 'u';
  if c is not null then execute format('alter table public.roles drop constraint %I', c); end if;
  -- calls (external_id) → (tenant_id, external_id)
  select conname into c from pg_constraint where conrelid = 'public.calls'::regclass and contype = 'u';
  if c is not null then execute format('alter table public.calls drop constraint %I', c); end if;
  -- Бір жолдық баптаулар: id = 1 → әр компанияға бір жол
  select conname into c from pg_constraint where conrelid = 'public.account_settings'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%id = 1%';
  if c is not null then execute format('alter table public.account_settings drop constraint %I', c); end if;
  select conname into c from pg_constraint where conrelid = 'public.duplicate_settings'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%id = 1%';
  if c is not null then execute format('alter table public.duplicate_settings drop constraint %I', c); end if;
  -- Бастапқы кілттер
  for c in select conrelid::regclass::text || '|' || conname from pg_constraint
           where contype = 'p' and conrelid in ('public.account_settings'::regclass, 'public.duplicate_settings'::regclass,
                 'public.role_permissions'::regclass, 'public.left_menu_settings'::regclass, 'public.import_map'::regclass) loop
    execute format('alter table %s drop constraint %I', split_part(c, '|', 1), split_part(c, '|', 2));
  end loop;
end $$;

alter table public.tags add constraint tags_tenant_entity_name_key unique (tenant_id, entity, name);
alter table public.roles add constraint roles_tenant_name_key unique (tenant_id, name);
alter table public.calls add constraint calls_tenant_external_key unique (tenant_id, external_id);
alter table public.account_settings add primary key (tenant_id);
alter table public.duplicate_settings add primary key (tenant_id);
alter table public.role_permissions add primary key (tenant_id, role, entity, action);
alter table public.left_menu_settings add primary key (tenant_id, role);
alter table public.import_map add primary key (tenant_id, source, entity, ext_id);

-- ── 3. Ағымдағы компания ──────────────────────────────────────────────
-- Пайдаланушы сессиясы → профиль; сервер (импорт т.б.) → app.tenant баптауы
create or replace function public.current_tenant() returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select tenant_id from public.profiles where id = auth.uid()),
    nullif(current_setting('app.tenant', true), '')::bigint)
$$;

create or replace function public.current_tenant_slug() returns text
language sql stable security definer set search_path = public as $$
  select slug from public.tenants where id = public.current_tenant()
$$;
grant execute on function public.current_tenant() to authenticated, service_role;
grant execute on function public.current_tenant_slug() to authenticated, service_role;

-- ── 4. tenant_id-ді өздігінен толтыру ──────────────────────────────────
-- TG_ARGV: 'баған:кесте' (ата-жол), 'entity' (entity + entity_id), 'meta_user', 'nullable'
create or replace function public.set_tenant() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a text; v_col text; v_tbl text; v_val text; v_tid bigint; v_nullable boolean := false; v_ent text;
begin
  if new.tenant_id is not null then return new; end if;
  v_tid := public.current_tenant();
  if v_tid is null then
    foreach a in array tg_argv loop
      exit when v_tid is not null;
      if a = 'nullable' then v_nullable := true; continue; end if;
      if a = 'entity' then
        v_ent := to_jsonb(new)->>'entity';
        v_val := to_jsonb(new)->>'entity_id';
        v_tbl := case v_ent when 'lead' then 'leads' when 'contact' then 'contacts' when 'company' then 'companies'
                            when 'task' then 'tasks' when 'conversation' then 'conversations' when 'file' then 'files'
                            when 'call' then 'calls' when 'pipeline' then 'pipelines' when 'automation' then 'automations' end;
        if v_tbl is not null and v_val ~ '^\d+$' then
          execute format('select tenant_id from public.%I where id = $1::bigint', v_tbl) into v_tid using v_val;
        end if;
        continue;
      end if;
      if a = 'meta_user' then
        v_val := to_jsonb(new)->'meta'->>'id';
        if v_val ~* '^[0-9a-f-]{36}$' then select tenant_id into v_tid from public.profiles where id = v_val::uuid; end if;
        continue;
      end if;
      v_col := split_part(a, ':', 1);
      v_tbl := split_part(a, ':', 2);
      v_val := to_jsonb(new)->>v_col;
      if v_val is null then continue; end if;
      if v_tbl = 'profiles' then
        execute 'select tenant_id from public.profiles where id = $1::uuid' into v_tid using v_val;
      else
        execute format('select tenant_id from public.%I where id = $1::bigint', v_tbl) into v_tid using v_val;
      end if;
    end loop;
  end if;
  -- Әзірге жалғыз компания болса (көшу кезеңі) — сол. Екінші компания пайда болғаннан кейін бұл жол жұмыс істемейді.
  if v_tid is null and (select count(*) from public.tenants) = 1 then
    v_tid := (select id from public.tenants limit 1);
  end if;
  if v_tid is null and not v_nullable then
    raise exception 'tenant_id не определён для %', tg_table_name using errcode = '23502';
  end if;
  new.tenant_id := v_tid;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values
    ('account_settings',          array[]::text[]),
    ('api_keys',                  array[]::text[]),
    ('automation_jobs',           array['automation_id:automations','salesbot_id:salesbots','lead_id:leads']),
    ('automations',               array['pipeline_id:pipelines']),
    ('calls',                     array['lead_id:leads','contact_id:contacts','user_id:profiles']),
    ('channels',                  array['pipeline_id:pipelines']),
    ('companies',                 array['responsible_id:profiles','created_by:profiles']),
    ('contacts',                  array['responsible_id:profiles','created_by:profiles','company_id:companies']),
    ('conversation_favorites',    array['conversation_id:conversations']),
    ('conversation_participants', array['conversation_id:conversations']),
    ('conversations',             array['channel_id:channels','lead_id:leads','contact_id:contacts']),
    ('custom_fields',             array['group_id:field_groups']),
    ('dashboard_settings',        array['user_id:profiles']),
    ('duplicate_settings',        array[]::text[]),
    ('entity_tags',               array['tag_id:tags','entity']),
    ('error_logs',                array['user_id:profiles','nullable']),
    ('events',                    array['entity','author_id:profiles','meta_user','nullable']),
    ('field_groups',              array[]::text[]),
    ('file_delete_rules',         array[]::text[]),
    ('files',                     array['entity','owner_id:profiles']),
    ('goals',                     array['user_id:profiles','group_id:user_groups']),
    ('import_errors',             array['job_id:import_jobs']),
    ('import_jobs',               array['created_by:profiles']),
    ('import_map',                array[]::text[]),
    ('lead_contacts',             array['lead_id:leads','contact_id:contacts']),
    ('lead_products',             array['lead_id:leads']),
    ('lead_sources',              array['channel_id:channels']),
    ('leads',                     array['stage_id:stages','pipeline_id:pipelines','responsible_id:profiles']),
    ('left_menu_settings',        array[]::text[]),
    ('loss_reasons',              array[]::text[]),
    ('messages',                  array['conversation_id:conversations']),
    ('notes',                     array['entity','created_by:profiles']),
    ('notifications',             array['user_id:profiles']),
    ('pipelines',                 array[]::text[]),
    ('products',                  array[]::text[]),
    ('profiles',                  array['group_id:user_groups']),
    ('reply_templates',           array[]::text[]),
    ('role_permissions',          array[]::text[]),
    ('roles',                     array[]::text[]),
    ('salesbot_runs',             array['bot_id:salesbots','lead_id:leads']),
    ('salesbots',                 array[]::text[]),
    ('saved_filters',             array['user_id:profiles']),
    ('stages',                    array['pipeline_id:pipelines']),
    ('table_settings',            array['user_id:profiles']),
    ('tags',                      array[]::text[]),
    ('task_types',                array[]::text[]),
    ('tasks',                     array['entity','responsible_id:profiles','created_by:profiles']),
    ('user_groups',               array[]::text[]),
    ('webhooks',                  array[]::text[])
  ) as x(tbl, args) loop
    if to_regclass('public.' || r.tbl) is null then continue; end if;
    execute format('drop trigger if exists t_00_tenant on public.%I', r.tbl);
    execute format('create trigger t_00_tenant before insert on public.%I for each row execute function public.set_tenant(%s)',
                   r.tbl, (select coalesce(string_agg(quote_literal(x), ','), '') from unnest(r.args) x));
  end loop;
end $$;

-- ── 5. Қатаң бөлу: RESTRICTIVE RLS ─────────────────────────────────────
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'tenant_id' and not a.attisdropped loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated, anon
                    using (tenant_id = (select public.current_tenant()))
                    with check (tenant_id = (select public.current_tenant()))', t);
  end loop;
end $$;

-- Өз компаниясының жазбасын ғана оқиды
drop policy if exists tenants_read on public.tenants;
create policy tenants_read on public.tenants for select to authenticated using (id = (select public.current_tenant()));
drop policy if exists tenants_admin on public.tenants;
create policy tenants_admin on public.tenants for update to authenticated using (id = (select public.current_tenant()) and public.is_admin())
  with check (id = (select public.current_tenant()));
-- slug, тариф, мерзім тек сервер арқылы өзгереді
revoke update on public.tenants from authenticated;
grant update (name) on public.tenants to authenticated;
grant select on public.tenants to authenticated;
grant all on public.tenants to service_role;

-- ── 6. Файлдар: әр компания өз папкасында (crm-files/<slug>/...) ───────
drop policy if exists "crm files read" on storage.objects;
drop policy if exists "crm files insert" on storage.objects;
drop policy if exists "crm files update" on storage.objects;
drop policy if exists "crm files delete" on storage.objects;

create or replace function public.storage_tenant_ok(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.current_tenant_slug() is null then false
    when split_part(p_name, '/', 1) = public.current_tenant_slug() then true
    -- Көшіруге дейінгі ескі жолдар тек «safa»-ға тиесілі
    when public.current_tenant_slug() = 'safa'
         and split_part(p_name, '/', 1) in ('chat','avatars','common','lead','contact','company','task','conversation','file','logo') then true
    else false
  end
$$;
grant execute on function public.storage_tenant_ok(text) to authenticated;

create policy "crm files read"   on storage.objects for select to authenticated using (bucket_id = 'crm-files' and public.storage_tenant_ok(name));
create policy "crm files insert" on storage.objects for insert to authenticated with check (bucket_id = 'crm-files' and public.storage_tenant_ok(name));
create policy "crm files update" on storage.objects for update to authenticated using (bucket_id = 'crm-files' and public.storage_tenant_ok(name));
create policy "crm files delete" on storage.objects for delete to authenticated using (bucket_id = 'crm-files' and public.storage_tenant_ok(name));

-- ── 7. SECURITY DEFINER функцияларына компания шарты ───────────────────
create or replace function public._patch_fn(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_new in d) > 0 then return; end if;   -- бұрын қолданылған
  if position(p_old in d) = 0 then raise exception '_patch_fn: % — не найдено: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select public._patch_fn('public.admin_channels()', 'where public.is_admin()', 'where public.is_admin() and tenant_id = public.current_tenant()');
select public._patch_fn('public.dashboard_scope()', 'from profiles where is_active;', 'from profiles where is_active and tenant_id = public.current_tenant();');
select public._patch_fn('public.dashboard_stats2(timestamptz, timestamptz, uuid[])',
  '(select timezone from account_settings limit 1)', '(select timezone from account_settings where tenant_id = public.current_tenant() limit 1)');
select public._patch_fn('public.dashboard_stats2(timestamptz, timestamptz, uuid[])',
  'where m.direction = ''in'' and m.created_at between p_from and p_to', 'where m.tenant_id = public.current_tenant() and m.direction = ''in'' and m.created_at between p_from and p_to');
select public._patch_fn('public.delete_test_data()', 'from leads where custom ? ''_test''', 'from leads where tenant_id = public.current_tenant() and custom ? ''_test''');
select public._patch_fn('public.delete_test_data()', 'from contacts where custom ? ''_test''', 'from contacts where tenant_id = public.current_tenant() and custom ? ''_test''');
select public._patch_fn('public.delete_test_data()', 'from companies where custom ? ''_test''', 'from companies where tenant_id = public.current_tenant() and custom ? ''_test''');
select public._patch_fn('public.delete_test_data()', 'delete from tags t where t.name', 'delete from tags t where t.tenant_id = public.current_tenant() and t.name');
select public._patch_fn('public.reassign_leads(bigint[], uuid)', 'where l.id = any(p_ids) and l.deleted_at is null',
  'where l.id = any(p_ids) and l.deleted_at is null and l.tenant_id = public.current_tenant()
     and (p_user is null or p_user in (select id from public.profiles where tenant_id = public.current_tenant()))');
select public._patch_fn('public.system_health()', 'from channels where kind::text = ''wazzup'' and is_active loop', 'from channels where tenant_id = public.current_tenant() and kind::text = ''wazzup'' and is_active loop');
select public._patch_fn('public.system_health()', 'select 1 from channels where kind::text = ''wazzup'' and is_active', 'select 1 from channels where tenant_id = public.current_tenant() and kind::text = ''wazzup'' and is_active');
select public._patch_fn('public.system_health()', 'where key = ''wazzup_last_in''', 'where key = ''wazzup_last_in:'' || public.current_tenant()');
select public._patch_fn('public.system_health()', 'from messages where status = ''error''', 'from messages where tenant_id = public.current_tenant() and status = ''error''');
select public._patch_fn('public.system_health()', 'from automation_jobs where status = ''error''', 'from automation_jobs where tenant_id = public.current_tenant() and status = ''error''');
select public._patch_fn('public.system_health()', 'where l.deleted_at is null and s.kind = ''open''', 'where l.tenant_id = public.current_tenant() and l.deleted_at is null and s.kind = ''open''');
select public._patch_fn('public.system_health()', 'from conversations where lead_id is null', 'from conversations where tenant_id = public.current_tenant() and lead_id is null');
select public._patch_fn('public.system_health()', 'from error_logs where not resolved', 'from error_logs where tenant_id = public.current_tenant() and not resolved');
-- Автоматтар мен Salesbot тек сол компанияның сделкасында
select public._patch_fn('public.enqueue_automations()', 'where is_active and pipeline_id = new.pipeline_id', 'where is_active and tenant_id = new.tenant_id and pipeline_id = new.pipeline_id');
select public._patch_fn('public.enqueue_automations()', 'where s.is_active', 'where s.is_active and s.tenant_id = new.tenant_id');
drop function public._patch_fn(regprocedure, text, text);

-- Қате журналы: компания бойынша (fingerprint-ке компания қосылады)
create or replace function public.log_error(p_fp text, p_source text, p_area text, p_message text, p_stack text, p_url text, p_user uuid, p_context jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_new boolean; v_was_resolved boolean; v_tid bigint; v_fp text;
begin
  v_tid := coalesce((select tenant_id from public.profiles where id = p_user), nullif(p_context->>'tenant_id', '')::bigint, public.current_tenant());
  v_fp := p_fp || ':' || coalesce(v_tid::text, '0');
  select resolved into v_was_resolved from public.error_logs where fingerprint = v_fp;
  v_new := not found;
  insert into public.error_logs (fingerprint, source, area, message, stack, url, user_id, context, tenant_id)
  values (v_fp, p_source, p_area, left(p_message, 2000), left(p_stack, 8000), left(p_url, 500), p_user, coalesce(p_context, '{}'), v_tid)
  on conflict (fingerprint) do update
    set count = public.error_logs.count + 1, last_at = now(), resolved = false,
        url = excluded.url, user_id = coalesce(excluded.user_id, public.error_logs.user_id), context = excluded.context;
  if (v_new or v_was_resolved) and v_tid is not null then
    insert into public.notifications (user_id, title, body, link, tenant_id)
    select p.id, '⚠ Ошибка в CRM', left(coalesce(p_area || ': ', '') || p_message, 200), '/settings/errors', v_tid
    from public.profiles p where p.role = 'admin' and p.is_active and p.tenant_id = v_tid;
  end if;
end $$;

-- ── 8. Жаңа компанияның бастапқы баптаулары ─────────────────────────────
create or replace function public.seed_tenant(p_tenant bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_pipe bigint;
begin
  perform set_config('app.tenant', p_tenant::text, true);
  insert into public.account_settings (tenant_id, name, subdomain)
  select p_tenant, t.name, t.slug from public.tenants t where t.id = p_tenant
  on conflict (tenant_id) do nothing;
  insert into public.duplicate_settings (tenant_id) values (p_tenant) on conflict do nothing;
  insert into public.left_menu_settings (tenant_id, role) values (p_tenant, 'admin'), (p_tenant, 'rop'), (p_tenant, 'manager') on conflict do nothing;
  insert into public.role_permissions (tenant_id, role, entity, action, scope)
  select p_tenant, r::public.user_role, e, a,
    case when r = 'rop' then 'group'::public.access_scope
         else (case when a in ('delete','export') then 'none' when a = 'add' then 'all' else 'own' end)::public.access_scope end
  from unnest(array['rop','manager']) r, unnest(array['lead','contact','company','task','conversation','file']) e,
       unnest(array['view','add','edit','delete','export']) a
  on conflict do nothing;
  insert into public.roles (tenant_id, name, is_admin, sort, rights) values
    (p_tenant, 'Администратор', true, 0, '{}'),
    (p_tenant, 'Менеджер', false, 1, '{"lead":{"view":"own","add":"all","edit":"own","delete":"none","export":"none"},
      "contact":{"view":"own","add":"all","edit":"own","delete":"none","export":"none"},
      "company":{"view":"own","add":"all","edit":"own","delete":"none","export":"none"},
      "task":{"view":"own","add":"all","edit":"own","delete":"none","export":"none"},
      "extra":{"analytics":false,"imbox_all":false,"files":true}}'),
    (p_tenant, 'РОП', false, 2, '{"lead":{"view":"group","add":"all","edit":"group","delete":"group","export":"group"},
      "contact":{"view":"group","add":"all","edit":"group","delete":"group","export":"group"},
      "company":{"view":"group","add":"all","edit":"group","delete":"group","export":"group"},
      "task":{"view":"group","add":"all","edit":"group","delete":"group","export":"group"},
      "extra":{"analytics":true,"imbox_all":true,"files":true}}')
  on conflict (tenant_id, name) do nothing;
  insert into public.task_types (tenant_id, name, icon, color, is_system, sort) values
    (p_tenant, 'Связаться', 'phone', '#4caf50', true, 0), (p_tenant, 'Встреча', 'meeting', '#2196f3', true, 1);
  insert into public.lead_sources (tenant_id, name, kind) values
    (p_tenant, 'Телефон', 'phone'), (p_tenant, 'Чат', 'chat'), (p_tenant, 'Форма на сайте', 'form'),
    (p_tenant, 'Почта', 'email'), (p_tenant, 'API', 'api'), (p_tenant, 'Импорт', 'import'), (p_tenant, 'Вручную', 'manual');
  insert into public.custom_fields (tenant_id, entity, name, code, type, sort, is_api_only, is_stats)
  select p_tenant, 'lead', x, x, 'text', 100 + row_number() over (), true, true
  from unnest(array['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_referrer','gclid','yclid','fbclid','referrer']) x;
  insert into public.dashboard_settings (tenant_id, user_id, widgets) values (p_tenant, null,
    '["overdue_tasks","done_tasks","todo_tasks","leads_without_tasks","sources","by_managers","goals","won_leads","incoming_calls","outgoing_calls","notes","closed_conversations","out_messages_by_manager","incoming_messages","avg_response"]');
  insert into public.pipelines (tenant_id, name, sort, is_main, unsorted_enabled) values (p_tenant, 'Воронка', 0, true, false) returning id into v_pipe;
  insert into public.stages (tenant_id, pipeline_id, name, color, sort, kind) values
    (p_tenant, v_pipe, 'Новая заявка', '#7dd3fc', 1, 'open'),
    (p_tenant, v_pipe, 'Первичный контакт', '#fcd34d', 2, 'open'),
    (p_tenant, v_pipe, 'Переговоры', '#c4b5fd', 3, 'open'),
    (p_tenant, v_pipe, 'Принимают решение', '#bef264', 4, 'open'),
    (p_tenant, v_pipe, 'Согласование договора', '#fda4af', 5, 'open'),
    (p_tenant, v_pipe, 'Успешно реализовано', '#4ade80', 100, 'won'),
    (p_tenant, v_pipe, 'Закрыто и не реализовано', '#f87171', 101, 'lost');
  insert into public.loss_reasons (tenant_id, name, sort) values
    (p_tenant, 'Дорого', 0), (p_tenant, 'Выбрали конкурента', 1), (p_tenant, 'Не дозвонились', 2), (p_tenant, 'Неактуально', 3);
end $$;
revoke all on function public.seed_tenant(bigint) from public, anon, authenticated;
grant execute on function public.seed_tenant(bigint) to service_role;

-- ── 9. Жаңа пайдаланушы: компания тек сервер қойған app_metadata-дан ───
-- (user_metadata-ны клиент өзі жаза алады — оған сенбейміз)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_tid bigint := nullif(new.raw_app_meta_data->>'tenant_id', '')::bigint;
  v_role text := coalesce(nullif(new.raw_app_meta_data->>'role', ''), 'manager');
begin
  -- Компанияны тек сервер береді (тіркеу, әкімші, импорт). Онсыз аккаунт CRM-ге кіре алмайды.
  if v_tid is null then return new; end if;
  if v_role not in ('admin', 'rop', 'manager') then v_role := 'manager'; end if;
  insert into public.profiles (id, full_name, email, role, role_id, tenant_id)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), new.email, v_role::public.user_role,
          (select id from public.roles where tenant_id = v_tid and name = case v_role when 'admin' then 'Администратор' when 'rop' then 'РОП' else 'Менеджер' end),
          v_tid)
  on conflict (id) do nothing;
  return new;
end $$;

-- ── 10. Импорт: компания бойынша ID сәйкестігі ─────────────────────────
drop function if exists public.import_upsert(text, text, text, jsonb, boolean);
create or replace function public.import_upsert(p_tenant bigint, p_source text, p_entity text, p_table text, p_rows jsonb, p_update boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_ext text; v_id text; v_cols text; v_out jsonb := '{}'; v_err jsonb := '{}';
begin
  if p_table not in ('leads','contacts','companies','notes','tasks','messages','conversations','calls','user_groups',
                     'pipelines','stages','custom_fields','field_groups','lead_sources','files') then
    raise exception 'import_upsert: table % not allowed', p_table;
  end if;
  perform set_config('app.importing', '1', true);
  perform set_config('app.tenant', p_tenant::text, true);
  for r in select value from jsonb_array_elements(p_rows) loop
    v_ext := r->>'_ext';
    begin
      select local_id into v_id from public.import_map where tenant_id = p_tenant and source = p_source and entity = p_entity and ext_id = v_ext;
      r := r || jsonb_build_object('tenant_id', p_tenant);
      select string_agg(quote_ident(k), ',') into v_cols from jsonb_object_keys(r) k where left(k, 1) <> '_';
      if v_id is null then
        execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning id::text',
                       p_table, v_cols, v_cols, p_table) using r into v_id;
        insert into public.import_map (tenant_id, source, entity, ext_id, local_id) values (p_tenant, p_source, p_entity, v_ext, v_id)
          on conflict (tenant_id, source, entity, ext_id) do update set local_id = excluded.local_id;
      elsif p_update then
        execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id::text = $2 and tenant_id = $3',
                       p_table, v_cols, v_cols, p_table) using r, v_id, p_tenant;
      end if;
      if p_table = 'leads' then
        update public.leads set
          stage_changed_at = coalesce((r->>'stage_changed_at')::timestamptz, stage_changed_at),
          closed_at = case when r ? 'closed_at' then (r->>'closed_at')::timestamptz else closed_at end
        where id = v_id::bigint and tenant_id = p_tenant;
      end if;
      v_out := v_out || jsonb_build_object(v_ext, v_id);
    exception when others then
      v_err := v_err || jsonb_build_object(coalesce(v_ext, '?'), sqlerrm);
    end;
  end loop;
  return v_out || jsonb_build_object('_errors', v_err);
end $$;
revoke all on function public.import_upsert(bigint, text, text, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.import_upsert(bigint, text, text, text, jsonb, boolean) to service_role;

-- Бір компанияның жолдарын байланыстыру (басқа компанияның id-лері өтпейді)
create or replace function public.import_links(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform set_config('app.importing', '1', true);
  insert into public.lead_contacts (lead_id, contact_id, is_main, tenant_id)
  select (x->>'lead_id')::bigint, (x->>'contact_id')::bigint, coalesce((x->>'is_main')::boolean, false), l.tenant_id
  from jsonb_array_elements(p_rows) x
  join public.leads l on l.id = (x->>'lead_id')::bigint
  join public.contacts c on c.id = (x->>'contact_id')::bigint and c.tenant_id = l.tenant_id
  on conflict (lead_id, contact_id) do update set is_main = public.lead_contacts.is_main or excluded.is_main;
  get diagnostics n = row_count;
  return n;
end $$;

-- Ескі шектеуді салыстыру үшін: system_state — платформа деңгейі (компанияға тиесілі емес, клиентке жабық)

-- ── 11. Ескі файлдарды компания папкасына көшіргенде сілтемелерді жаңарту ──
create or replace function public.tenant_relink_path(p_old text, p_new text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.importing', '1', true);
  update public.files set storage_path = p_new where storage_path = p_old;
  update public.messages m set attachments = (
      select jsonb_agg(case when a->>'path' = p_old then a || jsonb_build_object('path', p_new) else a end)
      from jsonb_array_elements(m.attachments) a)
    where m.attachments @> jsonb_build_array(jsonb_build_object('path', p_old));
  update public.notes n set params = jsonb_set(n.params, '{files}', (
      select jsonb_agg(case when f->>'path' = p_old then f || jsonb_build_object('path', p_new) else f end)
      from jsonb_array_elements(n.params->'files') f))
    where jsonb_typeof(n.params->'files') = 'array' and n.params->'files' @> jsonb_build_array(jsonb_build_object('path', p_old));
end $$;
revoke all on function public.tenant_relink_path(text, text) from public, anon, authenticated;
grant execute on function public.tenant_relink_path(text, text) to service_role;
