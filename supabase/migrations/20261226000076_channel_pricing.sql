-- WhatsApp нөмірі және телефония желісі — айына 5 000 ₸ (lib/pricing.ts). Тарифте арна санын көрсету үшін.
-- Сонымен қатар WhatsApp провайдерінің атауы клиентке көрінбейді: дереккөз «WhatsApp · …» болады.

create or replace function public.chat_source_name(p_kind text, p_messenger text, p_label text)
returns text language sql immutable as $$
  select concat_ws(' · ',
    case when p_kind = 'wazzup' then 'Wazzup' end,
    case lower(coalesce(p_messenger, ''))
      when 'whatsapp' then 'WhatsApp' when 'telegram' then 'Telegram' when 'instagram' then 'Instagram'
      when 'viber' then 'Viber' when 'vk' then 'VK' when 'avito' then 'Avito' when 'facebook' then 'Facebook'
      when '' then null else initcap(p_messenger) end,
    nullif(trim(p_label), ''))
$$;

-- Бар дереккөздер: «Green API · WhatsApp · …» → «WhatsApp · …» (сол атпен бар болса — біріктіреміз)
drop table if exists _ga_src;
create temp table _ga_src as
  select s.id old_id, s.tenant_id,
         coalesce(nullif(regexp_replace(s.name, '^Green API( · )?', ''), ''), 'WhatsApp') nn
  from public.lead_sources s where s.name like 'Green API%';
update public.leads l set source_id = x.keep
  from (select g.old_id, min(s.id) keep from _ga_src g
          join public.lead_sources s on s.tenant_id = g.tenant_id and s.name = g.nn
        group by g.old_id) x
  where l.source_id = x.old_id;
delete from public.lead_sources s using _ga_src g
  where s.id = g.old_id and exists (select 1 from public.lead_sources o where o.tenant_id = g.tenant_id and o.name = g.nn);
update public.lead_sources s set name = g.nn from _ga_src g where s.id = g.old_id;
drop table _ga_src;

create or replace function public.my_billing()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tid bigint := public.current_tenant();
  t record;
begin
  if tid is null or not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from tenants where id = tid;
  return jsonb_build_object(
    'tenant', jsonb_build_object('name', t.name, 'slug', t.slug, 'plan', t.plan, 'status', t.status,
      'trial_ends_at', t.trial_ends_at, 'paid_until', t.paid_until, 'max_users', t.max_users, 'created_at', t.created_at),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'price', price, 'max_users', max_users,
        'max_storage_mb', max_storage_mb, 'description', description) order by sort)
      from plans where (is_active and code not in ('unlimited', 'trial')) or code = t.plan), '[]'::jsonb),
    'users_active', (select count(*) from profiles where tenant_id = tid and is_active),
    'wa_channels', (select count(*) from channels where tenant_id = tid and kind = 'green_api' and is_active),
    'pbx_lines', (select count(*) from pbx_settings where tenant_id = tid and enabled),
    'files_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where split_part(name, '/', 1) = t.slug), 0),
    'payments', coalesce((select jsonb_agg(x order by x.paid_at desc) from (
        select amount, months, plan, users, paid_at from tenant_payments where tenant_id = tid order by paid_at desc limit 24) x), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select id, plan, months, users, status, created_at from plan_requests where tenant_id = tid order by created_at desc limit 10) x), '[]'::jsonb)
  );
end $$;
revoke all on function public.my_billing() from public, anon;
grant execute on function public.my_billing() to authenticated;
