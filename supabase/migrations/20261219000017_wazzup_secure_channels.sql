-- 1) Wazzup арнасы
alter type public.channel_kind add value if not exists 'wazzup';

-- 2) Қауіпсіздік: арна токендері (config) тек әкімшіге көрінеді.
--    Қызметкерлер арнаның атын/түрін ғана көреді. Сервер (service_role) бұрынғыдай толық оқиды.
revoke select on public.channels from authenticated, anon;
grant select (id, kind, name, is_active, pipeline_id, created_at) on public.channels to authenticated;

create or replace function public.admin_channels()
returns setof public.channels language sql stable security definer set search_path = public as $$
  select * from public.channels where public.is_admin() order by id
$$;
revoke all on function public.admin_channels() from public;
grant execute on function public.admin_channels() to authenticated;
