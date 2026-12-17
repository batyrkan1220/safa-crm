-- =====================================================================
-- Нөлден бастау: бұрынғы seed-тен қалған amoCRM-ге тән деректерді тазалау.
-- (Әлі ешқандай жұмыс дерегі жоқ бос базада ғана орындалады.)
-- =====================================================================
do $$
begin
  if exists (select 1 from public.leads) or exists (select 1 from public.contacts) then
    raise notice 'Деректер бар — тазалау өткізілді';
    return;
  end if;

  delete from public.automations;
  delete from public.salesbots;
  delete from public.reply_templates;
  delete from public.custom_fields where not is_stats;
  delete from public.custom_fields where is_stats and code in ('roistat','openstat_service','openstat_campaign','openstat_ad','openstat_source','from','gclientid','_ym_uid','_ym_counter');
  delete from public.loss_reasons;
  delete from public.lead_sources where name in ('WhatsApp','Telegram');
  update public.lead_sources set name = 'Чат' where kind = 'chat' and not exists (select 1 from public.lead_sources where name = 'Чат');
  delete from public.pipelines;          -- этаптар каскадпен өшеді
  delete from public.user_groups;
  delete from public.events;             -- seed кезіндегі журнал жазбалары
end $$;
