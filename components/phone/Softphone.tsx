'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { normalizePhone, phoneFmt } from '@/lib/format';
import { setPhoneReady, type CallRequest } from '@/lib/phone';

type Reg = 'off' | 'connecting' | 'ok' | 'fail';
type Who = { contactId?: number | null; contactName?: string | null; leadId?: number | null; leadName?: string | null };
type Call = {
  dir: 'in' | 'out';
  phone: string;
  state: 'ringing' | 'calling' | 'talk' | 'ended';
  startedAt?: number;
  muted?: boolean;
  held?: boolean;
  who?: Who;
  reason?: string;
};

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];

/** Қоңырау шалушы кім: контакт пен оның соңғы сделкасы */
async function lookup(phone: string): Promise<Who> {
  const d = normalizePhone(phone);
  if (d.length < 10) return {};
  const supabase = sb();
  const { data: c } = await supabase.from('contacts').select('id, name').contains('phones', [d]).order('id', { ascending: false }).limit(1).maybeSingle();
  if (!c) return {};
  const { data: lc } = await supabase.from('lead_contacts').select('lead_id, leads(name)').eq('contact_id', c.id).order('lead_id', { ascending: false }).limit(1).maybeSingle();
  return { contactId: c.id, contactName: c.name, leadId: (lc as any)?.lead_id ?? null, leadName: (lc as any)?.leads?.name ?? null };
}

/** Кіріс қоңырау әуені (WebAudio, файлсыз) */
function useRingtone() {
  const ref = useRef<{ ctx: AudioContext; t: any } | null>(null);
  const start = useCallback(() => {
    if (ref.current) return;
    try {
      const ctx = new AudioContext();
      const beep = () => {
        for (const off of [0, 0.25]) {
          const o = ctx.createOscillator(); const g = ctx.createGain();
          o.frequency.value = 440; o.connect(g); g.connect(ctx.destination);
          g.gain.setValueAtTime(0.15, ctx.currentTime + off); g.gain.setValueAtTime(0, ctx.currentTime + off + 0.2);
          o.start(ctx.currentTime + off); o.stop(ctx.currentTime + off + 0.2);
        }
      };
      beep();
      ref.current = { ctx, t: setInterval(beep, 2000) };
    } catch { /* дыбыссыз */ }
  }, []);
  const stop = useCallback(() => {
    if (!ref.current) return;
    clearInterval(ref.current.t); ref.current.ctx.close().catch(() => {}); ref.current = null;
  }, []);
  return { start, stop };
}

/** Телефон сигналдары (WebAudio): гудок (дозвон), бос емес / қате сигналы. 425 Гц — ҚР/ТМД стандарты */
function useTones() {
  const ref = useRef<{ ctx: AudioContext; t: any } | null>(null);
  const stop = useCallback(() => {
    if (!ref.current) return;
    clearInterval(ref.current.t); ref.current.ctx.close().catch(() => {}); ref.current = null;
  }, []);
  const play = useCallback((on: number, off: number, times = 0) => {
    stop();
    try {
      const ctx = new AudioContext();
      let n = 0;
      const beep = () => {
        if (times && n++ >= times) { stop(); return; }
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.frequency.value = 425; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.12, ctx.currentTime); g.gain.setValueAtTime(0, ctx.currentTime + on);
        o.start(); o.stop(ctx.currentTime + on);
      };
      beep();
      ref.current = { ctx, t: setInterval(beep, (on + off) * 1000) };
    } catch { /* дыбыссыз */ }
  }, [stop]);
  const ringback = useCallback(() => play(1, 4), [play]); // дозвон: 1 с гудок / 4 с тыныштық
  const busy = useCallback(() => play(0.35, 0.35, 6), [play]); // қате/бос емес: қысқа гудоктар
  return useMemo(() => ({ ringback, busy, stop }), [ringback, busy, stop]);
}

/**
 * Браузердің ICE кандидаттарынан Asterisk жете алмайтындарын алып тастаймыз:
 * IPv6 (сервер тек IPv4 → «Error sending STUN request: Invalid argument») және mDNS «*.local».
 * Қалғаны (STUN арқылы алынған көпшілік IPv4) — дыбыс сол арқылы жүреді. Ештеңе қалмаса — бастапқысын қайтарамыз.
 */
function cleanSdp(sdp: string): string {
  const lines = sdp.split('\r\n');
  const bad = (l: string) => {
    if (!l.startsWith('a=candidate')) return false;
    const addr = l.split(' ')[4] ?? '';
    return addr.includes(':') || addr.endsWith('.local');
  };
  const kept = lines.filter((l) => !bad(l));
  return kept.some((l) => l.startsWith('a=candidate')) ? kept.join('\r\n') : sdp;
}

/** Оператордың нақты SIP коды → түсінікті мәтін (бірінші осы қаралады) */
const CODE: Record<number, string> = {
  403: 'Оператор отклонил вызов',
  404: 'Номер не существует',
  410: 'Номер не обслуживается',
  484: 'Неполный или неверный номер',
  480: 'Абонент недоступен — телефон выключен или вне зоны сети',
  486: 'Абонент занят',
  600: 'Абонент занят',
  603: 'Абонент отклонил вызов',
  408: 'Абонент не отвечает',
  487: '',
  488: 'Ошибка звука (кодек)',
  500: 'Ошибка оператора — попробуйте позже',
  502: 'Сеть оператора недоступна — попробуйте позже',
  503: 'Оператор недоступен — попробуйте позже',
  504: 'Оператор не ответил — попробуйте позже',
};

/** SIP себептері → түсінікті мәтін */
const CAUSE: Record<string, string> = {
  Busy: 'Абонент занят',
  Rejected: 'Абонент отклонил вызов',
  Unavailable: 'Абонент недоступен',
  'Not Found': 'Номер не существует',
  'Address Incomplete': 'Неполный номер',
  'Incompatible SDP': 'Ошибка звука (кодек)',
  'Missing SDP': 'Ошибка звука',
  'Authentication Error': 'Ошибка авторизации телефона',
  'No Answer': 'Нет ответа',
  'Request Timeout': 'Нет ответа',
  'Connection Error': 'Нет связи с сервером телефонии',
  'User Denied Media Access': 'Нет доступа к микрофону — разрешите микрофон в браузере',
  'SIP Failure Code': 'Оператор не принял вызов',
  'Internal Error': 'Ошибка телефонии',
  'Bad Media Description': 'Ошибка звука',
  'RTP Timeout': 'Пропал звук (сеть)',
  'WebRTC Error': 'Ошибка браузера (WebRTC)',
};

const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Softphone() {
  const [ext, setExt] = useState<string | null>(null);
  const [reg, setReg] = useState<Reg>('off');
  const [call, setCall] = useState<Call | null>(null);
  // Панель әдепкіде ашық тұрады (набор бірден көрінеді); менеджер жапса — есте сақталады
  const [open, setOpenRaw] = useState(true);
  const setOpen = useCallback((v: boolean | ((o: boolean) => boolean)) => {
    setOpenRaw((o) => { const n = typeof v === 'function' ? v(o) : v; try { localStorage.setItem('ucall.open', n ? '1' : '0'); } catch { /* */ } return n; });
  }, []);
  useEffect(() => { try { if (localStorage.getItem('ucall.open') === '0') setOpenRaw(false); } catch { /* */ } }, []);
  const [num, setNum] = useState('');
  const [pad, setPad] = useState(false);
  const [xfer, setXfer] = useState('');
  const [, tick] = useState(0);
  const ua = useRef<any>(null);
  const sess = useRef<any>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const ring = useRingtone();
  const tones = useTones();
  const early = useRef(false);

  // Binotel режимі: қоңырауды Binotel өзі жасайды (алдымен менеджердің телефоны шырылдайды)
  const [binotel, setBinotel] = useState<{ internal: string | null; name: string } | null>(null);
  const [bCall, setBCall] = useState<{ phone: string; state: 'calling' | 'ok' | 'error'; msg?: string; name?: string | null } | null>(null);

  // Тіркелу: өз ішкі нөмірімді аламын (телефония қосулы болса ғана)
  useEffect(() => {
    let stop = false;
    (async () => {
      const line = await sb().rpc('my_phone_line');
      const l: any = Array.isArray(line.data) ? line.data[0] : line.data;
      if (stop) return;
      if ((l?.provider === 'binotel' || l?.provider === 'sipuni') && !l?.webrtc) {
        setBinotel({ internal: l.binotel_internal ?? null, name: l.provider === 'sipuni' ? 'Сипуни' : 'Binotel' });
        setPhoneReady(true);
        return;
      }
      const { data } = await sb().rpc('pbx_my_extension');
      const row = Array.isArray(data) ? data[0] : data;
      if (stop || !row?.ext) return;
      setExt(row.ext);
      const JsSIP = (await import('jssip')).default;
      if (stop) return;
      const host = window.location.host;
      const u = new JsSIP.UA({
        sockets: [new JsSIP.WebSocketInterface(`wss://${host}/ws`)],
        uri: `sip:w${row.ext}@${window.location.hostname}`,
        authorization_user: `w${row.ext}`,
        password: row.secret,
        display_name: row.ext,
        register: true,
        session_timers: false,
        connection_recovery_min_interval: 3,
        connection_recovery_max_interval: 30,
      } as any);
      ua.current = u;
      setReg('connecting');
      u.on('registered', () => { setReg('ok'); setPhoneReady(true); });
      u.on('unregistered', () => { setReg('connecting'); setPhoneReady(false); });
      u.on('registrationFailed', () => { setReg('fail'); setPhoneReady(false); });
      u.on('disconnected', () => { setReg('connecting'); setPhoneReady(false); });
      u.on('newRTCSession', (e: any) => {
        const s = e.session;
        if (e.originator === 'remote') {
          if (sess.current || dndRef.current) { s.terminate({ status_code: 486 }); return; } // бос емес / «Не беспокоить»
          const phone = s.remote_identity?.uri?.user ?? s.remote_identity?.display_name ?? '';
          attach(s, { dir: 'in', phone, state: 'ringing' });
          ring.start();
          setOpen(true);
          lookup(phone).then((who) => setCall((c) => (c && c.phone === phone ? { ...c, who } : c)));
          try { new Notification('Входящий звонок', { body: phoneFmt(normalizePhone(phone)) || phone }); } catch { /* рұқсат жоқ */ }
        }
      });
      u.start();
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    })();
    return () => {
      stop = true;
      setPhoneReady(false);
      try { ua.current?.stop(); } catch { /* */ }
      ua.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const attach = useCallback((s: any, c: Call) => {
    sess.current = s;
    setCall(c);
    early.current = false;
    // Сыртқы дыбыс (оператордың гудогы, «абонент недоступен» хабарламасы, сөйлесу) — тікелей естіледі
    const onTrack = (ev: RTCTrackEvent) => { if (audio.current) { audio.current.srcObject = ev.streams[0]; audio.current.play().catch(() => {}); } };
    if (s.connection) s.connection.addEventListener('track', onTrack);
    s.on('peerconnection', (e: any) => e.peerconnection.addEventListener('track', onTrack));
    // Біздің SDP-ден жетпейтін кандидаттарды алып тастаймыз (шығыс оффер де, кіріс жауап та)
    s.on('sdp', (e: any) => { if (e.originator === 'local' && typeof e.sdp === 'string') e.sdp = cleanSdp(e.sdp); });
    // ICE жинау ұзаққа созылмасын: көпшілік (srflx) кандидат табылса — бірден жібереміз, әйтпесе 2 с кейін
    let iceTimer: ReturnType<typeof setTimeout> | null = null;
    s.on('icecandidate', (e: any) => {
      if (e?.candidate?.type === 'srflx') { if (iceTimer) clearTimeout(iceTimer); e.ready(); return; }
      if (!iceTimer) iceTimer = setTimeout(() => { try { e.ready(); } catch { /* */ } }, 2000);
    });
    // Қауіпсіздік: track оқиғасы өтіп кетсе де — байланыс орнағанда қабылдағыштардан дыбысты қосамыз
    const bindReceivers = () => {
      const pc: RTCPeerConnection | undefined = s.connection;
      const el = audio.current;
      if (!pc || !el || el.srcObject) return;
      const tracks = pc.getReceivers().map((r) => r.track).filter((t): t is MediaStreamTrack => !!t && t.kind === 'audio');
      if (tracks.length) { el.srcObject = new MediaStream(tracks); el.play().catch(() => {}); }
    };
    if (c.dir === 'out') tones.ringback();
    s.on('progress', (e: any) => {
      // 183 + SDP = оператор өз дыбысын береді (гудок/хабарлама) — біздің гудокты өшіреміз
      if (c.dir === 'out' && e?.response?.body) { early.current = true; tones.stop(); }
      setCall((x) => (x ? { ...x, state: x.dir === 'in' ? 'ringing' : 'calling' } : x));
    });
    s.on('confirmed', () => { bindReceivers(); ring.stop(); tones.stop(); setCall((x) => (x ? { ...x, state: 'talk', startedAt: Date.now() } : x)); });
    const end = (e: any) => {
      if (audio.current) audio.current.srcObject = null;
      ring.stop();
      tones.stop();
      sess.current = null;
      const cause = e?.cause && e.cause !== 'Terminated' && e.cause !== 'Canceled' && e.cause !== 'Bye' ? String(e.cause) : undefined;
      const code = e?.message?.status_code;
      // 403 — абонент емес, оператор қабылдамады (мыс. Altel «Invalid User»)
      const txt = code && CODE[code] !== undefined ? CODE[code] : cause ? CAUSE[cause] ?? cause : '';
      const reason = cause && txt ? `${txt}${code ? ` (${code})` : ''}` : undefined;
      if (reason && e?.originator !== 'local') tones.busy(); // қате/бос емес — дыбыспен
      setCall((x) => (x ? { ...x, state: 'ended', reason } : x));
      setTimeout(() => setCall((x) => (x?.state === 'ended' ? null : x)), reason ? 6000 : 2500);
    };
    s.on('ended', end);
    s.on('failed', end);
  }, [ring, tones]);

  const dial = useCallback((req: CallRequest) => {
    const u = ua.current;
    if (!u || sess.current) return;
    const phone = normalizePhone(req.phone) || req.phone.replace(/\D/g, '');
    if (!phone) return;
    setOpen(true);
    const s = u.call(`sip:${phone}@${window.location.hostname}`, {
      mediaConstraints: { audio: true, video: false },
      pcConfig: { iceServers: ICE },
      rtcOfferConstraints: { offerToReceiveAudio: true, offerToReceiveVideo: false },
      // Қоңырау жазбасы осы сделкаға түсуі үшін
      extraHeaders: req.leadId ? [`X-CRM-Lead: ${req.leadId}`] : [],
    });
    attach(s, { dir: 'out', phone, state: 'calling', who: req.contactId || req.leadId ? { contactId: req.contactId, contactName: req.name, leadId: req.leadId } : undefined });
    if (!req.contactId && !req.leadId) lookup(phone).then((who) => setCall((c) => (c && c.phone === phone ? { ...c, who } : c)));
  }, [attach, setOpen]);

  const dialBinotel = useCallback(async (req: CallRequest) => {
    const phone = normalizePhone(req.phone) || req.phone.replace(/\D/g, '');
    if (!phone) return;
    setBCall({ phone, state: 'calling', name: req.name ?? null });
    const r = await fetch('/api/binotel/call', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) });
    const j = await r.json().catch(() => ({}));
    setBCall({ phone, name: req.name ?? null, state: r.ok ? 'ok' : 'error', msg: r.ok ? undefined : j.error ?? 'Ошибка телефонии' });
    setTimeout(() => setBCall((c) => (c?.phone === phone ? null : c)), r.ok ? 8000 : 12000);
  }, []);

  // CRM-нің кез келген жерінен: callPhone({ phone })
  useEffect(() => {
    const h = (e: Event) => (binotel ? dialBinotel : dial)((e as CustomEvent<CallRequest>).detail);
    window.addEventListener('safa:call', h);
    return () => window.removeEventListener('safa:call', h);
  }, [dial, dialBinotel, binotel]);

  // Сөйлесу таймері
  useEffect(() => {
    if (call?.state !== 'talk') return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [call?.state]);

  // ── uCall виджеті: қойындылар, тарих, контакттар, «Не беспокоить», қоңырау қорытындысы ──
  const [tab, setTab] = useState<'pad' | 'history' | 'contacts'>('pad');
  const [dnd, setDnd] = useState(false);
  const dndRef = useRef(false);
  useEffect(() => { try { const v = localStorage.getItem('ucall-dnd') === '1'; setDnd(v); dndRef.current = v; } catch { /* */ } }, []);
  const toggleDnd = () => setDnd((v) => { const n = !v; dndRef.current = n; try { localStorage.setItem('ucall-dnd', n ? '1' : '0'); } catch { /* */ } return n; });
  const [history, setHistory] = useState<any[] | null>(null);
  const [cq, setCq] = useState('');
  const [cres, setCres] = useState<any[]>([]);
  const [match, setMatch] = useState<Who | null>(null);
  const [wrap, setWrap] = useState<{ phone: string; leadId?: number | null; contactId?: number | null; name?: string | null; dur: number; dir: 'in' | 'out' } | null>(null);

  /* ── Орны: менеджер батырманы да, панельдің шапкасын да сүйреп жылжыта алады; орны сақталады ── */
  const BTN = 48, PW = 340, GAP = 10;
  const [vp, setVp] = useState({ w: 1280, h: 800 });
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const upd = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    upd();
    let saved: { x: number; y: number } | null = null;
    try { saved = JSON.parse(localStorage.getItem('ucall.pos') || 'null'); } catch { /* */ }
    setPos(saved && typeof saved.x === 'number' ? saved : { x: 78, y: window.innerHeight - 16 - BTN });
    window.addEventListener('resize', upd);
    return () => window.removeEventListener('resize', upd);
  }, []);
  const clampPos = useCallback((p: { x: number; y: number }) => ({
    x: Math.min(Math.max(8, p.x), Math.max(8, vp.w - BTN - 8)),
    y: Math.min(Math.max(8, p.y), Math.max(8, vp.h - BTN - 8)),
  }), [vp]);
  const bp = clampPos(pos ?? { x: 78, y: vp.h - 16 - BTN });
  const drag = useRef<{ sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { sx: e.clientX, sy: e.clientY, ox: bp.x, oy: bp.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    setPos(clampPos({ x: d.ox + dx, y: d.oy + dy }));
  };
  /** true қайтарса — бұл сүйреу болды (клик емес) */
  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) { setPos((p) => { if (p) { try { localStorage.setItem('ucall.pos', JSON.stringify(p)); } catch { /* */ } } return p; }); return true; }
    return false;
  };
  const resetPos = () => { const p = { x: 78, y: vp.h - 16 - BTN }; setPos(p); try { localStorage.removeItem('ucall.pos'); } catch { /* */ } };
  // Панель батырманың үстінде не астында, сол/оң жағына қарай — экранның қай жағында тұрғанына байланысты
  const above = bp.y + BTN / 2 > vp.h / 2;
  const panelLeft = Math.min(Math.max(8, bp.x), Math.max(8, vp.w - PW - 8));
  const panelStyle: React.CSSProperties = above
    ? { left: panelLeft, bottom: vp.h - bp.y + GAP, maxHeight: bp.y - GAP - 8 }
    : { left: panelLeft, top: bp.y + BTN + GAP, maxHeight: vp.h - (bp.y + BTN + GAP) - 8 };
  const miniRight = bp.x + BTN / 2 < vp.w / 2; // шағын панель батырманың оң жағында
  const miniStyle: React.CSSProperties = miniRight ? { left: bp.x + BTN + 8, top: bp.y + 4 } : { right: vp.w - bp.x + 8, top: bp.y + 4 };
  const [wrapText, setWrapText] = useState('');

  // Тарих: менің соңғы қоңырауларым
  useEffect(() => {
    // «Набор» қойындысында да керек — соңғы нөмірді қайта теру үшін
    if (!open || tab === 'contacts') return;
    let stop = false;
    (async () => {
      const { data: u } = await sb().auth.getUser();
      const q = sb().from('calls').select('id, direction, phone, duration_sec, status, created_at, lead_id, contact_id, contacts(name)').order('created_at', { ascending: false }).limit(40);
      const { data } = await (u.user ? q.eq('user_id', u.user.id) : q);
      if (!stop) setHistory(data ?? []);
    })();
    return () => { stop = true; };
  }, [open, tab, call?.state]);

  // Контакт іздеу
  useEffect(() => {
    if (tab !== 'contacts') return;
    const q = cq.trim();
    if (q.length < 2) { setCres([]); return; }
    const t = setTimeout(async () => {
      const digits = q.replace(/\D/g, '');
      let req = sb().from('contacts').select('id, name, phones').is('deleted_at', null).limit(20);
      req = digits.length >= 10 ? req.contains('phones', [normalizePhone(digits)]) : req.ilike('name', `%${q}%`);
      const { data } = await req;
      setCres((data ?? []).filter((c: any) => (c.phones ?? []).length));
    }, 300);
    return () => clearTimeout(t);
  }, [cq, tab]);

  // Терілген нөмір — CRM-де бар ма
  useEffect(() => {
    const d = num.replace(/\D/g, '');
    if (d.length < 10) { setMatch(null); return; }
    const t = setTimeout(() => lookup(d).then((w) => setMatch(w.contactId ? w : null)), 350);
    return () => clearTimeout(t);
  }, [num]);

  // Сөйлесу аяқталса — қорытынды жазу ұсынылады
  const lastTalk = useRef<Call | null>(null);
  useEffect(() => {
    if (call?.state === 'talk') lastTalk.current = call;
    if (call?.state === 'ended' && lastTalk.current?.startedAt) {
      const c = lastTalk.current;
      lastTalk.current = null;
      setWrap({ phone: c.phone, leadId: call.who?.leadId ?? c.who?.leadId, contactId: call.who?.contactId ?? c.who?.contactId, name: call.who?.contactName ?? c.who?.contactName, dur: Math.floor((Date.now() - c.startedAt!) / 1000), dir: c.dir });
      setWrapText('');
    }
  }, [call]);

  async function saveWrap() {
    if (!wrap || !wrapText.trim()) { setWrap(null); return; }
    const entity = wrap.leadId ? 'lead' : wrap.contactId ? 'contact' : null;
    if (entity) {
      const { data: u } = await sb().auth.getUser();
      await sb().from('notes').insert({ entity, entity_id: wrap.leadId ?? wrap.contactId, body: `📞 ${wrap.dir === 'in' ? 'Входящий' : 'Исходящий'} звонок (${fmtDur(wrap.dur)}): ${wrapText.trim()}`, created_by: u.user?.id ?? null, params: {} });
    }
    setWrap(null);
  }

  if (binotel) {
    if (!bCall) return null;
    return (
      <div className="fixed bottom-4 left-[78px] z-[70] w-[290px] rounded-xl border border-[var(--amo-border,#e5e7eb)] bg-[var(--amo-card,#fff)] p-3 text-sm shadow-2xl">
        <div className="mb-1 flex items-center justify-between text-xs text-amo-muted">
          <span>{binotel.name}{binotel.internal ? ` · вн. ${binotel.internal}` : ''}</span>
          <button onClick={() => setBCall(null)} className="px-1 text-base leading-none">×</button>
        </div>
        <div className="font-semibold">{phoneFmt(bCall.phone) || bCall.phone}</div>
        {bCall.name && <div className="truncate text-xs">{bCall.name}</div>}
        <div className={clsx('mt-1 text-xs', bCall.state === 'error' ? 'text-red-500' : 'text-amo-muted')}>
          {bCall.state === 'calling' ? 'Соединяем…' : bCall.state === 'ok' ? `Поднимите трубку своего телефона ${binotel.name} — после ответа соединим с клиентом` : bCall.msg}
        </div>
      </div>
    );
  }

  if (!ext) return null;

  const s = sess.current;
  const answer = () => s?.answer({ mediaConstraints: { audio: true, video: false }, pcConfig: { iceServers: ICE } });
  const hangup = () => { try { s?.terminate(); } catch { /* */ } };
  const mute = () => { if (!s) return; if (call?.muted) s.unmute({ audio: true }); else s.mute({ audio: true }); setCall((x) => (x ? { ...x, muted: !x.muted } : x)); };
  const hold = () => { if (!s) return; if (call?.held) s.unhold(); else s.hold(); setCall((x) => (x ? { ...x, held: !x.held } : x)); };
  const dtmf = (k: string) => { try { s?.sendDTMF(k); } catch { /* */ } };
  const transfer = () => { const t = xfer.replace(/\D/g, ''); if (s && t) { s.refer(`sip:${t}@${window.location.hostname}`); setXfer(''); setPad(false); } };

  const online = reg === 'ok' && !dnd;
  const dot = reg !== 'ok' ? (reg === 'fail' ? 'bg-red-500' : 'bg-amber-400') : dnd ? 'bg-slate-400' : 'bg-emerald-500';
  const regText = reg === 'ok' ? (dnd ? 'Не беспокоить' : 'На линии') : reg === 'fail' ? 'Нет подключения' : 'Подключение…';
  const keys: [string, string][] = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', '']];
  const who = call?.who;
  const dur = call?.state === 'talk' && call.startedAt ? fmtDur(Math.floor((Date.now() - call.startedAt) / 1000)) : '';
  const title = who?.contactName || phoneFmt(normalizePhone(call?.phone ?? '')) || call?.phone || '';
  const initialsOf = (t: string) => (t.replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '#');
  const ringing = call?.state === 'ringing' && call.dir === 'in';

  const Round = ({ on, label, onClick, children, danger }: { on?: boolean; label: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) => (
    <button onClick={onClick} className="flex flex-col items-center gap-1 text-[11px] text-amo-muted">
      <span className={clsx('flex h-12 w-12 items-center justify-center rounded-full transition', danger ? 'bg-red-500 text-white hover:bg-red-600' : on ? 'bg-amo-blue text-white' : 'bg-amo-text/[0.07] text-amo-text hover:bg-amo-text/[0.12]')}>{children}</span>
      {label}
    </button>
  );

  return (
    <>
      <audio ref={audio} autoPlay hidden />
      {/* Қалқымалы батырма */}
      <button
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={() => { if (!endDrag()) setOpen((o) => !o); }}
        style={{ left: bp.x, top: bp.y, touchAction: 'none' }}
        title={`uCall · ${regText} · вн. ${ext}\nПеретащите, чтобы переместить`}
        className={clsx('fixed z-[70] flex h-12 w-12 cursor-grab select-none items-center justify-center rounded-full text-white shadow-[0_8px_24px_-6px_rgba(37,99,235,0.55)] transition-transform hover:scale-105 active:cursor-grabbing',
          ringing ? 'animate-bounce bg-emerald-500 shadow-emerald-500/50' : call ? 'bg-emerald-600' : 'bg-gradient-to-br from-[#3b82f6] to-[#1d4ed8]')}
      >
        {ringing && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/60" />}
        <svg viewBox="0 0 24 24" className="relative h-[22px] w-[22px]" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
        <span className={clsx('absolute right-0 top-0 h-3.5 w-3.5 rounded-full border-2 border-white', dot)} />
        {call?.state === 'talk' && <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-emerald-600 px-1.5 text-[10px] font-semibold tabular-nums shadow">{dur}</span>}
      </button>

      {!open && call && call.state !== 'ended' && (
        <div style={miniStyle} className="modal-pop fixed z-[70] flex items-center gap-2 rounded-full border border-amo-border bg-amo-panel py-1 pl-3 pr-1 text-sm text-amo-text shadow-xl">
          <button onClick={() => setOpen(true)} className="max-w-[170px] truncate text-left font-medium hover:text-amo-link" title="Развернуть">
            {title}
            <span className={clsx('ml-2 text-xs tabular-nums', call.state === 'talk' ? 'text-emerald-600' : 'text-amo-muted')}>{call.state === 'talk' ? dur : ringing ? 'входящий' : 'вызов…'}</span>
          </button>
          {ringing && <button onClick={answer} title="Принять" className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-white hover:bg-emerald-600">✓</button>}
          {call.state === 'talk' && (
            <button onClick={mute} title={call.muted ? 'Включить микрофон' : 'Выключить микрофон'} className={clsx('flex h-8 w-8 items-center justify-center rounded-full', call.muted ? 'bg-amo-blue text-white' : 'bg-amo-text/[0.07] hover:bg-amo-text/[0.12]')}>
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />{call.muted && <path d="M4 4l16 16" />}</svg>
            </button>
          )}
          <button onClick={hangup} title="Завершить" className="flex h-8 w-8 items-center justify-center rounded-full bg-red-500 text-white hover:bg-red-600">
            <svg viewBox="0 0 24 24" className="h-4 w-4 rotate-[135deg]" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
          </button>
        </div>
      )}

      {open && (
        <div style={panelStyle} onKeyDown={(e) => { if (e.key === 'Escape' && !call) setOpen(false); }} className="modal-pop fixed z-[70] flex w-[340px] flex-col overflow-hidden rounded-2xl border border-amo-border bg-amo-panel text-sm text-amo-text shadow-[0_24px_60px_-12px_rgba(15,23,42,0.45)]">
          {/* Шапка — сүйреп жылжытуға болады, екі рет басса — бастапқы орнына */}
          <div
            onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('button')) startDrag(e); }}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button')) resetPos(); }}
            style={{ touchAction: 'none' }}
            title="Перетащите, чтобы переместить · двойной клик — вернуть на место"
            className="flex cursor-grab select-none items-center gap-2 bg-gradient-to-r from-[#1d4ed8] to-[#3b82f6] px-4 py-3 text-white active:cursor-grabbing"
          >
            <span className="text-white/50" aria-hidden>⋮⋮</span>
            <span className="font-bold tracking-tight">uCall</span>
            <span className="text-xs text-white/70">вн. {ext}</span>
            <div className="flex-1" />
            <button onClick={toggleDnd} disabled={reg !== 'ok'} title="Переключить статус" className="flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11.5px] font-medium hover:bg-white/25 disabled:opacity-60">
              <span className={clsx('h-2 w-2 rounded-full', dot)} />{regText}
            </button>
            <button onClick={() => setOpen(false)} title="Свернуть (Esc)" className="ml-1 flex h-6 w-6 items-center justify-center rounded-md text-lg leading-none text-white/80 hover:bg-white/15 hover:text-white">–</button>
          </div>

          {call ? (
            /* ── Қоңырау экраны ── */
            <div className="flex flex-col items-center px-5 pb-5 pt-6 text-center">
              <div className={clsx('relative flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-amo-blue text-2xl font-bold text-white', (ringing || call.state === 'calling') && 'ring-4 ring-amo-blue/20')}>
                {(ringing || call.state === 'calling') && <span className="absolute inset-0 animate-ping rounded-full bg-amo-blue/25" />}
                <span className="relative">{initialsOf(title)}</span>
              </div>
              <div className="mt-3 max-w-full truncate text-lg font-semibold">{title}</div>
              {who?.contactName && <div className="text-xs tabular-nums text-amo-muted">{phoneFmt(normalizePhone(call.phone)) || call.phone}</div>}
              <div className={clsx('mt-1.5 text-[13px]', call.reason ? 'font-medium text-red-500' : 'text-amo-muted')}>
                {ringing ? 'Входящий звонок' : call.state === 'calling' ? 'Вызов…' : call.state === 'talk' ? (call.held ? 'На удержании' : <span className="font-semibold tabular-nums text-emerald-600">{dur}</span>) : call.reason ? `⚠ ${call.reason}` : 'Звонок завершён'}
              </div>
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {who?.leadId && <Link href={`/leads/${who.leadId}`} className="rounded-full bg-amo-blue/10 px-3 py-1 text-xs font-medium text-amo-link hover:bg-amo-blue/15">💼 {who.leadName || `Сделка #${who.leadId}`}</Link>}
                {who?.contactId && <Link href={`/contacts/${who.contactId}`} className="rounded-full bg-amo-text/[0.06] px-3 py-1 text-xs font-medium hover:bg-amo-text/[0.1]">👤 Контакт</Link>}
                {who && !who.contactId && call.state !== 'ended' && (
                  <Link href={`/leads/add?phone=${encodeURIComponent(normalizePhone(call.phone) || call.phone)}`} className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-500/15">+ Создать сделку</Link>
                )}
              </div>

              {ringing ? (
                <div className="mt-6 flex gap-10">
                  <Round label="Отклонить" onClick={hangup} danger><svg viewBox="0 0 24 24" className="h-6 w-6 rotate-[135deg]" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg></Round>
                  <button onClick={answer} className="flex flex-col items-center gap-1 text-[11px] text-amo-muted">
                    <span className="flex h-12 w-12 animate-pulse items-center justify-center rounded-full bg-emerald-500 text-white hover:bg-emerald-600"><svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg></span>
                    Принять
                  </button>
                </div>
              ) : call.state !== 'ended' ? (
                <>
                  {call.state === 'talk' && (
                    <div className="mt-5 grid grid-cols-4 gap-2">
                      <Round label={call.muted ? 'Вкл. мик.' : 'Микрофон'} on={call.muted} onClick={mute}>
                        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />{call.muted && <path d="M4 4l16 16" />}</svg>
                      </Round>
                      <Round label={call.held ? 'Снять' : 'Пауза'} on={call.held} onClick={hold}>
                        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
                      </Round>
                      <Round label="Клавиши" on={pad} onClick={() => setPad((p) => !p)}>
                        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">{[5, 12, 19].flatMap((y) => [5, 12, 19].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.8" />))}</svg>
                      </Round>
                      <Round label="Перевод" on={!!xfer} onClick={() => setXfer((v) => (v ? '' : ' '))}>
                        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h13l-3-3M20 17H7l3 3" /></svg>
                      </Round>
                    </div>
                  )}
                  {pad && call.state === 'talk' && (
                    <div className="mt-4 grid w-full grid-cols-3 gap-1.5">
                      {keys.map(([k]) => <button key={k} onClick={() => dtmf(k)} className="rounded-xl bg-amo-text/[0.05] py-2 text-base font-medium hover:bg-amo-text/[0.1]">{k}</button>)}
                    </div>
                  )}
                  {xfer && call.state === 'talk' && (
                    <div className="mt-4 flex w-full gap-1.5">
                      <input autoFocus value={xfer.trim()} onChange={(e) => setXfer(e.target.value || ' ')} onKeyDown={(e) => e.key === 'Enter' && transfer()} placeholder="Вн. номер коллеги" className="min-w-0 flex-1 rounded-lg border border-amo-border bg-transparent px-3 py-2 text-sm" />
                      <button onClick={transfer} disabled={!xfer.trim()} className="rounded-lg bg-amo-blue px-3 text-xs font-semibold text-white disabled:opacity-40">Перевести</button>
                    </div>
                  )}
                  <button onClick={hangup} title="Завершить" className="mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-white shadow-lg shadow-red-500/30 transition hover:bg-red-600">
                    <svg viewBox="0 0 24 24" className="h-6 w-6 rotate-[135deg]" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                  </button>
                </>
              ) : null}
            </div>
          ) : wrap ? (
            /* ── Қоңырау қорытындысы ── */
            <div className="space-y-3 p-4">
              <div className="text-[13px] text-amo-muted">Звонок завершён · {fmtDur(wrap.dur)}</div>
              <div className="font-semibold">{wrap.name || phoneFmt(normalizePhone(wrap.phone)) || wrap.phone}</div>
              <textarea autoFocus rows={3} value={wrapText} onChange={(e) => setWrapText(e.target.value)} placeholder={wrap.leadId || wrap.contactId ? 'Итог звонка — сохранится примечанием в сделке' : 'Номер не найден в CRM — заметка не сохранится'} className="w-full rounded-xl border border-amo-border bg-transparent px-3 py-2 text-sm outline-none focus:border-amo-blue" />
              <div className="flex gap-2">
                <button onClick={saveWrap} disabled={!wrapText.trim() || !(wrap.leadId || wrap.contactId)} className="flex-1 rounded-xl bg-amo-blue py-2 text-sm font-semibold text-white disabled:opacity-40">Сохранить итог</button>
                <button onClick={() => setWrap(null)} className="rounded-xl px-3 text-sm text-amo-muted hover:bg-amo-text/[0.06]">Пропустить</button>
              </div>
              {!wrap.contactId && <Link href={`/leads/add?phone=${encodeURIComponent(normalizePhone(wrap.phone) || wrap.phone)}`} onClick={() => setWrap(null)} className="block text-center text-xs font-medium text-amo-link hover:underline">+ Создать сделку по этому номеру</Link>}
            </div>
          ) : (
            <>
              {/* Қойындылар */}
              <div className="flex border-b border-amo-border px-2">
                {([['pad', 'Набор'], ['history', 'История'], ['contacts', 'Контакты']] as const).map(([k, l]) => (
                  <button key={k} onClick={() => setTab(k)} className={clsx('flex-1 border-b-2 py-2.5 text-[13px] font-semibold transition', tab === k ? 'border-amo-blue text-amo-text' : 'border-transparent text-amo-muted hover:text-amo-text')}>{l}</button>
                ))}
              </div>

              {tab === 'pad' && (
                <div className="p-4">
                  <div className="flex items-center gap-1">
                    <input
                      value={num}
                      onChange={(e) => setNum(e.target.value.replace(/[^\d+*#]/g, ''))}
                      onKeyDown={(e) => { if (e.key === 'Enter' && num && online) dial({ phone: num }); }}
                      placeholder="Введите номер"
                      className="min-w-0 flex-1 bg-transparent py-1 text-center text-[24px] font-light tabular-nums tracking-wide outline-none placeholder:text-[17px] placeholder:text-amo-muted/60"
                      autoFocus
                    />
                    {num && <button onClick={() => setNum((n) => n.slice(0, -1))} title="Стереть" className="rounded-lg px-2 py-1 text-lg text-amo-muted hover:bg-amo-text/[0.06]">⌫</button>}
                  </div>
                  <div className="h-5 text-center text-xs">
                    {match?.contactName ? <span className="font-medium text-amo-link">👤 {match.contactName}{match.leadName ? ` · ${match.leadName}` : ''}</span>
                      : !num && history?.[0]?.phone ? <button onClick={() => setNum(history[0].phone)} className="text-amo-muted hover:text-amo-link">↻ Последний: {history[0].contacts?.name || phoneFmt(history[0].phone) || history[0].phone}</button> : null}
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2.5 px-3">
                    {keys.map(([k, sub]) => (
                      <button key={k} onClick={() => setNum((n) => n + k)} className="flex h-14 flex-col items-center justify-center rounded-full bg-amo-text/[0.045] transition hover:bg-amo-text/[0.09] active:scale-95">
                        <span className="text-[22px] font-normal leading-none">{k}</span>
                        <span className="mt-0.5 h-3 text-[9px] font-semibold tracking-widest text-amo-muted">{sub}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-4 flex justify-center">
                    <button onClick={() => num && dial({ phone: num })} disabled={!num || !online} title={dnd ? 'Включён режим «Не беспокоить»' : 'Позвонить'} className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/30 transition hover:bg-emerald-600 disabled:opacity-40 disabled:shadow-none">
                      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                    </button>
                  </div>
                  {reg === 'fail' && <p className="mt-3 text-center text-xs text-red-500">Телефон не подключился. Проверьте настройки телефонии.</p>}
                  {dnd && reg === 'ok' && <p className="mt-3 text-center text-xs text-amo-muted">Режим «Не беспокоить»: входящие отклоняются</p>}
                </div>
              )}

              {tab === 'history' && (
                <div className="max-h-[420px] min-h-[200px] overflow-y-auto">
                  {history === null ? <div className="p-6 text-center text-xs text-amo-muted">Загрузка…</div> : history.length === 0 ? <div className="p-6 text-center text-xs text-amo-muted">Звонков пока нет</div> : history.map((h) => {
                    const missed = h.status !== 'answered';
                    const name = h.contacts?.name;
                    return (
                      <div key={h.id} className="group flex items-center gap-3 border-b border-amo-border/60 px-4 py-2.5 hover:bg-amo-text/[0.03]">
                        <span className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm', missed ? 'bg-red-500/10 text-red-500' : h.direction === 'in' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amo-blue/10 text-amo-blue')} title={missed ? 'Пропущенный' : h.direction === 'in' ? 'Входящий' : 'Исходящий'}>
                          {h.direction === 'in' ? '↙' : '↗'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className={clsx('truncate font-medium', missed && 'text-red-600')}>{name || phoneFmt(h.phone) || h.phone}</div>
                          <div className="truncate text-[11.5px] text-amo-muted">
                            {name ? `${phoneFmt(h.phone) || h.phone} · ` : ''}{new Date(h.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}{h.duration_sec ? ` · ${fmtDur(h.duration_sec)}` : missed ? ' · не отвечен' : ''}
                          </div>
                        </div>
                        {h.lead_id && <Link href={`/leads/${h.lead_id}`} title="Открыть сделку" className="rounded-lg px-1.5 py-1 text-sm opacity-0 hover:bg-amo-text/[0.06] group-hover:opacity-100">💼</Link>}
                        <button onClick={() => dial({ phone: h.phone, contactId: h.contact_id, leadId: h.lead_id, name })} disabled={!online} title="Перезвонить" className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500 hover:text-white disabled:opacity-40">
                          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {tab === 'contacts' && (
                <div className="min-h-[200px]">
                  <div className="p-3"><input autoFocus value={cq} onChange={(e) => setCq(e.target.value)} placeholder="Имя или номер (от 10 цифр)" className="w-full rounded-xl border border-amo-border bg-transparent px-3 py-2 text-sm outline-none focus:border-amo-blue" /></div>
                  <div className="max-h-[360px] overflow-y-auto">
                    {cq.trim().length >= 2 && cres.length === 0 && <div className="p-4 text-center text-xs text-amo-muted">Ничего не найдено</div>}
                    {cres.map((c) => (
                      <div key={c.id} className="flex items-center gap-3 border-b border-amo-border/60 px-4 py-2 hover:bg-amo-text/[0.03]">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amo-blue/10 text-xs font-semibold text-amo-blue">{initialsOf(c.name || '#')}</span>
                        <div className="min-w-0 flex-1">
                          <Link href={`/contacts/${c.id}`} className="block truncate font-medium hover:text-amo-link">{c.name}</Link>
                          <div className="truncate text-[11.5px] text-amo-muted">{(c.phones ?? []).map((p: string) => phoneFmt(p) || p).join(', ')}</div>
                        </div>
                        <button onClick={() => dial({ phone: c.phones[0], contactId: c.id, name: c.name })} disabled={!online} title="Позвонить" className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500 hover:text-white disabled:opacity-40">
                          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
