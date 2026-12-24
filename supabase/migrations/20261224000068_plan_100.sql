-- uCRM 150 → uCRM 100 (2 500 ₸/қолданушы)
update public.plans set name = 'uCRM 100', max_users = 100, price = 250000, max_storage_mb = 204800,
  description = 'Все функции uCRM · до 100 пользователей'
where code = 'pro';
