-- =====================================================================
-- SAFA CRM — толық схема (amoCRM құрылымына сәйкес)
-- Барлық деректер, оқиғалар (events), тарих, файлдар — Supabase-та.
-- =====================================================================
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------
-- ENUM типтері
-- ---------------------------------------------------------------------
create type public.user_role as enum ('admin', 'rop', 'manager');
create type public.entity_kind as enum ('lead', 'contact', 'company', 'task', 'conversation', 'file', 'call', 'user', 'pipeline', 'settings');
create type public.stage_kind as enum ('unsorted', 'open', 'won', 'lost');
create type public.field_type as enum (
  'text', 'number', 'checkbox', 'select', 'multiselect', 'date', 'url',
  'textarea', 'radiobutton', 'short_address', 'address', 'birthday',
  'legal_entity', 'date_time', 'file', 'price'
);
create type public.note_kind as enum ('common', 'call_in', 'call_out', 'sms_in', 'sms_out', 'email', 'geo', 'system', 'bot');
create type public.channel_kind as enum ('whatsapp_cloud', 'telegram_bot', 'web_chat', 'email', 'instagram', 'custom');
create type public.msg_direction as enum ('in', 'out', 'internal');
create type public.access_scope as enum ('none', 'own', 'group', 'all');

-- ---------------------------------------------------------------------
-- Аккаунт параметрлері (Настройки → Общие)
-- ---------------------------------------------------------------------
create table public.account_settings (
  id               int primary key default 1 check (id = 1),
  name             text not null default 'SAFA CRM',
  subdomain        text not null default 'safa',
  timezone         text not null default 'Asia/Almaty',
  country          text not null default 'KZ',
  date_format      text not null default 'DD.MM.YYYY',
  time_format      text not null default '24',
  currency         text not null default 'KZT',
  name_order       text not null default 'first_last',
  group_chats      text not null default 'all',          -- кім топтық чат аша алады
  large_files      text not null default 'auto_if_source_not_stores',
  periodic_sales   boolean not null default false,
  products_enabled boolean not null default false,
  updated_at       timestamptz not null default now()
);
insert into public.account_settings (id) values (1);

-- ---------------------------------------------------------------------
-- Пайдаланушылар, топтар, құқықтар
-- ---------------------------------------------------------------------
create table public.user_groups (
  id         bigint generated always as identity primary key,
  name       text not null,
  color      text not null default '#99ccfd',
  sort       int not null default 0,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  full_name       text not null default '',
  email           text,
  phone           text,
  avatar_url      text,
  role            public.user_role not null default 'manager',
  group_id        bigint references public.user_groups(id) on delete set null,
  is_active       boolean not null default true,
  is_free         boolean not null default false,
  is_away         boolean not null default false,       -- «Отсутствую» ауыстырғышы
  language        text not null default 'ru',
  note            text,
  notify_tasks    boolean not null default true,
  notify_unsorted boolean not null default true,
  created_at      timestamptz not null default now(),
  deactivated_at  timestamptz
);

-- Құқық матрицасы: рөл × нысан × әрекет → аумақ
create table public.role_permissions (
  role    public.user_role not null,
  entity  text not null check (entity in ('lead','contact','company','task','conversation','file','report','settings')),
  action  text not null check (action in ('view','add','edit','delete','export')),
  scope   public.access_scope not null default 'all',
  primary key (role, entity, action)
);

-- Сол жақ мәзір (рөлге қарай)
create table public.left_menu_settings (
  role  public.user_role primary key,
  items jsonb not null default '["dashboard","leads","imbox","tasks","lists","stats","settings"]'
);

-- ---------------------------------------------------------------------
-- Воронкалар мен этаптар
-- ---------------------------------------------------------------------
create table public.pipelines (
  id               bigint generated always as identity primary key,
  name             text not null,
  sort             int not null default 0,
  is_main          boolean not null default false,
  is_archive       boolean not null default false,
  unsorted_enabled boolean not null default true,
  created_at       timestamptz not null default now()
);

create table public.stages (
  id          bigint generated always as identity primary key,
  pipeline_id bigint not null references public.pipelines(id) on delete cascade,
  name        text not null,
  color       text not null default '#99ccfd',
  sort        int not null default 0,
  kind        public.stage_kind not null default 'open',
  hint        text,                                    -- «Добавить подсказки»
  created_at  timestamptz not null default now()
);
create index on public.stages (pipeline_id, sort);

create table public.loss_reasons (
  id   bigint generated always as identity primary key,
  name text not null,
  sort int not null default 0
);

create table public.lead_sources (
  id         bigint generated always as identity primary key,
  name       text not null,
  kind       text not null default 'manual',  -- phone/chat/form/email/api/import/manual
  channel_id bigint,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Қосымша өрістер (Настройка свойств полей и групп)
-- ---------------------------------------------------------------------
create table public.field_groups (
  id     bigint generated always as identity primary key,
  entity text not null check (entity in ('lead','contact','company')),
  name   text not null,
  sort   int not null default 0
);

create table public.custom_fields (
  id          bigint generated always as identity primary key,
  entity      text not null check (entity in ('lead','contact','company')),
  group_id    bigint references public.field_groups(id) on delete set null,
  name        text not null,
  code        text,
  type        public.field_type not null default 'text',
  options     jsonb not null default '[]',      -- select/multiselect/radiobutton мәндері
  sort        int not null default 0,
  is_api_only boolean not null default false,   -- «Только из API»
  is_required boolean not null default false,
  formula     text,                              -- «Вычислять значение по формуле»
  is_stats    boolean not null default false,    -- utm/статистика тобы
  created_at  timestamptz not null default now()
);
create index on public.custom_fields (entity, sort);

-- ---------------------------------------------------------------------
-- Тегтер
-- ---------------------------------------------------------------------
create table public.tags (
  id         bigint generated always as identity primary key,
  entity     text not null check (entity in ('lead','contact','company')),
  name       text not null,
  color      text,
  created_at timestamptz not null default now(),
  unique (entity, name)
);

create table public.entity_tags (
  entity    text not null,
  entity_id bigint not null,
  tag_id    bigint not null references public.tags(id) on delete cascade,
  primary key (entity, entity_id, tag_id)
);
create index on public.entity_tags (tag_id);

-- ---------------------------------------------------------------------
-- Компаниялар, контактілер, сделкалар
-- ---------------------------------------------------------------------
create table public.companies (
  id             bigint generated always as identity primary key,
  name           text not null default 'Название не указано',
  phones         text[] not null default '{}',
  emails         text[] not null default '{}',
  web            text,
  address        text,
  responsible_id uuid references public.profiles(id) on delete set null,
  created_by     uuid references public.profiles(id) on delete set null,
  updated_by     uuid references public.profiles(id) on delete set null,
  custom         jsonb not null default '{}',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);

create table public.contacts (
  id             bigint generated always as identity primary key,
  name           text not null default '',
  first_name     text,
  last_name      text,
  phones         text[] not null default '{}',
  emails         text[] not null default '{}',
  position       text,
  company_id     bigint references public.companies(id) on delete set null,
  responsible_id uuid references public.profiles(id) on delete set null,
  created_by     uuid references public.profiles(id) on delete set null,
  updated_by     uuid references public.profiles(id) on delete set null,
  messenger_ids  jsonb not null default '{}',   -- {whatsapp: '7700...', telegram: '123'}
  custom         jsonb not null default '{}',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
create index contacts_phones_gin on public.contacts using gin (phones);
create index contacts_name_trgm on public.contacts using gin (name gin_trgm_ops);

create table public.leads (
  id                bigint generated always as identity primary key,
  name              text not null default '',
  price             numeric(14,2) not null default 0,
  pipeline_id       bigint not null references public.pipelines(id),
  stage_id          bigint not null references public.stages(id),
  responsible_id    uuid references public.profiles(id) on delete set null,
  company_id        bigint references public.companies(id) on delete set null,
  source_id         bigint references public.lead_sources(id) on delete set null,
  unsorted_category text check (unsorted_category in ('phone','chat','form','email')),
  loss_reason_id    bigint references public.loss_reasons(id) on delete set null,
  created_by        uuid references public.profiles(id) on delete set null,
  updated_by        uuid references public.profiles(id) on delete set null,
  custom            jsonb not null default '{}',
  utm               jsonb not null default '{}',   -- utm_*, gclid, yclid, fbclid, roistat, referrer...
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  stage_changed_at  timestamptz not null default now(),
  closed_at         timestamptz,
  deleted_at        timestamptz
);
create index on public.leads (pipeline_id, stage_id) where deleted_at is null;
create index on public.leads (responsible_id);
create index on public.leads (created_at desc);
create index leads_name_trgm on public.leads using gin (name gin_trgm_ops);

create table public.lead_contacts (
  lead_id    bigint not null references public.leads(id) on delete cascade,
  contact_id bigint not null references public.contacts(id) on delete cascade,
  is_main    boolean not null default false,
  primary key (lead_id, contact_id)
);
create index on public.lead_contacts (contact_id);

-- Тауарлар (каталог)
create table public.products (
  id         bigint generated always as identity primary key,
  name       text not null,
  sku        text,
  price      numeric(14,2) not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.lead_products (
  lead_id    bigint not null references public.leads(id) on delete cascade,
  product_id bigint not null references public.products(id) on delete cascade,
  quantity   numeric(12,2) not null default 1,
  price      numeric(14,2) not null default 0,
  primary key (lead_id, product_id)
);

-- ---------------------------------------------------------------------
-- Тапсырмалар
-- ---------------------------------------------------------------------
create table public.task_types (
  id        bigint generated always as identity primary key,
  name      text not null,
  icon      text not null default 'phone',
  color     text not null default '#4caf50',
  is_system boolean not null default false,
  sort      int not null default 0
);

create table public.tasks (
  id             bigint generated always as identity primary key,
  entity         text check (entity in ('lead','contact','company')),
  entity_id      bigint,
  type_id        bigint references public.task_types(id) on delete set null,
  text           text not null default '',
  responsible_id uuid references public.profiles(id) on delete set null,
  created_by     uuid references public.profiles(id) on delete set null,
  due_at         timestamptz not null,
  all_day        boolean not null default false,
  duration_min   int not null default 0,
  is_completed   boolean not null default false,
  completed_at   timestamptz,
  result         text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
create index on public.tasks (entity, entity_id);
create index on public.tasks (responsible_id, is_completed, due_at);

-- ---------------------------------------------------------------------
-- Примечания (лента карточки)
-- ---------------------------------------------------------------------
create table public.notes (
  id         bigint generated always as identity primary key,
  entity     text not null check (entity in ('lead','contact','company')),
  entity_id  bigint not null,
  kind       public.note_kind not null default 'common',
  body       text not null default '',
  params     jsonb not null default '{}',
  is_pinned  boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on public.notes (entity, entity_id, created_at desc);

-- ---------------------------------------------------------------------
-- Файлдар (Supabase Storage + метадеректер)
-- ---------------------------------------------------------------------
create table public.files (
  id           bigint generated always as identity primary key,
  name         text not null,
  storage_path text not null,
  mime         text,
  size         bigint not null default 0,
  source       text not null default 'upload',   -- upload / chat / email / call_record
  entity       text check (entity in ('lead','contact','company','conversation','task')),
  entity_id    bigint,
  owner_id     uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index on public.files (entity, entity_id);

create table public.file_delete_rules (
  id          bigint generated always as identity primary key,
  name        text not null,
  after_days  int not null,
  min_size_mb int,
  created_by  text,          -- 'any' | 'user' | 'integration'
  mime_group  text,          -- image/video/audio/document/any
  sources     text[] not null default '{}',
  is_active   boolean not null default true
);

-- ---------------------------------------------------------------------
-- Чаттар (imBox): арналар, беседалар, хабарламалар
-- ---------------------------------------------------------------------
create table public.channels (
  id         bigint generated always as identity primary key,
  kind       public.channel_kind not null,
  name       text not null,
  config     jsonb not null default '{}',   -- token, phone_number_id, verify_token...
  is_active  boolean not null default true,
  pipeline_id bigint references public.pipelines(id) on delete set null,  -- жаңа сделка қай воронкаға
  created_at timestamptz not null default now()
);

create table public.conversations (
  id                  bigint generated always as identity primary key,
  number              text generated always as ('A' || id::text) stored,
  channel_id          bigint references public.channels(id) on delete set null,
  contact_id          bigint references public.contacts(id) on delete set null,
  lead_id             bigint references public.leads(id) on delete set null,
  external_chat_id    text,
  external_user_name  text,
  is_closed           boolean not null default false,
  needs_reply         boolean not null default false,
  last_message_at     timestamptz,
  last_message_text   text,
  last_message_author text,
  first_response_sec  int,
  closed_at           timestamptz,
  created_at          timestamptz not null default now()
);
create unique index on public.conversations (channel_id, external_chat_id);
create index on public.conversations (lead_id);
create index on public.conversations (last_message_at desc);

create table public.conversation_participants (
  conversation_id bigint references public.conversations(id) on delete cascade,
  user_id         uuid references public.profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);
create table public.conversation_favorites (
  conversation_id bigint references public.conversations(id) on delete cascade,
  user_id         uuid references public.profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);

create table public.messages (
  id              bigint generated always as identity primary key,
  conversation_id bigint not null references public.conversations(id) on delete cascade,
  direction       public.msg_direction not null,
  author_id       uuid references public.profiles(id) on delete set null,
  author_name     text,
  body            text not null default '',
  attachments     jsonb not null default '[]',
  status          text not null default 'sent',   -- sent/delivered/read/error
  error           text,
  external_id     text,
  created_at      timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at);

create table public.reply_templates (
  id         bigint generated always as identity primary key,
  name       text not null,
  body       text not null,
  kind       text not null default 'text',
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Қоңыраулар (телефония — кез келген АТС өз API арқылы жібереді)
-- ---------------------------------------------------------------------
create table public.calls (
  id            bigint generated always as identity primary key,
  direction     text not null check (direction in ('in','out')),
  phone         text not null,
  duration_sec  int not null default 0,
  status        text not null default 'answered',  -- answered/missed/busy/failed
  recording_url text,
  user_id       uuid references public.profiles(id) on delete set null,
  contact_id    bigint references public.contacts(id) on delete set null,
  lead_id       bigint references public.leads(id) on delete set null,
  external_id   text unique,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Автоматтандыру: Salesbot, триггерлер (Digital pipeline), тапсырмалар кезегі
-- ---------------------------------------------------------------------
create table public.salesbots (
  id         bigint generated always as identity primary key,
  name       text not null,
  steps      jsonb not null default '[]',   -- [{type:'send_message',text}, {type:'change_stage',stage_id}, {type:'create_task',...}, {type:'wait',minutes}]
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.automations (
  id           bigint generated always as identity primary key,
  pipeline_id  bigint not null references public.pipelines(id) on delete cascade,
  stage_id     bigint references public.stages(id) on delete cascade,
  trigger      text not null check (trigger in (
                  'on_create','on_enter','on_enter_or_create','on_responsible_change',
                  'on_invoice_added','on_invoice_paid',
                  'time_before_field','exact_time','daily',
                  'form_filled','incoming_email','incoming_call','site_visit',
                  'conversation_created','no_reply_hours','first_incoming','after_conversation_closed')),
  delay_minutes int not null default 0,         -- «Сразу» = 0
  conditions   jsonb not null default '[]',     -- «Для всех сделок, у которых»
  action       text not null check (action in ('salesbot','create_task','webhook','change_stage','change_responsible','send_message','add_tag')),
  params       jsonb not null default '{}',
  works        text not null default 'always',  -- always / work_hours
  is_active    boolean not null default true,
  sort         int not null default 0,
  created_at   timestamptz not null default now()
);
create index on public.automations (pipeline_id, stage_id);

create table public.automation_jobs (
  id            bigint generated always as identity primary key,
  automation_id bigint references public.automations(id) on delete cascade,
  salesbot_id   bigint references public.salesbots(id) on delete cascade,
  lead_id       bigint references public.leads(id) on delete cascade,
  step_index    int not null default 0,
  run_at        timestamptz not null default now(),
  status        text not null default 'pending',  -- pending/running/done/error
  attempts      int not null default 0,
  last_error    text,
  created_at    timestamptz not null default now()
);
create index on public.automation_jobs (status, run_at);

-- Дубльдерді бақылау
create table public.duplicate_settings (
  id          int primary key default 1 check (id = 1),
  enabled     boolean not null default false,
  channel_ids bigint[] not null default '{}',
  match_phone boolean not null default true,
  match_email boolean not null default true,
  extra_fields bigint[] not null default '{}',
  pipeline_ids bigint[] not null default '{}',   -- бос = барлығы
  on_conflict text not null default 'update_from_incoming',   -- update_from_incoming / keep_current
  multi_dupes text not null default 'update_newest',
  create_task boolean not null default false
);
insert into public.duplicate_settings (id) values (1);

-- Шығыс webhooks / API кілттері
create table public.webhooks (
  id         bigint generated always as identity primary key,
  url        text not null,
  events     text[] not null default '{}',   -- lead.created, lead.stage_changed, ...
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.api_keys (
  id         bigint generated always as identity primary key,
  name       text not null,
  key_hash   text not null unique,
  prefix     text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

-- ---------------------------------------------------------------------
-- Мақсаттар, дашборд, сүзгілер, кесте баптаулары, хабарландырулар
-- ---------------------------------------------------------------------
create table public.goals (
  id           bigint generated always as identity primary key,
  user_id      uuid references public.profiles(id) on delete cascade,
  group_id     bigint references public.user_groups(id) on delete cascade,
  month        date not null,
  target_sum   numeric(14,2) not null default 0,
  target_count int not null default 0
);

create table public.dashboard_settings (
  id         bigint generated always as identity primary key,
  user_id    uuid references public.profiles(id) on delete cascade,   -- null = барлығына
  widgets    jsonb not null default '[]',
  theme      text not null default 'dark',
  background text not null default 'mountains',
  dark_font  boolean not null default false,
  unique (user_id)
);

create table public.saved_filters (
  id         bigint generated always as identity primary key,
  user_id    uuid references public.profiles(id) on delete cascade,
  entity     text not null,
  name       text not null,
  params     jsonb not null default '{}',
  sort       int not null default 0
);

create table public.table_settings (
  id       bigint generated always as identity primary key,
  user_id  uuid references public.profiles(id) on delete cascade,   -- null = барлық пайдаланушыға
  entity   text not null,
  columns  jsonb not null default '[]',
  unique (user_id, entity)
);

create table public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  title      text not null,
  body       text,
  link       text,
  is_read    boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, is_read, created_at desc);

-- Жүйелік күй (вебхук курсоры, cron уақыты т.б.) — тек сервер (service_role)
create table public.system_state (
  key   text primary key,
  value jsonb not null default '{}'
);

-- ---------------------------------------------------------------------
-- ОҚИҒАЛАР ЖУРНАЛЫ (Список событий) — барлық өзгеріс автоматты жазылады
-- ---------------------------------------------------------------------
create table public.events (
  id           bigint generated always as identity primary key,
  entity       text not null,
  entity_id    bigint,
  entity_name  text,
  type         text not null,        -- created, deleted, restored, field_changed, stage_changed, responsible_changed, note_added, task_completed, incoming_message, ...
  field        text,
  value_before jsonb,
  value_after  jsonb,
  author_id    uuid,
  meta         jsonb not null default '{}',
  created_at   timestamptz not null default now(),
  before_text  text generated always as (left(value_before::text, 500)) stored,
  after_text   text generated always as (left(value_after::text, 500)) stored
);
create index on public.events (entity, entity_id, created_at desc);
create index on public.events (created_at desc);
create index on public.events (type);
create index on public.events (author_id);

-- =====================================================================
-- ФУНКЦИЯЛАР
-- =====================================================================
create or replace function public.current_role_name() returns public.user_role
language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'manager'::public.user_role)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' and is_active from public.profiles where id = auth.uid()), false)
$$;

-- Құқықты тексеру: scope + жауаптыға қарай
create or replace function public.can_access(p_entity text, p_action text, p_owner uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_role  public.user_role;
  v_group bigint;
  v_scope public.access_scope;
begin
  if auth.uid() is null then return false; end if;
  select role, group_id into v_role, v_group from public.profiles where id = auth.uid() and is_active;
  if v_role is null then return false; end if;
  if v_role = 'admin' then return true; end if;
  select scope into v_scope from public.role_permissions where role = v_role and entity = p_entity and action = p_action;
  v_scope := coalesce(v_scope, 'all');
  return case v_scope
    when 'all' then true
    when 'none' then false
    when 'own' then p_owner is null or p_owner = auth.uid()
    when 'group' then p_owner is null or p_owner = auth.uid()
                     or exists (select 1 from public.profiles where id = p_owner and group_id = v_group)
  end;
end $$;

-- updated_at автоматты
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger t_companies_touch before update on public.companies for each row execute function public.touch_updated_at();
create trigger t_contacts_touch  before update on public.contacts  for each row execute function public.touch_updated_at();
create trigger t_leads_touch     before update on public.leads     for each row execute function public.touch_updated_at();
create trigger t_tasks_touch     before update on public.tasks     for each row execute function public.touch_updated_at();
create trigger t_notes_touch     before update on public.notes     for each row execute function public.touch_updated_at();
create trigger t_files_touch     before update on public.files     for each row execute function public.touch_updated_at();

-- Сделка: этап ауысқанда stage_changed_at / closed_at
create or replace function public.leads_before_write() returns trigger language plpgsql as $$
declare v_kind public.stage_kind;
begin
  if tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id then
    new.stage_changed_at := now();
    select kind into v_kind from public.stages where id = new.stage_id;
    if v_kind in ('won','lost') then new.closed_at := coalesce(new.closed_at, now());
    else new.closed_at := null; end if;
    if tg_op = 'INSERT' then
      select pipeline_id into new.pipeline_id from public.stages where id = new.stage_id;
    elsif new.stage_id is distinct from old.stage_id then
      select pipeline_id into new.pipeline_id from public.stages where id = new.stage_id;
    end if;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
    if new.name = '' then new.name := 'Сделка #' || new.id; end if;
  else
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  end if;
  return new;
end $$;
create trigger t_leads_bw before insert or update on public.leads for each row execute function public.leads_before_write();

-- Жазба id-ы (bigint). Пайдаланушыларда uuid — онда null, uuid meta-ға жазылады
create or replace function public.eid(j jsonb) returns bigint language sql immutable as $$
  select case when j->>'id' ~ '^[0-9]+$' then (j->>'id')::bigint end
$$;

-- Жалпы журнал функциясы: INSERT/UPDATE/DELETE → events
create or replace function public.log_entity_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_entity text := tg_argv[0];
  v_old jsonb;
  v_new jsonb;
  k text;
  v_author uuid := auth.uid();
  v_name text;
  v_ignore text[] := array['updated_at','updated_by','stage_changed_at','closed_at','created_at','created_by','pipeline_id'];
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_name := coalesce(v_new->>'name', v_new->>'text', v_new->>'full_name');
    insert into public.events(entity, entity_id, entity_name, type, value_after, author_id)
    values (v_entity, public.eid(v_new), v_name, 'created', v_new, coalesce(v_author, (v_new->>'created_by')::uuid));
    if public.eid(v_new) is null then
      update public.events set meta = jsonb_build_object('uuid', v_new->>'id') where id = currval(pg_get_serial_sequence('public.events','id'));
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    insert into public.events(entity, entity_id, entity_name, type, value_before, author_id)
    values (v_entity, public.eid(v_old), coalesce(v_old->>'name', v_old->>'text'), 'hard_deleted', v_old, v_author);
    return old;
  end if;

  v_old := to_jsonb(old);
  v_new := to_jsonb(new);
  v_name := coalesce(v_new->>'name', v_new->>'text', v_new->>'full_name');
  v_author := coalesce(v_author, (v_new->>'updated_by')::uuid);

  for k in select jsonb_object_keys(v_new) loop
    continue when k = any(v_ignore);
    continue when (v_old->k) is not distinct from (v_new->k);

    if k = 'deleted_at' then
      insert into public.events(entity, entity_id, entity_name, type, author_id)
      values (v_entity, public.eid(v_new), v_name, case when v_new->>'deleted_at' is null then 'restored' else 'deleted' end, v_author);
    elsif k = 'stage_id' then
      insert into public.events(entity, entity_id, entity_name, type, field, value_before, value_after, author_id, meta)
      values (v_entity, public.eid(v_new), v_name, 'stage_changed', 'stage_id', v_old->k, v_new->k, v_author,
              jsonb_build_object('pipeline_before', v_old->'pipeline_id', 'pipeline_after', v_new->'pipeline_id'));
    elsif k = 'responsible_id' then
      insert into public.events(entity, entity_id, entity_name, type, field, value_before, value_after, author_id)
      values (v_entity, public.eid(v_new), v_name, 'responsible_changed', k, v_old->k, v_new->k, v_author);
    elsif k = 'is_completed' and v_entity = 'task' then
      insert into public.events(entity, entity_id, entity_name, type, value_after, author_id, meta)
      values (v_entity, public.eid(v_new), v_name, case when (v_new->>'is_completed')::boolean then 'task_completed' else 'task_reopened' end,
              v_new->'result', v_author, jsonb_build_object('parent_entity', v_new->'entity', 'parent_id', v_new->'entity_id'));
    elsif k in ('custom','utm') then
      -- қосымша өрістер: әр кілтті бөлек жазамыз
      declare ck text;
      begin
        for ck in select distinct x from (
            select jsonb_object_keys(coalesce(v_old->k,'{}')) x
            union select jsonb_object_keys(coalesce(v_new->k,'{}'))) s loop
          if (v_old->k->ck) is distinct from (v_new->k->ck) then
            insert into public.events(entity, entity_id, entity_name, type, field, value_before, value_after, author_id)
            values (v_entity, public.eid(v_new), v_name, 'field_changed', k || '.' || ck, v_old->k->ck, v_new->k->ck, v_author);
          end if;
        end loop;
      end;
    else
      insert into public.events(entity, entity_id, entity_name, type, field, value_before, value_after, author_id)
      values (v_entity, public.eid(v_new), v_name, 'field_changed', k, v_old->k, v_new->k, v_author);
    end if;
  end loop;
  return new;
end $$;

create trigger t_leads_log     after insert or update or delete on public.leads     for each row execute function public.log_entity_changes('lead');
create trigger t_contacts_log  after insert or update or delete on public.contacts  for each row execute function public.log_entity_changes('contact');
create trigger t_companies_log after insert or update or delete on public.companies for each row execute function public.log_entity_changes('company');
create trigger t_tasks_log     after insert or update or delete on public.tasks     for each row execute function public.log_entity_changes('task');
create trigger t_files_log     after insert or update or delete on public.files     for each row execute function public.log_entity_changes('file');
create trigger t_pipelines_log after insert or update or delete on public.pipelines for each row execute function public.log_entity_changes('pipeline');
create trigger t_stages_log    after insert or update or delete on public.stages    for each row execute function public.log_entity_changes('stage');
create trigger t_fields_log    after insert or update or delete on public.custom_fields for each row execute function public.log_entity_changes('custom_field');
create trigger t_profiles_log  after insert or update or delete on public.profiles  for each row execute function public.log_entity_changes('user');
create trigger t_autom_log     after insert or update or delete on public.automations for each row execute function public.log_entity_changes('automation');

-- Байланыс / тег / примечание / хабар / қоңырау оқиғалары
create or replace function public.log_link_events() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'lead_contacts' then
    insert into public.events(entity, entity_id, type, value_after, author_id)
    values ('lead', coalesce(new.lead_id, old.lead_id), case when tg_op = 'INSERT' then 'contact_linked' else 'contact_unlinked' end,
            to_jsonb(coalesce(new.contact_id, old.contact_id)), auth.uid());
  elsif tg_table_name = 'entity_tags' then
    insert into public.events(entity, entity_id, type, value_after, author_id)
    values (coalesce(new.entity, old.entity), coalesce(new.entity_id, old.entity_id),
            case when tg_op = 'INSERT' then 'tag_added' else 'tag_removed' end,
            (select to_jsonb(name) from public.tags where id = coalesce(new.tag_id, old.tag_id)), auth.uid());
  elsif tg_table_name = 'notes' and tg_op = 'INSERT' then
    insert into public.events(entity, entity_id, type, value_after, author_id, meta)
    values (new.entity, new.entity_id, 'note_added', to_jsonb(new.body), coalesce(auth.uid(), new.created_by), jsonb_build_object('kind', new.kind, 'note_id', new.id));
  elsif tg_table_name = 'messages' and tg_op = 'INSERT' then
    insert into public.events(entity, entity_id, type, value_after, author_id, meta)
    select 'conversation', new.conversation_id,
           case new.direction when 'in' then 'incoming_message' when 'out' then 'outgoing_message' else 'internal_message' end,
           to_jsonb(new.body), new.author_id, jsonb_build_object('lead_id', c.lead_id, 'contact_id', c.contact_id, 'channel_id', c.channel_id)
    from public.conversations c where c.id = new.conversation_id;
  elsif tg_table_name = 'calls' and tg_op = 'INSERT' then
    insert into public.events(entity, entity_id, type, value_after, author_id, meta)
    values (case when new.lead_id is not null then 'lead' else 'contact' end, coalesce(new.lead_id, new.contact_id),
            case new.direction when 'in' then 'incoming_call' else 'outgoing_call' end,
            to_jsonb(new.phone), new.user_id, jsonb_build_object('duration', new.duration_sec, 'status', new.status, 'recording', new.recording_url));
  elsif tg_table_name = 'conversations' and tg_op = 'UPDATE' and new.is_closed is distinct from old.is_closed then
    insert into public.events(entity, entity_id, type, author_id, meta)
    values ('conversation', new.id, case when new.is_closed then 'conversation_closed' else 'conversation_reopened' end, auth.uid(),
            jsonb_build_object('lead_id', new.lead_id));
  end if;
  return coalesce(new, old);
end $$;

create trigger t_lead_contacts_ev after insert or delete on public.lead_contacts for each row execute function public.log_link_events();
create trigger t_entity_tags_ev   after insert or delete on public.entity_tags   for each row execute function public.log_link_events();
create trigger t_notes_ev         after insert on public.notes                   for each row execute function public.log_link_events();
create trigger t_messages_ev      after insert on public.messages                for each row execute function public.log_link_events();
create trigger t_calls_ev         after insert on public.calls                   for each row execute function public.log_link_events();
create trigger t_conv_ev          after update on public.conversations           for each row execute function public.log_link_events();

-- Хабар келгенде беседаны жаңарту
create or replace function public.messages_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_first timestamptz;
begin
  update public.conversations set
    last_message_at = new.created_at,
    last_message_text = left(new.body, 300),
    last_message_author = coalesce(new.author_name, ''),
    needs_reply = case when new.direction = 'in' then true when new.direction = 'out' then false else needs_reply end,
    is_closed = case when new.direction = 'in' then false else is_closed end
  where id = new.conversation_id;

  if new.direction = 'out' then
    select min(created_at) into v_first from public.messages where conversation_id = new.conversation_id and direction = 'in';
    update public.conversations set first_response_sec = extract(epoch from (new.created_at - v_first))::int
    where id = new.conversation_id and first_response_sec is null and v_first is not null;
  end if;
  return new;
end $$;
create trigger t_messages_ai after insert on public.messages for each row execute function public.messages_after_insert();

-- Автоматтандыру: сделка этапқа кіргенде job жасау
create or replace function public.enqueue_automations() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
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
  return new;
end $$;
create trigger t_leads_autom after insert or update on public.leads for each row execute function public.enqueue_automations();

-- Жаңа auth пайдаланушы → profile
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), new.email,
          case when (select count(*) from public.profiles) = 0 then 'admin'::public.user_role else 'manager'::public.user_role end)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Тапсырма бергенде хабарландыру
create or replace function public.notify_task() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.responsible_id is not null and new.responsible_id is distinct from auth.uid()
     and (tg_op = 'INSERT' or new.responsible_id is distinct from old.responsible_id) then
    insert into public.notifications(user_id, title, body, link)
    values (new.responsible_id, 'Новая задача', new.text,
            case when new.entity = 'lead' then '/leads/' || new.entity_id when new.entity = 'contact' then '/contacts/' || new.entity_id else '/tasks' end);
  end if;
  return new;
end $$;
create trigger t_tasks_notify after insert or update on public.tasks for each row execute function public.notify_task();

-- Канбан статистикасы: этап бойынша саны мен сомасы
create or replace function public.stage_stats(p_pipeline bigint)
returns table(stage_id bigint, cnt bigint, total numeric)
language sql stable security invoker set search_path = public as $$
  select s.id, count(l.id), coalesce(sum(l.price), 0)
  from public.stages s
  left join public.leads l on l.stage_id = s.id and l.deleted_at is null
  where s.pipeline_id = p_pipeline
  group by s.id
$$;

-- Дашборд көрсеткіштері
create or replace function public.dashboard_stats(p_from timestamptz, p_to timestamptz, p_users uuid[] default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'overdue_tasks', (select count(*) from tasks where deleted_at is null and not is_completed and due_at < now()
                        and (p_users is null or responsible_id = any(p_users))),
    'done_tasks', (select count(*) from tasks where deleted_at is null and is_completed and completed_at between p_from and p_to
                        and (p_users is null or responsible_id = any(p_users))),
    'todo_tasks', (select count(*) from tasks where deleted_at is null and not is_completed
                        and (p_users is null or responsible_id = any(p_users))),
    'leads_without_tasks', (select count(*) from leads l join stages s on s.id = l.stage_id
                        where l.deleted_at is null and s.kind = 'open'
                          and (p_users is null or l.responsible_id = any(p_users))
                          and not exists (select 1 from tasks t where t.entity = 'lead' and t.entity_id = l.id and not t.is_completed and t.deleted_at is null)),
    'leads_without_tasks_sum', (select coalesce(sum(l.price),0) from leads l join stages s on s.id = l.stage_id
                        where l.deleted_at is null and s.kind = 'open'
                          and (p_users is null or l.responsible_id = any(p_users))
                          and not exists (select 1 from tasks t where t.entity = 'lead' and t.entity_id = l.id and not t.is_completed and t.deleted_at is null)),
    'won_leads', (select count(*) from leads l join stages s on s.id = l.stage_id where s.kind = 'won' and l.closed_at between p_from and p_to
                        and (p_users is null or l.responsible_id = any(p_users))),
    'won_sum', (select coalesce(sum(l.price),0) from leads l join stages s on s.id = l.stage_id where s.kind = 'won' and l.closed_at between p_from and p_to
                        and (p_users is null or l.responsible_id = any(p_users))),
    'new_leads', (select count(*) from leads where created_at between p_from and p_to and deleted_at is null),
    'incoming_calls', (select count(*) from calls where direction = 'in' and created_at between p_from and p_to),
    'outgoing_calls', (select count(*) from calls where direction = 'out' and created_at between p_from and p_to),
    'notes', (select count(*) from notes where created_at between p_from and p_to),
    'incoming_messages', (select count(*) from messages where direction = 'in' and created_at between p_from and p_to),
    'outgoing_messages', (select count(*) from messages where direction = 'out' and created_at between p_from and p_to),
    'closed_conversations', (select count(*) from conversations where closed_at between p_from and p_to),
    'avg_response_sec', (select coalesce(avg(first_response_sec),0)::int from conversations where created_at between p_from and p_to),
    'sources', (select coalesce(jsonb_agg(x), '[]') from (select coalesce(ls.name, 'Без источника') name, count(*) cnt
                  from leads l left join lead_sources ls on ls.id = l.source_id
                  where l.created_at between p_from and p_to group by 1 order by 2 desc limit 10) x),
    'by_managers', (select coalesce(jsonb_agg(x), '[]') from (select p.full_name name, count(l.id) cnt, coalesce(sum(l.price),0) total
                  from profiles p left join leads l on l.responsible_id = p.id and l.deleted_at is null
                  join stages s on s.id = l.stage_id and s.kind = 'open'
                  where p.is_active group by p.id order by 2 desc limit 15) x),
    'out_messages_by_manager', (select coalesce(jsonb_agg(x), '[]') from (select p.full_name name, count(m.id) cnt
                  from profiles p left join messages m on m.author_id = p.id and m.direction = 'out' and m.created_at between p_from and p_to
                  where p.is_active group by p.id order by 2 desc limit 15) x)
  )
$$;

-- =====================================================================
-- RLS
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'account_settings','user_groups','profiles','role_permissions','left_menu_settings','pipelines','stages',
    'loss_reasons','lead_sources','field_groups','custom_fields','tags','entity_tags','companies','contacts','leads',
    'lead_contacts','products','lead_products','task_types','tasks','notes','files','file_delete_rules','channels',
    'conversations','conversation_participants','conversation_favorites','messages','reply_templates','calls','salesbots',
    'automations','automation_jobs','duplicate_settings','webhooks','api_keys','goals','dashboard_settings',
    'saved_filters','table_settings','notifications','events','system_state']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Анықтамалықтар: бәрі оқиды, тек админ жазады
do $$
declare t text;
begin
  foreach t in array array['account_settings','user_groups','role_permissions','left_menu_settings','pipelines','stages',
    'loss_reasons','lead_sources','field_groups','custom_fields','task_types','products','channels','reply_templates',
    'salesbots','automations','duplicate_settings','webhooks','file_delete_rules','goals']
  loop
    execute format('create policy "%1$s_read" on public.%1$I for select to authenticated using (true)', t);
    execute format('create policy "%1$s_admin" on public.%1$I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- API кілттері, job кезегі — тек админ (сервер service_role арқылы)
create policy api_keys_admin on public.api_keys for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy jobs_admin on public.automation_jobs for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Профильдер
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_self on public.profiles for update to authenticated using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
create policy profiles_admin_ins on public.profiles for insert to authenticated with check (public.is_admin());
create policy profiles_admin_del on public.profiles for delete to authenticated using (public.is_admin());

-- Сделка/контакт/компания/тапсырма — құқық матрицасы бойынша
create policy leads_sel on public.leads for select to authenticated using (public.can_access('lead','view',responsible_id));
create policy leads_ins on public.leads for insert to authenticated with check (public.can_access('lead','add',responsible_id));
create policy leads_upd on public.leads for update to authenticated using (public.can_access('lead','edit',responsible_id));
create policy leads_del on public.leads for delete to authenticated using (public.can_access('lead','delete',responsible_id));

create policy contacts_sel on public.contacts for select to authenticated using (public.can_access('contact','view',responsible_id));
create policy contacts_ins on public.contacts for insert to authenticated with check (public.can_access('contact','add',responsible_id));
create policy contacts_upd on public.contacts for update to authenticated using (public.can_access('contact','edit',responsible_id));
create policy contacts_del on public.contacts for delete to authenticated using (public.can_access('contact','delete',responsible_id));

create policy companies_sel on public.companies for select to authenticated using (public.can_access('company','view',responsible_id));
create policy companies_ins on public.companies for insert to authenticated with check (public.can_access('company','add',responsible_id));
create policy companies_upd on public.companies for update to authenticated using (public.can_access('company','edit',responsible_id));
create policy companies_del on public.companies for delete to authenticated using (public.can_access('company','delete',responsible_id));

create policy tasks_sel on public.tasks for select to authenticated using (public.can_access('task','view',responsible_id));
create policy tasks_ins on public.tasks for insert to authenticated with check (public.can_access('task','add',responsible_id));
create policy tasks_upd on public.tasks for update to authenticated using (public.can_access('task','edit',responsible_id) or created_by = auth.uid());
create policy tasks_del on public.tasks for delete to authenticated using (public.can_access('task','delete',responsible_id));

-- Қалғандары: жүйеге кірген қызметкерлер
do $$
declare t text;
begin
  foreach t in array array['tags','entity_tags','lead_contacts','lead_products','notes','files','conversations',
    'conversation_participants','messages','calls','events']
  loop
    execute format('create policy "%1$s_all" on public.%1$I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;
-- Оқиғаларды тек оқуға болады (жазу тек триггер арқылы)
drop policy "events_all" on public.events;
create policy events_read on public.events for select to authenticated using (true);

create policy fav_own on public.conversation_favorites for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy filters_own on public.saved_filters for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy table_read on public.table_settings for select to authenticated using (user_id is null or user_id = auth.uid());
create policy table_own on public.table_settings for all to authenticated using (user_id = auth.uid() or (user_id is null and public.is_admin())) with check (user_id = auth.uid() or (user_id is null and public.is_admin()));
create policy dash_read on public.dashboard_settings for select to authenticated using (user_id is null or user_id = auth.uid());
create policy dash_own on public.dashboard_settings for all to authenticated using (user_id = auth.uid() or (user_id is null and public.is_admin())) with check (user_id = auth.uid() or (user_id is null and public.is_admin()));
create policy notif_own on public.notifications for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- =====================================================================
-- STORAGE: файлдар bucket
-- =====================================================================
insert into storage.buckets (id, name, public) values ('crm-files', 'crm-files', false)
on conflict (id) do nothing;

create policy "crm files read"   on storage.objects for select to authenticated using (bucket_id = 'crm-files');
create policy "crm files insert" on storage.objects for insert to authenticated with check (bucket_id = 'crm-files');
create policy "crm files update" on storage.objects for update to authenticated using (bucket_id = 'crm-files');
create policy "crm files delete" on storage.objects for delete to authenticated using (bucket_id = 'crm-files');

-- =====================================================================
-- REALTIME
-- =====================================================================
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.conversations;
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.leads;
alter publication supabase_realtime add table public.tasks;
