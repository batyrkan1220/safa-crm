-- Деректер жоғалмауы үшін (amo-дағыдай):
--  • менеджерді өшіру/деактивациялау — алдымен сделкаларын, контактілерін, компанияларын, тапсырмаларын басқаға беру;
--  • топты өшіру — алдымен ондағы пайдаланушыларды басқа топқа ауыстыру;
--  • этапты/воронканы өшіру — алдымен ондағы сделкаларды басқа этапқа ауыстыру.
-- Тексеру базаның өзінде: интерфейс айналып өтілсе де ережені бұзу мүмкін емес.

-- Пайдаланушының жауапты деректері (сделка/контакт/компания/ашық тапсырма)
create or replace function public.user_owned_counts(p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'leads',     (select count(*) from leads     where responsible_id = p_user and deleted_at is null and tenant_id = (select current_tenant())),
    'contacts',  (select count(*) from contacts  where responsible_id = p_user and deleted_at is null and tenant_id = (select current_tenant())),
    'companies', (select count(*) from companies where responsible_id = p_user and deleted_at is null and tenant_id = (select current_tenant())),
    'tasks',     (select count(*) from tasks     where responsible_id = p_user and not is_completed and tenant_id = (select current_tenant()))
  )
$$;
grant execute on function public.user_owned_counts(uuid) to authenticated;

-- Барлығын басқа пайдаланушыға беру (тек әкімші, тек өз компаниясы ішінде)
create or replace function public.transfer_user_data(p_from uuid, p_to uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t bigint := public.current_tenant(); n1 int; n2 int; n3 int; n4 int;
begin
  if not public.is_admin() then raise exception 'Только администратор может передавать данные'; end if;
  if p_from = p_to then raise exception 'Выберите другого пользователя'; end if;
  if not exists (select 1 from profiles where id = p_to and tenant_id = t and is_active) then
    raise exception 'Получатель не найден или неактивен';
  end if;
  if not exists (select 1 from profiles where id = p_from and tenant_id = t) then raise exception 'Пользователь не найден'; end if;
  update leads     set responsible_id = p_to where responsible_id = p_from and tenant_id = t; get diagnostics n1 = row_count;
  update contacts  set responsible_id = p_to where responsible_id = p_from and tenant_id = t; get diagnostics n2 = row_count;
  update companies set responsible_id = p_to where responsible_id = p_from and tenant_id = t; get diagnostics n3 = row_count;
  update tasks     set responsible_id = p_to where responsible_id = p_from and not is_completed and tenant_id = t; get diagnostics n4 = row_count;
  return jsonb_build_object('leads', n1, 'contacts', n2, 'companies', n3, 'tasks', n4);
end $$;
grant execute on function public.transfer_user_data(uuid, uuid) to authenticated;

-- Деактивация / өшіру: жауапты сделкалары бар болса — тыйым
create or replace function public.guard_user_offboard()
returns trigger language plpgsql security definer set search_path = public as $$
declare c jsonb; uid uuid := coalesce(old.id, new.id);
begin
  if coalesce(current_setting('app.importing', true), '') = '1' then return coalesce(new, old); end if;
  -- Сервердің ішкі процестері (импорт т.б.) — тексерілмейді; ереже әкімші интерфейсіне қолданылады
  if auth.uid() is null then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and not (old.is_active and not new.is_active) then return new; end if;
  select jsonb_build_object(
    'l', (select count(*) from leads where responsible_id = uid and deleted_at is null),
    'c', (select count(*) from contacts where responsible_id = uid and deleted_at is null),
    'o', (select count(*) from companies where responsible_id = uid and deleted_at is null),
    't', (select count(*) from tasks where responsible_id = uid and not is_completed)) into c;
  if (c->>'l')::int + (c->>'c')::int + (c->>'o')::int + (c->>'t')::int > 0 then
    raise exception 'У пользователя есть сделки (%), контакты (%), компании (%) и задачи (%). Сначала передайте их другому сотруднику.',
      c->>'l', c->>'c', c->>'o', c->>'t' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists t_profiles_offboard on public.profiles;
create trigger t_profiles_offboard before update of is_active or delete on public.profiles
  for each row execute function public.guard_user_offboard();

-- Топ: ішінде пайдаланушы бар болса — өшірмейді
create or replace function public.guard_group_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from profiles where group_id = old.id;
  if n > 0 then raise exception 'В группе «%» % польз. Сначала переведите их в другую группу.', old.name, n using errcode = 'P0001'; end if;
  return old;
end $$;
drop trigger if exists t_groups_guard_delete on public.user_groups;
create trigger t_groups_guard_delete before delete on public.user_groups
  for each row execute function public.guard_group_delete();

-- Этап: ішінде сделка бар болса (себеттегілерін қоса) — өшірмейді
create or replace function public.guard_stage_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if coalesce(current_setting('app.importing', true), '') = '1' then return old; end if;
  select count(*) into n from leads where stage_id = old.id;
  if n > 0 then raise exception 'В этапе «%» % сделок. Сначала перенесите их в другой этап.', old.name, n using errcode = 'P0001'; end if;
  return old;
end $$;
drop trigger if exists t_stages_guard_delete on public.stages;
create trigger t_stages_guard_delete before delete on public.stages
  for each row execute function public.guard_stage_delete();

-- Воронка: ішінде сделка бар болса — өшірмейді
create or replace function public.guard_pipeline_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if coalesce(current_setting('app.importing', true), '') = '1' then return old; end if;
  select count(*) into n from leads where pipeline_id = old.id;
  if n > 0 then raise exception 'В воронке «%» % сделок. Сначала перенесите их в другую воронку.', old.name, n using errcode = 'P0001'; end if;
  return old;
end $$;
drop trigger if exists t_pipelines_guard_delete on public.pipelines;
create trigger t_pipelines_guard_delete before delete on public.pipelines
  for each row execute function public.guard_pipeline_delete();

-- Воронканың барлық сделкасын басқа воронканың этапына көшіру (тек әкімші)
create or replace function public.move_pipeline_leads(p_from bigint, p_to_stage bigint)
returns int language plpgsql security definer set search_path = public as $$
declare t bigint := public.current_tenant(); v_pipe bigint; n int;
begin
  if not public.is_admin() then raise exception 'Только администратор'; end if;
  select pipeline_id into v_pipe from stages where id = p_to_stage and tenant_id = t;
  if v_pipe is null or v_pipe = p_from then raise exception 'Выберите этап другой воронки'; end if;
  update leads set pipeline_id = v_pipe, stage_id = p_to_stage, stage_changed_at = now()
   where pipeline_id = p_from and tenant_id = t;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.move_pipeline_leads(bigint, bigint) to authenticated;
