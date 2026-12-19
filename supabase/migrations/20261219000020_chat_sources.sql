-- Чаттан түскен сделкалардың «Источник» өрісі: мессенджер + канал (мысалы «Wazzup · WhatsApp · 77471271392»)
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

-- Бар беседалар бойынша дереккөздерді жасау
insert into public.lead_sources (name, kind, channel_id)
select distinct on (nm) nm, 'chat', channel_id
from (
  select public.chat_source_name(ch.kind::text, c.messenger, c.channel_label) nm, c.channel_id
  from public.conversations c join public.channels ch on ch.id = c.channel_id
  where c.lead_id is not null
) x
where nm <> '' and not exists (select 1 from public.lead_sources s where s.name = x.nm);

-- Ескі сделкаларға толтыру: тек дереккөзі бос немесе жалпы «чат» дереккөзі болса (қолмен қойылғанын өзгертпейміз).
-- Тарихқа жүздеген «поле изменено» жазылмауы және автоматтар іске қосылмауы үшін триггерлер уақытша өшіріледі.
alter table public.leads disable trigger t_leads_log;
alter table public.leads disable trigger t_leads_autom;
alter table public.leads disable trigger t_leads_touch;

update public.leads l
set source_id = s.id
from (
  select distinct on (c.lead_id) c.lead_id, public.chat_source_name(ch.kind::text, c.messenger, c.channel_label) nm
  from public.conversations c join public.channels ch on ch.id = c.channel_id
  where c.lead_id is not null
  order by c.lead_id, c.created_at
) x
join public.lead_sources s on s.name = x.nm
where l.id = x.lead_id
  and (l.source_id is null or l.source_id in (select id from public.lead_sources where kind = 'chat' and channel_id is null));

alter table public.leads enable trigger t_leads_touch;
alter table public.leads enable trigger t_leads_autom;
alter table public.leads enable trigger t_leads_log;
