'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import type { Automation, Stage } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { AdminOnly } from './SettingsShell';
import { Button, Checkbox, Input, Modal, Select, Textarea, Toggle, useToast } from '../ui';
import { IconRobot } from '../icons';

const COLORS = ['#99ccff', '#c1c1ff', '#ff8f92', '#ffff00', '#ffcc66', '#d6eaff', '#87f2c0', '#ccff66', '#98cbff', '#deff81', '#ebebeb', '#fffeb2', '#f9deff', '#ffc8c8', '#c1e0ff'];

export const TRIGGERS: { group: string; items: [string, string][] }[] = [
  { group: 'Триггеры воронки', items: [['on_create', 'Сразу после создания в этапе'], ['on_enter', 'Сразу после перехода в этап'], ['on_enter_or_create', 'Сразу после перехода или создания в этапе'], ['on_responsible_change', 'При смене ответственного в сделке'], ['on_invoice_added', 'При добавлении счета/покупки'], ['on_invoice_paid', 'При оплате счета/покупки']] },
  { group: 'Триггеры по времени', items: [['time_before_field', 'За N часов до даты в поле'], ['exact_time', 'Точное время'], ['daily', 'Ежедневно в']] },
  { group: 'Триггеры по действиям клиента', items: [['form_filled', 'При заполнении анкеты'], ['incoming_email', 'При входящем письме'], ['incoming_call', 'При входящем звонке'], ['site_visit', 'После захода на сайт']] },
  { group: 'Триггеры по беседам', items: [['conversation_created', 'При создании беседы входящим сообщением'], ['no_reply_hours', 'N часов с последнего входящего сообщения'], ['first_incoming', 'При первом входящем сообщении'], ['after_conversation_closed', 'После закрытия беседы']] },
];
const triggerLabel = (t: string) => TRIGGERS.flatMap((g) => g.items).find(([k]) => k === t)?.[1] ?? t;

const ACTIONS: [Automation['action'], string, string][] = [
  ['salesbot', 'Salesbot', 'bg-[#3f5a9a]'],
  ['create_task', 'Создать задачу', 'bg-amo-blue'],
  ['webhook', 'Отправить webhook', 'bg-amo-blue'],
  ['change_stage', 'Смена статуса', 'bg-amo-blue'],
  ['change_responsible', 'Сменить ответственного', 'bg-amo-blue'],
  ['send_message', 'Отправить сообщение', 'bg-amo-blue'],
  ['add_tag', 'Добавить тег', 'bg-amo-blue'],
];
const actionLabel = (a: string) => ACTIONS.find(([k]) => k === a)?.[1] ?? a;

export function PipelineSettings({ pipelineId }: { pipelineId: number }) {
  const refs = useRefs();
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [pipe, setPipe] = useState<any>(refs.pipeline(pipelineId));
  const [stages, setStages] = useState<Stage[]>([]);
  const [autos, setAutos] = useState<Automation[]>([]);
  const [salesbots, setSalesbots] = useState<{ id: number; name: string }[]>([]);
  const [editAuto, setEditAuto] = useState<Partial<Automation> | null>(null);
  const [pick, setPick] = useState<number | null | undefined>(undefined);
  const [dupOpen, setDupOpen] = useState(false);
  const [stageEdit, setStageEdit] = useState<Stage | null>(null);

  const load = useCallback(async () => {
    const supabase = sb();
    const [p, s, a, b] = await Promise.all([
      supabase.from('pipelines').select('*').eq('id', pipelineId).single(),
      supabase.from('stages').select('*').eq('pipeline_id', pipelineId).order('sort'),
      supabase.from('automations').select('*').eq('pipeline_id', pipelineId).order('sort'),
      supabase.from('salesbots').select('id,name').order('name'),
    ]);
    setPipe(p.data);
    setStages(s.data ?? []);
    setAutos(a.data ?? []);
    setSalesbots(b.data ?? []);
  }, [pipelineId]);

  useEffect(() => {
    load();
  }, [load]);

  async function savePipe(patch: any) {
    setPipe({ ...pipe, ...patch });
    await sb().from('pipelines').update(patch).eq('id', pipelineId);
    router.refresh();
  }
  async function addStage(afterSort: number) {
    const supabase = sb();
    const later = stages.filter((s) => s.sort > afterSort && s.kind === 'open');
    for (const s of later) await supabase.from('stages').update({ sort: s.sort + 1 }).eq('id', s.id);
    await supabase.from('stages').insert({ pipeline_id: pipelineId, name: 'Новый этап', color: COLORS[stages.length % COLORS.length], sort: afterSort + 1, kind: 'open' });
    load();
    router.refresh();
  }
  async function saveStage(s: Stage) {
    await sb().from('stages').update({ name: s.name, color: s.color, hint: s.hint }).eq('id', s.id);
    setStageEdit(null);
    load();
    router.refresh();
  }
  async function deleteStage(s: Stage) {
    const { count } = await sb().from('leads').select('id', { count: 'exact', head: true }).eq('stage_id', s.id).is('deleted_at', null);
    if (count) return toast(`В этапе ${count} сделок — сначала перенесите их`, true);
    if (!confirm(`Удалить этап «${s.name}»?`)) return;
    await sb().from('stages').delete().eq('id', s.id);
    setStageEdit(null);
    load();
    router.refresh();
  }
  async function move(s: Stage, dir: -1 | 1) {
    const open = stages.filter((x) => x.kind === 'open');
    const i = open.findIndex((x) => x.id === s.id);
    const other = open[i + dir];
    if (!other) return;
    await sb().from('stages').update({ sort: other.sort }).eq('id', s.id);
    await sb().from('stages').update({ sort: s.sort }).eq('id', other.id);
    load();
    router.refresh();
  }
  async function saveAuto() {
    if (!editAuto) return;
    const row = { ...editAuto, pipeline_id: pipelineId };
    const { error } = row.id ? await sb().from('automations').update(row).eq('id', row.id) : await sb().from('automations').insert(row);
    if (error) return toast(error.message, true);
    setEditAuto(null);
    load();
  }
  async function deleteAuto(id: number) {
    await sb().from('automations').delete().eq('id', id);
    setEditAuto(null);
    load();
  }
  async function deletePipeline() {
    const { count } = await sb().from('leads').select('id', { count: 'exact', head: true }).eq('pipeline_id', pipelineId).is('deleted_at', null);
    if (count) return toast(`В воронке ${count} сделок. Перенесите их или архивируйте воронку.`, true);
    if (!confirm('Удалить воронку?')) return;
    await sb().from('pipelines').delete().eq('id', pipelineId);
    router.push('/settings/pipelines');
    router.refresh();
  }

  const cols = stages.filter((s) => s.kind !== 'won' && s.kind !== 'lost' && (s.kind !== 'unsorted' || pipe?.unsorted_enabled));
  const closed = stages.filter((s) => s.kind === 'won' || s.kind === 'lost');

  return (
    <AdminOnly>
      <div className="flex h-screen flex-col">
        <div className="flex h-16 shrink-0 items-center border-b bg-white">
          <div className="flex w-[300px] items-center gap-2 border-r px-6">
            <select className="flex-1 bg-transparent font-bold uppercase outline-none" value={pipelineId} onChange={(e) => router.push(`/settings/pipelines/${e.target.value}`)}>
              {refs.pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="flex flex-1 items-center gap-3 px-6">
            <Input className="w-64" value={pipe?.name ?? ''} onChange={(e) => setPipe({ ...pipe, name: e.target.value })} onBlur={(e) => savePipe({ name: e.target.value })} />
            <Checkbox label="Основная" checked={!!pipe?.is_main} onChange={(e) => savePipe({ is_main: e.target.checked })} />
            <Checkbox label="Архив" checked={!!pipe?.is_archive} onChange={(e) => savePipe({ is_archive: e.target.checked })} />
          </div>
          <Link href={`/leads/pipeline/${pipelineId}`} className="px-4 text-sm text-amo-muted">Выйти</Link>
          <Button variant="ghost" className="mr-4 text-red-500" onClick={deletePipeline}>Удалить воронку</Button>
        </div>
        <div className="flex flex-1 overflow-hidden">
          <div className="w-[300px] shrink-0 space-y-3 overflow-y-auto border-r bg-amo-bg p-6">
            <div className="text-xs font-bold uppercase">Источники сделок</div>
            <div className="rounded border bg-white p-4">
              <div className="flex items-center justify-between font-semibold">
                Неразобранное <Toggle checked={!!pipe?.unsorted_enabled} onChange={(v) => savePipe({ unsorted_enabled: v })} />
              </div>
              <p className="text-xs text-amo-muted">Поступившие запросы в виде заявок в статусе «Неразобранное»</p>
            </div>
            <div className="rounded border bg-white p-4">
              <div className="font-semibold">Контроль дублей</div>
              <p className="text-xs text-amo-muted">Установите способ проверки и обработки входящих заявок на дубли</p>
              <button onClick={() => setDupOpen(true)} className="link mt-1 text-sm">Настроить правила</button>
            </div>
            <Link href="/settings/communications" className="block rounded border bg-white p-4 text-sm hover:bg-gray-50">
              + Добавить источник (WhatsApp, Telegram, форма, API)
            </Link>
          </div>
          <div className="scroll-x flex flex-1">
            {cols.map((s, i) => {
              const list = autos.filter((a) => a.stage_id === s.id);
              return (
                <div key={s.id} className="flex w-[300px] shrink-0 flex-col border-r bg-white">
                  <div className="relative border-b px-3 pb-2 pt-3 text-center">
                    {s.kind === 'open' ? (
                      <input
                        key={s.id + s.name}
                        defaultValue={s.name}
                        onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && saveStage({ ...s, name: e.target.value.trim() })}
                        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                        className="w-full truncate rounded bg-transparent text-center text-xs font-bold uppercase tracking-wide outline-none hover:bg-gray-50 focus:bg-gray-50"
                      />
                    ) : (
                      <div className="w-full truncate text-xs font-bold uppercase tracking-wide">{s.name}</div>
                    )}
                    <div className="mt-2 h-[3px]" style={{ background: s.color }} />
                    {s.kind === 'open' && (
                      <button onClick={() => addStage(s.sort)} title="Добавить этап" className="absolute -right-3 top-6 z-10 h-6 w-6 rounded-full border bg-white text-amo-muted hover:text-amo-blue">
                        +
                      </button>
                    )}
                    {s.kind === 'open' && (
                      <div className="mt-1 flex justify-center gap-3 text-xs text-amo-muted">
                        <button onClick={() => move(s, -1)} disabled={i <= 1}>◀</button>
                        <button onClick={() => setStageEdit({ ...s })} className="link">{s.hint ? 'Цвет, подсказки' : 'Добавить подсказки'}</button>
                        <button onClick={() => move(s, 1)}>▶</button>
                      </div>
                    )}
                  </div>
                  <div className="flex-1 space-y-1 overflow-y-auto bg-amo-bg/50 p-1">
                    {list.map((a) => (
                      <button key={a.id} onClick={() => setEditAuto(a)} className={clsx('flex w-full items-start gap-2 rounded p-2 text-left text-xs', a.is_active ? 'bg-sky-100' : 'bg-gray-100 opacity-60')}>
                        <IconRobot size={20} className="shrink-0 text-sky-600" />
                        <span>
                          <span className="text-amo-muted">{triggerLabel(a.trigger)}{a.delay_minutes ? ` (+${a.delay_minutes} мин)` : ''}</span>
                          <br />
                          <b>
                            {actionLabel(a.action)}
                            {a.action === 'salesbot' && ': ' + (salesbots.find((b) => b.id === Number(a.params.salesbot_id))?.name ?? '')}
                            {a.action === 'change_stage' && ': ' + (refs.stage(Number(a.params.stage_id))?.name ?? '')}
                          </b>
                        </span>
                      </button>
                    ))}
                    <button onClick={() => setPick(s.id)} className="w-full rounded border border-dashed py-3 text-sm text-amo-muted hover:bg-white">
                      ⊕ Добавить триггер
                    </button>
                  </div>
                </div>
              );
            })}
            {closed.map((s) => (
              <div key={s.id} className="flex w-[260px] shrink-0 flex-col border-r bg-white">
                <div className="border-b px-3 pb-2 pt-3 text-center">
                  <div className="text-xs font-bold uppercase">{s.name}</div>
                  <div className="mt-2 h-[3px]" style={{ background: s.color }} />
                </div>
                <div className="flex-1 space-y-1 p-1">
                  {autos.filter((a) => a.stage_id === s.id).map((a) => (
                    <button key={a.id} onClick={() => setEditAuto(a)} className="w-full rounded bg-sky-100 p-2 text-left text-xs">
                      {triggerLabel(a.trigger)}<br /><b>{actionLabel(a.action)}</b>
                    </button>
                  ))}
                  <button onClick={() => setPick(s.id)} className="w-full rounded border border-dashed py-3 text-sm text-amo-muted">⊕ Добавить триггер</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Modal open={pick !== undefined} onClose={() => setPick(undefined)} title="Добавить триггер" width={720}>
        <div className="grid grid-cols-3 gap-3">
          {ACTIONS.map(([k, l, cls]) => (
            <button key={k} onClick={() => { setEditAuto({ stage_id: pick ?? null, action: k, trigger: 'on_enter', delay_minutes: 0, conditions: [], params: {}, works: 'always', is_active: true }); setPick(undefined); }} className={clsx('flex h-28 flex-col items-center justify-center rounded text-white hover:brightness-110', cls)}>
              <span className="text-3xl">{k === 'salesbot' ? '🤖' : k === 'webhook' ? 'API' : k === 'create_task' ? '⊕' : k === 'change_stage' ? '⇄' : k === 'change_responsible' ? '👥' : k === 'add_tag' ? '#' : '✉'}</span>
              <span className="mt-2 rounded border border-white/40 px-3 py-1 text-sm">+ {l}</span>
            </button>
          ))}
        </div>
      </Modal>

      <AutomationModal auto={editAuto} setAuto={setEditAuto} onSave={saveAuto} onDelete={deleteAuto} stages={stages} salesbots={salesbots} />

      <Modal open={!!stageEdit} onClose={() => setStageEdit(null)} title="Этап">
        {stageEdit && (
          <div className="space-y-3">
            <Input value={stageEdit.name} onChange={(e) => setStageEdit({ ...stageEdit, name: e.target.value })} />
            <div className="flex flex-wrap gap-2">
              {COLORS.map((c) => (
                <button key={c} onClick={() => setStageEdit({ ...stageEdit, color: c })} className={clsx('h-7 w-7 rounded', stageEdit.color === c && 'ring-2 ring-amo-blue')} style={{ background: c }} />
              ))}
            </div>
            <Textarea rows={4} placeholder="Подсказки для менеджера на этом этапе" value={stageEdit.hint ?? ''} onChange={(e) => setStageEdit({ ...stageEdit, hint: e.target.value })} />
            <div className="flex gap-2">
              <Button variant="primary" onClick={() => saveStage(stageEdit)}>Сохранить</Button>
              <Button variant="ghost" className="text-red-500" onClick={() => deleteStage(stageEdit)}>Удалить этап</Button>
            </div>
          </div>
        )}
      </Modal>

      <DuplicatesModal open={dupOpen} onClose={() => setDupOpen(false)} />
      {toastNode}
    </AdminOnly>
  );
}

function AutomationModal({ auto, setAuto, onSave, onDelete, stages, salesbots }: { auto: Partial<Automation> | null; setAuto: (a: Partial<Automation> | null) => void; onSave: () => void; onDelete: (id: number) => void; stages: Stage[]; salesbots: { id: number; name: string }[] }) {
  const refs = useRefs();
  if (!auto) return null;
  const p = auto.params ?? {};
  const setP = (k: string, v: unknown) => setAuto({ ...auto, params: { ...p, [k]: v } });
  const conds = auto.conditions ?? [];
  return (
    <Modal open onClose={() => setAuto(null)} title={actionLabel(auto.action ?? '')} width={640}>
      <div className="space-y-4">
        <div className="rounded bg-gray-50 p-3">
          <div className="mb-2 text-sm">Для всех сделок, у которых:</div>
          {conds.map((c, i) => (
            <div key={i} className="mb-2 flex gap-2">
              <Select value={c.field} onChange={(e) => { const n = [...conds]; n[i] = { ...c, field: e.target.value }; setAuto({ ...auto, conditions: n }); }} options={[['price', 'Бюджет'], ['responsible_id', 'Ответственный'], ['tag', 'Тег'], ['source_id', 'Источник'], ...refs.fieldsOf('lead').map((f) => ['custom.' + (f.code ?? f.id), f.name] as [string, string])]} />
              <Select className="w-36" value={c.op} onChange={(e) => { const n = [...conds]; n[i] = { ...c, op: e.target.value }; setAuto({ ...auto, conditions: n }); }} options={[['eq', '='], ['neq', '≠'], ['gt', '>'], ['lt', '<'], ['contains', 'содержит'], ['empty', 'пусто'], ['not_empty', 'не пусто']]} />
              <Input value={c.value} onChange={(e) => { const n = [...conds]; n[i] = { ...c, value: e.target.value }; setAuto({ ...auto, conditions: n }); }} />
              <button onClick={() => setAuto({ ...auto, conditions: conds.filter((_, j) => j !== i) })}>×</button>
            </div>
          ))}
          <button className="text-sm text-amo-link" onClick={() => setAuto({ ...auto, conditions: [...conds, { field: 'price', op: 'gt', value: '' }] })}>+ Добавить условие</button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select className="rounded border px-2 py-1.5 text-sm" value={auto.trigger} onChange={(e) => setAuto({ ...auto, trigger: e.target.value })}>
            {TRIGGERS.map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.items.map(([k, l]) => <option key={k} value={k}>Выполнить: {l}</option>)}
              </optgroup>
            ))}
          </select>
          <div className="flex items-center gap-2 text-sm">
            Задержка
            <Input type="number" className="w-24" value={auto.delay_minutes ?? 0} onChange={(e) => setAuto({ ...auto, delay_minutes: Number(e.target.value) })} />
            мин
          </div>
          {['time_before_field', 'exact_time', 'daily', 'no_reply_hours'].includes(auto.trigger ?? '') && (
            <div className="col-span-2 grid grid-cols-2 gap-2">
              {auto.trigger === 'time_before_field' && (
                <>
                  <Input type="number" placeholder="Часов до" value={String(p.hours ?? '')} onChange={(e) => setP('hours', Number(e.target.value))} />
                  <Select value={String(p.date_field ?? '')} onChange={(e) => setP('date_field', e.target.value)} placeholder="Поле с датой" options={refs.fieldsOf('lead').filter((f) => f.type.startsWith('date') || f.type === 'birthday').map((f) => [f.code ?? String(f.id), f.name])} />
                </>
              )}
              {auto.trigger === 'exact_time' && <Input type="datetime-local" value={String(p.at ?? '')} onChange={(e) => setP('at', e.target.value)} />}
              {auto.trigger === 'daily' && <Input type="time" value={String(p.time ?? '10:00')} onChange={(e) => setP('time', e.target.value)} />}
              {auto.trigger === 'no_reply_hours' && <Input type="number" placeholder="Часов без ответа" value={String(p.hours ?? '')} onChange={(e) => setP('hours', Number(e.target.value))} />}
            </div>
          )}
        </div>

        {auto.action === 'salesbot' && (
          <Select value={String(p.salesbot_id ?? '')} onChange={(e) => setP('salesbot_id', Number(e.target.value))} placeholder="Выберите бота" options={salesbots.map((b) => [b.id, b.name])} />
        )}
        {(auto.action === 'send_message') && <Textarea rows={3} placeholder="Текст сообщения клиенту" value={String(p.text ?? '')} onChange={(e) => setP('text', e.target.value)} />}
        {auto.action === 'create_task' && (
          <div className="grid grid-cols-2 gap-2">
            <Select value={String(p.type_id ?? '')} onChange={(e) => setP('type_id', Number(e.target.value))} options={refs.taskTypes.map((t) => [t.id, t.name])} />
            <Input type="number" placeholder="Срок, минут" value={String(p.due_minutes ?? 60)} onChange={(e) => setP('due_minutes', Number(e.target.value))} />
            <Select value={String(p.user_id ?? '')} onChange={(e) => setP('user_id', e.target.value)} placeholder="Ответственный по сделке" options={refs.profiles.map((u) => [u.id, u.full_name])} />
            <Input placeholder="Текст задачи" value={String(p.text ?? '')} onChange={(e) => setP('text', e.target.value)} />
          </div>
        )}
        {auto.action === 'webhook' && <Input placeholder="https://..." value={String(p.url ?? '')} onChange={(e) => setP('url', e.target.value)} />}
        {auto.action === 'change_stage' && (
          <Select value={String(p.stage_id ?? '')} onChange={(e) => setP('stage_id', Number(e.target.value))} placeholder="Этап" options={refs.stages.map((s) => [s.id, `${refs.pipeline(s.pipeline_id)?.name} → ${s.name}`])} />
        )}
        {auto.action === 'change_responsible' && (
          <Select value={String(p.user_id ?? '')} onChange={(e) => setP('user_id', e.target.value)} placeholder="Новый ответственный" options={[['round_robin', 'По очереди (распределение)'], ...refs.profiles.filter((u) => u.is_active).map((u) => [u.id, u.full_name] as [string, string])]} />
        )}
        {auto.action === 'add_tag' && <Input placeholder="Тег" value={String(p.tag ?? '')} onChange={(e) => setP('tag', e.target.value)} />}

        <div className="grid grid-cols-2 gap-2">
          <Select value={auto.works ?? 'always'} onChange={(e) => setAuto({ ...auto, works: e.target.value })} options={[['always', 'Работает: Всегда'], ['work_hours', 'Работает: В рабочее время (09–18)']]} />
          <Select value={String(auto.stage_id ?? '')} onChange={(e) => setAuto({ ...auto, stage_id: e.target.value ? Number(e.target.value) : null })} options={stages.map((s) => [s.id, 'Этап: ' + s.name])} />
        </div>
        <Checkbox label="Активен" checked={auto.is_active ?? true} onChange={(e) => setAuto({ ...auto, is_active: e.target.checked })} />
        <div className="flex gap-2">
          <Button variant="primary" onClick={onSave}>Готово</Button>
          <Button variant="ghost" onClick={() => setAuto(null)}>Отмена</Button>
          {auto.id && <Button variant="ghost" className="ml-auto text-red-500" onClick={() => onDelete(auto.id!)}>Удалить</Button>}
        </div>
      </div>
    </Modal>
  );
}

function DuplicatesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const refs = useRefs();
  const [s, setS] = useState<any>(null);
  const [channels, setChannels] = useState<any[]>([]);
  const [tab, setTab] = useState<'sources' | 'rules'>('sources');
  useEffect(() => {
    if (!open) return;
    sb().from('duplicate_settings').select('*').eq('id', 1).single().then(({ data }: any) => setS(data));
    sb().from('channels').select('*').then(({ data }: any) => setChannels(data ?? []));
  }, [open]);
  async function save() {
    await sb().from('duplicate_settings').update(s).eq('id', 1);
    onClose();
  }
  if (!s) return null;
  return (
    <Modal open={open} onClose={onClose} title="Контроль дублей" width={720}>
      <div className="mb-4 flex gap-4 text-sm">
        <button onClick={() => setTab('sources')} className={tab === 'sources' ? 'border-b-2 border-amo-blue font-semibold' : 'text-amo-muted'}>Источники</button>
        <button onClick={() => setTab('rules')} className={tab === 'rules' ? 'border-b-2 border-amo-blue font-semibold' : 'text-amo-muted'}>Настройка правил</button>
      </div>
      {tab === 'sources' ? (
        <div className="space-y-2">
          <Toggle checked={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} label="Включить контроль дублей" />
          <p className="text-sm text-amo-muted">Выберите источники, для которых будут работать правила проверки входящих заявок на дубли. По умолчанию создаются новые сделки.</p>
          {channels.map((c) => (
            <label key={c.id} className="flex items-center justify-between rounded border p-3">
              <span>{c.name} <span className="text-xs text-amo-muted">({c.kind})</span></span>
              <Toggle checked={s.channel_ids.includes(c.id)} onChange={(v) => setS({ ...s, channel_ids: v ? [...s.channel_ids, c.id] : s.channel_ids.filter((x: number) => x !== c.id) })} />
            </label>
          ))}
          {channels.length === 0 && <div className="text-sm text-amo-muted">Каналы не подключены</div>}
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <div className="font-semibold">Выбор параметров</div>
          <Checkbox label="Совпадение номеров телефонов" checked={s.match_phone} onChange={(e) => setS({ ...s, match_phone: e.target.checked })} />
          <Checkbox label="Совпадение email-адресов" checked={s.match_email} onChange={(e) => setS({ ...s, match_email: e.target.checked })} />
          <div className="font-semibold">Воронки, в которых ищутся дубли</div>
          <div className="flex flex-wrap gap-3">
            {refs.pipelines.map((p) => (
              <Checkbox key={p.id} label={p.name} checked={s.pipeline_ids.length === 0 || s.pipeline_ids.includes(p.id)} onChange={(e) => {
                const all = s.pipeline_ids.length ? s.pipeline_ids : refs.pipelines.map((x) => x.id);
                setS({ ...s, pipeline_ids: e.target.checked ? [...all, p.id] : all.filter((x: number) => x !== p.id) });
              }} />
            ))}
          </div>
          <div className="font-semibold">При конфликте данных сделки и входящей заявки</div>
          <label className="flex items-center gap-2"><input type="radio" checked={s.on_conflict === 'update_from_incoming'} onChange={() => setS({ ...s, on_conflict: 'update_from_incoming' })} /> Обновить данными из входящей заявки</label>
          <label className="flex items-center gap-2"><input type="radio" checked={s.on_conflict === 'keep_current'} onChange={() => setS({ ...s, on_conflict: 'keep_current' })} /> Оставить данные текущей сделки</label>
          <div className="font-semibold">При обнаружении нескольких дублей</div>
          <Select value={s.multi_dupes} onChange={(e) => setS({ ...s, multi_dupes: e.target.value })} options={[['update_newest', 'Обновить самую новую сделку'], ['update_oldest', 'Обновить самую старую сделку'], ['create_new', 'Создать новую сделку']]} />
          <Checkbox label="После объединения: создать задачу" checked={s.create_task} onChange={(e) => setS({ ...s, create_task: e.target.checked })} />
        </div>
      )}
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={save}>Сохранить</Button>
        <Button variant="ghost" onClick={onClose}>Отменить</Button>
      </div>
    </Modal>
  );
}
