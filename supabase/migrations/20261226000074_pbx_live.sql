-- Тірі (live) қоңыраулар: PBX агенті әр 3 с Asterisk арналарын осында жазады.
-- Әкімші / РОП uCall-да «Эфир» тізімін көріп, менеджер мен клиент арасындағы қоңырауды тыңдай алады (ChanSpy).
create table if not exists public.pbx_live (
  tenant_id  bigint not null references public.tenants(id) on delete cascade,
  ext        text not null,
  user_id    uuid references public.profiles(id) on delete cascade,
  peer       text,
  direction  text,              -- in / out
  state      text,              -- talk / ringing
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, ext)
);
alter table public.pbx_live enable row level security;
revoke all on public.pbx_live from anon, authenticated;

-- Әкімші/РОП: компаниядағы қазіргі қоңыраулар (контакт пен сделкамен)
create or replace function public.pbx_live_calls() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_tid bigint := public.current_tenant(); v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid() and is_active;
  if v_role is null or v_role not in ('admin', 'rop') then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'ext', l.ext, 'user_id', l.user_id, 'user_name', p.full_name, 'avatar', p.avatar_url,
      'peer', l.peer, 'direction', l.direction, 'state', l.state, 'started_at', l.started_at,
      'contact', c.name, 'contact_id', c.id, 'lead_id', ld.lead_id
    ) order by l.started_at)
    from public.pbx_live l
    left join public.profiles p on p.id = l.user_id
    left join lateral (
      select ct.id, ct.name from public.contacts ct
      where ct.tenant_id = v_tid and ct.deleted_at is null and length(regexp_replace(coalesce(l.peer, ''), '\D', '', 'g')) >= 10
        and ct.phones @> array[case when length(regexp_replace(l.peer, '\D', '', 'g')) = 10 then '7' || regexp_replace(l.peer, '\D', '', 'g')
                                    when regexp_replace(l.peer, '\D', '', 'g') ~ '^8\d{10}$' then '7' || substr(regexp_replace(l.peer, '\D', '', 'g'), 2)
                                    else regexp_replace(l.peer, '\D', '', 'g') end]
      order by ct.id desc limit 1
    ) c on true
    left join lateral (
      select lc.lead_id from public.lead_contacts lc join public.leads le on le.id = lc.lead_id and le.deleted_at is null
      where lc.contact_id = c.id order by le.updated_at desc limit 1
    ) ld on true
    where l.tenant_id = v_tid and l.updated_at > now() - interval '20 seconds'
  ), '[]'::jsonb);
end $$;
revoke all on function public.pbx_live_calls() from public;
grant execute on function public.pbx_live_calls() to authenticated;
