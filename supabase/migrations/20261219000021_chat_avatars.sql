-- Мессенджерден келетін клиент фотосы (Wazzup contact.avatarUri) — беседаға сақталады
alter table public.conversations add column if not exists avatar_url text;
