-- =====================================================================
-- ҚҰҚЫҚТАРДЫ ТҮЗЕТУ
-- 1) Құқық қойылмаса — бұрын «Разрешено» болатын. Енді рөл бойынша әдепкі:
--      менеджер: көру/өзгерту/өшіру — тек өзінікі, қосу — бар, экспорт — жоқ
--      РОП: өз тобы (тобы жоқ болса — барлығы)
--      әкімші: барлығы
--    Әкімші баптауда нақты қойған құқықтар бұрынғыдай жұмыс істейді.
-- 2) Чаттар мен хабарлар: бұрын бәріне ашық еді. Енді: «Доступ ко всем чатам»
--    (imbox_all) қосулы болса — барлығы, әйтпесе сделкаларды көру құқығымен бірдей.
-- 3) Примечания, файлдар, қоңыраулар, оқиғалар (тарих) — тек көрінетін
--    сделка/контакт/чатқа қатыстылары көрінеді.
-- =====================================================================

create or replace function public.right_default(p_role text, p_group bigint, p_entity text, p_action text)
returns text language sql immutable as $$
  select case
    when p_role = 'manager' then
      case when p_action = 'add' then 'all' when p_action = 'export' then 'none' else 'own' end
    when p_role = 'rop' then
      case when p_action = 'add' then 'all' when p_group is null then 'all' else 'group' end
    else 'all'
  end
$$;

create or replace function public.acc_scope(p_entity text, p_action text)
returns text language plpgsql stable security definer set search_path = public as $$
declare e record; v text; r text;
begin
  if auth.uid() is null then return 'none'; end if;
  select * into e from public.effective_rights(auth.uid());
  if e is null then return 'none'; end if;
  if e.is_admin then return 'all'; end if;
  v := e.rights -> p_entity ->> p_action;
  if v in ('all','own','group','none') then return v; end if;
  select role::text into r from public.profiles where id = auth.uid();
  return public.right_default(r, e.group_id, p_entity, p_action);
end $$;

-- Ескі can_access (insert саясаттарында) — acc_scope-пен бірдей логика
create or replace function public.can_access(p_entity text, p_action text, p_owner uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare s text;
begin
  s := public.acc_scope(p_entity, p_action);
  return case s
    when 'all' then true
    when 'none' then false
    when 'own' then p_owner is null or p_owner = auth.uid()
    when 'group' then p_owner is null or p_owner = any(public.my_group_users())
    else false end;
end $$;

-- Чаттар: «Чаты → Просмотр», қойылмаса — сделкаларды көру құқығы
create or replace function public.chat_scope()
returns text language plpgsql stable security definer set search_path = public as $$
declare e record; v text;
begin
  if auth.uid() is null then return 'none'; end if;
  select * into e from public.effective_rights(auth.uid());
  if e is null then return 'none'; end if;
  if e.is_admin then return 'all'; end if;
  v := e.rights -> 'chat' ->> 'view';
  if v in ('all','own','group','none') then return v; end if;
  -- «Доступ ко всем чатам» (рөл баптауындағы imbox_all)
  if coalesce((e.rights -> 'extra' ->> 'imbox_all')::boolean, false) then return 'all'; end if;
  return public.acc_scope('lead', 'view');
end $$;

create or replace function public.conv_visible(p_lead bigint, p_conv bigint)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare s text; r uuid;
begin
  s := public.chat_scope();
  if s = 'all' then return true; end if;
  if s = 'none' then return false; end if;
  if p_lead is null then return true; end if;
  select responsible_id into r from public.leads where id = p_lead;
  if r is null or r = auth.uid() then return true; end if;
  if s = 'group' and r = any(public.my_group_users()) then return true; end if;
  return exists (select 1 from public.conversation_participants cp where cp.conversation_id = p_conv and cp.user_id = auth.uid());
end $$;

-- Клиент үшін: менің нақты құқықтарым (интерфейсте батырмаларды жасыру үшін)
create or replace function public.my_rights()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e record; r text; out jsonb := '{}'; ent text; act text; obj jsonb;
begin
  if auth.uid() is null then return null; end if;
  select * into e from public.effective_rights(auth.uid());
  select role::text into r from public.profiles where id = auth.uid();
  foreach ent in array array['lead','contact'] loop
    obj := '{}';
    foreach act in array array['add','view','edit','delete','export'] loop
      obj := obj || jsonb_build_object(act, public.acc_scope(ent, act));
    end loop;
    out := out || jsonb_build_object(ent, obj);
  end loop;
  return jsonb_build_object(
    'is_admin', coalesce(e.is_admin, false),
    'role', r,
    'scopes', out || jsonb_build_object('chat', jsonb_build_object('view', public.chat_scope())),
    'extra', coalesce(e.rights -> 'extra', '{}'::jsonb)
  );
end $$;

grant execute on function public.right_default(text, bigint, text, text) to authenticated;
grant execute on function public.chat_scope() to authenticated;
grant execute on function public.conv_visible(bigint, bigint) to authenticated;
grant execute on function public.my_rights() to authenticated;

-- ---------- conversations ----------
drop policy if exists "conversations_all" on public.conversations;
drop policy if exists conv_sel on public.conversations;
drop policy if exists conv_ins on public.conversations;
drop policy if exists conv_upd on public.conversations;
drop policy if exists conv_del on public.conversations;
create policy conv_sel on public.conversations for select to authenticated
  using ((select public.chat_scope()) = 'all' or public.conv_visible(lead_id, id));
create policy conv_ins on public.conversations for insert to authenticated with check (true);
create policy conv_upd on public.conversations for update to authenticated
  using ((select public.chat_scope()) = 'all' or public.conv_visible(lead_id, id)) with check (true);
create policy conv_del on public.conversations for delete to authenticated using (public.is_admin());

-- ---------- messages ----------
drop policy if exists "messages_all" on public.messages;
drop policy if exists msg_sel on public.messages;
drop policy if exists msg_ins on public.messages;
drop policy if exists msg_upd on public.messages;
drop policy if exists msg_del on public.messages;
create policy msg_sel on public.messages for select to authenticated
  using ((select public.chat_scope()) = 'all'
         or exists (select 1 from public.conversations c where c.id = conversation_id and public.conv_visible(c.lead_id, c.id)));
create policy msg_ins on public.messages for insert to authenticated
  with check ((select public.chat_scope()) = 'all'
         or exists (select 1 from public.conversations c where c.id = conversation_id and public.conv_visible(c.lead_id, c.id)));
create policy msg_upd on public.messages for update to authenticated
  using ((select public.chat_scope()) = 'all'
         or exists (select 1 from public.conversations c where c.id = conversation_id and public.conv_visible(c.lead_id, c.id))) with check (true);
create policy msg_del on public.messages for delete to authenticated using (public.is_admin());

-- ---------- notes: көрінетін сделка/контакттікі ғана ----------
drop policy if exists "notes_all" on public.notes;
drop policy if exists notes_vis on public.notes;
drop policy if exists notes_ins on public.notes;
create policy notes_vis on public.notes for all to authenticated
  using (
    (entity = 'lead' and exists (select 1 from public.leads l where l.id = entity_id))
    or (entity = 'contact' and exists (select 1 from public.contacts c where c.id = entity_id))
    or entity not in ('lead','contact'))
  with check (true);

-- ---------- files ----------
drop policy if exists "files_all" on public.files;
drop policy if exists files_vis on public.files;
create policy files_vis on public.files for all to authenticated
  using (
    entity is null
    or (entity = 'lead' and exists (select 1 from public.leads l where l.id = entity_id))
    or (entity = 'contact' and exists (select 1 from public.contacts c where c.id = entity_id))
    or (entity = 'conversation' and exists (select 1 from public.conversations v where v.id = entity_id))
    or entity not in ('lead','contact','conversation'))
  with check (true);

-- ---------- calls ----------
drop policy if exists "calls_all" on public.calls;
drop policy if exists calls_vis on public.calls;
create policy calls_vis on public.calls for all to authenticated
  using (
    user_id = (select auth.uid())
    or (lead_id is not null and exists (select 1 from public.leads l where l.id = lead_id))
    or (lead_id is null and contact_id is not null and exists (select 1 from public.contacts c where c.id = contact_id))
    or (lead_id is null and contact_id is null))
  with check (true);

-- ---------- events (тарих, «Список событий») ----------
drop policy if exists events_read on public.events;
create policy events_read on public.events for select to authenticated
  using (
    (entity = 'lead' and exists (select 1 from public.leads l where l.id = entity_id))
    or (entity = 'contact' and exists (select 1 from public.contacts c where c.id = entity_id))
    or entity not in ('lead','contact'));

-- ---------- «Удаление» құқығы жұмсақ өшіруге де (deleted_at) қолданылады ----------
-- Бұрын өшіру = deleted_at қою (UPDATE) болғандықтан «Правка» құқығымен өтіп кететін.
create or replace function public.guard_soft_delete() returns trigger
language plpgsql security definer set search_path = public as $$
declare s text; ent text := case tg_table_name when 'leads' then 'lead' else 'contact' end;
begin
  -- Сервис (Wazzup, бот, крон) — тексерілмейді
  if auth.uid() is null then return new; end if;
  if (old.deleted_at is null) = (new.deleted_at is null) then return new; end if;
  s := public.acc_scope(ent, 'delete');
  if s = 'all'
     or (s = 'own' and (old.responsible_id is null or old.responsible_id = auth.uid()))
     or (s = 'group' and (old.responsible_id is null or old.responsible_id = any(public.my_group_users()))) then
    return new;
  end if;
  raise exception 'Нет прав на удаление' using errcode = '42501';
end $$;

drop trigger if exists t_leads_guard_delete on public.leads;
create trigger t_leads_guard_delete before update of deleted_at on public.leads
  for each row execute function public.guard_soft_delete();
drop trigger if exists t_contacts_guard_delete on public.contacts;
create trigger t_contacts_guard_delete before update of deleted_at on public.contacts
  for each row execute function public.guard_soft_delete();
