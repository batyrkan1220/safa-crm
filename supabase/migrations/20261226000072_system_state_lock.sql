-- system_state — тек сервер (service role): мұнда бот токендері, cron құпиясы сақталады
alter table public.system_state enable row level security;
revoke all on public.system_state from anon, authenticated;
