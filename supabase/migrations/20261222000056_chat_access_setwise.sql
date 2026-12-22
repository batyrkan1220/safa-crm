-- ЖЫЛДАМДЫҚ: чат көрінуін әр жолға функция шақырмай, жиынмен (hash) тексеру.
-- Логика conv_visible()-пен бірдей: сделкасыз чат, жауаптысы жоқ/менікі/менің тобымдікі, немесе мен қатысушымын.
-- private схемасы API-ға ашық емес; көріністер иесінің атынан оқиды (leads RLS-іне тәуелсіз, бұрынғыдай).
set lock_timeout = '15s';
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace view private.lead_owner as
  select id, responsible_id from public.leads where tenant_id = (select public.current_tenant());
create or replace view private.my_participation as
  select conversation_id from public.conversation_participants where user_id = (select auth.uid());
revoke all on private.lead_owner, private.my_participation from public, anon, authenticated;
grant select on private.lead_owner, private.my_participation to authenticated;
create index if not exists conv_participants_user_idx on public.conversation_participants (user_id, conversation_id);

do $$
declare
  v text := $q$ (select public.chat_scope()) = 'all'
    or ((select public.chat_scope()) in ('own', 'group') and (
      lead_id is null
      or exists (select 1 from private.lead_owner lo where lo.id = conversations.lead_id
                 and (lo.responsible_id is null or lo.responsible_id = (select auth.uid())
                      or ((select public.chat_scope()) = 'group' and lo.responsible_id in (select unnest(public.my_group_users())))))
      or exists (select 1 from private.my_participation mp where mp.conversation_id = conversations.id))) $q$;
  -- conversations-тың өз RLS-і (conv_sel) дәл осы шартты қолданады
  m text := $q$ (select public.chat_scope()) = 'all' or exists (select 1 from public.conversations c where c.id = conversation_id) $q$;
begin
  execute 'alter policy conv_sel on public.conversations using (' || v || ')';
  execute 'alter policy conv_upd on public.conversations using (' || v || ')';
  execute 'alter policy msg_sel on public.messages using (' || m || ')';
  execute 'alter policy msg_ins on public.messages with check (' || m || ')';
  execute 'alter policy msg_upd on public.messages using (' || m || ')';
end $$;
drop function if exists public.conv_visible_as(text, bigint, bigint);
reset lock_timeout;
