-- Битрикстегідей: «Неразобранное» өшірулі, жаңа өтінімдер бірден бірінші ашық этапқа түседі.
-- Воронка баптауында «Неразобранное» ауыстырғышымен қайта қосуға болады.
alter table public.pipelines alter column unsorted_enabled set default false;
update public.pipelines set unsorted_enabled = false where unsorted_enabled;

-- Неразобранноедегі сделкаларды бірінші ашық этапқа көшіру
alter table public.leads disable trigger t_leads_autom;
update public.leads l
   set stage_id = f.first_id, unsorted_category = null
  from (select distinct on (pipeline_id) pipeline_id, id as first_id
          from public.stages where kind = 'open' order by pipeline_id, sort, id) f,
       public.stages s
 where s.id = l.stage_id and s.kind = 'unsorted' and f.pipeline_id = l.pipeline_id;
alter table public.leads enable trigger t_leads_autom;
