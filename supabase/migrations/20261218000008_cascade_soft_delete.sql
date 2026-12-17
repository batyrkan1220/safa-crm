-- amoCRM-дегідей: сделка/контакт/компания «Удаленные»-ге түссе, оның ашық задачалары да жасырылады,
-- қалпына келтірілсе — бірге қайтады.
create or replace function public.cascade_soft_delete_tasks()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_entity text := case tg_table_name when 'leads' then 'lead' when 'contacts' then 'contact' else 'company' end;
begin
  if new.deleted_at is not null and old.deleted_at is null then
    update public.tasks set deleted_at = new.deleted_at
     where entity = v_entity and entity_id = new.id and deleted_at is null and not is_completed;
  elsif new.deleted_at is null and old.deleted_at is not null then
    update public.tasks set deleted_at = null
     where entity = v_entity and entity_id = new.id and deleted_at = old.deleted_at;
  end if;
  return new;
end $$;

drop trigger if exists trg_cascade_tasks on public.leads;
create trigger trg_cascade_tasks after update of deleted_at on public.leads for each row execute function public.cascade_soft_delete_tasks();
drop trigger if exists trg_cascade_tasks on public.contacts;
create trigger trg_cascade_tasks after update of deleted_at on public.contacts for each row execute function public.cascade_soft_delete_tasks();
drop trigger if exists trg_cascade_tasks on public.companies;
create trigger trg_cascade_tasks after update of deleted_at on public.companies for each row execute function public.cascade_soft_delete_tasks();

-- Бұрын өшірілген сделкалардың ашық задачаларын да жасыру
update public.tasks t set deleted_at = l.deleted_at
  from public.leads l
 where t.entity = 'lead' and t.entity_id = l.id and l.deleted_at is not null and t.deleted_at is null and not t.is_completed;
