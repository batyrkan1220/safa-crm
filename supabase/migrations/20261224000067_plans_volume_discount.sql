-- Тарифтер: орташа 3 000 ₸/қолданушы, көп адамға жеңілдік (3 500 / 3 000 / 2 500)
update public.plans set price = 35000  where code = 'start';
update public.plans set price = 150000 where code = 'business';
update public.plans set price = 375000 where code = 'pro';
