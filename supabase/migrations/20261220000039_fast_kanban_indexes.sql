-- Үлкен компанияда (30 000+ сделка) воронка баяу ашылатын: RLS-тің tenant_id шарты кесірінен
-- Postgres реттелген индексті қолданбай, мыңдаған жолды сұрыптайтын.
-- Шешім: tenant_id-дан басталатын құрама индекстер + этап санауышын топтап санау.
-- Нақты базада: канбан 1,7 с → ~0,06 с, этап санауышы 6,2 с → ~0,09 с.
create index if not exists leads_kanban_t_idx on public.leads (tenant_id, stage_id, stage_changed_at desc nulls last, created_at desc) where deleted_at is null;
create index if not exists conv_t_lead_last_idx on public.conversations (tenant_id, lead_id, last_message_at desc nulls last);
create index if not exists lead_contacts_t_lead_idx on public.lead_contacts (tenant_id, lead_id, is_main desc);
create index if not exists entity_tags_t_idx on public.entity_tags (tenant_id, entity, entity_id);
create index if not exists leads_t_pipe_stage_idx on public.leads (tenant_id, pipeline_id, stage_id) include (price) where deleted_at is null;

create or replace function public.stage_stats(p_pipeline bigint)
returns table(stage_id bigint, cnt bigint, total numeric)
language sql stable security invoker set search_path = public as $$
  select s.id, coalesce(x.c, 0)::bigint, coalesce(x.t, 0)
  from public.stages s
  left join (select l.stage_id, count(*) c, sum(l.price) t from public.leads l
             where l.deleted_at is null and l.pipeline_id = p_pipeline group by l.stage_id) x on x.stage_id = s.id
  where s.pipeline_id = p_pipeline
$$;

analyze public.leads;
analyze public.conversations;
analyze public.lead_contacts;
