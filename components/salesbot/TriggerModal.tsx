'use client';
import { useState } from 'react';
import clsx from 'clsx';
import { Button, Modal, Select } from '../ui';
import { MultiSelect } from '../MultiSelect';
import { useRefs } from '../RefsProvider';
import { OPS, TRIGGER_LABEL, uid, type Cond, type Hours, type Trigger, type TriggerType } from '@/lib/bots/engine';

export interface BotLite { id: number; name: string; hours: Hours; keep_unread: boolean }

const GROUPS: [string, TriggerType[]][] = [
  ['Триггеры по беседам (WhatsApp)', ['conversation_created', 'first_message_of_day', 'incoming_message']],
  ['Триггеры воронки', ['stage_enter', 'stage_create', 'stage_enter_or_create', 'responsible_change']],
];
const DELAYS: [number, string][] = [[0, 'Сразу'], [5, 'Через 5 минут'], [15, 'Через 15 минут'], [30, 'Через 30 минут'], [60, 'Через 1 час'], [180, 'Через 3 часа'], [1440, 'Через 1 день'], [4320, 'Через 3 дня']];
const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/** «Условие запуска» — amoCRM-дегідей: оқиға, воронка/этап, арна, кідіріс, жұмыс уақыты */
export function TriggerModal({
  trigger, hours, keepUnread, labels, onClose, onSave, onDelete, pipelineMode,
}: {
  trigger: Trigger | null;
  hours: Hours;
  keepUnread: boolean;
  labels: string[];
  onClose: () => void;
  onSave: (t: Trigger, hours: Hours, keepUnread: boolean, extra: { botId: number | null; applyAll: boolean }) => void;
  onDelete: (id: string) => void;
  /** Воронка баптауынан ашылғанда: этап бекітулі, бот таңдалады, «Применить ко всем сделкам» */
  pipelineMode?: { bots: BotLite[]; botId: number | null; pipelineId: number; stageId: number; newBotHref: (t: Trigger) => string };
}) {
  const refs = useRefs();
  const [t, setT] = useState<Trigger>(
    trigger ?? (pipelineMode
      ? { id: uid(), type: 'stage_enter', pipeline_id: pipelineMode.pipelineId, stage_id: pipelineMode.stageId }
      : { id: uid(), type: 'conversation_created', pipeline_id: refs.pipelines.find((p) => p.is_main)?.id ?? refs.pipelines[0]?.id ?? null }),
  );
  const [h, setH] = useState<Hours>(hours);
  const [keep, setKeep] = useState(keepUnread);
  const [botId, setBotId] = useState<number | null>(pipelineMode?.botId ?? null);
  const [applyAll, setApplyAll] = useState(false);
  const conds = t.conds ?? [];
  const setConds = (c: Cond[]) => setT({ ...t, conds: c });
  function pickBot(id: number | null) {
    setBotId(id);
    const b = pipelineMode?.bots.find((x) => x.id === id);
    if (b) { setH(b.hours ?? { mode: 'always' }); setKeep(!!b.keep_unread); }
  }
  const condFields: [string, string][] = [
    ['price', 'Бюджет'], ['responsible', 'Ответственный'], ['tag', 'Тег сделки'], ['source', 'Источник сделки'],
    ['lead.name', 'Название сделки'], ['contact.name', 'Контакт: Имя'],
    ...refs.fieldsOf('lead').filter((f) => !f.is_stats).map((f) => [`custom.${f.code ?? f.id}`, 'Сделка: ' + f.name] as [string, string]),
  ];
  const conv = ['conversation_created', 'incoming_message', 'first_message_of_day'].includes(t.type);
  const needStage = ['stage_enter', 'stage_create', 'stage_enter_or_create'].includes(t.type);
  const stages = t.pipeline_id ? refs.stagesOf(t.pipeline_id).filter((s) => s.kind !== 'unsorted') : [];
  // Этап триггерлеріне воронка міндетті; этап бос болса — воронканың кез келген этапы
  const invalid = (needStage && !t.pipeline_id) || (!!pipelineMode && !botId);
  const stageName = pipelineMode ? refs.stage(pipelineMode.stageId)?.name : null;

  return (
    <Modal open onClose={onClose} title={pipelineMode ? `Salesbot · этап «${stageName ?? ''}»` : 'Условие запуска бота'} width={640}>
      <div className="space-y-4 text-sm">
        <div className="rounded-lg bg-amo-bg p-3">
          <div className="mb-2 text-amo-muted">Для всех сделок, у которых:</div>
          {conds.map((c, i) => (
            <div key={i} className="mb-2 flex gap-1.5">
              <select value={c.field} onChange={(e) => setConds(conds.map((x, j) => (j === i ? { ...x, field: e.target.value, value: '' } : x)))} className="min-w-0 flex-1 rounded-md border border-amo-border bg-white px-2 py-1.5 text-sm outline-none">
                {condFields.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <select value={c.op} onChange={(e) => setConds(conds.map((x, j) => (j === i ? { ...x, op: e.target.value } : x)))} className="w-32 rounded-md border border-amo-border bg-white px-2 py-1.5 text-sm outline-none">
                {OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              {!['empty', 'not_empty'].includes(c.op) && (c.field === 'responsible' ? (
                <select value={c.value ?? ''} onChange={(e) => setConds(conds.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} className="min-w-0 flex-1 rounded-md border border-amo-border bg-white px-2 py-1.5 text-sm outline-none">
                  <option value="">—</option>
                  {refs.profiles.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                </select>
              ) : c.field === 'source' ? (
                <select value={c.value ?? ''} onChange={(e) => setConds(conds.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} className="min-w-0 flex-1 rounded-md border border-amo-border bg-white px-2 py-1.5 text-sm outline-none">
                  <option value="">—</option>
                  {refs.sources.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              ) : (
                <input value={c.value ?? ''} onChange={(e) => setConds(conds.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} placeholder="значение" className="min-w-0 flex-1 rounded-md border border-amo-border bg-white px-2 py-1.5 text-sm outline-none" />
              ))}
              <button onClick={() => setConds(conds.filter((_, j) => j !== i))} className="px-1 text-amo-muted hover:text-red-500">×</button>
            </div>
          ))}
          <button onClick={() => setConds([...conds, { field: 'price', op: 'gt', value: '' }])} className="text-sm text-amo-link hover:underline">+ Добавить условие</button>
          {!conds.length && <span className="ml-2 text-xs text-amo-muted">(без условий — для всех сделок)</span>}
        </div>

        <div>
          <div className="mb-1 text-amo-muted">После события:</div>
          <select value={t.type} onChange={(e) => setT({ ...t, type: e.target.value as TriggerType, stage_id: pipelineMode ? t.stage_id ?? null : null })} className="w-full rounded-md border border-amo-border bg-white px-2.5 py-1.5 text-sm outline-none focus:border-amo-blue">
            {GROUPS.map(([g, types]) => (
              <optgroup key={g} label={g}>
                {types.map((x) => <option key={x} value={x}>{TRIGGER_LABEL[x]}</option>)}
              </optgroup>
            ))}
          </select>
          {t.type === 'incoming_message' && <div className="mt-1 text-xs text-amo-muted">Если бот уже ждёт ответа клиента в этой сделке — сообщение уйдёт ему, новый запуск не произойдёт.</div>}
        </div>

        {pipelineMode && (
          <div>
            <div className="mb-1 text-amo-muted">Для каких этапов</div>
            <select
              value={t.stage_id ? 'one' : 'all'}
              onChange={(e) => setT({ ...t, pipeline_id: pipelineMode.pipelineId, stage_id: e.target.value === 'one' ? pipelineMode.stageId : null })}
              className="w-full rounded-md border border-amo-border bg-white px-2.5 py-1.5 text-sm outline-none focus:border-amo-blue"
            >
              <option value="one">Только этап «{stageName}»</option>
              <option value="all">Все этапы воронки</option>
            </select>
          </div>
        )}

        {!pipelineMode && <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <div className="mb-1 text-amo-muted">Воронка {conv && <span className="text-xs">(необязательно)</span>}</div>
            <Select
              value={t.pipeline_id ?? ''}
              onChange={(e) => setT({ ...t, pipeline_id: Number(e.target.value) || null, stage_id: null })}
              placeholder={conv ? 'Любая воронка' : '— выберите —'}
              options={refs.pipelines.map((p) => [p.id, p.name])}
            />
          </div>
          <div>
            <div className="mb-1 text-amo-muted">Этап <span className="text-xs">(пусто — любой этап)</span></div>
            <Select
              value={t.stage_id ?? ''}
              disabled={!t.pipeline_id}
              onChange={(e) => setT({ ...t, stage_id: Number(e.target.value) || null })}
              placeholder="Любой этап"
              options={stages.map((s) => [s.id, s.name])}
            />
          </div>
        </div>}

        {conv && labels.length > 0 && (
          <div>
            <div className="mb-1 text-amo-muted">Только для чатов на номера <span className="text-xs">(пусто — все номера)</span></div>
            <MultiSelect placeholder="Все номера WhatsApp" options={labels.map((l) => [l, l])} value={t.channels ?? []} onChange={(v) => setT({ ...t, channels: v })} />
          </div>
        )}

        <div>
          <div className="mb-1 text-amo-muted">Когда запускать</div>
          <Select value={t.delay_min ?? 0} onChange={(e) => setT({ ...t, delay_min: Number(e.target.value) })} options={DELAYS} />
        </div>

        <div className="rounded-lg border border-amo-border p-3">
          <div className="mb-2 text-xs font-bold uppercase text-amo-muted">Для всего бота</div>
          <div className="mb-1 text-amo-muted">Часы работы бота</div>
          <div className="flex flex-wrap items-center gap-2">
            <select value={h.mode} onChange={(e) => setH(e.target.value === 'always' ? { mode: 'always' } : { mode: 'custom', days: [1, 2, 3, 4, 5], from: '09:00', to: '18:00' })} className="rounded-md border border-amo-border bg-white px-2 py-1.5 text-sm outline-none">
              <option value="always">Всегда</option>
              <option value="custom">По расписанию</option>
            </select>
            {h.mode === 'custom' && (
              <>
                <div className="flex overflow-hidden rounded-md border border-amo-border">
                  {DAYS.map((d, i) => {
                    const on = (h.days ?? []).includes(i + 1);
                    return (
                      <button key={d} type="button" onClick={() => setH({ ...h, days: on ? (h.days ?? []).filter((x) => x !== i + 1) : [...(h.days ?? []), i + 1].sort() })} className={clsx('px-2 py-1 text-xs', on ? 'bg-amo-blue text-white' : 'text-amo-muted hover:bg-amo-bg')}>
                        {d}
                      </button>
                    );
                  })}
                </div>
                <span className="text-amo-muted">с</span>
                <input type="time" value={h.from ?? '09:00'} onChange={(e) => setH({ ...h, from: e.target.value })} className="rounded-md border border-amo-border bg-white px-2 py-1 text-sm" />
                <span className="text-amo-muted">до</span>
                <input type="time" value={h.to ?? '18:00'} onChange={(e) => setH({ ...h, to: e.target.value })} className="rounded-md border border-amo-border bg-white px-2 py-1 text-sm" />
              </>
            )}
          </div>
          {h.mode === 'custom' && <div className="mt-1 text-xs text-amo-muted">Вне этих часов бот не запускается автоматически. Для ночного режима укажите, например, с 20:00 до 09:00.</div>}
          <label className="mt-3 flex items-start gap-2">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="mt-0.5 accent-amo-blue" />
            <span>
              Оставлять сообщение непрочитанным
              <span className="block text-xs text-amo-muted">Чаты, на которые ответил бот, останутся в «Ждут ответа» — менеджер их не пропустит.</span>
            </span>
          </label>
        </div>

        {pipelineMode && (
          <div className="rounded-lg border border-amo-blue/40 bg-amo-blue/5 p-3">
            <div className="mb-1 font-semibold">Salesbot</div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={botId ?? ''} onChange={(e) => pickBot(Number(e.target.value) || null)} className="min-w-0 flex-1 rounded-md border border-amo-border bg-white px-2.5 py-1.5 text-sm outline-none">
                <option value="">Бот не выбран</option>
                {pipelineMode.bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <span className="text-amo-muted">или</span>
              <a href={pipelineMode.newBotHref(t)} target="_blank" rel="noreferrer" className="rounded-md border border-amo-blue px-3 py-1.5 text-amo-link hover:bg-amo-blue/10">+ Создать нового бота</a>
            </div>
            <div className="mt-1 text-xs text-amo-muted">Новый бот откроется в соседней вкладке, триггер этого этапа уже будет в нём — сохраните бота там.</div>
            <label className="mt-3 flex items-start gap-2">
              <input type="checkbox" checked={applyAll} onChange={(e) => setApplyAll(e.target.checked)} className="mt-0.5 accent-amo-blue" />
              <span>
                Применить триггер ко всем сделкам в текущей стадии воронки
                <span className="block text-xs text-amo-muted">Бот сразу запустится во всех сделках, которые сейчас в этапе «{stageName}». Клиентам уйдут сообщения бота.</span>
              </span>
            </label>
          </div>
        )}

        {invalid && <div className="text-xs text-red-500">{pipelineMode && !botId ? 'Выберите бота.' : 'Выберите воронку.'}</div>}
        <div className="flex gap-2">
          <Button variant="primary" disabled={invalid} onClick={() => onSave(t, h, keep, { botId, applyAll })}>Готово</Button>
          <Button variant="ghost" onClick={onClose}>Отменить</Button>
          {trigger && <Button variant="ghost" className="ml-auto text-red-500" onClick={() => onDelete(trigger.id)}>Удалить триггер</Button>}
        </div>
      </div>
    </Modal>
  );
}
