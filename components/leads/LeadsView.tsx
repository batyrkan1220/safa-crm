'use client';
import { AutoMore } from '../AutoMore';
import { kickBots } from '@/lib/bots/kick';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { humanError } from '@/lib/errors';
import { PipelinesMenu } from '../settings/PipelineSettings';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cacheGet, cacheSet } from '@/lib/viewCache';
import { liveThrottle } from '@/lib/live';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { applyFilter, isFilterEmpty, kanbanRpcFilter, type EntityFilter } from '@/lib/filters';
import { enrich, type Enriched } from '@/lib/enrich';
import { amoDate, daysSince, dt, initials, money } from '@/lib/format';
import { createLead, downloadCsv } from '@/lib/crud';
import type { Lead, Stage } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { FilterPanel } from '../FilterPanel';
import { EntityTable, type Column } from '../EntityTable';
import { BulkActions, BulkBar, BulkInline } from '../BulkActions';
import { Button, Dropdown, Input, MenuItem, Modal, Select, StagePill, useToast } from '../ui';
import { IconDots, IconKanban, IconList } from '../icons';

const PAGE = 50;

type Row = Lead & { x?: Enriched };

export function LeadsView({ pipelineId, mode }: { pipelineId: number; mode: 'kanban' | 'list' }) {
  const refs = useRefs();
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const stages = useMemo(() => refs.stagesOf(pipelineId), [refs, pipelineId]);
  const pipeline = refs.pipeline(pipelineId);
  const [filter, setFilter] = useState<EntityFilter>({ preset: 'open', pipelineId });
  // Кэш: бетке қайта келгенде соңғы деректер бірден көрінеді, сосын үнсіз жаңарады
  const cKey = `leads:${refs.tenant.id}:${refs.me.id}:${pipelineId}:${mode}:${JSON.stringify(filter)}`;
  type Snap = { cols?: Record<number, Row[]>; stats?: Record<number, { cnt: number; total: number }>; rows?: Row[]; total?: number };
  // Сервер мен браузер бірдей бос күйден бастайды (әйтпесе React #418 гидратация қатесі);
  // кэш экранға шықпай тұрып (useLayoutEffect) қолданылады — жыпылықтамайды
  const [cols, setCols] = useState<Record<number, Row[]>>({});
  const [stats, setStats] = useState<Record<number, { cnt: number; total: number }>>({});
  const [listRows, setListRows] = useState<Row[]>([]);
  const [listTotal, setListTotal] = useState(0);
  /** Деректер кемінде бір рет келді ме — келмесе бос баған емес, қаңқа (skeleton) көрсетіледі */
  const [loaded, setLoaded] = useState(false);
  const loadedKey = useRef('');
  // Сүзгі ауысса — сол сүзгінің кэші болса бірден көрсету, болмаса қаңқа
  useLayoutEffect(() => {
    if (loadedKey.current === cKey) return;
    const c = cacheGet<Snap>(cKey);
    if (c) {
      if (c.cols) setCols(c.cols);
      if (c.stats) setStats(c.stats);
      if (c.rows) { setListRows(c.rows); setListTotal(c.total ?? 0); }
      setLoaded(true);
    } else {
      // Жаңа сүзгінің кэші жоқ — ескі карточкаларды қалдырмаймыз (қаңқа + ескі деректер араласпасын)
      setCols({});
      setLoaded(false);
    }
  }, [cKey]);
  const cKeyRef = useRef(cKey);
  cKeyRef.current = cKey;
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const [listPage, setListPage] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [dragId, setDragId] = useState<number | null>(null);
  /** Сүйреп келе жатқан карточка қай этаптың үстінде тұр — сол этап белгіленеді */
  const [overStage, setOverStage] = useState<number | null>(null);
  /** Сүйреліп жатқан сделка — ref-те: тастау кезінде state әлі тазаланып үлгерсе де жоғалмайды */
  const dragging = useRef<{ id: number; from: number } | null>(null);
  useEffect(() => { if (dragId === null) setOverStage(null); }, [dragId]);
  const [lossFor, setLossFor] = useState<{ lead: number; stage: number } | null>(null);
  const [quick, setQuick] = useState<number | null>(null);
  const [tableSettings, setTableSettings] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [pipeMenu, setPipeMenu] = useState(false);

  // Канбанда барлық этап: ашықтар, сосын «Успешно реализовано» және «Закрыто и не реализовано»
  const visibleStages = stages.filter((s) => s.kind === 'open' || s.kind === 'won' || s.kind === 'lost' || (s.kind === 'unsorted' && !!pipeline?.unsorted_enabled && (stats[s.id]?.cnt ?? 0) > 0));
  const ctx = { meId: refs.me.id, stages: refs.stages };

  const loadStage = useCallback(
    async (stage: Stage, offset = 0, skipEnrich = false) => {
      const supabase = sb();
      if (filter.stageIds?.length && !filter.stageIds.includes(stage.id)) return { rows: [] as Row[], cnt: 0 };
      let q = supabase.from('leads').select('*', { count: 'exact' });
      // stageIds пресеттің этап шектеуін алмастырады; mine/no_tasks/overdue/deleted сақталады
      q = (await applyFilter(supabase, q, 'lead', { ...filter, stageIds: [stage.id] }, ctx)).q;
      // Соңғы жылжытылған жоғарыда — ауыстырылған сделка бағанда міндетті түрде көрінеді
      const { data, count } = await q.order('stage_changed_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).range(offset, offset + PAGE - 1);
      const rows: Row[] = data ?? [];
      if (!skipEnrich) {
        const x = await enrich(supabase, 'lead', rows.map((r) => r.id));
        rows.forEach((r) => (r.x = x[r.id]));
      }
      return { rows, cnt: count ?? 0 };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filter, pipelineId],
  );

  const boardRef = useRef<HTMLDivElement>(null);
  // Канбанның айналдыру орны (көлденең + әр баған) — сделкаға кіріп «Назад» басқанда сол жерге қайтарамыз
  // Канбанның айналдыру орны. Пиксельмен емес, «якорьмен» сақтаймыз: әр бағандағы көрініп тұрған бірінші карточка
  // және оның бағанның жоғарғы шетінен арақашықтығы. Оралғанда дәл сол карточканы дәл сол орынға қоямыз —
  // жаңа сделка қосылып не карточка биіктігі өзгерсе де ауытқымайды.
  type Anchor = { id: number; off: number; top: number };
  const scrollKey = 'kscroll:' + cKey;
  const scrollT = useRef<number | null>(null);
  /** Қалпына келтіру режимі: оралғаннан кейін деректер жаңарғанша (≤4 с) якорьді ұстап тұрамыз; қолданушы айналдырса — тоқтаймыз */
  const restoring = useRef<{ key: string; until: number } | null>(null);
  const saveScroll = useCallback(() => {
    if (scrollT.current != null) return;
    if (restoring.current && restoring.current.key === cKeyRef.current && Date.now() < restoring.current.until) return;
    scrollT.current = window.requestAnimationFrame(() => {
      scrollT.current = null;
      const b = boardRef.current;
      if (!b) return;
      const anchors: Record<string, Anchor> = {};
      b.querySelectorAll<HTMLElement>('[data-col]').forEach((col) => {
        if (col.scrollTop <= 0) return;
        const ct = col.getBoundingClientRect().top;
        const card = [...col.querySelectorAll<HTMLElement>('[data-lead]')].find((c) => c.getBoundingClientRect().bottom > ct + 1);
        anchors[col.dataset.col!] = { id: card ? Number(card.dataset.lead) : 0, off: card ? card.getBoundingClientRect().top - ct : 0, top: col.scrollTop };
      });
      try { sessionStorage.setItem(scrollKey, JSON.stringify({ x: b.scrollLeft, anchors })); } catch {}
    });
  }, [scrollKey]);
  const applyScroll = useCallback(() => {
    const b = boardRef.current;
    if (!b) return;
    let saved: { x: number; anchors?: Record<string, Anchor> } | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(scrollKey) ?? 'null'); } catch {}
    if (!saved?.anchors) return;
    b.scrollLeft = saved.x;
    b.querySelectorAll<HTMLElement>('[data-col]').forEach((col) => {
      const a = saved!.anchors![col.dataset.col!];
      if (!a) return;
      const card = a.id ? col.querySelector<HTMLElement>(`[data-lead="${a.id}"]`) : null;
      if (card) col.scrollTop += card.getBoundingClientRect().top - col.getBoundingClientRect().top - a.off;
      else col.scrollTop = a.top; // карточка әлі жүктелмеген — шамамен орны (AutoMore келесісін жүктейді)
    });
  }, [scrollKey]);
  // Бетке келгенде (не сүзгі ауысқанда) — қалпына келтіруді бастаймыз
  useLayoutEffect(() => {
    if (mode !== 'kanban') return;
    restoring.current = { key: cKey, until: Date.now() + 4000 };
    const stop = () => { restoring.current = null; };
    const b = boardRef.current;
    b?.addEventListener('wheel', stop, { passive: true });
    b?.addEventListener('touchstart', stop, { passive: true });
    b?.addEventListener('pointerdown', stop, { passive: true });
    return () => {
      b?.removeEventListener('wheel', stop);
      b?.removeEventListener('touchstart', stop);
      b?.removeEventListener('pointerdown', stop);
    };
  }, [mode, cKey]);
  // Деректер келген/жаңарған сайын (қалпына келтіру уақытында) якорьге қайта қоямыз
  useLayoutEffect(() => {
    const r = restoring.current;
    if (mode !== 'kanban' || !r || r.key !== cKey || Date.now() > r.until) return;
    applyScroll();
  }, [cols, mode, cKey, applyScroll]);
  const dragFrom = dragId === null ? null : Number(Object.entries(cols).find(([, v]) => v.some((l) => l.id === dragId))?.[0] ?? NaN);
  const kSeq = useRef(0);
  /** Live жаңартуда бұрын айналдырып жүктелген карточкалар жоғалмауы үшін: ең ұзын бағанның көлемі */
  const colsRef = useRef(cols);
  colsRef.current = cols;
  const lSeq = useRef(0);
  const loadKanban = useCallback(async () => {
    const my = ++kSeq.current;
    const supabase = sb();
    // Осы сүзгінің деректері экранда тұрса — сол көлемде жаңартамыз, әйтпесе алғашқы бет
    // Сделкадан «Назад» басып оралғанда — экрандағы (не кэштегі) тереңдікте жаңартамыз, басына лақтырмаймыз
    const have = Object.values(colsRef.current).some((v) => v.length) ? colsRef.current : (cacheGet<Snap>(cKey)?.cols ?? {});
    const lim = loadedKey.current === cKey || cacheGet<Snap>(cKey) ? Math.min(300, Math.max(PAGE, ...Object.values(have).map((v) => v.length))) : PAGE;
    const empty = isFilterEmpty(filter) && (filter.preset === 'open' || !filter.preset);
    const targets = stages.filter((s) => s.kind === 'open' || s.kind === 'unsorted' || s.kind === 'won' || s.kind === 'lost');
    const closed = stages.filter((s) => s.kind === 'won' || s.kind === 'lost');
    if (empty) {
      // Жылдам жол: бүкіл канбан + санауыштар — 2 параллель сұраныс
      // kanban_board тек ашық этаптарды береді — жабық екеуі бөлек жүктеледі
      const [board, st] = await Promise.all([
        supabase.rpc('kanban_board', { p_pipeline: pipelineId, p_limit: lim }),
        supabase.rpc('stage_stats', { p_pipeline: pipelineId }),
      ]);
      const stt: Record<number, { cnt: number; total: number }> = {};
      (st.data ?? []).forEach((r: any) => (stt[r.stage_id] = { cnt: Number(r.cnt), total: Number(r.total) }));
      if (!board.error) {
        const next: Record<number, Row[]> = {};
        targets.forEach((s) => (next[s.id] = []));
        for (const r of (board.data ?? []) as Row[]) (next[r.stage_id] ??= []).push(r);
        // Ескі kanban_board (жабық этаптарсыз) болса — жабық бағандарды бөлек жүктеу
        const miss = closed.filter((s) => !next[s.id]?.length && (stt[s.id]?.cnt ?? 0) > 0);
        if (miss.length) {
          const extra = await Promise.all(miss.map((s) => loadStage(s, 0)));
          miss.forEach((s, i) => (next[s.id] = extra[i].rows));
        }
        if (my !== kSeq.current) return;
        setCols(next);
        setStats(stt);
        setLoaded(true); loadedKey.current = cKeyRef.current;
        cacheSet(cKeyRef.current, { cols: next, stats: stt });
        return;
      }
      setStats(stt);
    }
    // Сүзгі бар — бір RPC: бүкіл тақта + дәл санауыштар (қате болса — ескі жол)
    try {
      const pf = await kanbanRpcFilter(supabase, filter, ctx, targets.map((s) => s.id));
      if (pf) {
        const { data, error } = await supabase.rpc('kanban_filtered', { p_pipeline: pipelineId, p_f: pf, p_limit: lim });
        if (!error && data) {
          const next: Record<number, Row[]> = {};
          const st2: Record<number, { cnt: number; total: number }> = {};
          targets.forEach((s) => { next[s.id] = []; st2[s.id] = { cnt: 0, total: 0 }; });
          for (const r of (data.rows ?? []) as Row[]) (next[r.stage_id] ??= []).push(r);
          for (const r of (data.stats ?? []) as any[]) st2[r.stage_id] = { cnt: Number(r.cnt), total: Number(r.total) };
          if (my !== kSeq.current) return;
          setCols(next);
          setStats(st2);
          setLoaded(true); loadedKey.current = cKeyRef.current;
          cacheSet(cKeyRef.current, { cols: next, stats: st2 });
          return;
        }
      }
    } catch { /* ескі жолға */ }
    // Ескі жол: этаптар параллель, байытуы — бір рет барлығына
    const res = await Promise.all(targets.map((s) => loadStage(s, 0, true)));
    const all = res.flatMap((r) => r.rows);
    const x = await enrich(supabase, 'lead', all.map((r) => r.id));
    all.forEach((r) => (r.x = x[r.id]));
    const next: Record<number, Row[]> = {};
    const st2: Record<number, { cnt: number; total: number }> = {};
    targets.forEach((s, i) => {
      next[s.id] = res[i].rows;
      st2[s.id] = { cnt: res[i].cnt, total: res[i].rows.reduce((a, r) => a + Number(r.price), 0) };
    });
    if (my !== kSeq.current) return;
    setCols(next);
    if (!empty) setStats(st2);
    setLoaded(true); loadedKey.current = cKeyRef.current;
    cacheSet(cKeyRef.current, { cols: next, stats: empty ? undefined : st2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, pipelineId, stages, loadStage]);

  const loadList = useCallback(
    async (page = 0) => {
      const my = page === 0 ? ++lSeq.current : lSeq.current;
      const supabase = sb();
      let q = supabase.from('leads').select('*', page === 0 ? { count: 'exact' } : {});
      q = (await applyFilter(supabase, q, 'lead', filter, ctx)).q;
      const { data, count } = await q.order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
      const rows: Row[] = data ?? [];
      const x = await enrich(supabase, 'lead', rows.map((r) => r.id));
      rows.forEach((r) => (r.x = x[r.id]));
      if (my !== lSeq.current) return;
      setListRows((prev) => (page === 0 ? rows : [...prev, ...rows]));
      if (page === 0) setListTotal(count ?? 0);
      setListPage(page);
      if (page === 0) { setLoaded(true); loadedKey.current = cKeyRef.current; cacheSet(cKeyRef.current, { rows, total: count ?? 0 }); }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filter],
  );

  useEffect(() => {
    // Қате болса да қаңқада қатып қалмайды
    const p = mode === 'kanban' ? loadKanban() : loadList(0);
    p.catch((e) => {
      console.error('leads load', e);
      setLoaded(true);
      toast('Не удалось загрузить сделки — попробуйте ещё раз');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, loadKanban, loadList]);

  // Карточка басқа бағанға ауысқанда элемент қайта құрылады да, onDragEnd шықпай қалады —
  // сондықтан төменгі «Удалить / Закрыто / Успешно» панелі қалып қоймауы үшін жалпы тыңдаушы
  // Тастау, тышқанды жіберу, Esc, терезеден шығу — қай жағдайда да сүйреу күйі тазаланады
  useEffect(() => {
    if (dragId === null) return;
    // Тастау өңделіп болған соң ғана тазалау (бағананың onDrop-ы бірінші орындалсын)
    const clear = () => setTimeout(() => { dragging.current = null; setDragId(null); }, 0);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && clear();
    const evs = ['dragend', 'drop', 'mouseup', 'pointerup'] as const;
    evs.forEach((ev) => window.addEventListener(ev, clear));
    window.addEventListener('keydown', esc, true);
    // Терезе фокусын жоғалтса (басқа бағдарламаға ауысу) — capture емес, тек терезенің өзі
    window.addEventListener('blur', clear);
    // Сүйреу басталған соң тышқан қозғалса, бірақ dragover келмесе (браузер сүйреуді тоқтатқан) — тазалау
    let last = Date.now();
    const alive = () => { last = Date.now(); };
    window.addEventListener('dragover', alive, true);
    const t = setInterval(() => { if (Date.now() - last > 4000) clear(); }, 500);
    return () => {
      evs.forEach((ev) => window.removeEventListener(ev, clear));
      window.removeEventListener('keydown', esc, true);
      window.removeEventListener('blur', clear);
      window.removeEventListener('dragover', alive, true);
      clearInterval(t);
    };
  }, [dragId]);

  // Live режим: сделка жылжыса / өзгерсе, жаңа хабар келсе — экран жүктелмей, үнсіз жаңарады
  const dragRef = useRef<number | null>(null);
  dragRef.current = dragId;
  const reloadRef = useRef<() => void>(() => {});
  reloadRef.current = () => (mode === 'kanban' ? loadKanban() : loadList(0));
  const plainRef = useRef(true);
  plainRef.current = isFilterEmpty(filter) && (filter.preset === 'open' || !filter.preset);
  useEffect(() => {
    const supabase = sb();
    // Толық қайта жүктеу — 6 секундта бір реттен жиі емес; карточканы сүйреп тұрғанда күтеді
    const live = liveThrottle(() => {
      if (dragRef.current !== null) { live.now(700); return; }
      reloadRef.current();
    }, 6000, 500);
    /** Экрандағы бір карточканы сұраныссыз жаңарту; карточка табылмаса — false */
    const patchCard = (id: number, f: (r: Row) => Row) => {
      setCols((c) => {
        for (const [k, v] of Object.entries(c)) {
          const i = v.findIndex((r) => r.id === id);
          if (i < 0) continue;
          const col = v.slice();
          col[i] = f(col[i]);
          return { ...c, [k]: col };
        }
        return c;
      });
      setListRows((rows) => (rows.some((r) => r.id === id) ? rows.map((r) => (r.id === id ? f(r) : r)) : rows));
    };
    const onBoard = (id: number) => Object.values(colsRef.current).flat().find((r) => r.id === id);
    const ch = supabase
      .channel('leads-live-' + pipelineId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads', filter: `pipeline_id=eq.${pipelineId}` }, (p: any) => {
        const n = p.new as Lead | undefined;
        const cur = n?.id ? onBoard(n.id) : undefined;
        // Этапы, бюджеті, өшірілуі өзгермесе — тек сол карточка жаңарады (санауыштарға әсері жоқ)
        if (p.eventType === 'UPDATE' && plainRef.current && n && cur && cur.stage_id === n.stage_id && Number(cur.price) === Number(n.price) && !n.deleted_at) {
          patchCard(n.id, (r) => ({ ...r, ...n, x: r.x }));
          return;
        }
        live.hit();
      })
      // Жаңа WhatsApp хабары → тек сол карточкадағы соңғы хабар мен қызыл нүкте (бүкіл тақта қайта жүктелмейді)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, (p: any) => {
        const c = p.new;
        if (!c?.lead_id) return;
        patchCard(c.lead_id, (r) => {
          if (r.x?.lastAt && c.last_message_at && r.x.lastAt > c.last_message_at) return r;
          return { ...r, x: { ...(r.x ?? { tags: [], overdue: false }), avatar: c.avatar_url, messenger: c.messenger, lastText: c.last_message_text ?? r.x?.lastText, lastAuthor: c.last_message_author, lastAt: c.last_message_at, needsReply: !!c.needs_reply, channel: c.channel_label } };
        });
      })
      .subscribe();
    // Қойындыға қайтып келгенде: ұзақ болмаған болса ғана жаңарту
    let hiddenAt = 0;
    const vis = () => {
      if (document.visibilityState !== 'visible') { hiddenAt = Date.now(); return; }
      if (live.dirty || Date.now() - hiddenAt > 30_000) live.now();
    };
    const online = () => live.now();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', online);
    return () => {
      live.stop();
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('online', online);
      supabase.removeChannel(ch);
    };
  }, [pipelineId]);

  async function moveLead(leadId: number, stageId: number, lossReason?: number) {
    const target = refs.stage(stageId);
    if (target?.kind === 'lost' && lossReason === undefined && refs.lossReasons.length) {
      setLossFor({ lead: leadId, stage: stageId });
      return;
    }
    const patch: Record<string, unknown> = { stage_id: stageId };
    if (lossReason) patch.loss_reason_id = lossReason;
    // оптимистік жаңарту: карточка және бағандардағы сан/сома бірден өзгереді
    const moving = Object.values(cols).flat().find((l) => l.id === leadId);
    const fromStage = moving?.stage_id;
    if (moving && fromStage !== stageId) {
      const price = Number(moving.price) || 0;
      setStats((st) => ({
        ...st,
        ...(fromStage != null && st[fromStage] ? { [fromStage]: { cnt: Math.max(0, st[fromStage].cnt - 1), total: st[fromStage].total - price } } : {}),
        [stageId]: { cnt: (st[stageId]?.cnt ?? 0) + 1, total: (st[stageId]?.total ?? 0) + price },
      }));
    }
    setCols((c) => {
      const all = Object.values(c).flat();
      const lead = all.find((l) => l.id === leadId);
      const next: Record<number, Row[]> = {};
      for (const [k, v] of Object.entries(c)) next[Number(k)] = v.filter((l) => l.id !== leadId);
      if (lead && next[stageId]) next[stageId] = [{ ...lead, stage_id: stageId }, ...next[stageId]];
      return next;
    });
    const { error } = await sb().from('leads').update(patch).eq('id', leadId);
    if (error) toast(humanError(error.message), true);
    else kickBots();
    loadKanban(); // қате болса да сделка өз орнына қайтады

  }

  // Неразобранное: «Принять» — бірінші ашық этапқа, жауапты — мен (егер бос болса); «Отклонить» — «Закрыто и не реализовано»
  async function acceptUnsorted(leadId: number) {
    const first = stages.find((x) => x.kind === 'open');
    if (!first) return;
    const lead = Object.values(cols).flat().find((x) => x.id === leadId);
    await ok(sb().from('leads').update({ stage_id: first.id, unsorted_category: null, ...(lead?.responsible_id ? {} : { responsible_id: refs.me.id }) }).eq('id', leadId));
    kickBots();
    loadKanban();
  }
  async function declineUnsorted(leadId: number) {
    const lost = stages.find((x) => x.kind === 'lost');
    if (!lost) return;
    await ok(sb().from('leads').update({ stage_id: lost.id }).eq('id', leadId));
    kickBots();
    loadKanban();
  }

  // Сүзгіге сай барлық сделкалардың id-лері (amo «Выбрать все»)
  // Белгіленгендердің бюджеті («Выбрано N на ₸…»)
  const [extraPrices, setExtraPrices] = useState<Record<number, number>>({});
  const selSum = useMemo(() => {
    const m: Record<number, number> = { ...extraPrices };
    listRows.forEach((r) => (m[r.id] = Number(r.price)));
    Object.values(cols).flat().forEach((r) => (m[r.id] = Number(r.price)));
    return selected.reduce((a, id) => a + (m[id] ?? 0), 0);
  }, [selected, listRows, cols, extraPrices]);
  const takeIds = (data: any[] | null) => {
    const ex: Record<number, number> = {};
    (data ?? []).forEach((r: any) => (ex[r.id] = Number(r.price)));
    setExtraPrices(ex);
    setSelected((data ?? []).map((r: any) => r.id));
  };

  async function selectAllByFilter() {
    const supabase = sb();
    let q = supabase.from('leads').select('id, price');
    q = (await applyFilter(supabase, q, 'lead', mode === 'kanban' ? { ...filter, pipelineId } : filter, ctx)).q;
    const { data } = await q.limit(10000);
    setSelected((data ?? []).map((r: any) => r.id));
  }
  // Жылдам таңдау: сүзгі бойынша алғашқы N сделка (канбанда — қажет болса бір этаптан)
  const [selStage, setSelStage] = useState<number | 0>(0);
  // «Вид карточки»: канбан карточкасында не көрсетілетіні (әр пайдаланушының браузерінде сақталады)
  const [cardOpts, setCardOpts] = useState<Record<CardOpt, boolean>>(CARD_DEFAULTS);
  const [cardCfgOpen, setCardCfgOpen] = useState(false);
  // Карточкада көрсетілетін қосымша өрістер (жүйедегі барлық өрістен таңдалады)
  const [cardFields, setCardFields] = useState<string[]>([]);
  const [fieldQ, setFieldQ] = useState('');
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem('crm-card-view') ?? 'null');
      if (v) setCardOpts({ ...CARD_DEFAULTS, ...v });
      const f = JSON.parse(localStorage.getItem('crm-card-fields') ?? 'null');
      if (Array.isArray(f)) setCardFields(f);
    } catch {}
  }, []);
  const toggleCardField = (key: string, on: boolean) =>
    setCardFields((cur) => {
      const n = on ? [...cur.filter((x) => x !== key), key] : cur.filter((x) => x !== key);
      try { localStorage.setItem('crm-card-fields', JSON.stringify(n)); } catch {}
      return n;
    });
  const leadFields = refs.fieldsOf('lead');
  const shownFields = cardFields.map((k) => leadFields.find((f) => (f.code ?? String(f.id)) === k)).filter(Boolean) as typeof leadFields;
  const setCardOpt = (k: CardOpt, v: boolean) =>
    setCardOpts((o) => {
      const n = { ...o, [k]: v };
      try { localStorage.setItem('crm-card-view', JSON.stringify(n)); } catch {}
      return n;
    });
  const [pickOpen, setPickOpen] = useState(false);
  async function selectFirst(n: number) {
    const supabase = sb();
    let q = supabase.from('leads').select('id, price');
    const f = mode === 'kanban' ? { ...filter, pipelineId, ...(selStage ? { stageIds: [selStage] } : {}) } : filter;
    q = (await applyFilter(supabase, q, 'lead', f, ctx)).q;
    const { data } = await q.order('created_at', { ascending: false }).limit(n);
    takeIds(data);
  }
  const totalForSelect = mode === 'kanban' ? visibleStages.reduce((a, s) => a + (stats[s.id]?.cnt ?? 0), 0) : listTotal;
  function afterBulk(msg?: string) {
    setSelected([]);
    setSelStage(0);
    if (msg) toast(msg);
    if (mode === 'kanban') loadKanban();
    else loadList(0);
  }
  // Таңдау тек әдейі: карточканы ~0,5 сек басып ұстау немесе Ctrl/⌘ + басу.
  // Таңдау режимінде (бірдеңе белгіленгенде) карточканы басу — белгілеу/алу, ашылмайды.
  const pressRef = useRef<{ t?: ReturnType<typeof setTimeout>; fired?: boolean; x?: number; y?: number }>({});
  function startPress(e: React.PointerEvent, id: number, stageId: number) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    pressRef.current = { x: e.clientX, y: e.clientY, fired: false };
    pressRef.current.t = setTimeout(() => {
      pressRef.current.fired = true;
      // Таңдау басталған этап — жылдам таңдау (30/50/100/Все) тек осы этапқа қолданылады
      setSelected((x) => { if (!x.length) setSelStage(stageId); return x.includes(id) ? x : [...x, id]; });
      if (navigator.vibrate) navigator.vibrate(30);
    }, 500);
  }
  function cancelPress() {
    if (pressRef.current.t) clearTimeout(pressRef.current.t);
    pressRef.current.t = undefined;
  }
  function cardClick(e: React.MouseEvent, id: number, stageId: number) {
    const el = e.target as HTMLElement;
    if (el.closest('input[type=checkbox]')) return;
    if (pressRef.current.fired) {
      pressRef.current.fired = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.ctrlKey || e.metaKey || selected.length > 0) {
      if (el.closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      if (!selected.length) setSelStage(stageId);
      toggleSel(id);
      return;
    }
    // Карточканың кез келген жерін басқанда сделка ашылады (батырмалар мен сілтемелер өз жұмысын істейді)
    if (el.closest('button, a, select, input')) return;
    router.push(`/leads/${id}`);
  }
  const toggleSel = (id: number) => setSelected((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));

  /** Бағанның соңына жеткен этаптар (сервер бұдан артық бермейді) — «Загружается…» мәңгі айналып қалмайды */
  const [doneStages, setDoneStages] = useState<Record<number, boolean>>({});
  useEffect(() => setDoneStages({}), [filter, pipelineId]);
  const moreBusy = useRef<Record<number, boolean>>({});
  async function loadMore(stage: Stage) {
    if (moreBusy.current[stage.id]) return;
    moreBusy.current[stage.id] = true;
    try {
      const offset = cols[stage.id]?.length ?? 0;
      let rows: Row[] | null = null;
      // Сүзгісіз: бір жылдам сұраныс (индекс бойынша, санаусыз, бірден байытылған)
      if (isFilterEmpty(filter) && (filter.preset === 'open' || !filter.preset)) {
        const { data, error } = await sb().rpc('kanban_stage', { p_stage: stage.id, p_offset: offset, p_limit: PAGE });
        if (!error) rows = (data ?? []) as Row[];
      }
      if (!rows) rows = (await loadStage(stage, offset)).rows;
      const got = rows;
      setCols((c) => {
        const have = new Set((c[stage.id] ?? []).map((r) => r.id));
        const next = { ...c, [stage.id]: [...(c[stage.id] ?? []), ...got.filter((r) => !have.has(r.id))] };
        // Айналдырып жүктелгені де кэшке — сделкадан қайтқанда сол көлем бірден шығады
        cacheSet(cKeyRef.current, { cols: next, stats: statsRef.current });
        return next;
      });
      if (got.length < PAGE) setDoneStages((d) => ({ ...d, [stage.id]: true }));
    } catch {
      setDoneStages((d) => ({ ...d, [stage.id]: true }));
    } finally {
      moreBusy.current[stage.id] = false;
    }
  }

  async function exportCsv() {
    const supabase = sb();
    let q = supabase.from('leads').select('*');
    q = (await applyFilter(supabase, q, 'lead', filter, ctx)).q;
    const { data } = await q.limit(10000);
    const rows: Lead[] = data ?? [];
    const fields = refs.fieldsOf('lead');
    downloadCsv(`leads_${new Date().toISOString().slice(0, 10)}.csv`, [
      ['ID', 'Название', 'Бюджет', 'Воронка', 'Этап', 'Ответственный', 'Создана', 'Закрыта', ...fields.map((f) => f.name)],
      ...rows.map((r) => [
        r.id, r.name, r.price, refs.pipeline(r.pipeline_id)?.name, refs.stage(r.stage_id)?.name, refs.userName(r.responsible_id),
        dt(r.created_at), dt(r.closed_at), ...fields.map((f) => String(r.custom?.[f.code ?? f.id] ?? r.utm?.[f.code ?? ''] ?? '')),
      ]),
    ]);
  }

  const totalCount = mode === 'kanban' ? Object.entries(stats).filter(([k]) => visibleStages.some((s) => s.id === Number(k))).reduce((a, [, v]) => a + v.cnt, 0) : listTotal;
  const totalSum = Object.entries(stats).filter(([k]) => visibleStages.some((s) => s.id === Number(k))).reduce((a, [, v]) => a + v.total, 0);

  const columns: Column<Row>[] = [
    { key: 'stage', label: 'Этап сделки', render: (r) => { const s = refs.stage(r.stage_id); return s ? <StagePill name={s.name} color={s.color} /> : null; } },
    {
      key: 'responsible', label: 'Ответственный', render: (r) => r.responsible_id ? (
        <span className="flex items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-200 text-[10px] font-semibold text-amo-text/80">{initials(refs.userName(r.responsible_id))}</span>
          <span className="truncate">{refs.userName(r.responsible_id)}</span>
        </span>
      ) : <span className="text-amo-muted">—</span>,
    },
    {
      key: 'name', label: 'Название сделки', width: 220,
      render: (r) => (
        <span className="flex items-center gap-2">
          {r.x?.needsReply && <span className="h-2 w-2 shrink-0 rounded-full bg-[#f2526d]" title="Ждёт ответа" />}
          <Link href={`/leads/${r.id}`} className="truncate font-medium text-amo-link hover:underline">{r.name}</Link>
        </span>
      ),
    },
    {
      key: 'contact', label: 'Основной контакт', render: (r) => r.x?.contactName ? (
        <span className="flex items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amo-blue/[0.12] text-[10px] font-semibold text-amo-blue">{initials(r.x.contactName)}</span>
          <span className="truncate">{r.x.contactName}</span>
        </span>
      ) : '',
    },
    { key: 'phone', label: 'Телефон (контакт)', render: (r) => (r.x?.contactPhone ? <span className="tabular-nums text-amo-text/80">+{r.x.contactPhone}</span> : '') },
    { key: 'price', label: 'Бюджет', render: (r) => (Number(r.price) > 0 ? <span className="font-semibold tabular-nums">{money(r.price, refs.account.currency)}</span> : <span className="text-amo-muted">—</span>) },
    { key: 'created_at', label: 'Дата создания', render: (r) => dt(r.created_at) },
    { key: 'updated_at', label: 'Дата изменения', render: (r) => dt(r.updated_at) },
    { key: 'closed_at', label: 'Дата закрытия', render: (r) => dt(r.closed_at) },
    { key: 'created_by', label: 'Кем создана', render: (r) => refs.userName(r.created_by) },
    { key: 'updated_by', label: 'Кем изменена', render: (r) => refs.userName(r.updated_by) },
    { key: 'tags', label: 'Теги', render: (r) => r.x?.tags.join(', ') },
    { key: 'source', label: 'Источник', render: (r) => refs.sources.find((s) => s.id === r.source_id)?.name ?? '' },
    ...refs.fieldsOf('lead').map((f) => ({
      key: 'cf_' + f.id,
      label: f.name,
      render: (r: Row) => String(f.is_stats ? r.utm?.[f.code ?? ''] ?? '' : r.custom?.[f.code ?? f.id] ?? ''),
    })),
  ];

  return (
    <div className="flex h-screen flex-col">
      <div className="page-head flex h-16 shrink-0 items-center border-b border-amo-border bg-white">
        <div className="relative flex items-center gap-3 px-6">
          <button onClick={() => setPipeMenu((o) => !o)} className="page-title flex items-center gap-1 hover:text-amo-link">
            {pipeline?.name}
            <span className="text-[11px] text-amo-muted">▾</span>
          </button>
          {pipeMenu && (
            // Воронкаларды басқару осы жерден: ауысу, ✎ атауын өзгерту / архив / жою, ⚙ этаптар, + қосу
            <PipelinesMenu
              currentId={pipelineId}
              className="top-12"
              onClose={() => setPipeMenu(false)}
              hrefFor={(id) => `/leads/${mode === 'kanban' ? 'pipeline' : 'list'}/${id}`}
            />
          )}
          <span className="seg">
            <Link href={`/leads/pipeline/${pipelineId}`} className={clsx(mode === 'kanban' && 'on')} title="Воронка">
              <IconKanban />
            </Link>
            <Link href={`/leads/list/${pipelineId}`} className={clsx(mode === 'list' && 'on')} title="Список">
              <IconList />
            </Link>
          </span>
        </div>
        <FilterPanel
          entity="lead"
          value={filter}
          onChange={(f) => setFilter({ ...f, pipelineId })}
          total={`${totalCount} сделок${mode === 'kanban' ? ': ' + money(totalSum, refs.account.currency) : ''}`}
        />
        <div className="flex items-center gap-2 px-4">
          <Dropdown trigger={<button className="p-2 text-amo-muted"><IconDots /></button>}>
            {(close) => (
              <>
                <MenuItem onClick={() => { close(); setPickOpen(true); }}>☐ Выбрать сделки (30 / 50 / 100 / все)</MenuItem>
                {refs.scope('lead', 'export') !== 'none' && <MenuItem onClick={() => { close(); exportCsv(); }}>Экспорт</MenuItem>}
                <MenuItem onClick={() => { close(); window.print(); }}>Печать</MenuItem>
                {mode === 'list' && <MenuItem onClick={() => { close(); setTableSettings(true); }}>Настройки таблицы</MenuItem>}
                {mode === 'kanban' && <MenuItem onClick={() => { close(); setCardCfgOpen(true); }}>Вид карточки</MenuItem>}
                <MenuItem onClick={() => { close(); router.push('/leads/duplicates'); }}>Поиск дублей</MenuItem>
                {refs.can('import') && <MenuItem onClick={() => { close(); router.push('/import'); }}>Импорт</MenuItem>}
              </>
            )}
          </Dropdown>
          {refs.me.role === 'admin' && (
            <Link href={`/settings/pipelines/${pipelineId}`} className="rounded-lg border border-amo-border px-3.5 py-1.5 text-[13px] font-semibold transition hover:border-amo-blue/60 hover:text-amo-link">
              Настроить
            </Link>
          )}
          <Button variant="primary" onClick={() => router.push(`/leads/add?pipeline=${pipelineId}`)}>
            + Сделка
          </Button>
        </div>
      </div>

      {mode === 'kanban' ? (
        <>
        <div
          ref={boardRef}
          className="no-scrollbar flex flex-1 gap-2.5 overflow-x-auto overflow-y-hidden px-3 pb-2 pt-2"
          onScrollCapture={saveScroll}
          onDragOver={(e) => {
            // Карточканы шетке апарғанда тақта өзі жылжиды
            const el = boardRef.current;
            if (!el) return;
            const r = el.getBoundingClientRect();
            // Шетке жақындаған сайын жылдамырақ
            const edge = 120;
            if (e.clientX > r.right - edge) el.scrollLeft += Math.ceil(((e.clientX - (r.right - edge)) / edge) * 28);
            else if (e.clientX < r.left + edge) el.scrollLeft -= Math.ceil((((r.left + edge) - e.clientX) / edge) * 28);
          }}
        >
          {visibleStages.map((s) => (
            <div
              key={s.id}
              className={clsx(
                'kanban-col flex flex-col rounded-md transition-colors',
                dragId !== null && overStage === s.id && dragFrom !== s.id && 'bg-amo-blue/10 ring-2 ring-amo-blue',
                dragId !== null && overStage !== s.id && dragFrom !== s.id && 'outline-dashed outline-1 outline-amo-border',
              )}
              onDragEnter={() => dragId !== null && setOverStage(s.id)}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (overStage !== s.id) setOverStage(s.id); }}
              onDrop={(e) => {
                e.preventDefault();
                const d = dragging.current ?? (dragId !== null ? { id: dragId, from: dragFrom ?? -1 } : null);
                dragging.current = null;
                setDragId(null);
                setOverStage(null);
                if (d && d.from !== s.id) moveLead(d.id, s.id);
              }}
            >
              <div className="pb-2">
                <div className="stage-head group/h flex h-10 items-center gap-2 px-3">
                  {selected.length > 0 && (cols[s.id]?.length ?? 0) > 0 && (
                    <input
                      type="checkbox"
                      title="Выбрать все сделки этапа"
                      checked={(cols[s.id] ?? []).every((l) => selected.includes(l.id))}
                      onChange={(e) => {
                        const ids = (cols[s.id] ?? []).map((l) => l.id);
                        if (e.target.checked) setSelStage(s.id);
                        setSelected((x) => (e.target.checked ? Array.from(new Set([...x, ...ids])) : x.filter((y) => !ids.includes(y))));
                      }}
                      className="h-3.5 w-3.5 cursor-pointer"
                    />
                  )}
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color, boxShadow: `0 0 0 3px ${s.color}33` }} />
                  <div className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{s.name}</div>
                  <span className="shrink-0 rounded-md bg-amo-text/[0.06] px-1.5 py-0.5 text-[11.5px] font-semibold tabular-nums text-amo-muted">{stats[s.id]?.cnt ?? 0}</span>
                </div>
                {Number(stats[s.id]?.total ?? 0) > 0 && (
                  <div className="mt-1.5 px-1 text-[12px] tabular-nums text-amo-muted">
                    Сумма: <span className="font-semibold text-amo-text">{money(stats[s.id]?.total ?? 0, refs.account.currency)}</span>
                  </div>
                )}
              </div>
              <div data-col={s.id} className="flex-1 space-y-2 overflow-y-auto pb-24 pt-1">
                {dragId !== null && overStage === s.id && dragFrom !== s.id && (
                  <div className="flex h-16 items-center justify-center rounded-sm border-2 border-dashed border-amo-blue bg-amo-blue/5 text-[13px] font-semibold text-amo-link">
                    Переместить в «{s.name}»
                  </div>
                )}
                {/* Жылдам қосу — тек бірінші этапта («Новая сделка»), amo-дағыдай */}
                {s.id === visibleStages.find((x) => x.kind === 'open')?.id &&
                  (quick === s.id ? (
                    <QuickAdd stage={s} onClose={() => setQuick(null)} onCreated={() => { setQuick(null); loadKanban(); }} />
                  ) : (
                    <button onClick={() => setQuick(s.id)} className="w-full rounded-lg border border-dashed border-amo-border bg-amo-panel/60 py-2 text-[13px] text-amo-muted transition hover:border-amo-link hover:text-amo-link">
                      Быстрое добавление
                    </button>
                  ))}
                {!loaded && !(cols[s.id]?.length) && <ColSkeleton n={4 - (visibleStages.indexOf(s) % 3)} />}
                {loaded && !(cols[s.id]?.length) && dragId === null && s.id !== visibleStages.find((x) => x.kind === 'open')?.id && (
                  <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed border-amo-border/80 py-6 text-[12.5px] text-amo-muted/80">
                    <span className="text-lg opacity-60">○</span>Нет сделок
                  </div>
                )}
                {(cols[s.id] ?? []).map((l) => (
                  <div
                    key={l.id}
                    data-lead={l.id}
                    draggable
                    onDragStart={(e) => {
                      cancelPress();
                      // Сүйрелетін сурет — бүкіл карточка, курсор тұрған жерден (сілтеме емес)
                      const el = e.currentTarget as HTMLElement;
                      const r = el.getBoundingClientRect();
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(l.id));
                      e.dataTransfer.setDragImage(el, e.clientX - r.left, e.clientY - r.top);
                      dragging.current = { id: l.id, from: s.id };
                      setDragId(l.id);
                    }}
                    onDragEnd={() => setDragId(null)}
                    onPointerDown={(e) => startPress(e, l.id, s.id)}
                    onPointerUp={cancelPress}
                    onPointerLeave={cancelPress}
                    onClickCapture={(e) => cardClick(e, l.id, s.id)}
                    className={clsx(
                      'lead-card group relative cursor-pointer overflow-hidden rounded-lg border bg-white py-2.5 pl-3.5 pr-3 leading-snug shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition-all hover:-translate-y-px hover:border-amo-link/50 hover:shadow-[0_4px_12px_rgba(16,24,40,0.10)] active:cursor-grabbing',
                      selected.includes(l.id) ? 'border-amo-blue bg-blue-50/60' : 'border-amo-border',
                      dragId === l.id && 'opacity-50',
                    )}
                  >
                    {/* Этап түсіндегі жіңішке жолақ — карточка қай бағанда екені бірден көрінеді */}
                    <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: s.color }} />
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        title="Выбрать"
                        checked={selected.includes(l.id)}
                        onChange={() => toggleSel(l.id)}
                        onClick={(e) => e.stopPropagation()}
                        className={clsx('mt-[3px] h-3.5 w-3.5 shrink-0 cursor-pointer', selected.length ? 'block' : 'hidden group-hover:block')}
                      />
                      <Link href={`/leads/${l.id}`} draggable={false} className="line-clamp-2 flex-1 break-words text-[14.5px] font-semibold text-amo-link hover:underline">{l.name}</Link>
                      {cardOpts.unread && l.x?.needsReply && <span className="mt-1.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#f2526d]" title="Ждёт ответа" />}
                    </div>
                    {cardOpts.price && Number(l.price) > 0 && (
                      <div className="mt-1 text-[14px] font-semibold tabular-nums text-amo-text">{money(l.price, refs.account.currency)}</div>
                    )}
                    {((cardOpts.contact && l.x?.contactName) || (cardOpts.phone && l.x?.contactPhone)) && (
                      <div className="mt-1.5 flex min-w-0 items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amo-blue/[0.12] text-[10.5px] font-semibold uppercase text-amo-blue">
                          {initials(l.x?.contactName || l.x?.contactPhone || '?')}
                        </span>
                        <div className="min-w-0 flex-1 leading-tight">
                          {cardOpts.contact && l.x?.contactName && <div className="truncate text-[13px] text-amo-text/90">{l.x.contactName}</div>}
                          {cardOpts.phone && l.x?.contactPhone && <div className="truncate text-[12px] tabular-nums text-amo-muted">+{l.x.contactPhone}</div>}
                        </div>
                      </div>
                    )}
                    {cardOpts.message && l.x?.lastText && (
                      <div
                        className={clsx('mt-2 rounded-lg px-2.5 py-1.5 text-[12.5px] leading-snug', l.x.needsReply ? 'bg-red-50 text-amo-text ring-1 ring-inset ring-red-100' : 'bg-gray-50 text-amo-muted')}
                        title={l.x.lastText}
                      >
                        <div className="line-clamp-2 break-words">
                          {l.x.lastAuthor ? <span className="font-medium text-amo-text/70">{l.x.lastAuthor}: </span> : null}
                          {l.x.lastText}
                        </div>
                      </div>
                    )}
                    {(cardOpts.source || cardOpts.id) && (
                      <div className="mt-1.5 space-y-0.5 text-[12px] text-amo-muted">
                        {cardOpts.source && l.source_id && <div className="truncate">Источник: {refs.sources.find((x) => x.id === l.source_id)?.name ?? '—'}</div>}
                        {cardOpts.id && <div>№ {l.id}</div>}
                      </div>
                    )}
                    {shownFields.length > 0 && (
                      <div className="mt-1.5 space-y-0.5 text-[12px]">
                        {shownFields.map((f) => {
                          const v = cardVal(l.custom?.[f.code ?? String(f.id)] ?? (f.code ? l.utm?.[f.code] : undefined));
                          return v ? (
                            <div key={f.id} className="truncate" title={`${f.name}: ${v}`}>
                              <span className="text-amo-muted">{f.name}:</span> {v}
                            </div>
                          ) : null;
                        })}
                      </div>
                    )}
                    {s.kind === 'unsorted' && (
                      <div className="mt-2 flex gap-2">
                        <button onClick={() => acceptUnsorted(l.id)} className="flex-1 rounded bg-lime-500 py-1 text-xs font-semibold text-white hover:bg-lime-600">Принять</button>
                        <button onClick={() => declineUnsorted(l.id)} className="flex-1 rounded border border-amo-border py-1 text-xs text-amo-muted hover:bg-gray-50">Отклонить</button>
                      </div>
                    )}
                    {((cardOpts.channel && l.x?.channel) || (cardOpts.tags && l.x?.tags.length) || cardOpts.days || cardOpts.date || (cardOpts.responsible && l.responsible_id)) ? (
                      <div className="mt-2 flex items-center gap-1.5 border-t border-amo-border/60 pt-2">
                        {cardOpts.responsible && l.responsible_id && (
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-200 text-[9.5px] font-semibold uppercase text-amo-text/80" title={refs.userName(l.responsible_id)}>
                            {initials(refs.userName(l.responsible_id))}
                          </span>
                        )}
                        {cardOpts.channel && l.x?.channel && <span className="truncate rounded-full bg-gray-100 px-2 py-0.5 text-[11.5px] text-amo-muted">{channelChip(l.x.channel, l.x.messenger)}</span>}
                        {cardOpts.tags && l.x?.tags.slice(0, 2).map((t) => (
                          <span key={t} className="truncate rounded-full bg-amo-link/10 px-2 py-0.5 text-[11.5px] text-amo-link">{t}</span>
                        ))}
                        <span className="ml-auto" />
                        {cardOpts.days && l.stage_changed_at && (
                          <span className={clsx('shrink-0 rounded-full px-1.5 py-0.5 text-[11px] tabular-nums', daysSince(l.stage_changed_at) > 7 ? 'bg-amber-50 text-amber-700' : 'text-amo-muted')} title="Дней в этапе">
                            {daysSince(l.stage_changed_at)} дн
                          </span>
                        )}
                        {cardOpts.date && <span className="shrink-0 text-[11.5px] text-amo-muted">{amoDate(l.created_at)}</span>}
                      </div>
                    ) : null}
                  </div>
                ))}
                <AutoMore hasMore={loaded && !doneStages[s.id] && (cols[s.id]?.length ?? 0) < (stats[s.id]?.cnt ?? 0)} count={cols[s.id]?.length ?? 0} onMore={() => loadMore(s)} />
              </div>
            </div>
          ))}
        </div>
        <KanbanScroller target={boardRef} deps={visibleStages.length} />
        <Modal open={cardCfgOpen} onClose={() => setCardCfgOpen(false)} title="Вид карточки" width={480}>
          <div className="mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-amo-muted">Основные</div>
          <div className="space-y-1">
            {CARD_OPTS.map(([k, l]) => (
              <label key={k} className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 text-sm hover:bg-gray-50">
                <input type="checkbox" checked={cardOpts[k]} onChange={(e) => setCardOpt(k, e.target.checked)} />
                {l}
              </label>
            ))}
          </div>
          {leadFields.length > 0 && (
            <>
              <div className="mb-1 mt-4 flex items-center gap-2 px-2">
                <span className="flex-1 text-xs font-semibold uppercase tracking-wide text-amo-muted">Поля сделки ({leadFields.length})</span>
                {leadFields.length > 8 && <input value={fieldQ} onChange={(e) => setFieldQ(e.target.value)} placeholder="Поиск поля" className="w-40 rounded border border-amo-border bg-transparent px-2 py-1 text-xs outline-none focus:border-amo-blue" />}
              </div>
              <div className="max-h-[40vh] space-y-1 overflow-y-auto">
                {leadFields
                  .filter((f) => !fieldQ || f.name.toLowerCase().includes(fieldQ.toLowerCase()))
                  .map((f) => {
                    const key = f.code ?? String(f.id);
                    return (
                      <label key={f.id} className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 text-sm hover:bg-gray-50">
                        <input type="checkbox" checked={cardFields.includes(key)} onChange={(e) => toggleCardField(key, e.target.checked)} />
                        {f.name}
                      </label>
                    );
                  })}
              </div>
            </>
          )}
          <div className="mt-4 flex gap-2">
            <Button variant="primary" onClick={() => setCardCfgOpen(false)}>Готово</Button>
            <Button variant="ghost" onClick={() => { setCardOpts(CARD_DEFAULTS); setCardFields([]); try { localStorage.removeItem('crm-card-view'); localStorage.removeItem('crm-card-fields'); } catch {} }}>По умолчанию</Button>
          </div>
        </Modal>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto">
          <EntityTable
            entity="lead"
            columns={columns}
            defaultColumns={['stage', 'responsible', 'name', 'contact', 'price', 'created_at']}
            rows={listRows}
            selected={selected}
            onSelect={setSelected}
            onSelectAll={selectAllByFilter}
            bulkBar={
              <BulkInline
                count={selected.length}
                sumText={money(selSum, refs.account.currency)}
                total={listTotal}
                onSelectAll={selectAllByFilter}
                onSelectCount={selectFirst}
              >
                <BulkActions entity="lead" ids={selected} pipelineId={pipelineId} onExport={exportCsv} onDone={afterBulk} />
              </BulkInline>
            }
            showSettings={tableSettings}
            onCloseSettings={() => setTableSettings(false)}
            hasMore={listRows.length < listTotal}
            loading={!loaded}
            onLoadMore={() => loadList(listPage + 1)}
          />
        </div>
      )}

      <Modal open={pickOpen} onClose={() => setPickOpen(false)} title="Выбрать сделки" width={340}>

              <div>
                {mode === 'kanban' && (
                  <div className="mb-3">
                    <div className="mb-1 text-[11px] uppercase text-amo-muted">Откуда</div>
                    <select value={selStage} onChange={(e) => setSelStage(Number(e.target.value))} className="w-full rounded border border-amo-border px-2 py-1.5 text-sm">
                      <option value={0}>Все этапы</option>
                      {visibleStages.map((st) => (
                        <option key={st.id} value={st.id}>{st.name} ({stats[st.id]?.cnt ?? 0})</option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="mb-1 text-[11px] uppercase text-amo-muted">Сколько выбрать</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[30, 50, 100].map((n) => (
                    <button key={n} onClick={() => { setPickOpen(false); selectFirst(n); }} className="rounded border border-amo-border py-1.5 text-sm hover:border-amo-blue hover:text-amo-blue">
                      {n}
                    </button>
                  ))}
                  <button
                    onClick={() => { setPickOpen(false); if (selStage) selectFirst(stats[selStage]?.cnt ?? 10000); else selectAllByFilter(); }}
                    className="rounded border border-amo-border py-1.5 text-sm hover:border-amo-blue hover:text-amo-blue"
                  >
                    Все
                  </button>
                </div>
                <div className="mt-2 text-[11px] text-amo-muted">Берутся последние сделки с учётом текущего фильтра.</div>
                {selected.length > 0 && (
                  <button onClick={() => { setPickOpen(false); setSelected([]); }} className="mt-2 text-xs text-amo-muted underline">Снять выделение</button>
                )}
              </div>
            
      </Modal>

      <Modal open={!!lossFor} onClose={() => setLossFor(null)} title="Причина отказа">
        <div className="space-y-2">
          {refs.lossReasons.map((r) => (
            <button key={r.id} onClick={() => { moveLead(lossFor!.lead, lossFor!.stage, r.id); setLossFor(null); }} className="block w-full rounded border px-3 py-2 text-left hover:bg-gray-50">
              {r.name}
            </button>
          ))}
          <button onClick={() => { moveLead(lossFor!.lead, lossFor!.stage, 0); setLossFor(null); }} className="text-sm text-amo-muted">
            Без причины
          </button>
        </div>
      </Modal>

      <NewLeadModal open={newOpen} onClose={() => setNewOpen(false)} stages={stages} onCreated={(id) => router.push(`/leads/${id}`)} />
      {!dragId && mode === 'kanban' && (
        <BulkBar
          count={selected.length}
          total={selStage ? stats[selStage]?.cnt ?? 0 : totalForSelect}
          scopeLabel={selStage ? `в этапе «${refs.stage(selStage)?.name ?? ''}»` : undefined}
          onSelectAll={() => (selStage ? selectFirst(stats[selStage]?.cnt ?? 10000) : selectAllByFilter())}
          onSelectCount={selectFirst}
          onClear={() => { setSelected([]); setSelStage(0); }}
        >
          <BulkActions entity="lead" ids={selected} pipelineId={pipelineId} onExport={exportCsv} onDone={afterBulk} />
        </BulkBar>
      )}
      {toastNode}
    </div>
  );
}


function QuickAdd({ stage, onClose, onCreated }: { stage: Stage; onClose: () => void; onCreated: () => void }) {
  const { me } = useRefs();
  const [v, setV] = useState({ name: '', price: '', contact: '', phone: '', company: '' });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await createLead({ name: v.name, price: Number(v.price) || 0, stage_id: stage.id, responsible_id: me.id, contactName: v.contact, phone: v.phone, companyName: v.company });
      onCreated();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1.5 rounded border border-amo-blue bg-white p-2">
      <Input placeholder="Название" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} autoFocus />
      <Input placeholder="Бюджет" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} />
      <Input placeholder="Контакт: Имя" value={v.contact} onChange={(e) => setV({ ...v, contact: e.target.value })} />
      <Input placeholder="Контакт: Телефон" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
      <div className="flex gap-2">
        <Button variant="primary" disabled={busy} onClick={save}>Добавить</Button>
        <Button variant="ghost" onClick={onClose}>Отменить</Button>
      </div>
    </div>
  );
}

export function NewLeadModal({ open, onClose, stages, onCreated }: { open: boolean; onClose: () => void; stages: Stage[]; onCreated: (id: number) => void }) {
  const refs = useRefs();
  const firstOpen = stages.find((s) => s.kind === 'open');
  const [v, setV] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  async function save() {
    try {
      const lead = await createLead({
        name: v.name,
        price: Number(v.price) || 0,
        stage_id: Number(v.stage || firstOpen?.id),
        responsible_id: v.resp || refs.me.id,
        contactName: v.contact,
        phone: v.phone,
        email: v.email,
        companyName: v.company,
        source_id: v.source ? Number(v.source) : null,
      });
      onCreated(lead.id);
    } catch (e: any) {
      setErr(e.message);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Новая сделка">
      <div className="grid grid-cols-2 gap-3">
        <Input className="col-span-2" placeholder="Название сделки" value={v.name ?? ''} onChange={(e) => setV({ ...v, name: e.target.value })} />
        <Input placeholder="Бюджет" value={v.price ?? ''} onChange={(e) => setV({ ...v, price: e.target.value })} />
        <Select value={v.stage ?? String(firstOpen?.id ?? '')} onChange={(e) => setV({ ...v, stage: e.target.value })} options={stages.filter((s) => s.kind !== 'unsorted').map((s) => [s.id, s.name])} />
        <Select value={v.resp ?? refs.me.id} onChange={(e) => setV({ ...v, resp: e.target.value })} options={refs.profiles.filter((p) => p.is_active).map((p) => [p.id, p.full_name])} />
        <Select value={v.source ?? ''} onChange={(e) => setV({ ...v, source: e.target.value })} placeholder="Источник" options={refs.sources.map((s) => [s.id, s.name])} />
        <Input placeholder="Контакт: Имя" value={v.contact ?? ''} onChange={(e) => setV({ ...v, contact: e.target.value })} />
        <Input placeholder="Телефон" value={v.phone ?? ''} onChange={(e) => setV({ ...v, phone: e.target.value })} />
        <Input placeholder="Email" value={v.email ?? ''} onChange={(e) => setV({ ...v, email: e.target.value })} />
      </div>
      {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
      <div className="mt-4 flex gap-2">
        <Button variant="primary" onClick={save}>Создать</Button>
        <Button variant="ghost" onClick={onClose}>Отменить</Button>
      </div>
    </Modal>
  );
}

/** amoCRM-дағыдай төменгі көлденең жылжытқыш: сүйреуге болатын жолақ және ‹ › батырмалары */
function KanbanScroller({ target, deps }: { target: React.RefObject<HTMLDivElement | null>; deps: number }) {
  const track = useRef<HTMLDivElement>(null);
  const [m, setM] = useState({ w: 100, left: 0, show: false });
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const upd = () => {
      const ratio = el.scrollWidth ? el.clientWidth / el.scrollWidth : 1;
      const max = el.scrollWidth - el.clientWidth;
      setM({ w: Math.max(8, ratio * 100), left: max > 0 ? (el.scrollLeft / max) * (100 - Math.max(8, ratio * 100)) : 0, show: max > 2 });
    };
    upd();
    el.addEventListener('scroll', upd, { passive: true });
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', upd);
      ro.disconnect();
    };
  }, [target, deps]);

  function dragThumb(e: React.PointerEvent) {
    const el = target.current;
    const tr = track.current;
    if (!el || !tr) return;
    e.preventDefault();
    const startX = e.clientX;
    const start = el.scrollLeft;
    const k = el.scrollWidth / tr.clientWidth;
    const move = (ev: PointerEvent) => (el.scrollLeft = start + (ev.clientX - startX) * k);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  function jump(e: React.MouseEvent) {
    const el = target.current;
    const tr = track.current;
    if (!el || !tr || e.target !== tr) return;
    const r = tr.getBoundingClientRect();
    const frac = (e.clientX - r.left) / r.width;
    el.scrollTo({ left: frac * el.scrollWidth - el.clientWidth / 2, behavior: 'smooth' });
  }
  const step = (d: number) => target.current?.scrollBy({ left: d * 300, behavior: 'smooth' });
  if (!m.show) return null;
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-amo-border bg-amo-bg px-4 py-1.5">
      <button onClick={() => step(-1)} className="rounded px-2 text-lg leading-none text-amo-muted hover:bg-amo-link/10 hover:text-amo-link" title="Влево">‹</button>
      <div ref={track} onClick={jump} className="relative h-2.5 flex-1 cursor-pointer rounded-full bg-amo-border/70">
        <div
          onPointerDown={dragThumb}
          className="absolute inset-y-0 cursor-grab rounded-full bg-amo-link/70 transition-colors hover:bg-amo-link active:cursor-grabbing"
          style={{ width: `${m.w}%`, left: `${m.left}%` }}
        />
      </div>
      <button onClick={() => step(1)} className="rounded px-2 text-lg leading-none text-amo-muted hover:bg-amo-link/10 hover:text-amo-link" title="Вправо">›</button>
    </div>
  );
}

/** amo-дағыдай арна белгісі: «WZ (77080295317 WABA)» */
function channelChip(label: string, messenger?: string | null) {
  const waba = /\[WABA\]/i.test(label);
  const num = label.replace(/\[WABA\]/i, '').trim();
  const pre = messenger && messenger !== 'web' ? 'WZ' : '';
  return pre ? `${pre} (${num}${waba ? ' WABA' : ''})` : num;
}

type CardOpt = 'contact' | 'date' | 'phone' | 'message' | 'price' | 'channel' | 'tags' | 'days' | 'unread' | 'responsible' | 'source' | 'id';
const CARD_OPTS: [CardOpt, string][] = [
  ['contact', 'Имя контакта'],
  ['responsible', 'Ответственный'],
  ['source', 'Источник'],
  ['id', 'Номер сделки'],
  ['date', 'Дата создания'],
  ['phone', 'Телефон'],
  ['message', 'Последнее сообщение (WhatsApp / Wazzup)'],
  ['price', 'Бюджет'],
  ['channel', 'Канал (номер Wazzup)'],
  ['tags', 'Теги'],
  ['days', 'Дней в этапе'],
  ['unread', 'Метка «ждёт ответа»'],
];
const CARD_DEFAULTS: Record<CardOpt, boolean> = { contact: true, date: true, phone: false, message: true, price: true, channel: true, tags: true, days: false, unread: true, responsible: false, source: false, id: false };

/** Қосымша өріс мәнін карточкада қысқа көрсету */
function cardVal(v: unknown): string {
  if (v === null || v === undefined || v === '' || v === false) return '';
  if (v === true) return 'Да';
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== '').join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  const str = String(v);
  return /^\d{4}-\d{2}-\d{2}T/.test(str) ? new Date(str).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : str;
}

/** Деректер келгенше бағандағы қаңқа карточкалар — бос «сделка жоқ» көрінбейді */
function ColSkeleton({ n }: { n: number }) {
  return (
    <>
      {Array.from({ length: n }).map((_, j) => (
        <div key={j} className="space-y-2 rounded-lg border border-amo-border bg-amo-panel p-3">
          <div className="flex justify-between">
            <div className="h-2.5 w-24 animate-pulse rounded bg-amo-border" />
            <div className="h-2.5 w-14 animate-pulse rounded bg-amo-border/70" />
          </div>
          <div className="h-3 w-40 animate-pulse rounded bg-amo-link/25" />
          <div className="h-4 w-32 animate-pulse rounded-sm bg-amo-border/60" />
        </div>
      ))}
    </>
  );
}

