-- Чаттар сүзгісіндегі нөмірлер тізімі: бұрын 5000 беседа браузерге жүктелетін, енді базада топтап (бірнеше жол)
create or replace function public.imbox_labels()
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('label', x.channel_label, 'messenger', x.messenger, 'channel_id', x.channel_id) order by x.last desc), '[]')
  from (
    select channel_label, (array_agg(messenger order by last_message_at desc nulls last))[1] messenger,
           (array_agg(channel_id order by last_message_at desc nulls last))[1] channel_id, max(last_message_at) last
    from conversations where channel_label is not null group by channel_label
  ) x
$$;
grant execute on function public.imbox_labels() to authenticated;
create index if not exists conv_needs_reply_idx on public.conversations (tenant_id, last_message_at desc) where needs_reply;
