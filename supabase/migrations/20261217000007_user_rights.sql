-- =====================================================================
-- amoCRM-дегідей: пайдаланушының «Свои права» (рөлсіз жеке құқық),
-- этапқа «особые права»: {"<stage_id>": {"view":true,"edit":true,"delete":false}}
-- Қосымша: почта/файл/импорт/массалық әрекеттер құқықтары rights.extra ішінде.
-- =====================================================================
alter table public.profiles add column if not exists rights jsonb;
alter table public.profiles add column if not exists stage_rights jsonb;

create or replace function public.effective_rights(p_user uuid)
returns table(is_admin boolean, rights jsonb, stage_rights jsonb, group_id bigint)
language sql stable security definer set search_path = public as $$
  select (p.role = 'admin' or coalesce(r.is_admin, false)),
         coalesce(case when p.role_id is null then p.rights end, r.rights, p.rights, '{}'::jsonb),
         coalesce(case when p.role_id is null then p.stage_rights end, r.stage_rights, '{}'::jsonb),
         p.group_id
  from public.profiles p left join public.roles r on r.id = p.role_id
  where p.id = p_user and p.is_active
$$;

create or replace function public.can_access(p_entity text, p_action text, p_owner uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare e record; v_scope text;
begin
  if auth.uid() is null then return false; end if;
  select * into e from public.effective_rights(auth.uid());
  if e is null then return false; end if;
  if e.is_admin then return true; end if;
  v_scope := coalesce(e.rights -> p_entity ->> p_action, 'all');
  return case v_scope
    when 'all' then true
    when 'none' then false
    when 'own' then p_owner is null or p_owner = auth.uid()
    when 'group' then p_owner is null or p_owner = auth.uid()
                     or exists (select 1 from public.profiles where id = p_owner and group_id = e.group_id)
    else true
  end;
end $$;

-- Этаптың особые права (жазылмаса — жалпы сделка құқығы қолданылады)
create or replace function public.stage_access(p_stage bigint, p_action text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare e record; v jsonb;
begin
  select * into e from public.effective_rights(auth.uid());
  if e is null or e.is_admin then return true; end if;
  v := e.stage_rights -> p_stage::text;
  if v is null then return true; end if;
  if jsonb_typeof(v) = 'string' then   -- ескі формат: all/view/none
    return case v #>> '{}' when 'none' then false when 'view' then p_action = 'view' else true end;
  end if;
  return coalesce((v ->> p_action)::boolean, true);
end $$;

drop policy if exists leads_del on public.leads;
create policy leads_del on public.leads for delete to authenticated using (public.can_access('lead','delete',responsible_id) and public.stage_access(stage_id,'delete'));

grant execute on function public.effective_rights(uuid) to authenticated, service_role;

-- Қатаң: рөлдің құқық деңгейлері amo-дағыдай атаулар: none=Запрещено, own=Если ответственный, group=Для группы, all=Разрешено
