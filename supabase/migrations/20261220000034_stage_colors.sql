-- Этаптарға анық, бір-бірінен ерекше түстер
with pal as (
  select array['#7dd3fc','#fcd34d','#c4b5fd','#bef264','#fda4af','#5eead4','#fdba74','#a5b4fc','#6ee7b7','#f0abfc','#fde047','#93c5fd','#f9a8d4','#67e8f9','#d8b4fe','#86efac'] a
), o as (
  select id, row_number() over (partition by pipeline_id order by sort, id) - 1 n
  from public.stages where kind = 'open'
)
update public.stages s set color = pal.a[(o.n % 16) + 1]
from o, pal where s.id = o.id;

update public.stages set color = '#4ade80' where kind = 'won';
update public.stages set color = '#f87171' where kind = 'lost';
update public.stages set color = '#cbd5e1' where kind = 'unsorted';
