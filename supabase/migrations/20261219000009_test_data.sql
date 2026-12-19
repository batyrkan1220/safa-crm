-- =====================================================================
-- ТЕСТ ДЕРЕКТЕРІ (уақытша). Барлық жазбада custom._test = true және «ТЕСТ» тегі бар.
-- Толық өшіру: Настройки → Общие → «Удалить тестовые данные» (public.delete_test_data()).
-- Көлемі: 120 компания, 2000 контакт, 1200 сделка (соңғы 60 күн), ~1100 задача, ~2500 примечание.
-- =====================================================================

-- Тест деректерін өшіру функциясы (тек әкімші)
create or replace function public.delete_test_data()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_leads bigint[]; v_contacts bigint[]; v_companies bigint[]; v_tasks bigint[];
begin
  if auth.uid() is not null and not coalesce((select is_admin from public.effective_rights(auth.uid())), false) then
    raise exception 'Только администратор может удалить тестовые данные';
  end if;
  select coalesce(array_agg(id), '{}') into v_leads from leads where custom ? '_test';
  select coalesce(array_agg(id), '{}') into v_contacts from contacts where custom ? '_test';
  select coalesce(array_agg(id), '{}') into v_companies from companies where custom ? '_test';
  select coalesce(array_agg(id), '{}') into v_tasks from tasks
   where (entity = 'lead' and entity_id = any(v_leads)) or (entity = 'contact' and entity_id = any(v_contacts))
      or (entity = 'company' and entity_id = any(v_companies));

  delete from tasks where id = any(v_tasks);
  delete from notes where (entity = 'lead' and entity_id = any(v_leads)) or (entity = 'contact' and entity_id = any(v_contacts))
                       or (entity = 'company' and entity_id = any(v_companies));
  delete from entity_tags where (entity = 'lead' and entity_id = any(v_leads)) or (entity = 'contact' and entity_id = any(v_contacts))
                             or (entity = 'company' and entity_id = any(v_companies));
  delete from leads where id = any(v_leads);
  delete from contacts where id = any(v_contacts);
  delete from companies where id = any(v_companies);
  -- журналдан да тазалау
  delete from events where (entity = 'lead' and entity_id = any(v_leads)) or (entity = 'contact' and entity_id = any(v_contacts))
                        or (entity = 'company' and entity_id = any(v_companies)) or (entity = 'task' and entity_id = any(v_tasks));
  delete from notifications where link = any(select '/leads/' || x from unnest(v_leads) x);
  delete from tags t where t.name = 'ТЕСТ' and not exists (select 1 from entity_tags et where et.tag_id = t.id);
  return jsonb_build_object('leads', cardinality(v_leads), 'contacts', cardinality(v_contacts), 'companies', cardinality(v_companies), 'tasks', cardinality(v_tasks));
end $$;
revoke all on function public.delete_test_data() from public;
grant execute on function public.delete_test_data() to authenticated, service_role;

-- Сид кезінде хабарландыру мен автоматтарды өшіріп қоямыз (600 хабарлама жіберілмеуі үшін)
alter table public.tasks disable trigger t_tasks_notify;
alter table public.leads disable trigger t_leads_autom;

do $$
declare
  m_first text[] := array['Нурлан','Ерлан','Асхат','Бауыржан','Даурен','Ержан','Нурсултан','Арман','Азамат','Талгат','Канат','Серик','Мейрам','Алибек','Данияр','Санжар','Ринат','Олжас','Еркебулан','Айбек'];
  f_first text[] := array['Айгерим','Динара','Гульназ','Асель','Жанар','Мадина','Алия','Сауле','Айжан','Камила','Назерке','Жансая','Аружан','Гаухар','Индира','Ляззат','Меруерт','Дана','Салтанат','Томирис'];
  surn text[] := array['Ахметов','Серикбаев','Нурланов','Жумабеков','Касымов','Оспанов','Сагындыков','Абдрахманов','Тулегенов','Исмаилов','Байжанов','Кенжебаев','Мухамеджанов','Есенов','Омаров','Сейтказин','Бекмухамбетов','Утебаев'];
  co_a text[] := array['Алтын','Береке','Нур','Сапа','Жол','Даму','Астана','Алатау','Туран','Казына','Шанырак','Самал','Арай','Болашак','Жулдыз'];
  co_b text[] := array['Строй','Трейд','Сервис','Логистик','Групп','Маркет','Агро','Медиа','Тех','Финанс','Мед','Продукт'];
  prods text[] := array['Консультация','Пакет «Стандарт»','Пакет «Премиум»','Оптовый заказ','Годовой договор','Подписка на 6 мес.','Установка оборудования','Обучение персонала','Поставка товара','Сервисное обслуживание'];
  note_txt text[] := array['Клиент заинтересован, просит коммерческое предложение','Отправили КП на почту','Перезвонить после обеда, сейчас на совещании','Клиент думает, сравнивает с конкурентами','Договорились о встрече в офисе','Не дозвонились, абонент недоступен','Уточнили бюджет и сроки','Отправили договор на согласование','Клиент просит скидку 10%','Оплата ожидается на этой неделе','Клиент доволен, просит счёт','Решение принимает директор, нужна встреча'];
  task_txt text[] := array['Перезвонить клиенту','Отправить КП','Уточнить решение','Напомнить об оплате','Назначить встречу','Отправить договор','Получить обратную связь'];
  mob text[] := array['700','701','702','705','707','708','747','771','775','776','777','778'];
  v_users uuid[]; v_pipe bigint; v_open bigint[]; v_unsorted bigint; v_won bigint; v_lost bigint;
  v_sources bigint[]; v_reasons bigint[]; v_ttypes bigint[]; v_tag_lead bigint; v_tag_contact bigint; v_tag_co bigint;
  v_ev0 bigint; v_companies bigint[] := '{}'; v_contacts bigint[] := '{}';
  i int; j int; k int; r float; v_id bigint; v_cid bigint; v_fn text; v_ln text; v_name text; v_female boolean;
  v_created timestamptz; v_stage bigint; v_kind text; v_idx int; v_resp uuid; v_changed timestamptz; v_t timestamptz;
begin
  select array_agg(id order by created_at) into v_users from profiles where is_active;
  if v_users is null then raise notice 'Нет пользователей — пропуск'; return; end if;
  select id into v_pipe from pipelines where not is_archive order by is_main desc, sort, id limit 1;
  if v_pipe is null then raise notice 'Нет воронки — пропуск'; return; end if;
  select array_agg(id order by sort, id) into v_open from stages where pipeline_id = v_pipe and kind = 'open';
  select id into v_unsorted from stages where pipeline_id = v_pipe and kind = 'unsorted' limit 1;
  select id into v_won from stages where pipeline_id = v_pipe and kind = 'won' limit 1;
  select id into v_lost from stages where pipeline_id = v_pipe and kind = 'lost' limit 1;
  select array_agg(id) into v_sources from lead_sources;
  if not exists (select 1 from loss_reasons) then
    insert into loss_reasons(name, sort) values ('Дорого', 1), ('Выбрали конкурента', 2), ('Нет потребности', 3), ('Не выходит на связь', 4);
  end if;
  select array_agg(id) into v_reasons from loss_reasons;
  select array_agg(id) into v_ttypes from task_types;
  insert into tags(entity, name, color) values ('lead','ТЕСТ','#ffc8c8') on conflict (entity, name) do update set color = excluded.color returning id into v_tag_lead;
  insert into tags(entity, name, color) values ('contact','ТЕСТ','#ffc8c8') on conflict (entity, name) do update set color = excluded.color returning id into v_tag_contact;
  insert into tags(entity, name, color) values ('company','ТЕСТ','#ffc8c8') on conflict (entity, name) do update set color = excluded.color returning id into v_tag_co;
  select coalesce(max(id), 0) into v_ev0 from events;

  -- Компаниялар
  for i in 1..120 loop
    v_created := now() - (random() * interval '75 days');
    insert into companies(name, phones, emails, web, address, responsible_id, created_by, custom, created_at)
    values ('ТОО «' || co_a[1 + floor(random()*array_length(co_a,1))] || ' ' || co_b[1 + floor(random()*array_length(co_b,1))] || '»' || case when random() < 0.3 then ' ' || i else '' end,
            array['7727' || lpad((floor(random()*10000000))::text, 7, '0')],
            array['info' || i || '@company' || i || '.kz'], 'company' || i || '.kz',
            (array['Алматы','Астана','Шымкент','Караганда','Актобе'])[1 + floor(random()*5)] || ', ул. Абая ' || (1 + floor(random()*200)),
            v_users[1 + floor(random()*array_length(v_users,1))], null, '{"_test": true}', v_created)
    returning id into v_id;
    v_companies := v_companies || v_id;
    insert into entity_tags values ('company', v_id, v_tag_co);
  end loop;

  -- Контактілер
  for i in 1..2000 loop
    v_female := random() < 0.5;
    v_fn := case when v_female then f_first[1 + floor(random()*20)] else m_first[1 + floor(random()*20)] end;
    v_ln := surn[1 + floor(random()*array_length(surn,1))] || case when v_female then 'а' else '' end;
    v_created := now() - (random() * interval '70 days');
    insert into contacts(name, first_name, last_name, phones, emails, position, company_id, responsible_id, messenger_ids, custom, created_at)
    values (v_fn || ' ' || v_ln, v_fn, v_ln,
            array['7' || mob[1 + floor(random()*array_length(mob,1))] || lpad((floor(random()*10000000))::text, 7, '0')],
            case when random() < 0.4 then array['client' || i || '@mail.kz'] else '{}' end,
            case when random() < 0.3 then (array['Директор','Менеджер','Бухгалтер','Закупщик','Руководитель отдела'])[1 + floor(random()*5)] end,
            case when random() < 0.3 then v_companies[1 + floor(random()*array_length(v_companies,1))] end,
            v_users[1 + floor(random()*array_length(v_users,1))], '{}', '{"_test": true}', v_created)
    returning id into v_id;
    v_contacts := v_contacts || v_id;
    insert into entity_tags values ('contact', v_id, v_tag_contact);
  end loop;

  -- Сделкалар
  for i in 1..1200 loop
    v_cid := v_contacts[i];  -- әр сделкаға бөлек контакт
    select first_name, company_id into v_fn, v_id from contacts where id = v_cid;
    v_created := now() - (random()^1.3 * interval '60 days');
    v_resp := v_users[1 + floor(random()*array_length(v_users,1))];
    r := random();
    if v_unsorted is not null and r < 0.03 then v_stage := v_unsorted; v_kind := 'unsorted'; v_idx := 0;
    elsif r < 0.62 or v_won is null then
      -- ашық этаптар: алғашқылары көбірек
      v_idx := least(array_length(v_open,1), 1 + floor((random()^1.6) * array_length(v_open,1))::int);
      v_stage := v_open[v_idx]; v_kind := 'open';
    elsif r < 0.82 then v_stage := v_won; v_kind := 'won'; v_idx := array_length(v_open,1);
    else v_stage := coalesce(v_lost, v_won); v_kind := 'lost'; v_idx := 1 + floor(random()*array_length(v_open,1))::int;
    end if;
    v_name := case when random() < 0.5 then 'Заявка от ' || v_fn else prods[1 + floor(random()*array_length(prods,1))] end;
    insert into leads(name, price, pipeline_id, stage_id, responsible_id, company_id, source_id, unsorted_category, loss_reason_id, created_by, custom, created_at)
    values (v_name, (5 + floor(random()*150)) * 5000, v_pipe, v_stage, v_resp, v_id,
            v_sources[1 + floor(random()*array_length(v_sources,1))],
            case when v_kind = 'unsorted' then (array['phone','chat','form'])[1 + floor(random()*3)] end,
            case when v_kind = 'lost' then v_reasons[1 + floor(random()*array_length(v_reasons,1))] end,
            v_resp, '{"_test": true}', v_created)
    returning id into v_id;
    insert into lead_contacts(lead_id, contact_id, is_main) values (v_id, v_cid, true);
    insert into entity_tags values ('lead', v_id, v_tag_lead);

    -- Этап тарихы: алдыңғы ашық этаптар арқылы өтті (аналитика/воронка үшін)
    v_t := v_created;
    for k in 2..v_idx loop
      v_t := v_t + (random() * least(now() - v_t, interval '5 days'));
      insert into events(entity, entity_id, entity_name, type, field, value_before, value_after, author_id, meta, created_at)
      values ('lead', v_id, v_name, 'stage_changed', 'stage_id', to_jsonb(v_open[k-1]), to_jsonb(v_open[k]), v_resp,
              jsonb_build_object('pipeline_before', v_pipe, 'pipeline_after', v_pipe), v_t);
    end loop;
    if v_kind in ('won','lost') then
      v_t := v_t + (random() * least(now() - v_t, interval '5 days'));
      insert into events(entity, entity_id, entity_name, type, field, value_before, value_after, author_id, meta, created_at)
      values ('lead', v_id, v_name, 'stage_changed', 'stage_id', to_jsonb(v_open[greatest(v_idx,1)]), to_jsonb(v_stage), v_resp,
              jsonb_build_object('pipeline_before', v_pipe, 'pipeline_after', v_pipe), v_t);
    end if;
    v_changed := v_t;
    update leads set stage_changed_at = v_changed,
                     closed_at = case when v_kind in ('won','lost') then v_changed end,
                     updated_at = v_changed
     where id = v_id;

    -- Примечаниелер (0–4)
    for k in 1..floor(random()*5)::int loop
      insert into notes(entity, entity_id, kind, body, created_by, created_at)
      values ('lead', v_id, (array['common','common','call_out','call_in'])[1 + floor(random()*4)]::note_kind,
              note_txt[1 + floor(random()*array_length(note_txt,1))], v_resp,
              v_created + random() * (now() - v_created));
    end loop;

    -- Задачалар: ашық сделкада 75% — бір ашық задача (кейбірі просрочен), плюс орындалғандар
    if v_kind in ('open','unsorted') and random() < 0.75 then
      insert into tasks(entity, entity_id, type_id, text, responsible_id, created_by, due_at, created_at)
      values ('lead', v_id, v_ttypes[1 + floor(random()*array_length(v_ttypes,1))], task_txt[1 + floor(random()*array_length(task_txt,1))],
              v_resp, v_resp, date_trunc('hour', now() + (random()*10 - 3) * interval '1 day') + interval '30 min' * floor(random()*2), v_created);
    end if;
    if random() < 0.35 then
      insert into tasks(entity, entity_id, type_id, text, responsible_id, created_by, due_at, is_completed, completed_at, result, created_at)
      values ('lead', v_id, v_ttypes[1 + floor(random()*array_length(v_ttypes,1))], task_txt[1 + floor(random()*array_length(task_txt,1))],
              v_resp, v_resp, v_created + interval '1 day', true, v_created + interval '1 day', 'Выполнено', v_created);
    end if;
  end loop;

  -- Журналдағы «created» және байланыс оқиғаларын нақты уақытқа апару (бәрі «бүгін» болмауы үшін)
  update events e set created_at = l.created_at, author_id = coalesce(e.author_id, l.responsible_id)
    from leads l where e.id > v_ev0 and e.entity = 'lead' and e.entity_id = l.id and e.type in ('created','contact_linked','tag_added');
  update events e set created_at = c.created_at, author_id = coalesce(e.author_id, c.responsible_id)
    from contacts c where e.id > v_ev0 and e.entity = 'contact' and e.entity_id = c.id and e.type in ('created','tag_added');
  update events e set created_at = c.created_at, author_id = coalesce(e.author_id, c.responsible_id)
    from companies c where e.id > v_ev0 and e.entity = 'company' and e.entity_id = c.id and e.type in ('created','tag_added');
  update events e set created_at = n.created_at
    from notes n where e.id > v_ev0 and e.type = 'note_added' and (e.meta->>'note_id')::bigint = n.id;
  update events e set created_at = t.created_at, author_id = coalesce(e.author_id, t.responsible_id)
    from tasks t where e.id > v_ev0 and e.entity = 'task' and e.entity_id = t.id;
end $$;

alter table public.tasks enable trigger t_tasks_notify;
alter table public.leads enable trigger t_leads_autom;
