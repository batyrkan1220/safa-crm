-- Сделка этап/жауапты ауысқанда «жоғалып кетпеуі» үшін:
-- 1) Менеджер өз сделкасын басқа менеджерге бере алады (бұрын RLS қатемен тоқтатып, өзгеріс сақталмайтын).
--    Тек тыйым салынған этапқа жылжытуға болмайды.
drop policy if exists leads_upd on public.leads;
create policy leads_upd on public.leads for update to authenticated using (
  ( (select public.acc_scope('lead','edit')) = 'all'
    or ((select public.acc_scope('lead','edit')) = 'own' and (responsible_id is null or responsible_id = (select auth.uid())))
    or ((select public.acc_scope('lead','edit')) = 'group' and (responsible_id is null or responsible_id in (select unnest(public.my_group_users())))) )
  and stage_id not in (select unnest(public.denied_stages('edit'))))
with check (stage_id not in (select unnest(public.denied_stages('edit'))));

-- 2) Канбан: бағандағы рет — соңғы жылжытылған жоғарыда (бұрын ескі сделка басқа этапқа ауысса,
--    алғашқы 50-ге кірмей, көрінбей қалатын). Воронка тек этап бойынша сүзіледі.
create index if not exists leads_stage_changed on public.leads (stage_id, stage_changed_at desc) where deleted_at is null;

create or replace function public.kanban_board(p_pipeline bigint, p_limit int default 50)
returns jsonb language sql stable security invoker set search_path = public as $$
  with st as (
    select id from stages where pipeline_id = p_pipeline and kind in ('open','unsorted')
  ), l as (
    select * from (
      select le.*, row_number() over (partition by le.stage_id order by le.stage_changed_at desc nulls last, le.created_at desc) rn
      from leads le where le.deleted_at is null and le.stage_id in (select id from st)
    ) z where rn <= p_limit
  )
  select coalesce(jsonb_agg(to_jsonb(l) - 'rn' - 'search_text' || jsonb_build_object('x', jsonb_build_object(
      'contactName', c.name, 'contactPhone', c.phones[1],
      'tags', coalesce((select jsonb_agg(t.name) from entity_tags et join tags t on t.id = et.tag_id where et.entity = 'lead' and et.entity_id = l.id), '[]'),
      'overdue', false,
      'avatar', cv.avatar_url, 'messenger', cv.messenger, 'lastText', cv.last_message_text,
      'lastAuthor', cv.last_message_author, 'lastAt', cv.last_message_at, 'needsReply', coalesce(cv.needs_reply, false), 'channel', cv.channel_label))
    order by l.stage_changed_at desc nulls last, l.created_at desc), '[]')
  from l
  left join lateral (select co.name, co.phones from lead_contacts lc join contacts co on co.id = lc.contact_id
                     where lc.lead_id = l.id order by lc.is_main desc limit 1) c on true
  left join lateral (select avatar_url, messenger, last_message_text, last_message_author, last_message_at, needs_reply, channel_label
                     from conversations where lead_id = l.id order by last_message_at desc nulls last limit 1) cv on true
$$;
grant execute on function public.kanban_board(bigint, int) to authenticated;

-- 3) Сделканың воронкасы әрқашан этапының воронкасымен бірдей (ескі сәйкессіздіктерді түзету)
alter table public.leads disable trigger t_leads_log;
alter table public.leads disable trigger t_leads_autom;
alter table public.leads disable trigger t_leads_touch;
update public.leads l set pipeline_id = s.pipeline_id from public.stages s where s.id = l.stage_id and l.pipeline_id is distinct from s.pipeline_id;
alter table public.leads enable trigger t_leads_touch;
alter table public.leads enable trigger t_leads_autom;
alter table public.leads enable trigger t_leads_log;

-- 4) Postgres жаңа жолды көру ережесімен де тексереді: «тек өз сделкасын көретін» менеджер сделканы басқаға
--    бере алмай, қате алатын. Беру — бөлек функция арқылы: сделканы өңдеуге құқығы бар болса ғана ауысады.
create or replace function public.reassign_leads(p_ids bigint[], p_user uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_scope text := public.acc_scope('lead','edit'); v_n int;
begin
  if auth.uid() is null or v_scope = 'none' then return 0; end if;
  update public.leads l set responsible_id = p_user
   where l.id = any(p_ids) and l.deleted_at is null
     and l.stage_id <> all(coalesce(public.denied_stages('edit'), '{}'))
     and ( v_scope = 'all'
        or (v_scope = 'own' and (l.responsible_id is null or l.responsible_id = auth.uid()))
        or (v_scope = 'group' and (l.responsible_id is null or l.responsible_id = any(public.my_group_users()))) );
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.reassign_leads(bigint[], uuid) from public;
grant execute on function public.reassign_leads(bigint[], uuid) to authenticated;
