-- =====================================================================
-- Бастапқы деректер (amoCRM-дегі қазіргі құрылым бойынша)
-- =====================================================================

-- Топтар
insert into public.user_groups (name, color, sort) values
  ('Отдел продаж', '#99ccfd', 0),
  ('Самғау', '#fbc96e', 1),
  ('Alfa', '#fdcbcb', 2),
  ('Волки', '#99ccfd', 3),
  ('АБАДАН', '#fbc96e', 4);

-- Құқықтар (әдепкі): менеджер — тек өз сделкалары, РОП — өз тобы
insert into public.role_permissions (role, entity, action, scope)
select r::public.user_role, e, a,
  case
    when r = 'rop' then (case when a = 'delete' then 'group' else 'group' end)::public.access_scope
    when r = 'manager' then (case when a in ('delete','export') then 'none' when a = 'add' then 'all' else 'own' end)::public.access_scope
  end
from unnest(array['rop','manager']) r,
     unnest(array['lead','contact','company','task','conversation','file']) e,
     unnest(array['view','add','edit','delete','export']) a;

insert into public.left_menu_settings (role) values ('admin'), ('rop'), ('manager');

-- Воронкалар
insert into public.pipelines (name, sort, is_main) values
  ('Шымкент', 0, true), ('База', 1, false), ('Блогер', 2, false), ('автообзвон', 3, false);

-- Этаптар (әр воронкаға бірдей шаблон)
insert into public.stages (pipeline_id, name, color, sort, kind)
select p.id, s.name, s.color, s.sort, s.kind::public.stage_kind
from public.pipelines p,
(values
  ('Неразобранное',          '#c1c1c1', 0,  'unsorted'),
  ('Новая заявка',           '#99ccff', 1,  'open'),
  ('Перезвон',               '#c1c1ff', 2,  'open'),
  ('Недозвон',               '#ff8f92', 3,  'open'),
  ('Первичный консультация', '#ffff00', 4,  'open'),
  ('Принимает решение',      '#ffcc66', 5,  'open'),
  ('Отказ от банка',         '#d6eaff', 6,  'open'),
  ('Предзаказ',              '#87f2c0', 7,  'open'),
  ('Заказ',                  '#ccff66', 8,  'open'),
  ('Заказ на подтверждение', '#98cbff', 9,  'open'),
  ('Курьерская доставка',    '#c1c1ff', 10, 'open'),
  ('Успешно доставлено',     '#deff81', 11, 'open'),
  ('ОПД',                    '#ebebeb', 12, 'open'),
  ('Закрыто',                '#ff8f92', 13, 'open'),
  ('Фейк',                   '#fffeb2', 14, 'open'),
  ('Успешно реализовано',    '#ccff66', 100, 'won'),
  ('Закрыто и не реализовано','#d5d8db', 101, 'lost')
) as s(name, color, sort, kind);

insert into public.loss_reasons (name, sort) values
  ('Дорого', 0), ('Не дозвонились', 1), ('Отказ банка', 2), ('Купил у конкурента', 3), ('Фейк', 4);

insert into public.lead_sources (name, kind) values
  ('Телефон', 'phone'), ('WhatsApp', 'chat'), ('Telegram', 'chat'), ('Форма на сайте', 'form'),
  ('Почта', 'email'), ('API', 'api'), ('Импорт', 'import'), ('Вручную', 'manual');

insert into public.task_types (name, icon, color, is_system, sort) values
  ('Связаться', 'phone', '#4caf50', true, 0),
  ('Встреча', 'meeting', '#2196f3', true, 1);

-- Сделка өрістері
insert into public.custom_fields (entity, name, code, type, options, sort, is_api_only, is_stats) values
  ('lead', 'CianChatId_WZ',  'cian_chat_id', 'text', '[]', 0, true, false),
  ('lead', 'Комментарий',    'comment', 'textarea', '[]', 1, false, false),
  ('lead', 'Кол-во Helnix',  'qty_helnix', 'number', '[]', 2, false, false),
  ('lead', 'Кол-во Dermanix','qty_dermanix', 'number', '[]', 3, false, false),
  ('lead', 'Кол-во Сабын',   'qty_sabyn', 'number', '[]', 4, false, false),
  ('lead', 'Способ оплаты',  'payment_method', 'select', '["Наличные","Kaspi перевод","Kaspi Red","Рассрочка","Кредит"]', 5, false, false),
  ('lead', 'Предоплата',     'prepayment', 'number', '[]', 6, false, false),
  ('lead', 'Адрес',          'address', 'text', '[]', 7, false, false),
  ('lead', 'Дата заказа',    'order_date', 'date', '[]', 8, false, false),
  ('lead', 'Оформил',        'issued_by', 'text', '[]', 9, false, false),
  ('lead', 'Номер заказа',   'order_number', 'text', '[]', 10, false, false);

insert into public.custom_fields (entity, name, code, type, sort, is_api_only, is_stats)
select 'lead', x, x, 'text', 100 + row_number() over (), true, true
from unnest(array['utm_content','utm_medium','utm_campaign','utm_source','utm_term','utm_referrer','roistat','referrer',
  'openstat_service','openstat_campaign','openstat_ad','openstat_source','from','gclientid','_ym_uid','_ym_counter','gclid','yclid','fbclid']) x;

-- Контакт өрістері
insert into public.custom_fields (entity, name, code, type, sort, is_api_only) values
  ('contact', 'WhatsappLid_WZ', 'whatsapp_lid', 'text', 0, true),
  ('contact', 'WhatsappUsername_WZ', 'whatsapp_username', 'text', 1, false),
  ('contact', 'Whatsgroup_WZ', 'whatsgroup', 'text', 2, false);

-- Жауап шаблондары
insert into public.reply_templates (name, body) values
  ('Сәлемдесу', 'Сәлеметсіз бе! Сізге қалай көмектесе аламын?'),
  ('Қайта қоңырау', 'Сізге қоңырау шала алмадық. Қай уақытта ыңғайлы?');

-- Salesbot мысалдары (amoCRM-дегі SalesBot атаулары)
insert into public.salesbots (name, steps) values
  ('Закрыть беседа', '[{"type":"close_conversation"}]'),
  ('Повтор', '[{"type":"send_message","text":"Сәлеметсіз бе! Сұрағыңыз бойынша хабарласып тұрмыз."}]'),
  ('Заказ на подтверждение', '[{"type":"send_message","text":"Тапсырысыңыз расталуда. Рахмет!"}]'),
  ('Курьерская доставка', '[{"type":"send_message","text":"Тапсырысыңыз курьерге берілді."}]'),
  ('Успешно доставлено', '[{"type":"send_message","text":"Тапсырысыңыз жеткізілді. Рахмет!"}]'),
  ('Задача НДЗ', '[{"type":"create_task","text":"НДЗ қайта звандау керек","type_id":1,"due_minutes":60}]');

-- Әдепкі дашборд (барлығына)
insert into public.dashboard_settings (user_id, widgets) values (null,
  '["overdue_tasks","done_tasks","todo_tasks","leads_without_tasks","sources","by_managers","goals","won_leads","incoming_calls","outgoing_calls","notes","closed_conversations","out_messages_by_manager","incoming_messages","avg_response"]');
