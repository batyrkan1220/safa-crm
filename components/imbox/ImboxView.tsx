'use client';
import { AutoMore } from '../AutoMore';
import { kickBots } from '@/lib/bots/kick';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cacheGet, cacheSet } from '@/lib/viewCache';
import { liveThrottle } from '@/lib/live';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { MessengerIcon } from '../MessengerIcon';
import { createLead } from '@/lib/crud';
import { amoDate, periodRange } from '@/lib/format';
import { DateRangePicker, periodLabel } from '../DateRangePicker';
import type { Channel, Conversation, Message } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { Avatar, Button, Dropdown, Input, MenuItem } from '../ui';
import { IconFilter, IconDots, IconSearch } from '../icons';
import { Feed } from '../card/Feed';

interface F {
  preset: 'open' | 'needs_reply' | 'mine' | 'subscribed' | 'favorites';
  number?: string;
  period?: string;
  from?: string;
  to?: string;
  stageIds?: number[];
  status?: 'open' | 'closed' | 'all';
  reply?: string[];
  /** 'l:<channel_label>' — нақты нөмір (Wazzup номері), 'c:<channel_id>' — нөмірсіз арна */
  channels?: string[];
  responsible?: string[];
  participants?: string[];
  lastAuthor?: string;
  sort?: 'new' | 'unanswered' | 'favorites';
}
const MSG_NAME: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', viber: 'Viber', vk: 'VK', avito: 'Avito' };
const PRESETS: [F['preset'], string][] = [
  ['open', 'Все чаты'],
  ['needs_reply', 'Требует ответа'],
  ['mine', 'Где я ответственный'],
  ['subscribed', 'Где я подписан'],
  ['favorites', 'Избранные'],
];
/** Тізімнің жоғарғы жағындағы жылдам қойындылар */
const TABS: [F['preset'], string][] = [
  ['open', 'Все'],
  ['needs_reply', 'Ждут ответа'],
  ['mine', 'Мои'],
];
const PAGE = 50;

const EMPTY_F: F = { preset: 'open', status: 'all', sort: 'new' };
/** Пресеттен басқа қанша сүзгі қосулы */
const countActive = (f: F) =>
  [f.number, f.period, f.stageIds?.length, f.reply?.length, f.channels?.length, f.responsible?.length, f.participants?.length, f.lastAuthor].filter(Boolean).length;

type Conv = Conversation & { lead?: any; contact?: any };

const daysAgo = (v: string) => { const d = Math.floor((Date.now() - new Date(v).getTime()) / 864e5); return d === 0 ? 'Сегодня' : `${d} дн.`; };

/** Клиент жауап күтіп отырған уақыт: «5 мин», «2 ч», «3 дн» */
function waitText(at: string | null, now: number) {
  if (!at) return null;
  const m = Math.max(0, Math.floor((now - new Date(at).getTime()) / 60000));
  if (m < 1) return { t: 'сейчас', lvl: 0 };
  if (m < 60) return { t: `${m} мин`, lvl: m < 15 ? 0 : 1 };
  const h = Math.floor(m / 60);
  if (h < 24) return { t: `${h} ч`, lvl: 2 };
  return { t: `${Math.floor(h / 24)} дн`, lvl: 2 };
}

/** Телефон нөмірі болса — +7 777 123 45 67 түрінде */
function phoneOf(c: Conv): string | null {
  const raw = (c.external_chat_id ?? '').replace(/\D/g, '');
  if (raw.length < 10 || raw.length > 15) return null;
  return raw.length === 11 ? `+${raw[0]} ${raw.slice(1, 4)} ${raw.slice(4, 7)} ${raw.slice(7, 9)} ${raw.slice(9)}` : `+${raw}`;
}

/** Қысқа «дзынь» — жаңа хабар келгенде (WebAudio, файлсыз) */
function beep() {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.12, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.25);
  } catch {}
}

export function ImboxView() {
  const refs = useRefs();
  const [filter, setFilter] = useState<F>(EMPTY_F);
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [list, setList] = useState<Conv[]>([]);
  const [total, setTotal] = useState(0);
  const [waiting, setWaiting] = useState(0);
  /** Ағымдағы сүзгі ішіндегі оқылмаған чаттар саны («Все» таңдағанда) */
  const [waitingInFilter, setWaitingInFilter] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState<Conv | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [labels, setLabels] = useState<{ label: string; messenger: string | null; channel_id: number }[]>([]);
  const [fOpen, setFOpen] = useState(false);
  /** Сүзгі жобасы: «Применить» басқанша тізім қайта жүктелмейді */
  const [draft, setDraft] = useState<F>(filter);
  const [mute, setMute] = useState(false);
  const [favs, setFavs] = useState<number[]>([]);
  /** Shift / Cmd(Ctrl) арқылы белгіленген чаттар — тек санын көрсету үшін, әрекетсіз */
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const anchor = useRef<number | null>(null);
  /** «Массовые действия» режимі: әр чаттың жанында құсбелгі, басқанда чат ашылмай белгіленеді */
  const [bulk, setBulk] = useState(false);
  /** «Все» — сүзгіге сай БАРЛЫҚ чат (жүктелген 50-і ғана емес) */
  const [allSel, setAllSel] = useState(false);
  /** «Прочитано» болған чаттар — сүзгіге сай болмаса да, қойынды ауыстырғанша тізімде қалады */
  const keep = useRef<Set<number>>(new Set());
  const listNow = useRef<Conv[]>([]);
  // Сүзгі не іздеу өзгерсе — белгілеу тазаланады
  useEffect(() => { setPicked(new Set()); setAllSel(false); anchor.current = null; keep.current = new Set(); }, [filter, search]);
  // Кэш: чаттар беті ашылғанда соңғы тізім бірден (экранға шықпай тұрып) көрінеді, сосын үнсіз жаңарады
  const cKey = `imbox:${refs.tenant.id}:${refs.me.id}`;
  useLayoutEffect(() => {
    const c = cacheGet<{ rows: Conv[]; total: number; waiting: number }>(cKey);
    if (!c?.rows?.length) return;
    setList(c.rows);
    listNow.current = c.rows;
    setTotal(c.total);
    setWaiting(c.waiting);
    setLoading(false);
    setSel((s) => s ?? (window.innerWidth < 768 ? null : c.rows.find((r) => r.id === Number(new URLSearchParams(window.location.search).get('c'))) ?? c.rows[0] ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [now, setNow] = useState(() => Date.now());
  const fRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  /** URL-дағы ?c=… — бетті жаңартқанда сол чат ашық қалады */
  const wantId = useRef<number | null>(null);

  useEffect(() => {
    const c = Number(new URLSearchParams(window.location.search).get('c'));
    if (c) wantId.current = c;
    try { setMute(localStorage.getItem('imbox-mute') === '1'); } catch {}
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  // Іздеу: тергенде 300 мс күтіп барып іздейді
  useEffect(() => {
    const t = setTimeout(() => { setSearch(q.trim()); setLimit(PAGE); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  /** Ағымдағы сүзгі мен іздеуді сұранысқа қолдану (тізім де, «Все» таңдау да осыны пайдаланады) */
  const applyF = useCallback(async (qb0: any) => {
    const supabase = sb();
    let qb = qb0;
    // «Открытые / Закрытые» жоқ — барлық чат бір тізімде
    if (filter.preset === 'needs_reply' || filter.reply?.includes('needs')) qb = qb.eq('needs_reply', true);
    if (filter.reply?.length === 1 && filter.reply[0] === 'no') qb = qb.eq('needs_reply', false);
    if (filter.number) qb = qb.eq('id', Number(filter.number.replace(/\D/g, '')) || 0);
    if (search) {
      const s = search.replace(/[,()%*\\"]/g, ' ').trim();
      const digits = s.replace(/\D/g, '');
      const ors = [`external_user_name.ilike.%${s}%`, `last_message_text.ilike.%${s}%`];
      if (digits.length >= 3) ors.push(`external_chat_id.ilike.%${digits}%`);
      if (/^[aаAА]?\d{1,9}$/.test(s)) ors.push(`id.eq.${digits}`);
      // Контакт/сделка аты бойынша да табу
      const [{ data: cs }, { data: ls }] = await Promise.all([
        supabase.from('contacts').select('id').ilike('name', `%${s}%`).is('deleted_at', null).limit(200),
        supabase.from('leads').select('id').ilike('name', `%${s}%`).is('deleted_at', null).limit(200),
      ]);
      if (cs?.length) ors.push(`contact_id.in.(${cs.map((r: any) => r.id).join(',')})`);
      if (ls?.length) ors.push(`lead_id.in.(${ls.map((r: any) => r.id).join(',')})`);
      qb = qb.or(ors.join(','));
    }
    if (filter.channels?.length) {
      const keys = filter.channels.map(String);
      const ls = keys.filter((k) => k.startsWith('l:')).map((k) => k.slice(2));
      const ids = keys.filter((k) => k.startsWith('c:') || /^\d+$/.test(k)).map((k) => Number(k.replace('c:', '')));
      const ors: string[] = [];
      if (ls.length) ors.push(`channel_label.in.(${ls.map((l) => `"${l.replace(/"/g, '')}"`).join(',')})`);
      if (ids.length) ors.push(`channel_id.in.(${ids.join(',')})`);
      if (ors.length) qb = qb.or(ors.join(','));
    }
    if (filter.lastAuthor) qb = qb.ilike('last_message_author', `%${filter.lastAuthor}%`);
    if (filter.period) {
      const [a, b] = periodRange(filter.period, filter.from, filter.to);
      qb = qb.gte('last_message_at', a.toISOString()).lte('last_message_at', b.toISOString());
    }
    const resp = filter.preset === 'mine' ? [refs.me.id] : filter.responsible;
    if (resp?.length || filter.stageIds?.length) {
      let lq = supabase.from('leads').select('id').is('deleted_at', null);
      if (resp?.length) lq = lq.in('responsible_id', resp);
      if (filter.stageIds?.length) lq = lq.in('stage_id', filter.stageIds);
      const { data } = await lq.limit(10000);
      qb = qb.in('lead_id', (data ?? []).map((r: any) => r.id).concat(0));
    }
    const part = filter.preset === 'subscribed' ? [refs.me.id] : filter.participants;
    if (part?.length) {
      const { data } = await supabase.from('conversation_participants').select('conversation_id').in('user_id', part);
      qb = qb.in('id', (data ?? []).map((r: any) => r.conversation_id).concat(0));
    }
    if (filter.preset === 'favorites') {
      const { data: fv } = await supabase.from('conversation_favorites').select('conversation_id').eq('user_id', refs.me.id);
      qb = qb.in('id', (fv ?? []).map((r: any) => r.conversation_id).concat(0));
    }
    return { qb }; // builder-ді орап қайтару: async қайтарса, then-able болғандықтан орындалып кетеді
  }, [filter, search, refs.me.id]);

  const load = useCallback(async () => {
    const my = ++seq.current;
    const isDefault = !search && JSON.stringify(filter) === JSON.stringify(EMPTY_F) && limit === PAGE;
    const supabase = sb();
    let qb = supabase.from('conversations').select('*, lead:leads(id,name,stage_id,responsible_id,pipeline_id,stage_changed_at), contact:contacts(id,name)');
    // Жалпы сан тізімді күттірмейді: бөлек саналып, кейін шығады
    const totalQ = applyF(supabase.from('conversations').select('id', { count: 'exact', head: true })).then(({ qb: c }) => c);
    // Барлық сұраныс ПАРАЛЛЕЛЬ — бір айналымда (бұрын екі кезекпен жүретін)
    // Сүзгі жоқ болса, «сүзгі ішіндегі оқылмаған» = жалпы оқылмаған — екінші рет саналмайды
    const noFilter = !search && filter.preset === 'open' && countActive(filter) === 0;
    const [{ qb: q1 }, { qb: q2 }] = await Promise.all([
      applyF(qb),
      noFilter ? { qb: null } : applyF(supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('needs_reply', true)),
    ]);
    qb = filter.sort === 'unanswered' ? q1.order('needs_reply', { ascending: false }).order('last_message_at', { ascending: false }) : q1.order('last_message_at', { ascending: false, nullsFirst: false });
    const [{ data: fv }, { count: wcount }, { data }, { count: wf }] = await Promise.all([
      supabase.from('conversation_favorites').select('conversation_id').eq('user_id', refs.me.id),
      supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('needs_reply', true),
      qb.limit(limit),
      q2 ?? { count: null },
    ]);
    const favIds = (fv ?? []).map((r: any) => r.conversation_id);
    if (my !== seq.current) return; // ескі жауап — жаңасын бұзбасын
    let rows: Conv[] = data ?? [];
    // Оқылды деп белгіленген чаттар тізімнен жоғалмасын (орнында қалады)
    if (keep.current.size) {
      const have = new Set(rows.map((x) => x.id));
      rows = [...rows];
      listNow.current.forEach((old, idx) => {
        if (keep.current.has(old.id) && !have.has(old.id)) rows.splice(Math.min(idx, rows.length), 0, { ...old, needs_reply: false });
      });
    }
    if (filter.sort === 'favorites') rows = [...rows].sort((a, b) => Number(favIds.includes(b.id)) - Number(favIds.includes(a.id)));
    setFavs(favIds);
    setWaiting(wcount ?? 0);
    setList(rows);
    listNow.current = rows;
    totalQ.then(({ count }: { count: number | null }) => {
      if (my !== seq.current || count === null) return;
      setTotal(count);
      if (isDefault) cacheSet(cKey, { rows: rows.slice(0, 60), total: count, waiting: wcount ?? 0 });
    });
    setWaitingInFilter((noFilter ? wcount : wf) ?? 0);
    setLoading(false);
    setSel((s) => {
      if (wantId.current) {
        const w = rows.find((r) => r.id === wantId.current);
        wantId.current = null;
        if (w) return w;
      }
      if (s) return rows.find((r) => r.id === s.id) ?? s;
      return typeof window !== 'undefined' && window.innerWidth < 768 ? null : rows[0] ?? null;
    });
  }, [filter, limit, refs.me.id, applyF, search, cKey]);

  // Live жаңарту: толық қайта жүктеу 5 секундта бір реттен жиі емес
  const loadRef = useRef(load);
  loadRef.current = load;
  const liveRef = useRef<ReturnType<typeof liveThrottle> | null>(null);
  const softReload = useCallback(() => { if (liveRef.current) liveRef.current.hit(); else loadRef.current(); }, []);
  /** Сүзгісіз, «Сначала новые» тізімінде өзгерісті сұраныссыз қолдануға болады */
  const plainRef = useRef(true);
  plainRef.current = !search && filter.preset === 'open' && (filter.sort ?? 'new') === 'new' && countActive(filter) === 0;
  /** Беседа өзгерді: тізімде болса — сол жолды жаңартып, жаңа хабар келсе жоғары көтереміз */
  const patchConv = useCallback((n: Conversation) => {
    const old = listNow.current.find((x) => x.id === n.id);
    if (!plainRef.current || !old || old.lead_id !== n.lead_id || old.contact_id !== n.contact_id) return false;
    const row: Conv = { ...old, ...n, lead: old.lead, contact: old.contact };
    const rest = listNow.current.filter((x) => x.id !== n.id);
    const at = n.last_message_at ?? '';
    const i = at === (old.last_message_at ?? '') ? listNow.current.indexOf(old) : rest.findIndex((x) => (x.last_message_at ?? '') < at);
    const next = [...rest];
    next.splice(i < 0 ? rest.length : i, 0, row);
    listNow.current = next;
    setList(next);
    setSel((s) => (s?.id === n.id ? { ...s, ...n, lead: s.lead, contact: s.contact } : s));
    const d = Number(!!n.needs_reply) - Number(!!old.needs_reply);
    if (d) { setWaiting((w) => Math.max(0, w + d)); setWaitingInFilter((w) => Math.max(0, w + d)); }
    return true;
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    sb().from('channels').select('id, kind, name, is_active, pipeline_id').then(({ data }: any) => setChannels(data ?? []));
  }, []);
  // Каналдар сүзгісі: нөмірлер тізімі тек сүзгі ашылғанда жүктеледі (бет ашылуын тежемейді), кэштен бірден көрінеді
  const labelsAsked = useRef(false);
  useEffect(() => {
    if (!fOpen || labelsAsked.current) return;
    labelsAsked.current = true;
    const lKey = cKey + ':labels';
    const c = cacheGet<typeof labels>(lKey);
    if (c) setLabels(c);
    sb().rpc('imbox_labels').then(({ data, error }: any) => {
      if (!error) { cacheSet(lKey, data ?? []); return setLabels(data ?? []); }
      sb().from('conversations').select('channel_id, channel_label, messenger').not('channel_label', 'is', null).order('last_message_at', { ascending: false }).limit(2000)
        .then(({ data: d }: any) => {
          const m = new Map<string, { label: string; messenger: string | null; channel_id: number }>();
          (d ?? []).forEach((x: any) => !m.has(x.channel_label) && m.set(x.channel_label, { label: x.channel_label, messenger: x.messenger, channel_id: x.channel_id }));
          setLabels([...m.values()]);
        });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fOpen]);

  // Жаңа хабар / беседа өзгерісі → тізімді жаңарту + дыбыс
  const muteRef = useRef(mute);
  muteRef.current = mute;
  useEffect(() => {
    const supabase = sb();
    const live = liveThrottle(() => loadRef.current(), 5000, 400);
    liveRef.current = live;
    const ch = supabase
      .channel('imbox')
      // Хабардың өзі тек дыбыс үшін: тізім беседаның UPDATE-імен жаңарады
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p: { new: Message }) => { if (p.new.direction === 'in' && !muteRef.current) beep(); })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations' }, (p: { new: Conversation }) => { if (!patchConv(p.new)) live.hit(); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversations' }, () => live.hit())
      .subscribe();
    // Басқа қойындыдан қайтып келгенде (ұзақ болса) / интернет қайта қосылғанда — жаңарту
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
      liveRef.current = null;
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('online', online);
      supabase.removeChannel(ch);
    };
  }, [patchConv]);

  useEffect(() => {
    const h = (e: MouseEvent) => fRef.current && !fRef.current.contains(e.target as Node) && setFOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  // Таңдалған чат URL-да тұрады
  useEffect(() => {
    if (!sel) return;
    const u = new URL(window.location.href);
    if (u.searchParams.get('c') === String(sel.id)) return;
    u.searchParams.set('c', String(sel.id));
    window.history.replaceState(null, '', u.toString());
  }, [sel]);

  // Пернетақта: Alt+↑/↓ — алдыңғы/келесі чат, Esc — сүзгіні жабу, / — іздеу
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setFOpen(false); setPicked(new Set()); setBulk(false); }
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName ?? '');
      if (e.key === '/' && !typing) { e.preventDefault(); searchRef.current?.focus(); return; }
      if (!e.altKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      e.preventDefault();
      setSel((s) => {
        const i = s ? list.findIndex((c) => c.id === s.id) : -1;
        const n = list[Math.min(list.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
        if (n) document.getElementById(`conv-${n.id}`)?.scrollIntoView({ block: 'nearest' });
        return n ?? s;
      });
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [list]);

  async function toggleFav(id: number) {
    const supabase = sb();
    const on = favs.includes(id);
    setFavs((f) => (on ? f.filter((x) => x !== id) : [...f, id]));
    if (on) await ok(supabase.from('conversation_favorites').delete().eq('conversation_id', id).eq('user_id', refs.me.id));
    else await ok(supabase.from('conversation_favorites').insert({ conversation_id: id, user_id: refs.me.id }));
    if (filter.preset === 'favorites') load();
  }
  async function createLeadFor(c: Conv) {
    const pipe = channels.find((x) => x.id === c.channel_id)?.pipeline_id ?? refs.pipelines.find((p) => p.is_main)?.id;
    const stage = refs.stagesOf(pipe ?? 0).find((s) => s.kind === 'open');
    if (!stage) return;
    const lead = await createLead({ name: `Заявка от (${c.external_user_name ?? c.number})`, stage_id: stage.id, responsible_id: refs.me.id });
    await ok(sb().from('conversations').update({ lead_id: lead.id }).eq('id', c.id));
    if (c.contact_id) await sb().from('lead_contacts').upsert({ lead_id: lead.id, contact_id: c.contact_id, is_main: true });
    load();
  }
  /** «Ответ не требуется» — клиентке жазбай-ақ чатты күту тізімінен шығару */
  async function markAnswered(c: Conv) {
    keep.current.add(c.id);
    setList((l) => l.map((x) => (x.id === c.id ? { ...x, needs_reply: false } : x)));
    setSel((s) => (s?.id === c.id ? { ...s, needs_reply: false } : s));
    await ok(sb().from('conversations').update({ needs_reply: false }).eq('id', c.id));
    load();
  }
  /** Белгіленген чаттарды «Прочитано» — тізімнен жоғалмайды, тек оқылды болады */
  async function markRead(ids0: number[]) {
    let ids = ids0;
    if (allSel) {
      // Сүзгіге сай, оқылмаған барлық чаттың id-ін беттеп жинау
      const all: number[] = [];
      for (let from = 0; ; from += 1000) {
        const { qb } = await applyF(sb().from('conversations').select('id').eq('needs_reply', true).order('id'));
        const { data } = await qb.range(from, from + 999);
        all.push(...(data ?? []).map((r: any) => r.id));
        if (!data || data.length < 1000) break;
      }
      ids = [...new Set([...ids0, ...all])];
      setAllSel(false);
    }
    if (!ids.length) { setPicked(new Set()); return; }
    ids.forEach((id) => keep.current.add(id));
    setList((l) => l.map((x) => (ids.includes(x.id) ? { ...x, needs_reply: false } : x)));
    setSel((s) => (s && ids.includes(s.id) ? { ...s, needs_reply: false } : s));
    setWaiting((w) => Math.max(0, w - list.filter((x) => ids.includes(x.id) && x.needs_reply).length));
    for (let i = 0; i < ids.length; i += 200) await ok(sb().from('conversations').update({ needs_reply: false }).in('id', ids.slice(i, i + 200)));
    setPicked(new Set());
    load();
  }
  function exitBulk() { setBulk(false); setAllSel(false); setPicked(new Set()); anchor.current = null; }
  async function changeStage(c: Conv, stageId: number) {
    setSel((s) => (s?.id === c.id && s.lead ? { ...s, lead: { ...s.lead, stage_id: stageId } } : s));
    await ok(sb().from('leads').update({ stage_id: stageId }).eq('id', c.lead.id));
    kickBots();
    load();
  }
  function toggleMute() {
    const m = !mute;
    setMute(m);
    try { localStorage.setItem('imbox-mute', m ? '1' : '0'); } catch {}
  }

  const stage = sel?.lead ? refs.stage(sel.lead.stage_id) : undefined;
  const activeCount = countActive(filter);
  function applyFilter(f: F) {
    setFilter({ ...f, number: f.number?.trim() || undefined, lastAuthor: f.lastAuthor?.trim() || undefined });
    setLimit(PAGE);
    setFOpen(false);
    listRef.current?.scrollTo({ top: 0 });
  }
  function resetFilter() {
    const f = { ...EMPTY_F, sort: filter.sort };
    setFilter(f);
    setDraft(f);
    setQ('');
    setLimit(PAGE);
    setFOpen(false);
  }
  const selPhone = sel ? phoneOf(sel) : null;
  const selName = sel ? sel.lead?.name ?? sel.contact?.name ?? sel.external_user_name ?? sel.number : '';

  return (
    <div className="flex h-screen min-w-0">
      <div className={clsx('w-full shrink-0 flex-col border-r border-amo-border bg-white md:flex md:w-[300px] lg:w-[340px]', sel ? 'hidden' : 'flex')}>
        <div className="relative border-b" ref={fRef}>
          <div className="flex h-11 items-center gap-2 px-3 text-[13px]">
            <button
              onClick={() => { setDraft(filter); setFOpen((o) => !o); }}
              className={clsx('flex min-w-0 flex-1 items-center gap-2', activeCount ? 'text-amo-blue' : 'text-amo-muted')}
            >
              <IconFilter size={18} />
              <span className="truncate">{PRESETS.find(([k]) => k === filter.preset)?.[1] ?? 'Фильтр'}</span>
              {activeCount > 0 && <span className="rounded-full bg-amo-blue px-1.5 text-[11px] font-bold text-white">{activeCount}</span>}
            </button>
            {(activeCount > 0 || filter.preset !== 'open' || search) && (
              <button onClick={resetFilter} title="Сбросить фильтр" className="px-1 text-lg leading-none text-amo-muted hover:text-amo-blue">×</button>
            )}
            <span className="whitespace-nowrap text-xs text-amo-muted">{total}</span>
            <Dropdown trigger={<button className="p-1 text-amo-muted" title="Ещё"><IconDots size={20} /></button>}>
              {(close) => (
                <>
                  <MenuItem onClick={() => { setBulk(true); setPicked(new Set()); close(); }}>☑ Массовые действия</MenuItem>
                  <MenuItem onClick={() => { toggleMute(); close(); }}>{mute ? '🔔 Включить звук' : '🔕 Отключить звук'}</MenuItem>
                  <div className="px-4 py-1 text-xs text-amo-muted">Сортировка</div>
                  {([['new', 'Сначала новые'], ['unanswered', 'Сначала неотвеченные'], ['favorites', 'Сначала избранные']] as [F['sort'], string][]).map(([k, l]) => (
                    <MenuItem key={k} onClick={() => { setFilter({ ...filter, sort: k }); close(); }}>{filter.sort === k ? '✓ ' : ''}{l}</MenuItem>
                  ))}
                  <div className="border-t px-4 py-2 text-[11px] leading-relaxed text-amo-muted">
                    Alt + ↑/↓ — следующий чат<br />/ — поиск
                  </div>
                </>
              )}
            </Dropdown>
          </div>

          {/* Іздеу */}
          <div className="px-3 pb-2">
            <div className="flex items-center gap-2 rounded-md border border-amo-border bg-amo-bg px-2.5 py-1.5 focus-within:border-amo-blue">
              <IconSearch size={15} className="shrink-0 text-amo-muted" />
              <input
                ref={searchRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setQ('')}
                placeholder="Имя, телефон, № или текст"
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
              />
              {q && <button onClick={() => setQ('')} className="text-amo-muted hover:text-amo-text" title="Очистить">×</button>}
            </div>
          </div>

          {/* Жылдам қойындылар */}
          <div className="flex gap-1 px-3 pb-2">
            {TABS.map(([k, l]) => (
              <button
                key={k}
                onClick={() => applyFilter({ ...filter, preset: k })}
                className={clsx(
                  'flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition',
                  filter.preset === k ? 'bg-amo-blue text-white' : 'bg-amo-bg text-amo-muted hover:text-amo-text',
                )}
              >
                {l}
                {k === 'needs_reply' && waiting > 0 && (
                  <span className={clsx('rounded-full px-1.5 text-[10px]', filter.preset === k ? 'bg-white/25' : 'bg-red-500 text-white')}>{waiting}</span>
                )}
              </button>
            ))}
          </div>

          {!fOpen && countActive(filter) > 0 && (() => {
            // Қолданылған сүзгілер — бір басумен алып тастау
            const nm = (list: [string | number, string][], ids?: (string | number)[]) => {
              const n = (ids ?? []).map((id) => list.find(([k]) => String(k) === String(id))?.[1]).filter(Boolean) as string[];
              return n.length <= 2 ? n.join(', ') : `${n.slice(0, 2).join(', ')} +${n.length - 2}`;
            };
            const users = refs.profiles.map((p) => [p.id, p.full_name] as [string, string]);
            const chips: [string, string, Partial<F>][] = [];
            if (filter.number) chips.push(['n', `№ ${filter.number}`, { number: undefined }]);
            if (filter.period) chips.push(['p', periodLabel(filter.period, filter.from, filter.to), { period: undefined, from: undefined, to: undefined }]);
            if (filter.stageIds?.length) chips.push(['s', nm(refs.stages.map((x) => [x.id, x.name]), filter.stageIds), { stageIds: [] }]);
            if (filter.reply?.length) chips.push(['r', nm([['no', 'Не требует ответа'], ['needs', 'Требует ответа']], filter.reply), { reply: [] }]);
            if (filter.channels?.length) chips.push(['c', `Каналы: ${filter.channels.length}`, { channels: [] }]);
            if (filter.responsible?.length) chips.push(['o', nm(users, filter.responsible), { responsible: [] }]);
            if (filter.participants?.length) chips.push(['u', 'Участники: ' + nm(users, filter.participants), { participants: [] }]);
            if (filter.lastAuthor) chips.push(['a', `Автор: ${filter.lastAuthor}`, { lastAuthor: undefined }]);
            return (
              <div className="flex flex-wrap items-center gap-1 px-3 pb-2">
                {chips.map(([k, l, clear]) => (
                  <span key={k} className="flex max-w-full items-center gap-1 rounded-full bg-amo-blue/10 py-0.5 pl-2.5 pr-1 text-xs text-amo-blue">
                    <button className="truncate" onClick={() => { setDraft(filter); setFOpen(true); }} title={l}>{l}</button>
                    <button onClick={() => applyFilter({ ...filter, ...clear })} className="rounded-full px-1 hover:bg-amo-blue/20" title="Убрать">×</button>
                  </span>
                ))}
                <button onClick={() => applyFilter({ ...EMPTY_F, preset: filter.preset, sort: filter.sort })} className="px-1 text-xs text-amo-muted hover:text-amo-text">
                  Сбросить всё
                </button>
              </div>
            );
          })()}

          {fOpen && (
            <div className="absolute left-0 top-11 z-40 flex w-[min(560px,calc(100vw-75px))] rounded-b border bg-white shadow-xl">
              <div className="w-36 shrink-0 border-r py-2 sm:w-48">
                {PRESETS.map(([k, l]) => (
                  <button key={k} onClick={() => applyFilter({ ...draft, preset: k })} className={clsx('block w-full px-4 py-2 text-left text-sm hover:bg-gray-50', filter.preset === k && 'font-semibold text-amo-blue')}>
                    {l}
                  </button>
                ))}
              </div>
              <div
                className="flex flex-1 flex-col gap-2 p-3"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') applyFilter(draft); }}
              >
                <Input placeholder="Номер беседы" value={draft.number ?? ''} onChange={(e) => setDraft({ ...draft, number: e.target.value })} />
                <DateRangePicker period={draft.period} from={draft.from} to={draft.to} onChange={(v) => setDraft({ ...draft, ...v })} />
                <MultiSelect placeholder="Воронки, этапы" options={refs.stages.map((s) => [s.id, `${refs.pipeline(s.pipeline_id)?.name}: ${s.name}`])} value={draft.stageIds ?? []} onChange={(v) => setDraft({ ...draft, stageIds: v })} />
                <MultiSelect placeholder="Статус отвеченности" options={[['no', 'Не требует ответа'], ['needs', 'Требует ответа']]} value={draft.reply ?? []} onChange={(v) => setDraft({ ...draft, reply: v })} />
                <MultiSelect
                  placeholder="Каналы"
                  options={[
                    ...labels.map((l) => [`l:${l.label}`, [channels.find((c) => c.id === l.channel_id)?.name, MSG_NAME[l.messenger ?? ''] ?? l.messenger, l.label].filter(Boolean).join(' · ')] as [string, string]),
                    ...channels.filter((c) => !labels.some((l) => l.channel_id === c.id)).map((c) => [`c:${c.id}`, c.name] as [string, string]),
                  ]}
                  value={(draft.channels ?? []).map(String)}
                  onChange={(v) => setDraft({ ...draft, channels: v })}
                />
                <MultiSelect placeholder="Ответственный за сделку" options={refs.profiles.map((p) => [p.id, p.full_name])} value={draft.responsible ?? []} onChange={(v) => setDraft({ ...draft, responsible: v })} />
                <MultiSelect placeholder="Участники" options={refs.profiles.map((p) => [p.id, p.full_name])} value={draft.participants ?? []} onChange={(v) => setDraft({ ...draft, participants: v })} />
                <Input placeholder="Автор последнего сообщения" value={draft.lastAuthor ?? ''} onChange={(e) => setDraft({ ...draft, lastAuthor: e.target.value })} />
                <div className="mt-1 flex gap-2 border-t pt-3">
                  <Button variant="primary" onClick={() => applyFilter(draft)}>Применить{countActive(draft) ? ` · ${countActive(draft)}` : ''}</Button>
                  <Button onClick={() => setDraft({ ...EMPTY_F, sort: filter.sort })}>Сбросить</Button>
                </div>
              </div>
            </div>
          )}
        </div>

        {(bulk || picked.size > 0) && (() => {
          const all = allSel || (list.length > 0 && list.length >= total && list.every((x) => picked.has(x.id)));
          const unread = allSel ? waitingInFilter : list.filter((x) => picked.has(x.id) && x.needs_reply).length;
          return (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-amo-blue/40 bg-amo-blue/10 px-3 py-2 text-[13px]">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={all}
                  onChange={() => {
                    if (all) { setAllSel(false); setPicked(new Set()); }
                    else { setAllSel(true); setPicked(new Set(list.map((x) => x.id))); }
                  }}
                />
                Все
              </label>
              <span className="flex-1 font-semibold text-amo-link">Выбрано: {allSel ? total : picked.size}</span>
              <button
                disabled={!picked.size && !allSel}
                onClick={() => markRead([...picked])}
                title={unread ? `Непрочитанных среди выбранных: ${unread}` : undefined}
                className="rounded bg-amo-blue px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40"
              >
                ✓ Прочитано{unread ? ` (${unread})` : ''}
              </button>
              <button onClick={exitBulk} className="text-amo-muted hover:text-amo-text" title="Выйти (Esc)">× Отмена</button>
            </div>
          );
        })()}
        <div ref={listRef} className="flex-1 overflow-y-auto">
          {loading && !list.length && (
            <div className="space-y-px">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="flex gap-2.5 border-b px-3 py-2.5">
                  <div className="h-10 w-10 animate-pulse rounded-full bg-amo-bg" />
                  <div className="flex-1 space-y-2 py-1">
                    <div className="h-3 w-2/3 animate-pulse rounded bg-amo-bg" />
                    <div className="h-2.5 w-full animate-pulse rounded bg-amo-bg" />
                  </div>
                </div>
              ))}
            </div>
          )}
          {!loading && !list.length && (
            <div className="p-8 text-center text-sm text-amo-muted">
              {search ? <>По запросу «{search}» ничего не найдено</> : filter.preset === 'needs_reply' ? '🎉 Все клиенты получили ответ' : 'Чатов нет'}
              {(search || activeCount > 0 || filter.preset !== 'open') && (
                <div><button onClick={resetFilter} className="link mt-2 text-sm">Сбросить фильтр</button></div>
              )}
            </div>
          )}
          {list.map((c) => {
            const on = sel?.id === c.id;
            const w = c.needs_reply ? waitText(c.last_message_at, now) : null;
            const resp = c.lead?.responsible_id ? refs.userName(c.lead.responsible_id) : null;
            const st = c.lead ? refs.stage(c.lead.stage_id) : undefined;
            return (
              <div
                id={`conv-${c.id}`}
                key={c.id}
                onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); /* мәтін белгіленіп кетпесін */ }}
                onClick={(e) => {
                  const idx = list.findIndex((x) => x.id === c.id);
                  if (bulk && !e.shiftKey) {
                    anchor.current = idx;
                    setAllSel(false);
                    setPicked((p) => { const n = new Set(p); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; });
                    return;
                  }
                  if (e.shiftKey) {
                    // Shift: соңғы басылған чаттан осыған дейінгі аралық
                    const from = anchor.current ?? list.findIndex((x) => x.id === sel?.id);
                    const a = from < 0 ? idx : Math.min(from, idx);
                    const b = from < 0 ? idx : Math.max(from, idx);
                    setPicked((p) => { const n = new Set(p); list.slice(a, b + 1).forEach((x) => n.add(x.id)); return n; });
                    return;
                  }
                  if (e.metaKey || e.ctrlKey) {
                    anchor.current = idx;
                    setPicked((p) => { const n = new Set(p); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; });
                    return;
                  }
                  anchor.current = idx;
                  setPicked(new Set());
                  setSel(c);
                }}
                className={clsx(
                  'group relative flex cursor-pointer gap-2.5 border-b px-3 py-2.5 text-[13px] transition-colors',
                  (allSel || picked.has(c.id)) && !on ? 'bg-amo-blue/15 ring-1 ring-inset ring-amo-blue/50' : on ? 'bg-amo-blue text-white' : c.needs_reply ? 'bg-green-500/[0.06] hover:bg-gray-50' : 'hover:bg-gray-50',
                )}
              >
                {c.needs_reply && !on && <span className="absolute inset-y-0 left-0 w-[3px] bg-green-500" />}
                {bulk && (
                  <input type="checkbox" readOnly checked={allSel || picked.has(c.id)} className="pointer-events-none mt-3 shrink-0" />
                )}
                <div className="relative h-10 w-10 shrink-0">
                  <Avatar name={c.external_user_name ?? c.contact?.name ?? '?'} size={40} url={c.avatar_url} />
                  <span className="absolute -bottom-0.5 -right-0.5 rounded-full ring-2 ring-amo-panel">
                    <MessengerIcon messenger={c.messenger} size={15} />
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={clsx('min-w-0 flex-1 truncate', c.needs_reply ? 'font-bold' : 'font-semibold')}>
                      {c.lead?.name ?? c.contact?.name ?? c.external_user_name ?? c.number}
                    </span>
                    <span className={clsx('shrink-0 text-[11px]', on ? 'text-white/80' : 'text-amo-muted')}>{amoDate(c.last_message_at)}</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className={clsx('min-w-0 flex-1 truncate text-xs', on ? 'text-white/85' : c.needs_reply ? 'text-amo-text' : 'text-amo-muted')}>
                      {c.last_message_author ? <span className={on ? '' : 'text-amo-muted'}>{c.last_message_author}: </span> : null}
                      {c.last_message_text || '—'}
                    </span>
                    {w && (
                      <span
                        title="Клиент ждёт ответа"
                        className={clsx(
                          'shrink-0 rounded-full px-1.5 text-[10px] font-bold',
                          on ? 'bg-white/25 text-white' : w.lvl === 0 ? 'bg-green-500 text-white' : w.lvl === 1 ? 'bg-amber-500 text-white' : 'bg-red-500 text-white',
                        )}
                      >
                        {w.t}
                      </span>
                    )}
                  </div>
                  <div className={clsx('mt-1 flex items-center gap-1.5 text-[11px]', on ? 'text-white/70' : 'text-amo-muted')}>
                    <span className="shrink-0">{c.number}</span>
                    {st && (
                      <>
                        <span>·</span>
                        <span className="inline-flex min-w-0 items-center gap-1 truncate">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: st.color }} />
                          <span className="truncate">{st.name}</span>
                        </span>
                      </>
                    )}
                    {resp && <><span>·</span><span className="truncate">{resp}</span></>}
                  </div>
                </div>
                <button
                  onClick={(e) => { e.stopPropagation(); toggleFav(c.id); }}
                  title={favs.includes(c.id) ? 'Убрать из избранного' : 'В избранное'}
                  className={clsx('self-start text-sm', favs.includes(c.id) ? 'text-amber-400' : 'opacity-0 group-hover:opacity-40 hover:!opacity-100')}
                >
                  ★
                </button>
              </div>
            );
          })}
          <AutoMore hasMore={!loading && list.length < total} count={list.length} onMore={() => setLimit((l) => l + PAGE)} />
        </div>
      </div>

      <div className={clsx('min-w-0 flex-1 flex-col', sel ? 'flex' : 'hidden md:flex')}>
        {sel ? (
          <>
            <div className="flex min-h-14 items-center gap-2 bg-[#2b3e50] px-3 py-1.5 text-white md:gap-3 md:px-4">
              <button onClick={() => setSel(null)} className="shrink-0 px-1 text-2xl leading-none md:hidden" title="К списку">‹</button>
              <Avatar name={sel.external_user_name ?? sel.contact?.name ?? '?'} size={36} url={sel.avatar_url} />
              <div className="min-w-0">
                {sel.lead ? (
                  <Link href={`/leads/${sel.lead.id}`} className="block truncate text-[15px] font-semibold hover:underline" title="Открыть сделку">{selName}</Link>
                ) : (
                  <span className="block truncate text-[15px] font-semibold">{selName}</span>
                )}
                <div className="flex items-center gap-2 truncate text-xs text-white/60">
                  {sel.external_user_name && sel.external_user_name !== selName && <span className="truncate">{sel.external_user_name}</span>}
                  {selPhone && (
                    <button
                      onClick={() => navigator.clipboard?.writeText(selPhone.replace(/\s/g, ''))}
                      title="Скопировать номер"
                      className="hover:text-white"
                    >
                      {selPhone}
                    </button>
                  )}
                  {sel.channel_label && (
                    <span className="hidden items-center gap-1 sm:inline-flex" title="Канал">
                      <MessengerIcon messenger={sel.messenger} size={12} /> {sel.channel_label}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex-1" />
              {sel.needs_reply && (
                <button
                  onClick={() => markAnswered(sel)}
                  title="Убрать из «Ждут ответа» без отправки сообщения"
                  className="hidden shrink-0 rounded-md border border-white/25 px-2.5 py-1 text-xs hover:bg-white/10 lg:block"
                >
                  ✓ Ответ не требуется
                </button>
              )}
              {stage && (
                <div className="w-32 shrink-0 sm:w-40 xl:w-60">
                  <div className="truncate text-xs text-white/50">
                    {refs.pipeline(stage.pipeline_id)?.name}
                    {sel.lead?.stage_changed_at && <span className="ml-1">· {daysAgo(sel.lead.stage_changed_at)}</span>}
                  </div>
                  <select className="w-full bg-transparent font-semibold outline-none" value={stage.id} onChange={(e) => changeStage(sel, Number(e.target.value))}>
                    {refs.stagesOf(stage.pipeline_id).map((s) => <option key={s.id} value={s.id} className="text-black">{s.name}</option>)}
                  </select>
                  <div className="mt-1 h-1 rounded" style={{ background: stage.color }} />
                </div>
              )}
              {!sel.lead && <Button variant="primary" onClick={() => createLeadFor(sel)}>Создать сделку</Button>}
            </div>
            <div className="flex-1 overflow-hidden">
              {sel.lead ? (
                <Feed key={`l${sel.lead.id}-${sel.id}`} entity="lead" entityId={sel.lead.id} defaultMode="chat" preferConvId={sel.id} onChanged={softReload} />
              ) : sel.contact_id ? (
                <Feed key={`c${sel.contact_id}-${sel.id}`} entity="contact" entityId={sel.contact_id} defaultMode="chat" preferConvId={sel.id} onChanged={softReload} />
              ) : (
                <div className="p-8 text-amo-muted">Беседа без контакта</div>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-amo-muted">
            <div className="text-4xl">💬</div>
            <div>Выберите чат слева</div>
            {waiting > 0 && <button onClick={() => applyFilter({ ...filter, preset: 'needs_reply' })} className="link text-sm">Ждут ответа: {waiting}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
