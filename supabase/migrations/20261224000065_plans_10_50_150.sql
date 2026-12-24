-- uCRM тарифтері: мүмкіндіктері бірдей, тек қолданушы саны мен бағасы әртүрлі (10 / 50 / 150)
insert into public.plans (code, name, price, max_users, max_storage_mb, description, sort, is_active) values
  ('start',    'uCRM 10',  44900,  10,  20480,  'Все функции uCRM · до 10 пользователей',  20, true),
  ('business', 'uCRM 50',  129000, 50,  102400, 'Все функции uCRM · до 50 пользователей',  30, true),
  ('pro',      'uCRM 150', 249000, 150, 307200, 'Все функции uCRM · до 150 пользователей', 40, true)
on conflict (code) do update set
  name = excluded.name, price = excluded.price, max_users = excluded.max_users,
  max_storage_mb = excluded.max_storage_mb, description = excluded.description,
  sort = excluded.sort, is_active = excluded.is_active;

-- Пробный кезең: барлық мүмкіндік, 14 күн, 10 қолданушыға дейін
update public.plans set name = 'Пробный (14 дней)', max_users = 10, max_storage_mb = 5120,
  description = 'Все функции uCRM бесплатно 14 дней · до 10 пользователей'
where code = 'trial';
