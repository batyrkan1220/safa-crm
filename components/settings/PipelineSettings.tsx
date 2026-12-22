'use client';
import { DatePicker } from '../DateRangePicker';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { amoConfirm } from '@/lib/confirm';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { editable } from '@/lib/crud';
import type { Automation, Stage } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { AdminOnly } from './SettingsShell';
import { Button, Checkbox, Input, Modal, Select, Textarea, Toggle, useToast } from '../ui';
import { IconRobot } from '../icons';
import { TriggerModal, type BotLite } from '../salesbot/TriggerModal';
import { trigStages, type Trigger } from '@/lib/bots/engine';

/** Воронкадағы Salesbot карточкасындағы қысқа атаулар */
const BOT_TRIG: Record<string, string> = {
  stage_enter: 'После перехода в этап',
  stage_create: 'После создания в этапе',
  stage_enter_or_create: 'После перехода или создания в этапе',
  responsible_change: 'При смене ответственного',
  conversation_created: 'При создании беседы',
  first_message_of_day: 'Первое сообщение за день',
  incoming_message: 'Каждое входящее сообщение',
};
type BotRow = BotLite & { is_active: boolean; triggers: Trigger[] };


export const TRIGGERS: { group: string; items: [string, string][] }[] = [
  { group: 'Триггеры воронки', items: [['on_create', 'Сразу после создания в этапе'], ['on_enter', 'Сразу после перехода в этап'], ['on_enter_or_create', 'Сразу после перехода или создания в этапе'], ['on_responsible_change', 'При смене ответственного в сделке'], ['on_invoice_added', 'При добавлении счета/покупки'], ['on_invoice_paid', 'При оплате счета/покупки']] },
  { group: 'Триггеры по времени', items: [['time_before_field', 'За N часов до даты в поле'], ['exact_time', 'Точное время'], ['daily', 'Ежедневно в']] },
  { group: 'Триггеры по действиям клиента', items: [['form_filled', 'При заполнении анкеты'], ['incoming_email', 'При входящем письме'], ['incoming_call', 'При входящем звонке'], ['site_visit', 'После захода на сайт']] },
  { group: 'Триггеры по беседам', items: [['conversation_created', 'При создании беседы входящим сообщением'], ['no_reply_hours', 'N часов с последнего входящего сообщения'], ['first_incoming', 'При первом входящем сообщении']] },
];
const triggerLabel = (t: string) => TRIGGERS.flatMap((g) => g.items).find(([k]) => k === t)?.[1] ?? t;

const ACTIONS: [Automation['action'], string, string][] = [
  ['salesbot', 'Salesbot', 'bg-[#3f5a9a]'],
  ['webhook', 'Отправить webhook', 'bg-amo-blue'],
  ['change_stage', 'Смена статуса', 'bg-amo-blue'],
  ['change_responsible', 'Сменить ответственного', 'bg-amo-blue'],
  ['send_message', 'Отправить сообщение', 'bg-amo-blue'],
  ['add_tag', 'Добавить тег', 'bg-amo-blue'],
];
const actionLabel = (a: string) => ACTIONS.find(([k]) => k === a)?.[1] ?? a;

// Әр этапқа анық ажыратылатын түстер (көршілес түстер бір-біріне ұқсамайды); қара мәтін оқылады
const AMO_COLORS = ['#7dd3fc', '#fcd34d', '#c4b5fd', '#bef264', '#fda4af', '#5eead4', '#fdba74', '#a5b4fc', '#6ee7b7', '#f0abfc', '#fde047', '#93c5fd', '#f9a8d4', '#67e8f9', '#d8b4fe', '#86efac', '#4ade80', '#f87171', '#fca5a5', '#cbd5e1', '#e5e7eb'];

type DraftStage = Stage & { _new?: boolean; _deleted?: boolean };

export function PipelineSettings({ pipelineId }: { pipelineId: number }) {
  const refs = useRefs();
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [pipe, setPipe] = useState<any>(refs.pipeline(pipelineId));
  const [stages, setStages] = useState<DraftStage[]>([]);
  const [dirty, setDirty] = useState(false);
  const [autos, setAutos] = useState<Automation[]>([]);
  const [salesbots, setSalesbots] = useState<BotRow[]>([]);
  // Salesbot триггері: бот.triggers ішінде сақталады (бот конструкторымен бір жерде)
  const [botTrig, setBotTrig] = useState<{ stageId: number; botId: number | null; trigger: Trigger | null } | null>(null);
  const [editAuto, setEditAuto] = useState<Partial<Automation> | null>(null);
  const [pick, setPick] = useState<number | null | undefined>(undefined);
  const [dupOpen, setDupOpen] = useState(false);
  const [hintEdit, setHintEdit] = useState<DraftStage | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [colorFor, setColorFor] = useState<number | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [moveDeals, setMoveDeals] = useState<{ stage: DraftStage; count: number } | null>(null);
  const [moveTarget, setMoveTarget] = useState<number | null>(null);
  const [pipesOpen, setPipesOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const supabase = sb();
    const [p, s, a, b] = await Promise.all([
      supabase.from('pipelines').select('*').eq('id', pipelineId).single(),
      supabase.from('stages').select('*').eq('pipeline_id', pipelineId).order('sort'),
      supabase.from('automations').select('*').eq('pipeline_id', pipelineId).neq('action', 'create_task').order('sort'),
      supabase.from('salesbots').select('id,name,is_active,triggers,hours,keep_unread').order('name'),
    ]);
    setPipe(p.data);
    setStages(s.data ?? []);
    setAutos(a.data ?? []);
    setSalesbots(b.data ?? []);
    setDirty(false);
  }, [pipelineId]);

  useEffect(() => {
    load();
  }, [load]);

  const loadBots = useCallback(async () => {
    const { data } = await sb().from('salesbots').select('id,name,is_active,triggers,hours,keep_unread').order('name');
    setSalesbots(data ?? []);
  }, []);
  // Жаңа бот басқа қойындыда жасалып оралғанда тізім жаңарады
  useEffect(() => {
    const h = () => document.visibilityState === 'visible' && loadBots();
    document.addEventListener('visibilitychange', h);
    return () => document.removeEventListener('visibilitychange', h);
  }, [loadBots]);

  function openBotTrig(stageId: number, botId: number | null, trigger: Trigger | null) {
    if (stageId < 0) return toast('Сначала сохраните новый этап', true);
    setBotTrig({ stageId, botId, trigger });
  }
  async function saveBotTrig(t: Trigger, hours: any, keep: boolean, extra: { botId: number | null; applyAll: boolean }) {
    if (!botTrig || !extra.botId) return;
    const supabase = sb();
    // Басқа ботқа ауыстырылса — бұрынғы боттан алып тастау
    if (botTrig.botId && botTrig.botId !== extra.botId) {
      const prev = salesbots.find((b) => b.id === botTrig.botId);
      if (prev) await ok(supabase.from('salesbots').update({ triggers: (prev.triggers ?? []).filter((x) => x.id !== t.id) }).eq('id', prev.id));
    }
    const bot = salesbots.find((b) => b.id === extra.botId);
    const list = bot?.triggers ?? [];
    const triggers = list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t];
    try {
      await ok(supabase.from('salesbots').update({ triggers, hours, keep_unread: keep, updated_at: new Date().toISOString() }).eq('id', extra.botId));
    } catch { return; }
    setBotTrig(null);
    await loadBots();
    if (extra.applyAll) {
      const r = await fetch('/api/bots/apply-stage', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bot_id: extra.botId, stage_id: botTrig.stageId, trigger_id: t.id }) });
      const j = await r.json().catch(() => ({}));
      toast(r.ok ? `Бот запущен в сделках этапа: ${j.count ?? 0}` : j.error ?? 'Не удалось применить ко всем сделкам', !r.ok);
    } else toast('Триггер сохранён');
  }
  async function deleteBotTrig(tid: string) {
    if (!botTrig?.botId) return setBotTrig(null);
    const bot = salesbots.find((b) => b.id === botTrig.botId);
    if (bot) await ok(sb().from('salesbots').update({ triggers: (bot.triggers ?? []).filter((x) => x.id !== tid) }).eq('id', bot.id));
    setBotTrig(null);
    loadBots();
  }
  // Нақты этапқа, не «Любой этап» (осы воронка немесе кез келген воронка) триггерлері — бәрі көрінеді
  const botCards = (stageId: number) =>
    salesbots.flatMap((b) => (b.triggers ?? []).filter((t) => { const sts = trigStages(t); return sts.length ? sts.includes(stageId) : !t.pipeline_id || t.pipeline_id === pipelineId; }).map((t) => (
      <button key={b.id + t.id} onClick={() => openBotTrig(stageId, b.id, t)} className={clsx('flex w-full items-start gap-2 rounded p-2 text-left text-xs text-white', b.is_active ? 'bg-[#3f5a9a]' : 'bg-[#3f5a9a]/50')}>
        <IconRobot size={20} className="shrink-0" />
        <span className="min-w-0">
          <span className="text-white/70">{BOT_TRIG[t.type] ?? t.type}{t.delay_min ? ` (+${t.delay_min} мин)` : ''}{t.conds?.length ? ' · с условиями' : ''}{!trigStages(t).length ? (t.pipeline_id ? ' · все этапы' : ' · все воронки') : trigStages(t).length > 1 ? ` · ${trigStages(t).length} этапа` : ''}{t.channels?.length ? ` · ${t.channels.length} ном.` : ''}</span>
          <br />
          <b className="break-words">Запуск Salesbot: {b.name}</b>
          {!b.is_active && <span className="block text-white/60">бот выключен</span>}
        </span>
      </button>
    )));

  // Сақталмаған өзгеріспен шығуды ескерту
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const patchStage = (id: number, p: Partial<DraftStage>) => {
    setStages((list) => list.map((s) => (s.id === id ? { ...s, ...p } : s)));
    setDirty(true);
  };

  function addStageAfter(idx: number) {
    const open = visible();
    const after = open[idx];
    const id = -Date.now();
    const used = new Set(stages.map((s) => s.color));
    const color = AMO_COLORS.find((c) => !used.has(c)) ?? AMO_COLORS[stages.length % AMO_COLORS.length];
    const ns: DraftStage = { id, pipeline_id: pipelineId, name: '', color, sort: (after?.sort ?? 0) + 0.5, kind: 'open', hint: null, _new: true };
    setStages((list) => [...list, ns].sort((a, b) => a.sort - b.sort));
    setActive(id);
    setDirty(true);
  }

  async function removeStage(s: DraftStage) {
    if (s._new) {
      setStages((l) => l.filter((x) => x.id !== s.id));
      return;
    }
    const { count } = await sb().from('leads').select('id', { count: 'exact', head: true }).eq('stage_id', s.id).is('deleted_at', null);
    if (count) {
      setMoveTarget(visible().find((x) => x.id !== s.id)?.id ?? null);
      setMoveDeals({ stage: s, count });
      return;
    }
    patchStage(s.id, { _deleted: true });
  }

  function onDrop(target: DraftStage) {
    if (!dragId || dragId === target.id) return;
    const open = visible().filter((s) => s.kind === 'open');
    const from = open.findIndex((s) => s.id === dragId);
    const to = open.findIndex((s) => s.id === target.id);
    if (from < 0 || to < 0) return;
    const moved = [...open];
    const [x] = moved.splice(from, 1);
    moved.splice(to, 0, x);
    const sorts = new Map(moved.map((s, i) => [s.id, i + 1]));
    setStages((l) => l.map((s) => (sorts.has(s.id) ? { ...s, sort: sorts.get(s.id)! } : s)).sort((a, b) => a.sort - b.sort));
    setDirty(true);
    setDragId(null);
  }

  async function saveAll() {
    setSaving(true);
    const supabase = sb();
    try {
      // Атау тек воронкалар мәзірінде өзгереді — мұнда тек баптау сақталады (ескі атауды қайта жазбау үшін)
      await ok(supabase.from('pipelines').update({ unsorted_enabled: pipe.unsorted_enabled }).eq('id', pipelineId));
      const open = stages.filter((s) => !s._deleted && s.kind === 'open').sort((a, b) => a.sort - b.sort);
      for (const [i, s] of open.entries()) {
        const row = { name: s.name.trim() || 'Новый этап', color: s.color, hint: s.hint, sort: i + 1 };
        if (s._new) await supabase.from('stages').insert({ ...row, pipeline_id: pipelineId, kind: 'open' });
        else await supabase.from('stages').update(row).eq('id', s.id);
      }
      for (const s of stages.filter((x) => x.kind !== 'open' && !x._new)) await supabase.from('stages').update({ name: s.name, color: s.color }).eq('id', s.id);
      for (const s of stages.filter((x) => x._deleted && !x._new)) {
        // «Удаленные» сделкалар да этапқа байланысқан — этап өшпей тұрып бірінші этапқа көшіріледі (сделка жоғалмайды)
        const firstOpen = (await supabase.from('stages').select('id').eq('pipeline_id', pipelineId).eq('kind', 'open').neq('id', s.id).order('sort').limit(1).maybeSingle()).data?.id;
        if (firstOpen) {
          const mv = await supabase.from('leads').update({ stage_id: firstOpen }).eq('stage_id', s.id);
          if (mv.error) throw mv.error;
        }
        const { error } = await supabase.from('stages').delete().eq('id', s.id);
        if (error) throw error;
      }
      toast('Сохранено');
      await load();
      router.refresh();
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setSaving(false);
    }
  }

  async function confirmMoveDeals() {
    if (!moveDeals || !moveTarget) return;
    const { error } = await sb().from('leads').update({ stage_id: moveTarget }).eq('stage_id', moveDeals.stage.id);
    if (error) return toast(error.message, true);
    patchStage(moveDeals.stage.id, { _deleted: true });
    setMoveDeals(null);
  }

  async function saveAuto() {
    if (!editAuto) return;
    if (editAuto.stage_id && editAuto.stage_id < 0) return toast('Сначала сохраните новый этап', true);
    const row = { ...editAuto, pipeline_id: pipelineId };
    const { error } = row.id ? await sb().from('automations').update(editable(row)).eq('id', row.id) : await sb().from('automations').insert(editable(row));
    if (error) return toast(error.message, true);
    setEditAuto(null);
    const { data } = await sb().from('automations').select('*').eq('pipeline_id', pipelineId).neq('action', 'create_task').order('sort');
    setAutos(data ?? []);
  }
  async function deleteAuto(id: number) {
    await ok(sb().from('automations').delete().eq('id', id));
    setEditAuto(null);
    setAutos((a) => a.filter((x) => x.id !== id));
  }

  function visible() {
    return stages.filter((s) => !s._deleted && s.kind !== 'won' && s.kind !== 'lost' && (s.kind !== 'unsorted' || pipe?.unsorted_enabled));
  }
  const cols = visible();
  const closed = stages.filter((s) => s.kind === 'won' || s.kind === 'lost');

  const header = (s: DraftStage, i: number) => {
    const editable = s.kind !== 'unsorted';
    const isActive = active === s.id;
    return (
      <div
        className={clsx('group relative border-b px-3 pb-2 pt-3 text-center', dragId === s.id && 'opacity-40')}
        onDragOver={(e) => s.kind === 'open' && e.preventDefault()}
        onDrop={() => onDrop(s)}
      >
        <div className="flex items-center gap-1">
          {editable ? (
            <input
              autoFocus={isActive && s._new}
              value={s.name}
              placeholder="Название этапа"
              onFocus={() => setActive(s.id)}
              onChange={(e) => patchStage(s.id, { name: e.target.value })}
              className="min-w-0 flex-1 truncate rounded bg-transparent text-center text-xs font-bold uppercase tracking-wide outline-none focus:bg-gray-50"
            />
          ) : (
            <div className="flex-1 truncate text-xs font-bold uppercase tracking-wide">{s.name}</div>
          )}
          {s.kind === 'open' && (
            <span className={clsx('flex items-center gap-1.5', isActive ? 'flex' : 'hidden group-hover:flex')}>
              <button title="Удалить этап" onClick={() => removeStage(s)} className="text-red-500">🗑</button>
              <button title="Цвет" onClick={() => setColorFor(colorFor === s.id ? null : s.id)} className="h-3.5 w-3.5 rounded-full border border-black/10" style={{ background: s.color }} />
              <span draggable onDragStart={() => setDragId(s.id)} onDragEnd={() => setDragId(null)} title="Перетащите, чтобы изменить порядок" className="cursor-grab text-amo-muted">⠿</span>
            </span>
          )}
        </div>
        <div className="mt-2 h-[3px]" style={{ background: s.color }} />
        {colorFor === s.id && (
          <div className="absolute right-0 top-9 z-40 grid w-[176px] grid-cols-7 gap-1 rounded border bg-white p-2 shadow-lg">
            {AMO_COLORS.map((c) => (
              <button key={c} onClick={() => { patchStage(s.id, { color: c }); setColorFor(null); }} className={clsx('h-5 w-5 rounded-full border border-black/10', s.color === c && 'ring-2 ring-amo-blue')} style={{ background: c }} />
            ))}
          </div>
        )}
        {(s.kind === 'open' || s.kind === 'unsorted') && (
          <button onClick={() => addStageAfter(i)} title="Добавить этап" className="absolute -right-3 top-[22px] z-10 flex h-6 w-6 items-center justify-center rounded-full border bg-white text-amo-muted hover:text-amo-blue">
            +
          </button>
        )}
        {s.kind === 'open' && (
          <button onClick={() => setHintEdit(s)} className="mt-1 text-xs text-amo-link underline">
            {s.hint ? 'Подсказки' : 'Добавить подсказки'}
          </button>
        )}
      </div>
    );
  };

  return (
    <AdminOnly>
      <div className="flex h-screen flex-col" onClick={(e) => (e.target as HTMLElement).closest('.group') || (setActive(null), setColorFor(null))}>
        <div className="flex h-16 shrink-0 items-center border-b bg-white">
          <div className="relative flex w-[300px] items-center border-r px-6">
            <button onClick={() => setPipesOpen((o) => !o)} className="flex flex-1 items-center justify-between font-bold uppercase">
              {pipe?.name} <span className="text-amo-muted">▾</span>
            </button>
            {pipesOpen && <PipelinesMenu currentId={pipelineId} onClose={() => setPipesOpen(false)} onRenamed={(id, name) => id === pipelineId && setPipe((p: any) => ({ ...p, name }))} />}
          </div>
          <div className="flex-1" />
          {dirty && <span className="mr-4 text-xs text-amber-600">Есть несохраненные изменения</span>}
          <button onClick={async () => { if (!dirty || (await amoConfirm('Выйти без сохранения?', 'Выйти'))) router.push(`/leads/pipeline/${pipelineId}`); }} className="px-4 text-sm text-amo-muted hover:text-amo-text">Выйти</button>
          <Button className="mr-4" variant={dirty ? 'primary' : 'default'} disabled={saving} onClick={saveAll}>Сохранить</Button>
        </div>
        <div className="flex flex-1 overflow-hidden">
          <div className="w-[300px] shrink-0 space-y-3 overflow-y-auto border-r bg-white p-6">
            <div className="text-xs font-bold uppercase">Источники сделок</div>
            <div className="rounded border p-4">
              <div className="flex items-center justify-between font-semibold">
                Неразобранное <Toggle checked={!!pipe?.unsorted_enabled} onChange={(v) => { setPipe({ ...pipe, unsorted_enabled: v }); setDirty(true); }} />
              </div>
              <p className="text-xs text-amo-muted">Поступившие запросы в виде заявок в статусе «Неразобранное»</p>
            </div>
            <div className="rounded border p-4">
              <div className="font-semibold">Контроль дублей</div>
              <p className="text-xs text-amo-muted">Установите способ проверки и обработки входящих заявок на дубли</p>
              <button onClick={() => setDupOpen(true)} className="link mt-1 text-sm">Настроить правила</button>
            </div>
            <Link href="/settings/communications" className="inline-flex items-center gap-1 rounded border px-3 py-1.5 text-sm hover:bg-gray-50">+ Добавить</Link>
          </div>
          <div className="scroll-x flex flex-1">
            {cols.map((s, i) => {
              const list = autos.filter((a) => a.stage_id === s.id);
              return (
                <div key={s.id} className="flex w-[300px] shrink-0 flex-col border-r bg-white">
                  {header(s, i)}
                  <div className="flex-1 space-y-1 overflow-y-auto p-1">
                    {botCards(s.id)}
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
                    <button onClick={() => setPick(s.id)} className="flex w-full items-center justify-center gap-2 py-4 text-sm text-amo-muted hover:text-amo-text">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border">+</span> Добавить триггер
                    </button>
                  </div>
                </div>
              );
            })}
            {closed.map((s) => (
              <div key={s.id} className="flex w-[260px] shrink-0 flex-col border-r bg-white">
                <div className="border-b px-3 pb-2 pt-3 text-center">
                  <input value={s.name} onChange={(e) => patchStage(s.id, { name: e.target.value })} className="w-full bg-transparent text-center text-xs font-bold uppercase outline-none focus:bg-gray-50" />
                  <div className="mt-2 h-[3px]" style={{ background: s.color }} />
                </div>
                <div className="flex-1 space-y-1 p-1">
                  {botCards(s.id)}
                  {autos.filter((a) => a.stage_id === s.id).map((a) => (
                    <button key={a.id} onClick={() => setEditAuto(a)} className="w-full rounded bg-sky-100 p-2 text-left text-xs">
                      {triggerLabel(a.trigger)}<br /><b>{actionLabel(a.action)}</b>
                    </button>
                  ))}
                  <button onClick={() => setPick(s.id)} className="w-full py-4 text-sm text-amo-muted">+ Добавить триггер</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Modal open={pick !== undefined} onClose={() => setPick(undefined)} title="Добавить триггер" width={720}>
        <div className="grid grid-cols-3 gap-3">
          {ACTIONS.map(([k, l, cls]) => (
            <button key={k} onClick={() => { if (k === 'salesbot' && pick) { openBotTrig(pick, null, null); setPick(undefined); return; } setEditAuto({ stage_id: pick ?? null, action: k, trigger: 'on_enter', delay_minutes: 0, conditions: [], params: {}, works: 'always', is_active: true }); setPick(undefined); }} className={clsx('flex h-28 flex-col items-center justify-center rounded text-white hover:brightness-110', cls)}>
              <span className="text-3xl">{k === 'salesbot' ? '🤖' : k === 'webhook' ? 'API' : k === 'create_task' ? '⊕' : k === 'change_stage' ? '⇄' : k === 'change_responsible' ? '👥' : k === 'add_tag' ? '#' : '✉'}</span>
              <span className="mt-2 rounded border border-white/40 px-3 py-1 text-sm">+ {l}</span>
            </button>
          ))}
        </div>
      </Modal>

      {botTrig && (
        <TriggerModal
          trigger={botTrig.trigger}
          hours={salesbots.find((b) => b.id === botTrig.botId)?.hours ?? { mode: 'always' }}
          keepUnread={!!salesbots.find((b) => b.id === botTrig.botId)?.keep_unread}
          labels={[]}
          onClose={() => setBotTrig(null)}
          onSave={saveBotTrig}
          onDelete={deleteBotTrig}
          pipelineMode={{
            bots: salesbots,
            botId: botTrig.botId,
            pipelineId,
            stageId: botTrig.stageId,
            newBotHref: (t) => `/settings/salesbot/new?tpl=empty&stage=${botTrig.stageId}&ev=${t.type}`,
          }}
        />
      )}

      <AutomationModal auto={editAuto} setAuto={setEditAuto} onSave={saveAuto} onDelete={deleteAuto} stages={stages.filter((s) => !s._new && !s._deleted)} salesbots={salesbots} />

      <Modal open={!!hintEdit} onClose={() => setHintEdit(null)} title={`Подсказки: ${hintEdit?.name ?? ''}`}>
        {hintEdit && (
          <div className="space-y-3">
            <p className="text-sm text-amo-muted">Подсказка показывается менеджеру в карточке сделки на этом этапе (скрипт, что сделать).</p>
            <Textarea rows={6} value={stages.find((s) => s.id === hintEdit.id)?.hint ?? ''} onChange={(e) => patchStage(hintEdit.id, { hint: e.target.value })} />
            <Button variant="primary" onClick={() => setHintEdit(null)}>Готово</Button>
          </div>
        )}
      </Modal>

      <Modal open={!!moveDeals} onClose={() => setMoveDeals(null)} title="Удаление этапа">
        {moveDeals && (
          <div className="space-y-3 text-sm">
            <p>В этапе «{moveDeals.stage.name}» находится {moveDeals.count} сделок. Куда их перенести перед удалением?</p>
            <Select value={moveTarget ?? ''} onChange={(e) => setMoveTarget(Number(e.target.value))} options={stages.filter((s) => s.id !== moveDeals.stage.id && !s._deleted && !s._new).map((s) => [s.id, s.name])} />
            <div className="flex gap-2">
              <Button variant="danger" disabled={!moveTarget} onClick={confirmMoveDeals}>Перенести и удалить</Button>
              <Button variant="ghost" onClick={() => setMoveDeals(null)}>Отмена</Button>
            </div>
          </div>
        )}
      </Modal>

      <DuplicatesModal open={dupOpen} onClose={() => setDupOpen(false)} />
      {toastNode}
    </AdminOnly>
  );
}

/** Воронкалар тізімі: қарындаш → атауын өзгерту, архив, жою, ✓; «Добавить воронку» */
export function PipelinesMenu({ currentId, onClose, onRenamed, hrefFor, className }: { currentId: number; onClose: () => void; onRenamed?: (id: number, name: string) => void; hrefFor?: (id: number) => string; className?: string }) {
  const refs = useRefs();
  const isAdmin = refs.me.role === 'admin';
  const router = useRouter();
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState('');
  /** Сделкасы бар воронканы өшіру: алдымен сделкаларды басқа воронканың этапына көшіру */
  const [delPipe, setDelPipe] = useState<{ id: number; name: string; count: number } | null>(null);
  const [toStage, setToStage] = useState<number | null>(null);
  const [delErr, setDelErr] = useState('');
  async function rename(id: number) {
    const n = name.trim();
    if (!n) return;
    await ok(sb().from('pipelines').update({ name: n }).eq('id', id));
    onRenamed?.(id, n); // тақырып бірден жаңарады, «Сохранить» ескі атауды қайта жазбайды
    setEditing(null);
    router.refresh();
  }
  async function archive(id: number, v: boolean) {
    await ok(sb().from('pipelines').update({ is_archive: v }).eq('id', id));
    setEditing(null);
    router.refresh();
  }
  async function remove(id: number) {
    // Себеттегі сделкаларды да санаймыз — олар да воронкаға байланысқан
    const { count } = await sb().from('leads').select('id', { count: 'exact', head: true }).eq('pipeline_id', id);
    if (count) {
      const other = refs.pipelines.find((p) => p.id !== id);
      setDelErr('');
      setToStage(other ? refs.stagesOf(other.id).find((x) => x.kind === 'open')?.id ?? null : null);
      setDelPipe({ id, name: refs.pipeline(id)?.name ?? '', count });
      return;
    }
    if (!(await amoConfirm('Удалить воронку?'))) return;
    await ok(sb().from('pipelines').delete().eq('id', id));
    setEditing(null);
    if (id === currentId) router.push('/settings/pipelines');
    router.refresh();
  }
  async function moveAndDelete() {
    if (!delPipe || !toStage) return;
    setDelErr('');
    const mv = await sb().rpc('move_pipeline_leads', { p_from: delPipe.id, p_to_stage: toStage });
    if (mv.error) return setDelErr(mv.error.message);
    const del = await sb().from('pipelines').delete().eq('id', delPipe.id);
    if (del.error) return setDelErr(del.error.message);
    const id = delPipe.id;
    setDelPipe(null);
    setEditing(null);
    if (id === currentId) router.push('/settings/pipelines');
    router.refresh();
  }
  return (
    <div className={clsx('absolute left-0 z-50 w-[300px] rounded-xl border border-amo-border bg-white py-2 shadow-xl', className ?? 'top-16')} onClick={(e) => e.stopPropagation()}>
      <Modal open={!!delPipe} onClose={() => setDelPipe(null)} title="Удаление воронки" width={480}>
        {delPipe && (
          <div className="space-y-4 text-sm">
            <p>В воронке «{delPipe.name}» <b>{delPipe.count}</b> сделок. Удалить воронку можно только после переноса сделок. Выберите, куда их перенести:</p>
            <select className="h-9 w-full rounded-lg border border-amo-border bg-white px-2.5 text-sm" value={toStage ?? ''} onChange={(e) => setToStage(Number(e.target.value) || null)}>
              <option value="">Выберите этап…</option>
              {refs.pipelines.filter((p) => p.id !== delPipe.id).map((p) => (
                <optgroup key={p.id} label={p.name}>
                  {refs.stagesOf(p.id).filter((x) => x.kind !== 'unsorted').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </optgroup>
              ))}
            </select>
            {delErr && <div className="text-red-600">{delErr}</div>}
            <div className="flex gap-2">
              <Button variant="danger" disabled={!toStage} onClick={moveAndDelete}>Перенести и удалить</Button>
              <Button variant="ghost" onClick={() => setDelPipe(null)}>Отмена</Button>
            </div>
            <p className="text-xs text-amo-muted">Или отправьте воронку в архив (🗄) — сделки останутся на месте.</p>
          </div>
        )}
      </Modal>
      <div className="flex items-center justify-between px-5 py-2 text-xs font-bold uppercase text-amo-muted">
        Сделки <button onClick={onClose}>×</button>
      </div>
      {refs.pipelines.filter((p) => !hrefFor || !p.is_archive || p.id === currentId).map((p) => (
        <div key={p.id} className="group flex items-center gap-2 border-b px-5 py-2.5">
          {editing === p.id ? (
            <>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && rename(p.id)} className="min-w-0 flex-1 border-b border-amo-blue outline-none" />
              <button title={p.is_archive ? 'Из архива' : 'В архив'} onClick={() => archive(p.id, !p.is_archive)}>🗄</button>
              <button title="Удалить" onClick={() => remove(p.id)} className="text-red-500">🗑</button>
              <button title="Сохранить" onClick={() => rename(p.id)} className="text-lime-600">✓</button>
            </>
          ) : (
            <>
              <Link href={hrefFor ? hrefFor(p.id) : `/settings/pipelines/${p.id}`} onClick={onClose} className={clsx('flex-1 truncate', p.id === currentId && 'font-semibold text-amo-blue', p.is_archive && 'text-amo-muted line-through')}>
                {p.name}
              </Link>
              {isAdmin && <button onClick={() => { setEditing(p.id); setName(p.name); }} title="Переименовать, в архив, удалить" className="text-amo-muted opacity-60 hover:opacity-100">✎</button>}
              {hrefFor && isAdmin && (
                <Link href={`/settings/pipelines/${p.id}`} onClick={onClose} title="Этапы и автоматизация" className="text-amo-muted opacity-60 hover:opacity-100">⚙</Link>
              )}
            </>
          )}
        </div>
      ))}
      {isAdmin && (
        <Link href="/settings/pipelines/new" onClick={onClose} className="flex items-center justify-between px-5 py-2.5 text-amo-muted hover:bg-gray-50">
          Добавить воронку <span className="rounded border px-1.5">+</span>
        </Link>
      )}
    </div>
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
              {auto.trigger === 'exact_time' && <DatePicker withTime value={String(p.at ?? '')} onChange={(v) => setP('at', v)} />}
              {auto.trigger === 'daily' && <Input type="time" value={String(p.time ?? '10:00')} onChange={(e) => setP('time', e.target.value)} />}
              {auto.trigger === 'no_reply_hours' && <Input type="number" placeholder="Часов без ответа" value={String(p.hours ?? '')} onChange={(e) => setP('hours', Number(e.target.value))} />}
            </div>
          )}
        </div>

        {auto.action === 'salesbot' && (
          <Select value={String(p.salesbot_id ?? '')} onChange={(e) => setP('salesbot_id', Number(e.target.value))} placeholder="Выберите бота" options={salesbots.map((b) => [b.id, b.name])} />
        )}
        {(auto.action === 'send_message') && <Textarea rows={3} placeholder="Текст сообщения клиенту" value={String(p.text ?? '')} onChange={(e) => setP('text', e.target.value)} />}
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
    sb().from('channels').select('id, kind, name, is_active, pipeline_id').then(({ data }: any) => setChannels(data ?? []));
  }, [open]);
  async function save() {
    await ok(sb().from('duplicate_settings').update(s).eq('id', 1));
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
        </div>
      )}
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={save}>Сохранить</Button>
        <Button variant="ghost" onClick={onClose}>Отменить</Button>
      </div>
    </Modal>
  );
}
