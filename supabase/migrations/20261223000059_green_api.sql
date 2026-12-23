-- Green API (green-api.com) — WhatsApp нөмірі QR арқылы
alter type public.channel_kind add value if not exists 'green_api';

-- Дереккөз атауы: «Green API · WhatsApp · +7700…» (TS chatSourceName-мен бірдей)
create or replace function public.chat_source_name(p_kind text, p_messenger text, p_label text)
returns text language sql immutable as $$
  select concat_ws(' · ',
    case when p_kind = 'wazzup' then 'Wazzup' when p_kind = 'green_api' then 'Green API' end,
    case lower(coalesce(p_messenger, ''))
      when 'whatsapp' then 'WhatsApp' when 'telegram' then 'Telegram' when 'instagram' then 'Instagram'
      when 'viber' then 'Viber' when 'vk' then 'VK' when 'avito' then 'Avito' when 'facebook' then 'Facebook'
      when '' then null else initcap(p_messenger) end,
    nullif(trim(p_label), ''))
$$;
