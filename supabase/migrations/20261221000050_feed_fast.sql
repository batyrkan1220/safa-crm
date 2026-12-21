-- Сделка/контакт тарихы (Feed) жылдам ашылуы үшін: tenant-тен басталатын индекстер
-- (RLS tenant_isolation предикаты BitmapAnd жоспарына итермелемейді) + хабарламаларды беседа бойынша LATERAL алу.
set statement_timeout = 0;

create index if not exists messages_t_conv_at_idx on public.messages (tenant_id, conversation_id, created_at desc);
create index if not exists notes_t_entity_at_idx on public.notes (tenant_id, entity, entity_id, created_at desc);
create index if not exists events_t_entity_at_idx on public.events (tenant_id, entity, entity_id, created_at desc);
create index if not exists calls_t_lead_at_idx on public.calls (tenant_id, lead_id, created_at desc);
create index if not exists calls_t_contact_at_idx on public.calls (tenant_id, contact_id, created_at desc);
create index if not exists conv_t_contact_idx on public.conversations (tenant_id, contact_id);

-- Соңғы p_limit хабарлама (сделка немесе контакт бойынша), әр беседадан индекспен
create or replace function public.feed_messages(p_entity text, p_id bigint, p_limit int default 400)
returns setof public.messages
language sql stable security invoker set search_path = public as $$
  with cv as (
    select id, tenant_id from public.conversations
    where p_entity = 'lead' and tenant_id = public.current_tenant() and lead_id = p_id
    union all
    select id, tenant_id from public.conversations
    where p_entity = 'contact' and tenant_id = public.current_tenant() and contact_id = p_id
  )
  select m.*
  from cv
  cross join lateral (
    select * from public.messages mm
    where mm.tenant_id = cv.tenant_id and mm.conversation_id = cv.id
    order by mm.created_at desc
    limit p_limit
  ) m
  order by m.created_at desc
  limit p_limit;
$$;
grant execute on function public.feed_messages(text, bigint, int) to authenticated;
