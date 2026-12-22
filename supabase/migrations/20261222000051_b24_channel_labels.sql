-- Битрикс импорты әр чатқа клиент атымен жеке «арна» жасап жіберген — мессенджер бойынша біріктіреміз
set statement_timeout = 0;
update public.conversations
set channel_label = 'Битрикс24 · ' || case messenger
    when 'whatsapp' then 'WhatsApp' when 'telegram' then 'Telegram' when 'instagram' then 'Instagram'
    when 'viber' then 'Viber' when 'facebook' then 'Facebook' when 'vk' then 'VK' when 'web' then 'Онлайн-чат'
    else initcap(coalesce(nullif(messenger, ''), 'chat')) end
where channel_label like 'Битрикс24 · %';
