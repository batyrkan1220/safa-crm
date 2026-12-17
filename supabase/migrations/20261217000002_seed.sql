-- =====================================================================
-- Бастапқы деректер: тек жүйе жұмыс істеуі үшін қажет жалпы мәндер.
-- Воронкаларды, өрістерді, топтарды, боттарды — бәрін өзіміз жасаймыз.
-- =====================================================================

-- Құқықтар (әдепкі): менеджер — өз жазбалары, РОП — өз тобы
insert into public.role_permissions (role, entity, action, scope)
select r::public.user_role, e, a,
  case
    when r = 'rop' then 'group'::public.access_scope
    when r = 'manager' then (case when a in ('delete','export') then 'none' when a = 'add' then 'all' else 'own' end)::public.access_scope
  end
from unnest(array['rop','manager']) r,
     unnest(array['lead','contact','company','task','conversation','file']) e,
     unnest(array['view','add','edit','delete','export']) a
on conflict do nothing;

insert into public.left_menu_settings (role) values ('admin'), ('rop'), ('manager') on conflict do nothing;

insert into public.task_types (name, icon, color, is_system, sort) values
  ('Связаться', 'phone', '#4caf50', true, 0),
  ('Встреча', 'meeting', '#2196f3', true, 1);

insert into public.lead_sources (name, kind) values
  ('Телефон', 'phone'), ('Чат', 'chat'), ('Форма на сайте', 'form'),
  ('Почта', 'email'), ('API', 'api'), ('Импорт', 'import'), ('Вручную', 'manual');

-- UTM / статистика өрістері (жалпы, кез келген бизнеске)
insert into public.custom_fields (entity, name, code, type, sort, is_api_only, is_stats)
select 'lead', x, x, 'text', 100 + row_number() over (), true, true
from unnest(array['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_referrer',
  'gclid','yclid','fbclid','referrer']) x;

insert into public.dashboard_settings (user_id, widgets) values (null,
  '["overdue_tasks","done_tasks","todo_tasks","leads_without_tasks","sources","by_managers","goals","won_leads","incoming_calls","outgoing_calls","notes","closed_conversations","out_messages_by_manager","incoming_messages","avg_response"]');
