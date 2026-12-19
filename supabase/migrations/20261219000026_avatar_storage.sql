-- Клиент фотосы енді Supabase Storage-та сақталады (Wazzup сілтемелері уақытша): бастапқы сілтеме мен жаңартылған уақыт
alter table public.conversations add column if not exists avatar_src text;
alter table public.conversations add column if not exists avatar_at timestamptz;
