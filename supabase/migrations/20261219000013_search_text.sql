-- Жылдам іздеу: атау + барлық қосымша өріс мәндері (+ телефон/email) бір бағанда.
-- «Поиск и фильтр» жолы осы баған бойынша іздейді.
create extension if not exists pg_trgm;

-- Журнал search_text өзгерісін жазбауы үшін
create or replace function public.log_entity_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_entity text := tg_argv[0];
  v_old jsonb;
  v_new jsonb;
  k text;
  v_author uuid := auth.uid();
  v_name text;
  v_ignore text[] := array['updated_at','updated_by','stage_changed_at','closed_at','created_at','created_by','pipeline_id','search_text'];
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


alter table public.leads     add column if not exists search_text text;
alter table public.contacts  add column if not exists search_text text;
alter table public.companies add column if not exists search_text text;

create or replace function public.build_search_text() returns trigger language plpgsql as $$
declare v text; j jsonb := to_jsonb(new);
begin
  select string_agg(value, ' ') into v
    from jsonb_each_text(coalesce(j->'custom', '{}'::jsonb)) where key <> '_test';
  new.search_text := lower(concat_ws(' ', j->>'name', v,
    (select string_agg(x, ' ') from jsonb_array_elements_text(coalesce(j->'phones', '[]')) x),
    (select string_agg(x, ' ') from jsonb_array_elements_text(coalesce(j->'emails', '[]')) x),
    j->>'web', j->>'address', j->>'position'));
  return new;
end $$;

drop trigger if exists t_leads_search on public.leads;
create trigger t_leads_search before insert or update of name, custom on public.leads for each row execute function public.build_search_text();
drop trigger if exists t_contacts_search on public.contacts;
create trigger t_contacts_search before insert or update of name, custom, phones, emails, position on public.contacts for each row execute function public.build_search_text();
drop trigger if exists t_companies_search on public.companies;
create trigger t_companies_search before insert or update of name, custom, phones, emails, web, address on public.companies for each row execute function public.build_search_text();

-- Бар жазбаларды толтыру (журналға «өзгеріс» жазылмауы үшін тек осы бағанды жаңартамыз — log триггері search_text-ті елемейді)
alter table public.leads disable trigger t_leads_log;
alter table public.contacts disable trigger t_contacts_log;
alter table public.companies disable trigger t_companies_log;
alter table public.leads disable trigger t_leads_autom;
update public.leads set name = name;
update public.contacts set name = name;
update public.companies set name = name;
alter table public.leads enable trigger t_leads_log;
alter table public.contacts enable trigger t_contacts_log;
alter table public.companies enable trigger t_companies_log;
alter table public.leads enable trigger t_leads_autom;

create index if not exists leads_search_trgm on public.leads using gin (search_text gin_trgm_ops);
create index if not exists contacts_search_trgm on public.contacts using gin (search_text gin_trgm_ops);
create index if not exists companies_search_trgm on public.companies using gin (search_text gin_trgm_ops);
