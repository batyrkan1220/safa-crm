'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Modal } from '../ui';
import { useRefs } from '../RefsProvider';
import { advance, ACTION_LABEL, type BotIO, type Graph, type LeadCtx, type RunState } from '@/lib/bots/engine';

interface Line { who: 'bot' | 'client' | 'sys'; text: string }

/**
 * Превью: дәл сол қозғалтқыш (engine) браузерде жұмыс істейді.
 * Хабарлар клиентке жіберілмейді, сделка өзгермейді — тек имитация.
 */
export function BotPreview({ graph, name, onClose }: { graph: Graph; name: string; onClose: () => void }) {
  const refs = useRefs();
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<RunState>({ step: null });
  const [status, setStatus] = useState<'idle' | 'waiting' | 'sleeping' | 'done'>('idle');
  const [wakeIn, setWakeIn] = useState<number | undefined>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const firstStage = refs.stages.find((s) => s.kind === 'open');
  const lead = useRef<LeadCtx>({ id: 0, name: 'Тестовая сделка', price: 0, stage_id: firstStage?.id, pipeline_id: firstStage?.pipeline_id, tags: [], contact: { name: 'Клиент', phones: [] }, manager_name: refs.me.full_name, channel_label: null, messenger: 'whatsapp', custom: {} });
  const box = useRef<HTMLDivElement>(null);
  const push = (l: Line) => setLines((x) => [...x, l]);

  const io: BotIO = {
    lead: async () => ({ ...lead.current, contact: { ...lead.current.contact } }),
    send: async (t) => { push({ who: 'bot', text: t }); return { ok: true }; },
    internal: async (t, to) => push({ who: 'sys', text: `🔔 Уведомление ${to === 'admins' ? 'администраторам' : 'ответственному'}: ${t}` }),
    action: async (kind, p, reply) => {
      const L = lead.current;
      if (kind === 'change_stage' && p.stage_id) { const st = refs.stage(Number(p.stage_id)); L.stage_id = Number(p.stage_id); L.pipeline_id = st?.pipeline_id; push({ who: 'sys', text: `⚙ Этап → ${st?.name ?? p.stage_id}` }); return; }
      if (kind === 'change_responsible') { L.responsible_id = p.user_id; push({ who: 'sys', text: `⚙ Ответственный → ${p.user_id === 'round_robin' ? 'по очереди' : refs.userName(p.user_id)}` }); return; }
      if (kind === 'add_tag') { L.tags = [...(L.tags ?? []), p.tag]; push({ who: 'sys', text: `⚙ Тег + ${p.tag}` }); return; }
      if (kind === 'remove_tag') { L.tags = (L.tags ?? []).filter((x) => x !== p.tag); push({ who: 'sys', text: `⚙ Тег − ${p.tag}` }); return; }
      if (kind === 'set_field') {
        const v = String(p.value ?? '').replace(/\{\{\s*reply\s*\}\}/g, reply ?? '');
        if (p.field === 'name') L.name = v;
        else if (p.field === 'price') L.price = Number(v) || 0;
        else if (String(p.field).startsWith('custom.')) L.custom = { ...L.custom, [String(p.field).slice(7)]: v };
        else if (p.field === 'contact.name') L.contact = { ...L.contact, name: v };
        else if (p.field === 'contact.phone') L.contact = { ...L.contact, phones: [...(L.contact?.phones ?? []), v] };
        push({ who: 'sys', text: `⚙ Поле «${p.field}» = ${v}` });
        return;
      }
      push({ who: 'sys', text: `⚙ ${ACTION_LABEL[kind]}${kind === 'webhook' ? ' (в превью не отправляется)' : ''}` });
    },
    startBot: async (id) => push({ who: 'sys', text: `🤖 Запуск другого бота #${id} (в превью не выполняется)` }),
    log: (t) => push({ who: 'sys', text: t }),
  };

  async function run(ev: Parameters<typeof advance>[2]) {
    setBusy(true);
    try {
      const r = await advance(graph, state, ev, io);
      setState(r.state);
      setStatus(r.status);
      setWakeIn(r.wakeIn);
      if (r.status === 'done') push({ who: 'sys', text: '■ Бот завершил работу' });
    } catch (e: any) {
      push({ who: 'sys', text: 'Ошибка: ' + (e?.message ?? e) });
      setStatus('done');
    } finally {
      setBusy(false);
    }
  }
  function restart() {
    setLines([]);
    setState({ step: null });
    setStatus('idle');
    lead.current = { ...lead.current, stage_id: firstStage?.id, pipeline_id: firstStage?.pipeline_id, tags: [], name: 'Тестовая сделка', custom: {}, contact: { name: 'Клиент', phones: [] } };
    setTimeout(() => run({ kind: 'start' }), 0);
  }
  useEffect(() => { if (!graph.start) push({ who: 'sys', text: 'У бота нет первого шага' }); else run({ kind: 'start' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { box.current?.scrollTo({ top: 1e6, behavior: 'smooth' }); }, [lines]);

  async function reply(t: string) {
    if (!t.trim() || status !== 'waiting' || busy) return;
    push({ who: 'client', text: t });
    setText('');
    await run({ kind: 'reply', text: t });
  }
  const waitStep = state.step ? graph.steps[state.step] : null;
  const buttons = status === 'waiting' ? (waitStep?.buttons ?? []).filter((b) => b.text?.trim()) : [];
  const human = (sec?: number) => !sec ? '' : sec >= 86400 ? `${Math.round(sec / 86400)} дн` : sec >= 3600 ? `${Math.round(sec / 3600)} ч` : `${Math.round(sec / 60)} мин`;

  return (
    <Modal open onClose={onClose} title={`Превью бота · ${name}`} width={460}>
      <div className="mb-2 rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-600">Тестовый режим: сообщения клиенту не отправляются, сделки не меняются.</div>
      <div ref={box} className="h-[52vh] space-y-2 overflow-y-auto rounded-lg bg-amo-bg p-3">
        {lines.map((l, i) =>
          l.who === 'sys' ? (
            <div key={i} className="text-center text-[11.5px] text-amo-muted">{l.text}</div>
          ) : (
            <div key={i} className={clsx('flex', l.who === 'client' ? 'justify-start' : 'justify-end')}>
              <div className={clsx('max-w-[80%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-[13.5px]', l.who === 'client' ? 'rounded-bl-sm bg-white text-amo-text shadow-sm' : 'rounded-br-sm bg-[#2f5f9e] text-white')}>
                {l.who === 'bot' && <div className="mb-0.5 text-[10.5px] text-white/60">🤖 {name}</div>}
                {l.text}
              </div>
            </div>
          ),
        )}
      </div>
      {buttons.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {buttons.map((b, i) => (
            <button key={b.id} disabled={busy} onClick={() => reply(String(i + 1))} className="rounded-full border border-amo-blue px-3 py-1 text-xs text-amo-link hover:bg-amo-blue/10">{i + 1}. {b.text}</button>
          ))}
        </div>
      )}
      <div className="mt-2 flex gap-2">
        <input
          value={text}
          disabled={status !== 'waiting' || busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && reply(text)}
          placeholder={status === 'waiting' ? 'Ответ клиента… (Enter)' : status === 'sleeping' ? 'Бот на паузе' : status === 'done' ? 'Бот завершён' : '…'}
          className="min-w-0 flex-1 rounded-md border border-amo-border bg-white px-3 py-1.5 text-sm outline-none focus:border-amo-blue disabled:opacity-60"
        />
        <button onClick={() => reply(text)} disabled={status !== 'waiting' || busy || !text.trim()} className="rounded-md bg-amo-blue px-3 text-sm font-semibold text-white disabled:opacity-50">➤</button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {status === 'waiting' && <button disabled={busy} onClick={() => { push({ who: 'sys', text: `⏱ Прошло ${human(wakeIn)} без ответа` }); run({ kind: 'timeout' }); }} className="rounded border border-amber-500/50 px-2 py-1 text-amber-600 hover:bg-amber-500/10">⏱ Клиент не ответил ({human(wakeIn)})</button>}
        {status === 'sleeping' && <button disabled={busy} onClick={() => { push({ who: 'sys', text: `⏱ Пауза ${human(wakeIn)} прошла` }); run({ kind: 'timer' }); }} className="rounded border border-pink-500/50 px-2 py-1 text-pink-500 hover:bg-pink-500/10">⏱ Пропустить паузу ({human(wakeIn)})</button>}
        <button onClick={restart} className="ml-auto rounded border border-amo-border px-2 py-1 text-amo-muted hover:text-amo-text">↻ Начать заново</button>
      </div>
    </Modal>
  );
}
