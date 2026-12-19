-- Сделка өрістері amoCRM-дағыдай (1:1, сол ретпен). Кейін «Настройки → Поля» немесе карточкадан өзгертуге/өшіруге болады.
insert into public.custom_fields (entity, name, code, type, options, sort)
select 'lead', x.name, x.code, x.type::public.field_type, x.options::jsonb, x.sort
from (values
  ('Комментарий',             'kommentariy',     'text',   '[]', 1),
  ('Кол-во слух.аппар',       'kol_sluh_appar',  'number', '[]', 2),
  ('Кол-во OtoLife',          'kol_otolife',     'number', '[]', 3),
  ('Колл-во умная палочка',   'kol_umnaya_palochka', 'number', '[]', 4),
  ('Колл-во ирригатор ушной', 'kol_irrigator',   'number', '[]', 5),
  ('Способ оплата',           'sposob_oplaty',   'select', '["Kaspi Рассрочка","Kaspi Gold","Хоум банк","Халық банк","Наличный"]', 6),
  ('Статус оплата',           'status_oplaty',   'select', '["Полный оплата","Предоплата","При получение"]', 7),
  ('Регион',                  'region',          'select', '["Астана/Ақмола облысы","Алматы/ Алматы облысы","Ақтау/ Маңғыстау облысы","Ақтөбе/ облысы","Атырау/ облысы","Жезқазған/ Ұлытау облысы","Қарағанды/облысы","Қостанай/облысы","Көкшетау / Щучинск","Қызылорда/облысы","Құлсары /облысы","Орал / БҚО","Өскемен /ШҚО","Павлодар/облысы","Петропавл/СҚО","Семей/ Абай облысы","Талдықорған/ Жетісу облысы","Жаркент / Шунжы","Тараз/ Жамбыл облысы","Шымкент/Түркістан облысы","Түркістан қаласы"]', 8),
  ('Адрес',                   'adres',           'text',   '[]', 9),
  ('Дата заказа',             'data_zakaza',     'date',   '[]', 10),
  ('Дата доставки',           'data_dostavki',   'date',   '[]', 11),
  ('Номер заказа',            'nomer_zakaza',    'text',   '[]', 12),
  ('Предоплата',              'predoplata',      'text',   '[]', 13),
  ('Остаток',                 'ostatok',         'text',   '[]', 14),
  ('Оформил',                 'oformil',         'text',   '[]', 15)
) as x(name, code, type, options, sort)
where not exists (select 1 from public.custom_fields c where c.entity = 'lead' and c.name = x.name);
