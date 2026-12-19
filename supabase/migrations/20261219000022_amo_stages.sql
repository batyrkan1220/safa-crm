-- Негізгі воронканың этаптары — пайдаланушының amoCRM воронкасындағыдай (тек атаулар мен рет; деректер көшірілмейді)
do $$
declare
  v_pipe bigint := (select id from public.pipelines order by is_main desc, id limit 1);
  names text[] := array['Новая сделка','Первичная консультация','Принимает решение','Перезвон','Недозвон','ПР БАЗА','Фейк',
                        'ОТКАЗ ОТ БАНКА','ПРЕДЗАКАЗ','Заказ','Заказ на подтверждение','В пути','Курьерская доставка','ДОРАБОТКА',
                        'Успешно доставлено','Отказ ЛОГиСТИКА'];
  colors text[] := array['#99ccfd','#d6eaff','#fffd7f','#ffdc7f','#ffce5a','#ccc8f9','#ffc8c8',
                         '#ff8f92','#ebffb1','#deff81','#87f2c0','#f9deff','#f3beff','#eb93ff',
                         '#b5f1a3','#ffb3b3'];
  i int;
  v_first_open bigint;
begin
  if v_pipe is null then return; end if;

  -- «Принимают решение» → «Принимает решение» (ішіндегі сделкалар сақталады)
  update public.stages set name = 'Принимает решение'
   where pipeline_id = v_pipe and kind = 'open' and name = 'Принимают решение'
     and not exists (select 1 from public.stages where pipeline_id = v_pipe and name = 'Принимает решение');

  -- amo-да жоқ бос этаптар: ішінде сделка (өшірілгені де) болмаса ғана алынады
  delete from public.stages s
   where s.pipeline_id = v_pipe and s.kind = 'open' and s.name in ('Переговоры','Согласование договора')
     and not exists (select 1 from public.leads l where l.stage_id = s.id);

  -- Жетіспейтін этаптарды қосу және ретін amo-дағыдай қою
  for i in 1 .. array_length(names, 1) loop
    if not exists (select 1 from public.stages where pipeline_id = v_pipe and name = names[i]) then
      insert into public.stages (pipeline_id, name, color, sort, kind) values (v_pipe, names[i], colors[i], i * 10, 'open');
    else
      update public.stages set sort = i * 10 where pipeline_id = v_pipe and name = names[i] and kind = 'open';
    end if;
  end loop;

  -- Қалған ашық этаптар (сделкасы барлары) — соңына; won/lost — ең соңында
  update public.stages set sort = 1000 + sort where pipeline_id = v_pipe and kind = 'open' and not (name = any(names)) and sort < 1000;
  update public.stages set sort = 5000 where pipeline_id = v_pipe and kind = 'won';
  update public.stages set sort = 5010 where pipeline_id = v_pipe and kind = 'lost';
end $$;
