'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { useRefs } from '../RefsProvider';
import { Button, Dropdown, MenuItem, Modal, Toggle } from '../ui';
import { TEMPLATES } from '@/lib/bots/templates';
import {
  STEP_LABEL, lint, outputs, setOutput, trigStages, uid, TRIGGER_LABEL,
  type Graph, type Hours, type Step, type StepType, type Trigger,
} from '@/lib/bots/engine';
import { StepBody, STEP_STYLE, type EditorCtx } from './StepBody';
import { TriggerModal } from './TriggerModal';
import { BotPreview } from './BotPreview';

const NODE_W = 340;
const ADD_TYPES: StepType[] = ['message', 'internal', 'pause', 'condition', 'action', 'validator', 'start_bot', 'stop'];

function defaultStep(type: StepType): Step {
  const id = uid();
  switch (type) {
    case 'message': return { id, type, text: '', buttons: [], next: null };
    case 'internal': return { id, type, text: '', to: 'responsible', next: null };
    case 'pause': return { id, type, sec: 3600, next: null };
    case 'condition': return { id, type, rules: [{ id: uid(), conds: [{ field: 'message', op: 'contains', value: '' }], next: null }], else: null };
    case 'action': return { id, type, action: 'change_stage', params: {}, next: null };
    case 'validator': return { id, type, kind: 'phone', params: {}, next: null, invalid: null };
    default: return { id, type };
  }
}

/** Ескі форматтағы (қадамдар тізбегі) ботты блок-схемаға айналдыру */
function fromLegacy(steps: any[]): Graph {
  const g: Graph = { start: null, steps: {}, pos: {} };
  let prev: Step | null = null;
  let x = 420;
  for (const s of steps ?? []) {
    let n: Step | null = null;
    if (s.type === 'send_message') n = { id: uid(), type: 'message', text: s.text ?? '', buttons: [], next: null };
    else if (s.type === 'wait') n = { id: uid(), type: 'pause', sec: (Number(s.minutes) || 1) * 60, next: null };
    else if (['change_stage', 'change_responsible', 'add_tag', 'webhook'].includes(s.type)) {
      const { type, ...p } = s;
      n = { id: uid(), type: 'action', action: type, params: p, next: null };
    }
    if (!n) continue;
    g.steps[n.id] = n;
    g.pos![n.id] = { x, y: 80 };
    x += 420;
    if (prev) prev.next = n.id;
    else g.start = n.id;
    prev = n;
  }
  return g;
}

interface BotDraft { id?: number; name: string; is_active: boolean; graph: Graph; triggers: Trigger[]; hours: Hours; keep_unread: boolean }

export function SalesbotEditor({ id, tpl, stage, ev }: { id: string; tpl?: string; stage?: string; ev?: string }) {
  const refs = useRefs();
  const router = useRouter();
  const isAdmin = refs.me.role === 'admin';
  const [bot, setBot] = useState<BotDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[] | null>(null);
  const [trigEdit, setTrigEdit] = useState<Trigger | 'new' | null>(null);
  const [preview, setPreview] = useState(false);
  const [labels, setLabels] = useState<string[]>([]);
  const [otherBots, setOtherBots] = useState<{ id: number; name: string }[]>([]);
  const [notFound, setNotFound] = useState(false);

  // ---------- жүктеу ----------
  useEffect(() => {
    (async () => {
      const supabase = sb();
      const [{ data: bots }, { data: convs }] = await Promise.all([
        supabase.from('salesbots').select('id, name').order('name'),
        supabase.from('conversations').select('channel_label').not('channel_label', 'is', null).order('last_message_at', { ascending: false }).limit(3000),
      ]);
      setOtherBots((bots ?? []).filter((b: any) => String(b.id) !== id));
      setLabels([...new Set<string>((convs ?? []).map((c: any) => String(c.channel_label)))]);
      if (id === 'new') {
        const t = TEMPLATES.find((x) => x.key === tpl) ?? TEMPLATES[0];
        // Воронка баптауынан «Создать нового бота»: сол этаптың триггері бірден қосылады
        const st = stage ? refs.stage(Number(stage)) : undefined;
        const extra: Trigger[] = st ? [{ id: uid(), type: (ev as Trigger['type']) || 'stage_enter', pipeline_id: st.pipeline_id, stage_ids: [st.id] }] : [];
        setBot({
          name: t.key === 'empty' ? `Salesbot #${(bots?.length ?? 0) + 1}` : t.title,
          is_active: true,
          graph: JSON.parse(JSON.stringify(t.graph)),
          triggers: [...JSON.parse(JSON.stringify(t.triggers)), ...extra],
          hours: t.hours ?? { mode: 'always' },
          keep_unread: false,
        });
        setDirty(true);
        return;
      }
      const { data } = await supabase.from('salesbots').select('*').eq('id', Number(id)).maybeSingle();
      if (!data) return setNotFound(true);
      const legacy = !data.graph?.steps || !Object.keys(data.graph.steps).length;
      setBot({
        id: data.id,
        name: data.name,
        is_active: data.is_active,
        graph: legacy && data.steps?.length ? fromLegacy(data.steps) : { start: data.graph?.start ?? null, steps: data.graph?.steps ?? {}, pos: data.graph?.pos ?? {} },
        triggers: data.triggers ?? [],
        hours: data.hours ?? { mode: 'always' },
        keep_unread: !!data.keep_unread,
      });
      if (legacy && data.steps?.length) setDirty(true);
    })();
  }, [id, tpl]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const patch = useCallback((fn: (b: BotDraft) => BotDraft) => {
    setBot((b) => (b ? fn(b) : b));
    setDirty(true);
  }, []);
  const setGraph = useCallback((fn: (g: Graph) => Graph) => patch((b) => ({ ...b, graph: fn(b.graph) })), [patch]);

  // ---------- канвас: жылжыту, масштаб ----------
  const [view, setView] = useState({ x: 20, y: 20, z: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const canvas = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const drag = useRef<{ kind: 'pan' | 'node'; id?: string; sx: number; sy: number; ox: number; oy: number } | null>(null);

  const posOf = (k: string, def: { x: number; y: number }) => bot?.graph.pos?.[k] ?? def;

  function onPointerDown(e: React.PointerEvent) {
    const t = e.target as HTMLElement;
    const handle = t.closest('[data-drag]') as HTMLElement | null;
    if (handle) {
      const k = handle.dataset.drag!;
      const p = posOf(k, k === '_trig' ? { x: 40, y: 40 } : k === '_start' ? { x: 60, y: 460 } : { x: 400, y: 80 });
      drag.current = { kind: 'node', id: k, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y };
    } else if (t === canvas.current || t === inner.current || t.dataset.bg) {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y };
    } else return;
    setMenu(null);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (d.kind === 'pan') setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }));
    else {
      const z = viewRef.current.z;
      const nx = Math.round(d.ox + dx / z);
      const ny = Math.round(d.oy + dy / z);
      setBot((b) => (b ? { ...b, graph: { ...b.graph, pos: { ...(b.graph.pos ?? {}), [d.id!]: { x: nx, y: ny } } } } : b));
      if (Math.abs(dx) + Math.abs(dy) > 2) setDirty(true);
    }
  }
  function onPointerUp() { drag.current = null; }

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const h = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('textarea, [data-scroll]')) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        setView((v) => {
          const z = Math.min(1.6, Math.max(0.3, v.z * (e.deltaY < 0 ? 1.1 : 0.9)));
          return { z, x: mx - ((mx - v.x) * z) / v.z, y: my - ((my - v.y) * z) / v.z };
        });
      } else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, [bot !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoom = (f: number) => setView((v) => {
    const el = canvas.current;
    const cx = (el?.clientWidth ?? 800) / 2;
    const cy = (el?.clientHeight ?? 600) / 2;
    const z = Math.min(1.6, Math.max(0.3, v.z * f));
    return { z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z };
  });
  function fit() {
    if (!bot || !canvas.current) return;
    const ps = [posOf('_trig', { x: 40, y: 40 }), posOf('_start', { x: 60, y: 460 }), ...Object.keys(bot.graph.steps).map((k) => posOf(k, { x: 400, y: 80 }))];
    const minX = Math.min(...ps.map((p) => p.x)) - 40;
    const minY = Math.min(...ps.map((p) => p.y)) - 40;
    const maxX = Math.max(...ps.map((p) => p.x)) + NODE_W + 60;
    const maxY = Math.max(...ps.map((p) => p.y)) + 420;
    const W = canvas.current.clientWidth;
    const H = canvas.current.clientHeight;
    const z = Math.min(1, Math.max(0.3, Math.min(W / (maxX - minX), H / (maxY - minY))));
    setView({ z, x: -minX * z + 10, y: -minY * z + 10 });
  }

  // ---------- байланыс нүктелерін өлшеу ----------
  const [anchors, setAnchors] = useState<{ out: Record<string, { x: number; y: number }>; inp: Record<string, { x: number; y: number }> }>({ out: {}, inp: {} });
  // Әр рендерден кейін өлшейді (блок мөлшері мәтінмен өзгереді); өзгеріс болмаса state жаңармайды
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const root = inner.current;
    if (!root) return;
    const rr = root.getBoundingClientRect();
    const z = view.z;
    const out: Record<string, { x: number; y: number }> = {};
    const inp: Record<string, { x: number; y: number }> = {};
    root.querySelectorAll<HTMLElement>('[data-out]').forEach((el) => {
      const r = el.getBoundingClientRect();
      out[el.dataset.out!] = { x: (r.left + r.width / 2 - rr.left) / z, y: (r.top + r.height / 2 - rr.top) / z };
    });
    root.querySelectorAll<HTMLElement>('[data-in]').forEach((el) => {
      const r = el.getBoundingClientRect();
      inp[el.dataset.in!] = { x: (r.left - rr.left) / z, y: (r.top - rr.top) / z + 22 };
    });
    const next = { out, inp };
    setAnchors((a) => (JSON.stringify(a) === JSON.stringify(next) ? a : next));
  });

  // ---------- «Следующий шаг» мәзірі ----------
  const [menu, setMenu] = useState<{ step: string; key: string; x: number; y: number } | null>(null);
  function openMenu(step: string, key: string) {
    const a = anchors.out[`${step}|${key}`];
    if (a) setMenu({ step, key, x: a.x + 24, y: a.y - 12 });
  }
  function link(step: string, key: string, target: string | null) {
    setGraph((g) => (step === '_start' ? { ...g, start: target } : { ...g, steps: { ...g.steps, [step]: setOutput(g.steps[step], key, target) } }));
  }
  function addStep(type: StepType) {
    if (!menu) return;
    const s = defaultStep(type);
    const { step, key } = menu;
    setGraph((g) => {
      const steps = { ...g.steps, [s.id]: s };
      // Жаңа блок көз блоктың оң жағына, басқа блоктардың үстіне түспейтіндей орналасады
      const src = step === '_start' ? (g.pos?._start ?? { x: 60, y: 460 }) : (g.pos?.[step] ?? { x: 400, y: 80 });
      const x = Math.round(src.x + (step === '_start' ? 260 : NODE_W + 90));
      let y = Math.round(Math.max(0, menu.y - 30));
      const busy = (yy: number) => Object.entries(g.pos ?? {}).some(([k, p]) => !k.startsWith('_') && Math.abs(p.x - x) < NODE_W + 20 && Math.abs(p.y - yy) < 300);
      for (let i = 0; i < 20 && busy(y); i++) y += 120;
      const pos = { ...(g.pos ?? {}), [s.id]: { x, y } };
      if (step === '_start') return { ...g, steps, pos, start: s.id };
      return { ...g, steps: { ...steps, [step]: setOutput(steps[step], key, s.id) }, pos };
    });
    setMenu(null);
  }
  function removeStep(sid: string) {
    setGraph((g) => {
      const steps: Record<string, Step> = {};
      for (const [k, s] of Object.entries(g.steps)) {
        if (k === sid) continue;
        let n = s;
        for (const o of outputs(s)) if (o.target === sid) n = setOutput(n, o.key, null);
        steps[k] = n;
      }
      const pos = { ...(g.pos ?? {}) };
      delete pos[sid];
      return { ...g, steps, pos, start: g.start === sid ? null : g.start };
    });
  }
  function cloneStep(sid: string) {
    setGraph((g) => {
      const s = g.steps[sid];
      const c: Step = JSON.parse(JSON.stringify(s));
      c.id = uid();
      // Көшірменің шығыстары бос: қайталанған сілтемелер шатастырмасын
      for (const o of outputs(c)) Object.assign(c, setOutput(c, o.key, null));
      c.buttons = c.buttons?.map((b) => ({ ...b, id: uid(), next: null }));
      c.rules = c.rules?.map((r) => ({ ...r, id: uid(), next: null }));
      const p = g.pos?.[sid] ?? { x: 400, y: 80 };
      return { ...g, steps: { ...g.steps, [c.id]: c }, pos: { ...(g.pos ?? {}), [c.id]: { x: p.x + 40, y: p.y + 60 } } };
    });
  }

  // ---------- сақтау ----------
  async function save(force = false) {
    if (!bot || !isAdmin) return;
    const errs = lint(bot.graph);
    if (!bot.name.trim()) errs.unshift('Укажите название бота');
    if (errs.length && !force) return setErrors(errs);
    setErrors(null);
    setSaving(true);
    // Жойылған қадамдардың орнын тазалау
    const pos: Record<string, { x: number; y: number }> = {};
    for (const [k, v] of Object.entries(bot.graph.pos ?? {})) if (k.startsWith('_') || bot.graph.steps[k]) pos[k] = v;
    const row = {
      name: bot.name.trim() || 'Salesbot',
      is_active: bot.is_active,
      graph: { ...bot.graph, pos },
      triggers: bot.triggers,
      hours: bot.hours,
      keep_unread: bot.keep_unread,
      steps: [],
      updated_at: new Date().toISOString(),
    };
    const supabase = sb();
    const res = bot.id ? await supabase.from('salesbots').update(row).eq('id', bot.id).select('id').single() : await supabase.from('salesbots').insert(row).select('id').single();
    setSaving(false);
    if (res.error) {
      const { notifyError } = await import('@/lib/progress');
      notifyError('Не удалось сохранить бота: ' + res.error.message);
      return;
    }
    setDirty(false);
    if (!bot.id) {
      setBot({ ...bot, id: res.data.id });
      router.replace(`/settings/salesbot/${res.data.id}`);
    }
  }
  async function cancel() {
    if (dirty) {
      const { amoConfirm } = await import('@/lib/confirm');
      if (!(await amoConfirm('Выйти без сохранения? Изменения будут потеряны.', 'Выйти'))) return;
    }
    setDirty(false);
    router.push('/settings/salesbot');
  }

  // ---------- деректер ----------
  const ctx: EditorCtx = useMemo(
    () => ({
      refs,
      labels,
      bots: otherBots,
      fields: refs.fieldsOf('lead').filter((f) => !f.is_stats).map((f) => [`custom.${f.code ?? f.id}`, f.name] as [string, string]),
    }),
    [refs, labels, otherBots],
  );

  if (notFound) return <div className="p-10 text-center text-amo-muted">Бот не найден. <Link href="/settings/salesbot" className="link">К списку ботов</Link></div>;
  if (!bot) return <div className="flex h-screen items-center justify-center text-amo-muted">Загрузка бота…</div>;

  const g = bot.graph;
  const ids = Object.keys(g.steps);
  const num = (sid: string) => ids.indexOf(sid) + 1;
  const trigPos = posOf('_trig', { x: 40, y: 40 });
  const startPos = posOf('_start', { x: 60, y: 460 });

  const edges: { from: string; to: string; key: string; color: string }[] = [];
  if (g.start) edges.push({ from: '_start|start', to: g.start, key: 'start', color: '#22c55e' });
  for (const s of Object.values(g.steps)) {
    for (const o of outputs(s)) {
      if (o.target && g.steps[o.target]) edges.push({ from: `${s.id}|${o.key}`, to: o.target, key: `${s.id}|${o.key}`, color: o.key === 'error' ? '#ef4444' : o.key === 'noReply' ? '#f59e0b' : '#7c93b5' });
    }
  }

  const Handle = ({ step, okey, target }: { step: string; okey: string; target?: string | null }) => (
    <span className="group/h relative inline-flex">
      <button
        data-out={`${step}|${okey}`}
        onClick={(e) => { e.stopPropagation(); if (!target && isAdmin) openMenu(step, okey); }}
        title={target ? 'Связано' : 'Добавить следующий шаг'}
        className={clsx(
          'flex h-[18px] w-[18px] items-center justify-center rounded-full border text-[12px] leading-none transition',
          target ? 'border-amo-link bg-amo-link text-white' : 'border-amo-muted/60 text-amo-muted hover:border-amo-link hover:text-amo-link',
        )}
      >
        {target ? '' : '+'}
      </button>
      {target && isAdmin && (
        <button
          onClick={(e) => { e.stopPropagation(); link(step, okey, null); }}
          title="Убрать связь"
          className="absolute -right-5 top-1/2 hidden h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full bg-red-500 text-[10px] text-white group-hover/h:flex"
        >
          ×
        </button>
      )}
    </span>
  );

  return (
    <div className="flex h-screen flex-col bg-amo-bg">
      {/* Үстіңгі жолақ */}
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-amo-border bg-amo-panel px-4">
        <Link href="/settings/salesbot" onClick={(e) => { if (dirty) { e.preventDefault(); cancel(); } }} className="text-sm text-amo-muted hover:text-amo-text">← Salesbot</Link>
        <input
          value={bot.name}
          onChange={(e) => patch((b) => ({ ...b, name: e.target.value }))}
          disabled={!isAdmin}
          className="w-[min(420px,40vw)] min-w-0 rounded-md border border-transparent bg-transparent px-2 py-1 text-base font-bold uppercase tracking-wide outline-none hover:border-amo-border focus:border-amo-blue"
        />
        {dirty && <span className="text-xs text-amber-500">● не сохранено</span>}
        <div className="flex-1" />
        {isAdmin && <Toggle checked={bot.is_active} onChange={(v) => patch((b) => ({ ...b, is_active: v }))} label={bot.is_active ? 'Включён' : 'Выключен'} />}
        <Button onClick={() => setPreview(true)}>▶ Превью бота</Button>
        <Button variant="ghost" onClick={cancel}>Отменить</Button>
        {isAdmin && <Button variant="primary" disabled={saving || !dirty} onClick={() => save()}>{saving ? 'Сохранение…' : 'Сохранить'}</Button>}
      </div>

      {/* Канвас */}
      <div
        ref={canvas}
        className="relative flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
        style={{ backgroundImage: 'radial-gradient(circle, rgba(127,140,160,0.18) 1px, transparent 1px)', backgroundSize: `${22 * view.z}px ${22 * view.z}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <div ref={inner} className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
          <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height="1">
            <defs>
              <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#7c93b5" />
              </marker>
            </defs>
            {edges.map((e) => {
              const a = anchors.out[e.from];
              const b = anchors.inp[e.to];
              if (!a || !b) return null;
              const dx = Math.max(60, Math.abs(b.x - a.x) / 2);
              return <path key={e.key} d={`M ${a.x + 9} ${a.y} C ${a.x + 9 + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x - 2} ${b.y}`} stroke={e.color} strokeWidth={2} fill="none" markerEnd="url(#arr)" opacity={0.85} />;
            })}
          </svg>

          {/* Триггерлер */}
          <div className="absolute w-[300px] rounded-lg border border-amo-border bg-amo-panel shadow-lg" style={{ left: trigPos.x, top: trigPos.y }}>
            <div data-drag="_trig" className="cursor-move border-b border-amo-border px-4 py-2.5 font-bold">Триггеры</div>
            <div className="space-y-2 p-4 text-sm">
              {!bot.triggers.length && <div className="text-xs text-amo-muted">Нет триггеров — бот запускается только вручную из сделки или командой «/{bot.name}» в чате.</div>}
              {bot.triggers.map((t) => {
                const sts = trigStages(t).map((x) => refs.stage(x)?.name).filter(Boolean);
                const pl = t.pipeline_id ? refs.pipeline(t.pipeline_id) : null;
                return (
                  <button key={t.id} onClick={() => isAdmin && setTrigEdit(t)} className="block w-full rounded-md bg-amo-blue/10 px-2.5 py-1.5 text-left text-xs text-amo-link hover:bg-amo-blue/20">
                    <span className="font-semibold">{TRIGGER_LABEL[t.type]}</span>
                    {pl && <span className="block text-amo-muted">{pl.name} → {sts.length ? sts.join(', ') : 'все этапы'}</span>}
                    {t.channels?.length ? <span className="block text-amo-muted">Только: {t.channels.join(', ')}</span> : null}
                    {t.delay_min ? <span className="block text-amo-muted">Через {t.delay_min} мин</span> : null}
                  </button>
                );
              })}
              {isAdmin && <button onClick={() => setTrigEdit('new')} className="rounded-md border border-dashed border-amo-border px-3 py-1.5 text-xs text-amo-muted hover:border-amo-link hover:text-amo-link">+ Триггер</button>}
              <div className="border-t border-amo-border pt-2 text-[11px] text-amo-muted">
                Часы работы: {bot.hours.mode === 'always' ? 'всегда' : `${(bot.hours.days ?? []).length === 7 ? 'ежедневно' : (bot.hours.days ?? []).map((d) => ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'][d - 1]).join(', ')} ${bot.hours.from}–${bot.hours.to}`}
                {bot.keep_unread && <div>Сообщения остаются непрочитанными</div>}
              </div>
            </div>
          </div>

          {/* Запуск бота */}
          <div className="absolute flex items-center gap-3 whitespace-nowrap rounded-lg border border-green-500/60 bg-green-500/10 px-4 py-2 text-sm font-semibold text-green-500 shadow" style={{ left: startPos.x, top: startPos.y }}>
            <span data-drag="_start" className="cursor-move">▶ Запуск бота</span>
            <Handle step="_start" okey="start" target={g.start} />
          </div>

          {/* Қадамдар */}
          {Object.values(g.steps).map((s) => {
            const p = posOf(s.id, { x: 400, y: 80 });
            const st = STEP_STYLE[s.type];
            const isStart = g.start === s.id;
            return (
              <div
                key={s.id}
                data-in={s.id}
                className={clsx('absolute rounded-lg border bg-amo-panel shadow-lg', isStart ? 'border-green-500/70' : 'border-amo-border')}
                style={{ left: p.x, top: p.y, width: NODE_W }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div
                  data-drag={s.id}
                  onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e); }}
                  className="flex cursor-move items-center gap-2 border-b border-amo-border px-3 py-2"
                >
                  <span className="flex h-6 min-w-6 items-center justify-center rounded border border-amo-border px-1 text-[11px] text-amo-muted">{num(s.id)}</span>
                  <span className={clsx('flex h-6 w-6 items-center justify-center rounded-full text-xs', st.cls)}>{st.icon}</span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{STEP_LABEL[s.type]}</span>
                  {isAdmin && (
                    <Dropdown trigger={<button onPointerDown={(e) => e.stopPropagation()} className="px-1 text-amo-muted hover:text-amo-text">⋯</button>}>
                      {(close) => (
                        <>
                          {!isStart && <MenuItem onClick={() => { close(); setGraph((x) => ({ ...x, start: s.id })); }}>Сделать первым шагом</MenuItem>}
                          <MenuItem onClick={() => { close(); cloneStep(s.id); }}>Клонировать</MenuItem>
                          <MenuItem onClick={() => { close(); removeStep(s.id); }}><span className="text-red-500">Удалить</span></MenuItem>
                        </>
                      )}
                    </Dropdown>
                  )}
                </div>
                <div className="p-3" data-scroll>
                  <StepBody
                    step={s}
                    ctx={ctx}
                    readOnly={!isAdmin}
                    onChange={(n) => setGraph((x) => ({ ...x, steps: { ...x.steps, [s.id]: n } }))}
                    handle={(okey, target) => <Handle step={s.id} okey={okey} target={target} />}
                  />
                </div>
              </div>
            );
          })}

          {/* Келесі қадам мәзірі */}
          {menu && (
            <div className="absolute z-20 w-[260px] rounded-lg border border-amo-border bg-amo-panel p-2 shadow-2xl" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between px-2 pb-1.5 text-sm font-semibold">
                Следующий шаг
                <button onClick={() => setMenu(null)} className="text-amo-muted hover:text-amo-text">×</button>
              </div>
              {ADD_TYPES.map((t) => (
                <button key={t} onClick={() => addStep(t)} className="mb-1 flex w-full items-center gap-2.5 rounded-md border border-amo-border px-2.5 py-1.5 text-left text-sm hover:border-amo-link hover:bg-amo-blue/5">
                  <span className={clsx('flex h-6 w-6 items-center justify-center rounded-full text-xs', STEP_STYLE[t].cls)}>{STEP_STYLE[t].icon}</span>
                  {STEP_LABEL[t]}
                </button>
              ))}
              {ids.filter((x) => x !== menu.step).length > 0 && (
                <div className="mt-2 border-t border-amo-border pt-2">
                  <div className="px-2 pb-1 text-xs text-amo-muted">Перейти на другой шаг</div>
                  <div className="max-h-40 overflow-y-auto" data-scroll>
                    {ids.filter((x) => x !== menu.step).map((x) => (
                      <button key={x} onClick={() => { link(menu.step, menu.key, x); setMenu(null); }} className="block w-full truncate rounded px-2 py-1 text-left text-sm hover:bg-amo-blue/10">
                        {num(x)}. {STEP_LABEL[g.steps[x].type]}{g.steps[x].text ? ` — ${g.steps[x].text!.slice(0, 30)}` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Масштаб */}
        <div className="absolute right-4 top-4 flex gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          {[['⛶', fit, 'Показать всё'], ['−', () => zoom(0.85), 'Уменьшить'], ['+', () => zoom(1.15), 'Увеличить']].map(([l, f, t]) => (
            <button key={l as string} onClick={f as () => void} title={t as string} className="flex h-9 w-9 items-center justify-center rounded-full border border-amo-border bg-amo-panel text-lg text-amo-muted shadow hover:text-amo-text">{l as string}</button>
          ))}
          <span className="flex h-9 items-center rounded-full border border-amo-border bg-amo-panel px-3 text-xs text-amo-muted">{Math.round(view.z * 100)}%</span>
        </div>
        {!ids.length && (
          <div className="pointer-events-none absolute inset-x-0 bottom-8 text-center text-sm text-amo-muted">
            Нажмите <b>+</b> рядом с «Запуск бота», чтобы добавить первый шаг. Блоки можно перетаскивать за заголовок, поле — мышью, масштаб — Ctrl + колесо.
          </div>
        )}
      </div>

      {trigEdit && (
        <TriggerModal
          trigger={trigEdit === 'new' ? null : trigEdit}
          hours={bot.hours}
          keepUnread={bot.keep_unread}
          labels={labels}
          onClose={() => setTrigEdit(null)}
          onSave={(t, hours, keep) => {
            patch((b) => ({
              ...b,
              hours,
              keep_unread: keep,
              triggers: t ? (b.triggers.some((x) => x.id === t.id) ? b.triggers.map((x) => (x.id === t.id ? t : x)) : [...b.triggers, t]) : b.triggers,
            }));
            setTrigEdit(null);
          }}
          onDelete={(tid) => { patch((b) => ({ ...b, triggers: b.triggers.filter((x) => x.id !== tid) })); setTrigEdit(null); }}
        />
      )}

      {preview && <BotPreview graph={g} name={bot.name} onClose={() => setPreview(false)} />}

      <Modal open={!!errors} onClose={() => setErrors(null)} title="Проверьте бота">
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm">
          {(errors ?? []).map((e, i) => <li key={i}>{e}</li>)}
        </ul>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => setErrors(null)}>Исправить</Button>
          {bot.name.trim() && <Button onClick={() => save(true)}>Сохранить всё равно</Button>}
        </div>
      </Modal>
    </div>
  );
}
