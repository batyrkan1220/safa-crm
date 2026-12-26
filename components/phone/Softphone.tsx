'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { normalizePhone, phoneFmt } from '@/lib/format';
import { setPhoneReady, type CallRequest } from '@/lib/phone';
import { useRefs } from '../RefsProvider';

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
  /** Әкімші/РОП тірі қоңырауды тыңдап тұр */
  spy?: 'listen' | 'whisper';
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
  /** Міндетті қорытынды жазылмай тұр ма (жазылмайынша жаңа қоңырау жоқ) */
  const wrapBlock = useRef(false);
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
      if (e?.cause === 'User Denied Media Access') setMic('denied');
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
    if (wrapBlock.current) { setOpen(true); return; }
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

  /** Тірі қоңырауды тыңдау (*55) немесе менеджерге суфлёр (*56) — Asterisk ChanSpy */
  const spyCall = useCallback((c: any, mode: 'listen' | 'whisper') => {
    const u = ua.current;
    if (!u || sess.current || !c?.ext) return;
    setOpen(true);
    const s = u.call(`sip:${mode === 'listen' ? '*55' : '*56'}${c.ext}@${window.location.hostname}`, {
      mediaConstraints: { audio: true, video: false },
      pcConfig: { iceServers: ICE },
      rtcOfferConstraints: { offerToReceiveAudio: true, offerToReceiveVideo: false },
    });
    const peer = c.contact || (c.peer ? phoneFmt(normalizePhone(c.peer)) || c.peer : 'клиент');
    attach(s, { dir: 'out', phone: c.peer ?? '', state: 'calling', spy: mode, who: { contactName: `${c.user_name ?? c.ext} ↔ ${peer}`, leadId: null } });
    // Тыңдау режимінде микрофон өшірулі (ешкім естімейді); суфлёрда — менеджер ғана естиді
    if (mode === 'listen') s.on('confirmed', () => { try { s.mute({ audio: true }); } catch { /* */ } setCall((x) => (x ? { ...x, muted: true } : x)); });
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
  const [tab, setTab] = useState<'pad' | 'history' | 'contacts' | 'live'>('pad');
  // Эфир: компаниядағы қазіргі қоңыраулар (тек әкімші / РОП)
  const { me } = useRefs();
  const boss = me.role === 'admin' || me.role === 'rop';
  const [liveCalls, setLiveCalls] = useState<any[]>([]);
  useEffect(() => {
    if (!boss || !ext) return;
    let stop = false;
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      const { data } = await sb().rpc('pbx_live_calls');
      if (!stop) setLiveCalls(Array.isArray(data) ? (data as any[]).filter((c) => c.ext !== ext) : []);
    };
    load();
    const t = setInterval(load, open && tab === 'live' ? 3000 : 8000);
    return () => { stop = true; clearInterval(t); };
  }, [boss, ext, open, tab]);
  const [dnd, setDnd] = useState(false);
  const dndRef = useRef(false);
  useEffect(() => { try { const v = localStorage.getItem('ucall-dnd') === '1'; setDnd(v); dndRef.current = v; } catch { /* */ } }, []);
  const toggleDnd = () => setDnd((v) => { const n = !v; dndRef.current = n; try { localStorage.setItem('ucall-dnd', n ? '1' : '0'); } catch { /* */ } return n; });
  const [history, setHistory] = useState<any[] | null>(null);
  const [cq, setCq] = useState('');
  const [cres, setCres] = useState<any[]>([]);
  const [match, setMatch] = useState<Who | null>(null);
  const [wrap, setWrap] = useState<{ phone: string; leadId?: number | null; contactId?: number | null; name?: string | null; dur: number; dir: 'in' | 'out' } | null>(null);

  /* ── Орны: виджетті шапкасынан сүйреп жылжытуға болады; орны сақталады (сол жақ + төменнен қашықтық) ── */
  const W = 300;
  const [vp, setVp] = useState({ w: 1280, h: 800 });
  const [pos, setPos] = useState<{ x: number; b: number }>({ x: -1, b: 16 }); // x < 0 — әдепкі: оң жақ төменгі бұрыш
  useEffect(() => {
    const upd = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    upd();
    try { const s = JSON.parse(localStorage.getItem('ucall.pos3') || 'null'); if (s && typeof s.x === 'number' && typeof s.b === 'number') setPos(s); } catch { /* */ }
    window.addEventListener('resize', upd);
    return () => window.removeEventListener('resize', upd);
  }, []);
  const clampPos = useCallback((p: { x: number; b: number }) => ({
    x: p.x < 0 ? Math.max(8, vp.w - W - 24) : Math.min(Math.max(8, p.x), Math.max(8, vp.w - W - 8)),
    b: Math.min(Math.max(8, p.b), Math.max(8, vp.h - 56)),
  }), [vp]);
  const bp = clampPos(pos);
  const drag = useRef<{ sx: number; sy: number; ox: number; ob: number; moved: boolean } | null>(null);
  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button,input')) return;
    drag.current = { sx: e.clientX, sy: e.clientY, ox: bp.x, ob: bp.b, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    setPos(clampPos({ x: d.ox + dx, b: d.ob - dy }));
  };
  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) setPos((p) => { try { localStorage.setItem('ucall.pos3', JSON.stringify(p)); } catch { /* */ } return p; });
  };
  const resetPos = () => { setPos({ x: -1, b: 16 }); try { localStorage.removeItem('ucall.pos3'); } catch { /* */ } };
  // Идл кезінде пернетақта көрінеді ме (менеджер таңдауы сақталады)
  /* ── Микрофон рұқсаты: жоқ болса uCall-да ескерту + «Разрешить» ── */
  const [mic, setMic] = useState<'ok' | 'prompt' | 'denied' | 'none'>('ok');
  const checkMic = useCallback(async () => {
    try {
      const devs = await navigator.mediaDevices?.enumerateDevices?.();
      if (devs && !devs.some((d) => d.kind === 'audioinput')) { setMic('none'); return; }
      const st = await (navigator.permissions as any)?.query?.({ name: 'microphone' });
      if (st) {
        setMic(st.state === 'granted' ? 'ok' : st.state === 'denied' ? 'denied' : 'prompt');
        st.onchange = () => setMic(st.state === 'granted' ? 'ok' : st.state === 'denied' ? 'denied' : 'prompt');
      }
    } catch { /* Safari/ескі браузер — қоңырау кезінде сұралады */ }
  }, []);
  useEffect(() => {
    checkMic();
    navigator.mediaDevices?.addEventListener?.('devicechange', checkMic);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', checkMic);
  }, [checkMic]);
  const askMic = async () => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.getTracks().forEach((t) => t.stop());
      setMic('ok');
    } catch (e: any) {
      setMic(e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError' ? 'none' : 'denied');
    }
  };
  const [kp, setKpRaw] = useState(true);
  useEffect(() => { try { if (localStorage.getItem('ucall.kp') === '0') setKpRaw(false); } catch { /* */ } }, []);
  const setKp = (v: boolean) => { setKpRaw(v); try { localStorage.setItem('ucall.kp', v ? '1' : '0'); } catch { /* */ } };
  const [wrapText, setWrapText] = useState('');
  // Компания баптауы: сәтті қоңыраудан кейін қорытынды міндетті
  const [wrapRequired, setWrapRequired] = useState(false);
  useEffect(() => { sb().rpc('pbx_call_prefs').then(({ data }: { data: any }) => setWrapRequired(!!(data as any)?.wrap_required)); }, []);
  useEffect(() => { wrapBlock.current = !!(wrapRequired && wrap && (wrap.leadId || wrap.contactId)); }, [wrapRequired, wrap]);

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

  // Сөйлесу кезінде бет толық қайта жүктелсе (F5, жаңа нұсқа шыққаннан кейінгі өту) — uCall үзіледі.
  // Сондықтан ескертеміз, ал бет бәрібір жабылса — операторға BYE жібереміз (клиент «ілулі» қалмасын).
  const inCall = !!call && call.state !== 'ended';
  useEffect(() => {
    if (!inCall) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const bye = () => { try { sess.current?.terminate(); } catch { /* */ } };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', bye);
    return () => { window.removeEventListener('beforeunload', warn); window.removeEventListener('pagehide', bye); };
  }, [inCall]);

  // Сөйлесу аяқталса — қорытынды жазу ұсынылады
  const lastTalk = useRef<Call | null>(null);
  useEffect(() => {
    if (call?.state === 'talk' && !call.spy) lastTalk.current = call; // тыңдаудан кейін «итог звонка» сұралмайды
    if (call?.state === 'ended' && lastTalk.current?.startedAt) {
      const c = lastTalk.current;
      lastTalk.current = null;
      setOpen(true);
      setWrap({ phone: c.phone, leadId: call.who?.leadId ?? c.who?.leadId, contactId: call.who?.contactId ?? c.who?.contactId, name: call.who?.contactName ?? c.who?.contactName, dur: Math.floor((Date.now() - c.startedAt!) / 1000), dir: c.dir });
      setWrapText('');
    }
  }, [call, setOpen]);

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

  const PH = 'M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z';
  const Phone = ({ down, cls = 'h-4 w-4' }: { down?: boolean; cls?: string }) => <svg viewBox="0 0 24 24" className={clsx(cls, down && 'rotate-[135deg]')} fill="currentColor"><path d={PH} /></svg>;
  const Ico = ({ on, title: t, onClick, children, tone }: { on?: boolean; title: string; onClick: () => void; children: React.ReactNode; tone?: 'red' | 'green' }) => (
    <button onClick={onClick} title={t} className={clsx('flex h-9 w-9 items-center justify-center rounded-full transition',
      tone === 'red' ? 'bg-red-500 text-white hover:bg-red-600' : tone === 'green' ? 'bg-emerald-500 text-white hover:bg-emerald-600' : on ? 'bg-amo-blue text-white' : 'bg-white/10 text-white/85 hover:bg-white/20')}>
      {children}
    </button>
  );
  const active = !!call && call.state !== 'ended';
  const statusLine = !call ? '' : ringing ? 'Входящий' : call.state === 'calling' ? 'Вызов…' : call.state === 'talk' ? (call.held ? 'Удержание' : dur) : call.reason ? `⚠ ${call.reason}` : 'Завершён';

  return (
    <>
      <audio ref={audio} autoPlay hidden />
      <div
        style={{ left: bp.x, bottom: bp.b, width: W, maxHeight: vp.h - bp.b - 8 }}
        onKeyDown={(e) => { if (e.key === 'Escape' && !active) setOpen(false); }}
        className={clsx('ucall-glass fixed z-[70] flex flex-col overflow-hidden rounded-2xl text-[13px] text-white shadow-[0_24px_48px_-12px_rgba(15,23,42,0.45),0_2px_6px_rgba(15,23,42,0.2)] ring-1', ringing ? 'ring-[#16A34A] ring-2' : 'ring-transparent')}
      >
        {/* Шапка: сүйреп жылжыту · екі рет басу — орнына қайту */}
        <div
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button')) resetPos(); }}
          style={{ touchAction: 'none' }}
          title="Перетащите, чтобы переместить · двойной клик — на место"
          className="flex h-10 shrink-0 cursor-grab select-none items-center gap-2 border-b border-white/10 px-3 active:cursor-grabbing"
        >
          <button onClick={toggleDnd} disabled={reg !== 'ok'} title={`${regText} — нажмите, чтобы переключить`} className="flex items-center gap-1.5 rounded-full py-0.5 pr-1 disabled:opacity-70">
            <span className={clsx('h-2.5 w-2.5 rounded-full', dot, ringing && 'animate-ping')} />
          </button>
          {active || (call && !open) ? (
            <span className="min-w-0 flex-1 truncate font-medium">{title}<span className={clsx('ml-2 text-xs tabular-nums', call?.state === 'talk' ? 'text-emerald-400' : call?.reason ? 'text-red-300' : 'text-white/60')}>{statusLine}</span></span>
          ) : (
            <span className="min-w-0 flex-1 truncate"><b className="tracking-tight">uCall</b><span className="ml-1.5 text-xs text-white/55">вн. {ext} · {regText}</span></span>
          )}
          {!open && ringing && <button onClick={answer} title="Принять" className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 hover:bg-emerald-600"><Phone cls="h-3.5 w-3.5" /></button>}
          {!open && active && <button onClick={hangup} title="Завершить" className="flex h-7 w-7 items-center justify-center rounded-full bg-red-500 hover:bg-red-600"><Phone down cls="h-3.5 w-3.5" /></button>}
          <button onClick={() => setOpen((o) => !o)} title={open ? 'Свернуть (Esc)' : 'Развернуть'} className="flex h-6 w-6 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white">
            <svg viewBox="0 0 24 24" className={clsx('h-4 w-4 transition', !open && 'rotate-180')} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
          </button>
        </div>

        {open && mic !== 'ok' && (
          <div className="border-b border-white/10 bg-amber-500/15 px-3 py-2 text-xs text-amber-100">
            <div className="font-semibold">🎤 {mic === 'none' ? 'Микрофон не найден' : mic === 'denied' ? 'Доступ к микрофону запрещён' : 'Нужен доступ к микрофону'}</div>
            <div className="mt-0.5 text-amber-100/80">
              {mic === 'none'
                ? 'Подключите гарнитуру или микрофон — без него собеседник вас не услышит.'
                : mic === 'denied'
                  ? <>Нажмите на значок 🔒 слева от адреса сайта → «Микрофон» → «Разрешить», затем обновите страницу.</>
                  : 'Без разрешения звонить и принимать звонки нельзя.'}
            </div>
            {mic !== 'none' && (
              <button onClick={mic === 'denied' ? () => window.location.reload() : askMic} className="mt-1.5 rounded-md bg-amber-400 px-2.5 py-1 font-semibold text-slate-900 hover:bg-amber-300">
                {mic === 'denied' ? 'Я разрешил — обновить' : 'Разрешить микрофон'}
              </button>
            )}
          </div>
        )}
        {open && (call ? (
          /* ── Қоңырау ── */
          <div className="p-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-amo-blue text-sm font-bold">{initialsOf(title)}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{title}</div>
                <div className="truncate text-xs text-white/60">{call.spy ? (call.spy === 'listen' ? '🎧 Прослушивание — вас никто не слышит' : '💬 Подсказка — слышит только менеджер') : <>{who?.contactName ? `${phoneFmt(normalizePhone(call.phone)) || call.phone} · ` : ''}{call.dir === 'in' ? 'Входящий' : 'Исходящий'}</>}</div>
              </div>
              <span className={clsx('shrink-0 text-xs tabular-nums', call.state === 'talk' ? 'font-semibold text-emerald-400' : 'text-white/60')}>{call.state === 'talk' ? (call.held ? 'Удержание' : dur) : call.state === 'calling' ? 'Вызов…' : ringing ? 'Звонит' : ''}</span>
            </div>
            {call.reason && <div className="mt-2 rounded-lg bg-red-500/90 px-2.5 py-1.5 text-xs font-medium">{call.reason}</div>}
            {(who?.leadId || who?.contactId || (who && !who.contactId)) && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {who?.leadId && <Link href={`/leads/${who.leadId}`} className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs hover:bg-white/20">💼 {who.leadName || `Сделка #${who.leadId}`}</Link>}
                {who?.contactId && <Link href={`/contacts/${who.contactId}`} className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs hover:bg-white/20">👤 Контакт</Link>}
                {who && !who.contactId && active && <Link href={`/leads/add?phone=${encodeURIComponent(normalizePhone(call.phone) || call.phone)}`} className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs text-emerald-200 hover:bg-emerald-500/30">+ Сделка</Link>}
              </div>
            )}
            {ringing ? (
              <div className="mt-3 flex justify-center gap-8">
                <Ico title="Отклонить" tone="red" onClick={hangup}><Phone down /></Ico>
                <Ico title="Принять" tone="green" onClick={answer}><Phone /></Ico>
              </div>
            ) : active ? (
              <>
                <div className="mt-3 flex items-center justify-between">
                  <Ico title={call.muted ? 'Включить микрофон' : 'Выключить микрофон'} on={call.muted} onClick={mute}>
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />{call.muted && <path d="M4 4l16 16" />}</svg>
                  </Ico>
                  <Ico title={call.held ? 'Снять с удержания' : 'Удержание'} on={call.held} onClick={hold}>
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
                  </Ico>
                  <Ico title="Клавиши (DTMF)" on={pad} onClick={() => setPad((p) => !p)}>
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">{[5, 12, 19].flatMap((y) => [5, 12, 19].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.8" />))}</svg>
                  </Ico>
                  <Ico title="Перевести звонок" on={!!xfer} onClick={() => setXfer((v) => (v ? '' : ' '))}>
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h13l-3-3M20 17H7l3 3" /></svg>
                  </Ico>
                  <Ico title="Завершить" tone="red" onClick={hangup}><Phone down /></Ico>
                </div>
                {pad && call.state === 'talk' && (
                  <div className="mt-2 grid grid-cols-6 gap-1">
                    {keys.map(([k]) => <button key={k} onClick={() => dtmf(k)} className="rounded-md bg-white/10 py-1.5 text-sm hover:bg-white/20">{k}</button>)}
                  </div>
                )}
                {xfer && call.state === 'talk' && (
                  <div className="mt-2 flex gap-1.5">
                    <input autoFocus value={xfer.trim()} onChange={(e) => setXfer(e.target.value || ' ')} onKeyDown={(e) => e.key === 'Enter' && transfer()} placeholder="Вн. номер коллеги" className="min-w-0 flex-1 rounded-md bg-white/10 px-2.5 py-1.5 text-sm outline-none placeholder:text-white/40 focus:bg-white/15" />
                    <button onClick={transfer} disabled={!xfer.trim()} className="rounded-md bg-amo-blue px-2.5 text-xs font-semibold disabled:opacity-40">Перевести</button>
                  </div>
                )}
              </>
            ) : null}
          </div>
        ) : wrap ? (
          /* ── Қорытынды ── */
          <div className="space-y-2 p-3">
            <div className="text-xs text-white/60">Итог звонка · {wrap.name || phoneFmt(normalizePhone(wrap.phone)) || wrap.phone} · {fmtDur(wrap.dur)}</div>
            <textarea autoFocus rows={2} value={wrapText} onChange={(e) => setWrapText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveWrap(); }} placeholder={wrap.leadId || wrap.contactId ? (wrapRequired ? 'Обязательно: коротко о чём договорились (⌘+Enter)' : 'Коротко: о чём договорились (⌘+Enter)') : 'Номер не найден в CRM'} className="w-full resize-none rounded-md bg-white/10 px-2.5 py-1.5 text-sm outline-none placeholder:text-white/40 focus:bg-white/15" />
            <div className="flex items-center gap-2">
              <button onClick={saveWrap} disabled={!wrapText.trim() || !(wrap.leadId || wrap.contactId)} className="rounded-md bg-amo-blue px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Сохранить</button>
              {!(wrapRequired && (wrap.leadId || wrap.contactId)) && <button onClick={() => setWrap(null)} className="rounded-md px-2 py-1.5 text-xs text-white/60 hover:bg-white/10">Пропустить</button>}
              {!wrap.contactId && <Link href={`/leads/add?phone=${encodeURIComponent(normalizePhone(wrap.phone) || wrap.phone)}`} onClick={() => setWrap(null)} className="ml-auto text-xs text-sky-300 hover:underline">+ Сделка</Link>}
            </div>
          </div>
        ) : (
          /* ── Набор ── */
          <div className="flex min-h-0 flex-col">
            <div className="flex items-center gap-1.5 p-2.5">
              <input
                value={num}
                onChange={(e) => setNum(e.target.value.replace(/[^\d+*#]/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter' && num && online) dial({ phone: num }); if (e.key === 'Escape') setNum(''); }}
                onFocus={() => setTab('pad')}
                placeholder="Номер телефона"
                className="h-9 min-w-0 flex-1 rounded-lg bg-white/10 px-3 text-[15px] tabular-nums tracking-wide outline-none placeholder:text-[13px] placeholder:text-white/40 focus:bg-white/15"
                autoFocus
              />
              {num && <button onClick={() => setNum((n) => n.slice(0, -1))} title="Стереть" className="h-9 rounded-lg px-1.5 text-white/60 hover:bg-white/10">⌫</button>}
              <button onClick={() => num && dial({ phone: num })} disabled={!num || !online} title={dnd ? 'Включён «Не беспокоить»' : reg !== 'ok' ? 'Телефон не подключён' : 'Позвонить (Enter)'} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500 transition hover:bg-emerald-600 disabled:opacity-35"><Phone /></button>
            </div>
            <div className="-mt-1 flex h-5 items-center px-3 text-xs">
              {match?.contactName ? <span className="truncate text-sky-300">👤 {match.contactName}{match.leadName ? ` · ${match.leadName}` : ''}</span>
                : num.replace(/\D/g, '').length >= 10 ? <span className="truncate tabular-nums text-emerald-300">→ +{phoneFmt(normalizePhone(num)).replace(/^\+/, '')}</span>
                : !num && history?.[0]?.phone ? <button onClick={() => setNum(history[0].phone)} className="truncate text-white/50 hover:text-sky-300">↻ {history[0].contacts?.name || phoneFmt(history[0].phone) || history[0].phone}</button>
                : reg === 'fail' ? <span className="text-red-300">Телефон не подключён — проверьте настройки</span>
                : dnd ? <span className="text-white/50">«Не беспокоить»: входящие отклоняются</span> : null}
            </div>
            {/* Режимдер */}
            <div className="mt-1 flex border-t border-white/10 text-xs">
              {([['pad', 'Клавиши'], ['history', 'История'], ['contacts', 'Контакты'], ...(boss ? [['live', liveCalls.length ? `Эфир ${liveCalls.length}` : 'Эфир']] : [])] as [typeof tab, string][]).map(([k, l]) => {
                const on = k === 'pad' ? tab === 'pad' && kp : tab === k;
                return (
                  <button key={k} onClick={() => { if (k === 'pad') { setTab('pad'); setKp(!(tab === 'pad' && kp)); } else setTab(tab === k ? 'pad' : k); }} className={clsx('flex-1 py-1.5 font-medium transition', on ? 'bg-white/10 text-white' : 'text-white/55 hover:bg-white/5 hover:text-white')}>{l}</button>
                );
              })}
            </div>
            {tab === 'pad' && kp && (
              <div className="grid grid-cols-3 gap-1 p-2.5 pt-2">
                {keys.map(([k, sub]) => (
                  <button key={k} onClick={() => setNum((n) => n + k)} className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-white/[0.07] transition hover:bg-white/15 active:scale-95">
                    <span className="text-base">{k}</span><span className="w-7 text-left text-[8.5px] tracking-wider text-white/40">{sub}</span>
                  </button>
                ))}
              </div>
            )}
            {tab === 'history' && (
              <div className="max-h-[260px] overflow-y-auto">
                {history === null ? <div className="p-4 text-center text-xs text-white/50">Загрузка…</div> : history.length === 0 ? <div className="p-4 text-center text-xs text-white/50">Звонков пока нет</div> : history.map((h) => {
                  const missed = h.status !== 'answered';
                  const name = h.contacts?.name;
                  return (
                    <div key={h.id} className="group flex items-center gap-2 border-t border-white/5 px-3 py-1.5 hover:bg-white/5">
                      <span className={clsx('w-4 text-center', missed ? 'text-red-400' : h.direction === 'in' ? 'text-emerald-400' : 'text-sky-300')}>{h.direction === 'in' ? '↙' : '↗'}</span>
                      <div className="min-w-0 flex-1">
                        <div className={clsx('truncate', missed && 'text-red-300')}>{name || phoneFmt(h.phone) || h.phone}</div>
                        <div className="truncate text-[11px] text-white/45">{new Date(h.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}{h.duration_sec ? ` · ${fmtDur(h.duration_sec)}` : missed ? ' · не отвечен' : ''}</div>
                      </div>
                      {h.lead_id && <Link href={`/leads/${h.lead_id}`} title="Сделка" className="px-1 text-xs opacity-0 group-hover:opacity-100">💼</Link>}
                      <button onClick={() => dial({ phone: h.phone, contactId: h.contact_id, leadId: h.lead_id, name })} disabled={!online} title="Перезвонить" className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500 hover:text-white disabled:opacity-35"><Phone cls="h-3.5 w-3.5" /></button>
                    </div>
                  );
                })}
              </div>
            )}
            {tab === 'live' && (
              <div className="max-h-[300px] overflow-y-auto">
                {liveCalls.length === 0 ? (
                  <div className="p-4 text-center text-xs leading-relaxed text-white/50">Сейчас никто не разговаривает.<br />Здесь появятся звонки менеджеров — их можно слушать вживую.</div>
                ) : liveCalls.map((c) => {
                  const sec = Math.max(0, Math.floor((Date.now() - new Date(c.started_at).getTime()) / 1000));
                  return (
                    <div key={c.ext} className="border-t border-white/5 px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className={clsx('h-2 w-2 shrink-0 rounded-full', c.state === 'talk' ? 'animate-pulse bg-emerald-400' : 'bg-amber-300')} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{c.user_name || `вн. ${c.ext}`}</div>
                          <div className="truncate text-[11px] text-white/50">
                            {c.direction === 'in' ? '↙' : '↗'} {c.contact || phoneFmt(normalizePhone(c.peer ?? '')) || c.peer || '—'} · {c.state === 'talk' ? fmtDur(sec) : 'вызов…'}
                          </div>
                        </div>
                        {c.lead_id && <Link href={`/leads/${c.lead_id}`} title="Сделка" className="px-1 text-xs">💼</Link>}
                      </div>
                      <div className="mt-1.5 flex gap-1.5 pl-4">
                        <button onClick={() => spyCall(c, 'listen')} disabled={!online || !!call || c.state !== 'talk'} title="Слушать: никто вас не слышит" className="flex-1 rounded-md bg-white/10 py-1 text-[12px] font-semibold hover:bg-white/20 disabled:opacity-35">🎧 Слушать</button>
                        <button onClick={() => spyCall(c, 'whisper')} disabled={!online || !!call || c.state !== 'talk'} title="Подсказать: слышит только менеджер" className="flex-1 rounded-md bg-white/10 py-1 text-[12px] font-semibold hover:bg-white/20 disabled:opacity-35">💬 Подсказать</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {tab === 'contacts' && (
              <div>
                <div className="p-2"><input autoFocus value={cq} onChange={(e) => setCq(e.target.value)} placeholder="Имя или номер" className="h-8 w-full rounded-md bg-white/10 px-2.5 text-sm outline-none placeholder:text-white/40 focus:bg-white/15" /></div>
                <div className="max-h-[230px] overflow-y-auto">
                  {cq.trim().length >= 2 && cres.length === 0 && <div className="p-3 text-center text-xs text-white/50">Ничего не найдено</div>}
                  {cres.map((c) => (
                    <div key={c.id} className="flex items-center gap-2 border-t border-white/5 px-3 py-1.5 hover:bg-white/5">
                      <div className="min-w-0 flex-1">
                        <Link href={`/contacts/${c.id}`} className="block truncate hover:text-sky-300">{c.name}</Link>
                        <div className="truncate text-[11px] text-white/45">{(c.phones ?? []).map((p: string) => phoneFmt(p) || p).join(', ')}</div>
                      </div>
                      <button onClick={() => dial({ phone: c.phones[0], contactId: c.id, name: c.name })} disabled={!online} title="Позвонить" className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500 hover:text-white disabled:opacity-35"><Phone cls="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
