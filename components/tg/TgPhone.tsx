'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizePhone } from '@/lib/format';

/**
 * Mini App ішіндегі uCall: сайттағыдай WebRTC (JsSIP) → Asterisk → Altel.
 * Қоңырау компанияның нөмірінен шығады, жазылады және сделканың событияларына түседі (X-CRM-Lead).
 */
export type TgCall = { phone: string; name?: string | null; leadId?: number | null; dir: 'in' | 'out'; state: 'calling' | 'ringing' | 'talk' | 'ended'; startedAt?: number; muted?: boolean; reason?: string };
type Reg = 'off' | 'connecting' | 'ok' | 'fail';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
const CODE: Record<number, string> = {
  403: 'Оператор отклонил вызов', 404: 'Номер не существует', 410: 'Номер не обслуживается', 484: 'Неверный номер',
  480: 'Абонент недоступен — выключен или вне сети', 486: 'Абонент занят', 600: 'Абонент занят', 603: 'Абонент отклонил вызов',
  408: 'Абонент не отвечает', 488: 'Ошибка звука', 500: 'Ошибка оператора', 502: 'Сеть оператора недоступна', 503: 'Оператор недоступен', 504: 'Оператор не ответил',
};
const CAUSE: Record<string, string> = {
  Busy: 'Абонент занят', Rejected: 'Абонент отклонил вызов', Unavailable: 'Абонент недоступен', 'Not Found': 'Номер не существует',
  'No Answer': 'Нет ответа', 'Request Timeout': 'Нет ответа', 'Connection Error': 'Нет связи с телефонией',
  'User Denied Media Access': 'Нет доступа к микрофону', 'RTP Timeout': 'Пропал звук (сеть)', 'WebRTC Error': 'Ошибка WebRTC',
};
/**
 * Дыбыс шығатын жер: құлақ (earpiece) немесе динамик.
 * iOS: audioSession «play-and-record» — сөйлесу режимі (құлақ). Android: setSinkId арқылы құрылғы таңдаймыз.
 * Құрылғы рұқсат бермесе — false (телефон өзі шешеді).
 */
async function routeAudio(el: HTMLAudioElement | null, speaker: boolean): Promise<boolean> {
  try { const as = (navigator as any).audioSession; if (as) as.type = speaker ? 'auto' : 'play-and-record'; } catch { /* */ }
  const a = el as any;
  if (!a?.setSinkId) return !!(navigator as any).audioSession;
  try {
    const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
    const re = speaker ? /speaker|динамик|громк/i : /earpiece|receiver|handset|phone|ухо|трубк|телефон/i;
    const pick = outs.find((d) => re.test(d.label)) ?? (speaker ? null : outs.find((d) => d.deviceId === 'communications'));
    if (!pick) return false;
    await a.setSinkId(pick.deviceId);
    return true;
  } catch { return false; }
}

function cleanSdp(sdp: string) {
  const lines = sdp.split('\r\n');
  const bad = (l: string) => l.startsWith('a=candidate') && (((l.split(' ')[4] ?? '').includes(':')) || (l.split(' ')[4] ?? '').endsWith('.local'));
  const kept = lines.filter((l) => !bad(l));
  return kept.some((l) => l.startsWith('a=candidate')) ? kept.join('\r\n') : sdp;
}

export function useTgPhone(api: (a: string, b?: Record<string, unknown>) => Promise<any>) {
  const [reg, setReg] = useState<Reg>('off');
  const [err, setErr] = useState('');
  const [call, setCall] = useState<TgCall | null>(null);
  // Әдепкі — телефон құлағы; баптау uCall-да сақталады
  const [speaker, setSpeakerRaw] = useState<boolean>(() => { try { return localStorage.getItem('tg.speaker') === '1'; } catch { return false; } });
  const spkRef = useRef(speaker);
  const [routeOk, setRouteOk] = useState<boolean | null>(null);
  const ua = useRef<any>(null);
  const sess = useRef<any>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const toneT = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTone = () => { if (toneT.current) clearInterval(toneT.current); toneT.current = null; };
  const beep = (f: number, ms: number) => {
    try {
      const c = ctx.current ?? (ctx.current = new AudioContext());
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = f; g.gain.value = 0.08; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + ms / 1000);
    } catch { /* */ }
  };
  const ringback = () => { stopTone(); beep(425, 1000); toneT.current = setInterval(() => beep(425, 1000), 4000); };

  useEffect(() => {
    const a = document.createElement('audio');
    a.autoplay = true; (a as any).playsInline = true;
    document.body.appendChild(a);
    audio.current = a;
    let stop = false;
    (async () => {
      const j = await api('sip');
      if (stop) return;
      if (!j?.ok) { setReg('fail'); setErr(j?.error || 'Телефония недоступна'); return; }
      const JsSIP = (await import('jssip')).default;
      if (stop) return;
      const host = location.hostname;
      const u = new JsSIP.UA({
        sockets: [new JsSIP.WebSocketInterface(`wss://${location.host}/ws`)],
        uri: `sip:w${j.ext}@${host}`, authorization_user: `w${j.ext}`, password: j.secret, display_name: j.ext,
        register: true, session_timers: false, connection_recovery_min_interval: 3, connection_recovery_max_interval: 30,
      } as any);
      ua.current = u;
      setReg('connecting');
      u.on('registered', () => { setReg('ok'); setErr(''); });
      u.on('registrationFailed', () => { setReg('fail'); setErr('Не удалось подключить линию'); });
      u.on('disconnected', () => setReg('connecting'));
      u.on('newRTCSession', (e: any) => {
        if (e.originator !== 'remote') return;
        const s = e.session;
        if (sess.current) { s.terminate({ status_code: 486 }); return; }
        const phone = s.remote_identity?.uri?.user ?? '';
        attach(s, { dir: 'in', phone, state: 'ringing' });
        try { (window as any).Telegram?.WebApp?.HapticFeedback?.notificationOccurred('warning'); } catch { /* */ }
      });
      u.start();
    })();
    return () => { stop = true; stopTone(); try { ua.current?.stop(); } catch { /* */ } ua.current = null; a.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const attach = useCallback((s: any, c: TgCall) => {
    sess.current = s;
    setCall(c);
    const onTrack = (ev: RTCTrackEvent) => { if (audio.current) { audio.current.srcObject = ev.streams[0]; routeAudio(audio.current, spkRef.current).then(setRouteOk); audio.current.play().catch(() => {}); } };
    if (s.connection) s.connection.addEventListener('track', onTrack);
    s.on('peerconnection', (e: any) => e.peerconnection.addEventListener('track', onTrack));
    s.on('sdp', (e: any) => { if (e.originator === 'local' && typeof e.sdp === 'string') e.sdp = cleanSdp(e.sdp); });
    let iceT: ReturnType<typeof setTimeout> | null = null;
    s.on('icecandidate', (e: any) => {
      if (e?.candidate?.type === 'srflx') { if (iceT) clearTimeout(iceT); e.ready(); return; }
      if (!iceT) iceT = setTimeout(() => { try { e.ready(); } catch { /* */ } }, 2000);
    });
    if (c.dir === 'out') ringback();
    s.on('progress', (e: any) => { if (c.dir === 'out' && e?.response?.body) stopTone(); });
    s.on('confirmed', () => {
      stopTone();
      const pc: RTCPeerConnection | undefined = s.connection;
      if (pc && audio.current && !audio.current.srcObject) {
        const tr = pc.getReceivers().map((r) => r.track).filter((t): t is MediaStreamTrack => !!t && t.kind === 'audio');
        if (tr.length) { audio.current.srcObject = new MediaStream(tr); audio.current.play().catch(() => {}); }
        routeAudio(audio.current, spkRef.current).then(setRouteOk);
      }
      setCall((x) => (x ? { ...x, state: 'talk', startedAt: Date.now() } : x));
    });
    const end = (e: any) => {
      stopTone();
      if (audio.current) audio.current.srcObject = null;
      sess.current = null;
      const cause = e?.cause && !['Terminated', 'Canceled', 'Bye'].includes(e.cause) ? String(e.cause) : '';
      const code = e?.message?.status_code;
      const txt = code && CODE[code] ? CODE[code] : cause ? CAUSE[cause] ?? cause : '';
      const reason = cause && txt ? `${txt}${code ? ` (${code})` : ''}` : undefined;
      if (reason && e?.originator !== 'local') { beep(425, 300); setTimeout(() => beep(425, 300), 600); }
      setCall((x) => (x ? { ...x, state: 'ended', reason } : x));
      setTimeout(() => setCall((x) => (x?.state === 'ended' ? null : x)), reason ? 5000 : 1800);
    };
    s.on('ended', end);
    s.on('failed', end);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dial = useCallback(async (phone: string, opt: { leadId?: number | null; name?: string | null } = {}) => {
    const d = String(phone).replace(/\D/g, '');
    const num = d.length >= 10 ? normalizePhone(d) : d;
    if (num.length < 5 || sess.current) return;
    if (!ua.current || reg !== 'ok') { setCall({ phone: num, dir: 'out', state: 'ended', reason: err || 'Линия ещё подключается — попробуйте через пару секунд' }); setTimeout(() => setCall((x) => (x?.state === 'ended' ? null : x)), 4000); return; }
    try { await ctx.current?.resume(); if (!ctx.current) ctx.current = new AudioContext(); } catch { /* */ }
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.getTracks().forEach((t) => t.stop());
    } catch {
      setCall({ phone: num, dir: 'out', state: 'ended', reason: 'Разрешите доступ к микрофону для Telegram в настройках телефона' });
      setTimeout(() => setCall((x) => (x?.state === 'ended' ? null : x)), 6000);
      return;
    }
    const s = ua.current.call(`sip:${num}@${location.hostname}`, {
      mediaConstraints: { audio: true, video: false },
      pcConfig: { iceServers: ICE },
      rtcOfferConstraints: { offerToReceiveAudio: true, offerToReceiveVideo: false },
      extraHeaders: opt.leadId ? [`X-CRM-Lead: ${opt.leadId}`] : [],
    });
    attach(s, { phone: num, dir: 'out', state: 'calling', leadId: opt.leadId ?? null, name: opt.name ?? null });
  }, [attach, reg, err]);

  const answer = () => sess.current?.answer({ mediaConstraints: { audio: true, video: false }, pcConfig: { iceServers: ICE } });
  const hangup = () => { try { sess.current?.terminate(); } catch { /* */ } };
  const mute = () => {
    const s = sess.current; if (!s) return;
    setCall((x) => { if (!x) return x; if (x.muted) s.unmute({ audio: true }); else s.mute({ audio: true }); return { ...x, muted: !x.muted }; });
  };
  const dtmf = (k: string) => { try { sess.current?.sendDTMF(k); } catch { /* */ } };
  const setWho = (name: string | null, leadId: number | null) => setCall((x) => (x ? { ...x, name: x.name ?? name, leadId: x.leadId ?? leadId } : x));
  /** Құлақ ⇄ динамик: қоңырау кезінде де, баптау ретінде де */
  const setSpeaker = useCallback((v: boolean) => {
    spkRef.current = v;
    setSpeakerRaw(v);
    try { localStorage.setItem('tg.speaker', v ? '1' : '0'); } catch { /* */ }
    if (sess.current && audio.current) routeAudio(audio.current, v).then(setRouteOk);
  }, []);
  return { reg, err, call, dial, answer, hangup, mute, dtmf, setWho, speaker, setSpeaker, routeOk };
}
