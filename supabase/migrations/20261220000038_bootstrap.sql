-- Жылдамдық: CRM ашылғанда керек анықтамалықтардың бәрі БІР сұраныспен (бұрын ~16 бөлек сұраныс).
-- security invoker — RLS (компания мен құқықтар) әдеттегідей қолданылады.
create or replace function public.app_bootstrap() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'profiles',     coalesce((select jsonb_agg(to_jsonb(p) order by p.full_name) from public.profiles p), '[]'),
    'groups',       coalesce((select jsonb_agg(to_jsonb(g) order by g.sort) from public.user_groups g), '[]'),
    'roles',        coalesce((select jsonb_agg(to_jsonb(r) order by r.sort) from public.roles r), '[]'),
    'pipelines',    coalesce((select jsonb_agg(to_jsonb(x) order by x.sort) from public.pipelines x), '[]'),
    'stages',       coalesce((select jsonb_agg(to_jsonb(s) order by s.sort) from public.stages s), '[]'),
    'fields',       coalesce((select jsonb_agg(to_jsonb(f) order by f.sort) from public.custom_fields f), '[]'),
    'field_groups', coalesce((select jsonb_agg(to_jsonb(f) order by f.sort) from public.field_groups f), '[]'),
    'task_types',   coalesce((select jsonb_agg(to_jsonb(t) order by t.sort) from public.task_types t), '[]'),
    'tags',         coalesce((select jsonb_agg(to_jsonb(t) order by t.name) from public.tags t), '[]'),
    'sources',      coalesce((select jsonb_agg(to_jsonb(s) order by s.id) from public.lead_sources s), '[]'),
    'loss_reasons', coalesce((select jsonb_agg(to_jsonb(l) order by l.sort) from public.loss_reasons l), '[]'),
    'account',      (select to_jsonb(a) from public.account_settings a limit 1),
    'rights',       public.my_rights(),
    'tenant',       (select jsonb_build_object('id', id, 'slug', slug, 'name', name, 'plan', plan, 'trial_ends_at', trial_ends_at, 'status', status)
                     from public.tenants where id = public.current_tenant()),
    'menu',         (select m.items from public.left_menu_settings m
                     where m.role = (select role from public.profiles where id = auth.uid()) limit 1),
    'imbox_count',  (select count(*) from public.conversations where needs_reply)
  )
$$;
grant execute on function public.app_bootstrap() to authenticated;

-- ── Жылдам канбан ─────────────────────────────────────────────────────────
-- Ескі нұсқа воронканың БАРЛЫҚ ашық сделкасын сұрыптап (window), сосын 50-ін алатын (мыңдаған сделкада ~150-300 мс).
-- Жаңасы: әр этапқа индекс бойынша тек алғашқы N сделка (LATERAL … LIMIT) — көлемге тәуелсіз, бірнеше мс.
-- Сондай-ақ «Успешно» мен «Закрыто» бағандары да осы бір сұраныста келеді.
create index if not exists leads_kanban_idx on public.leads (stage_id, stage_changed_at desc nulls last, created_at desc) where deleted_at is null;
create index if not exists leads_tenant_created_idx on public.leads (tenant_id, created_at desc) where deleted_at is null;
create index if not exists contacts_tenant_created_idx on public.contacts (tenant_id, created_at desc);
create index if not exists companies_tenant_created_idx on public.companies (tenant_id, created_at desc);
create index if not exists conv_lead_last_idx on public.conversations (lead_id, last_message_at desc nulls last);
create index if not exists conv_tenant_last_idx on public.conversations (tenant_id, last_message_at desc nulls last);
create index if not exists lead_contacts_lead_idx on public.lead_contacts (lead_id, is_main desc);

create or replace function public.kanban_board(p_pipeline bigint, p_limit int default 50)
returns jsonb language sql stable security invoker set search_path = public as $$
  with l as (
    select z.* from public.stages st
    cross join lateral (
      select le.* from public.leads le
      where le.deleted_at is null and le.stage_id = st.id
      order by le.stage_changed_at desc nulls last, le.created_at desc
      limit p_limit
    ) z
    where st.pipeline_id = p_pipeline and st.kind in ('open','unsorted','won','lost')
  )
  select coalesce(jsonb_agg(to_jsonb(l) - 'search_text' || jsonb_build_object('x', jsonb_build_object(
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

analyze public.leads;
analyze public.contacts;
analyze public.conversations;
