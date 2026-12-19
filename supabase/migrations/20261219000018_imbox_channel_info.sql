-- imBox: беседаның арнасы (WhatsApp / Telegram / WABA ...) және нөмірі amo-дағыдай көрсетілу үшін
alter table public.conversations add column if not exists messenger text;        -- whatsapp | telegram | instagram | vk | avito | max | web
alter table public.conversations add column if not exists channel_label text;    -- мысалы: "[WABA] 77008457207"
alter table public.conversations add column if not exists last_in_at timestamptz; -- клиенттің соңғы хабары (WABA 24 сағат терезесі)

-- Кіріс хабар келгенде last_in_at жаңарту
create or replace function public.conv_last_in() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.direction = 'in' then
    update public.conversations set last_in_at = new.created_at where id = new.conversation_id;
  end if;
  return new;
end $$;
drop trigger if exists t_messages_last_in on public.messages;
create trigger t_messages_last_in after insert on public.messages for each row execute function public.conv_last_in();

update public.conversations c set last_in_at = (select max(created_at) from public.messages m where m.conversation_id = c.id and m.direction = 'in')
 where last_in_at is null;
-- Бұрынғы беседалар үшін мессенджерді арна түрінен
update public.conversations c set messenger = case ch.kind when 'whatsapp_cloud' then 'whatsapp' when 'telegram_bot' then 'telegram' when 'web_chat' then 'web'
    when 'wazzup' then split_part(c.external_chat_id, '|', 2) else ch.kind::text end
  from public.channels ch where ch.id = c.channel_id and c.messenger is null;
