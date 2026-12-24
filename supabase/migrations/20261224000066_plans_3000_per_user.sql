-- Тарифтер: бір қолданушыға 3 000 ₸ (10 / 50 / 150)
update public.plans set price = 30000  where code = 'start';
update public.plans set price = 150000 where code = 'business';
update public.plans set price = 450000 where code = 'pro';
