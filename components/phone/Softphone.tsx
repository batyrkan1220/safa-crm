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
  const [open, setOpen] = useState(false);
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
          if (sess.current) { s.terminate({ status_code: 486 }); return; } // бос емес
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
    if (c.dir === 'out') tones.ringback();
    s.on('progress', (e: any) => {
      // 183 + SDP = оператор өз дыбысын береді (гудок/хабарлама) — біздің гудокты өшіреміз
      if (c.dir === 'out' && e?.response?.body) { early.current = true; tones.stop(); }
      setCall((x) => (x ? { ...x, state: x.dir === 'in' ? 'ringing' : 'calling' } : x));
    });
    s.on('confirmed', () => { ring.stop(); tones.stop(); setCall((x) => (x ? { ...x, state: 'talk', startedAt: Date.now() } : x)); });
    const end = (e: any) => {
      ring.stop();
      tones.stop();
      sess.current = null;
      const cause = e?.cause && e.cause !== 'Terminated' && e.cause !== 'Canceled' && e.cause !== 'Bye' ? String(e.cause) : undefined;
      const code = e?.message?.status_code;
      const reason = cause ? `${CAUSE[cause] ?? cause}${code ? ` (${code})` : ''}` : undefined;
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
    });
    attach(s, { dir: 'out', phone, state: 'calling', who: req.contactId || req.leadId ? { contactId: req.contactId, contactName: req.name, leadId: req.leadId } : undefined });
    if (!req.contactId && !req.leadId) lookup(phone).then((who) => setCall((c) => (c && c.phone === phone ? { ...c, who } : c)));
  }, [attach]);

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
  const transfer = () => { const t = xfer.replace(/\D/g, ''); if (s && t) { s.refer(`sip:${t}@${window.location.hostname}`); setXfer(''); } };

  const dot = reg === 'ok' ? 'bg-emerald-500' : reg === 'fail' ? 'bg-red-500' : 'bg-amber-400';
  const regText = reg === 'ok' ? `Телефон готов · вн. ${ext}` : reg === 'fail' ? 'Ошибка подключения телефона' : 'Подключение телефона…';
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
  const who = call?.who;
  const dur = call?.state === 'talk' && call.startedAt ? fmtDur(Math.floor((Date.now() - call.startedAt) / 1000)) : '';

  return (
    <>
      <audio ref={audio} autoPlay hidden />
      {/* Кнопка-телефон */}
      <button
        onClick={() => setOpen((o) => !o)}
        title={regText}
        className={clsx('fixed bottom-4 left-[78px] z-[70] flex h-11 w-11 items-center justify-center rounded-full text-white shadow-lg transition',
          call?.state === 'ringing' ? 'animate-bounce bg-emerald-500' : call ? 'bg-emerald-600' : 'bg-[var(--amo-accent,#1d6bf3)] hover:brightness-110')}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
        <span className={clsx('absolute right-0 top-0 h-3 w-3 rounded-full border-2 border-white', dot)} />
      </button>

      {open && (
        <div className="fixed bottom-[68px] left-[78px] z-[70] w-[290px] rounded-xl border border-[var(--amo-border,#e5e7eb)] bg-[var(--amo-card,#fff)] p-3 text-sm shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-xs text-amo-muted">
            <span className="flex items-center gap-1.5"><span className={clsx('h-2 w-2 rounded-full', dot)} />{regText}</span>
            <button onClick={() => setOpen(false)} className="px-1 text-base leading-none hover:text-amo-text">×</button>
          </div>

          {call ? (
            <div className="space-y-3">
              <div className="text-center">
                <div className="text-xs text-amo-muted">
                  {call.state === 'ringing' ? 'Входящий звонок' : call.state === 'calling' ? 'Вызов…' : call.state === 'talk' ? (call.held ? 'На удержании' : `Разговор ${dur}`) : call.reason ? `⚠ ${call.reason}` : 'Звонок завершён'}
                </div>
                <div className="mt-1 text-lg font-semibold">{phoneFmt(normalizePhone(call.phone)) || call.phone}</div>
                {who?.contactName && (
                  <Link href={`/contacts/${who.contactId}`} className="link block truncate">{who.contactName}</Link>
                )}
                {who?.leadId && (
                  <Link href={`/leads/${who.leadId}`} className="link block truncate text-xs">Сделка: {who.leadName || `#${who.leadId}`}</Link>
                )}
                {call.dir === 'in' && who && !who.contactId && call.state !== 'ended' && <div className="text-xs text-amo-muted">Новый номер — не найден в CRM</div>}
              </div>

              {call.state === 'ringing' && call.dir === 'in' && (
                <div className="flex justify-center gap-4">
                  <button onClick={answer} className="rounded-full bg-emerald-500 px-5 py-2 font-medium text-white hover:brightness-110">Ответить</button>
                  <button onClick={hangup} className="rounded-full bg-red-500 px-5 py-2 font-medium text-white hover:brightness-110">Отклонить</button>
                </div>
              )}

              {(call.state === 'talk' || call.state === 'calling' || (call.state === 'ringing' && call.dir === 'out')) && (
                <>
                  {call.state === 'talk' && (
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <button onClick={mute} className={clsx('rounded-lg border py-2', call.muted && 'bg-amber-500/20')}>{call.muted ? 'Вкл. микрофон' : 'Микрофон'}</button>
                      <button onClick={hold} className={clsx('rounded-lg border py-2', call.held && 'bg-amber-500/20')}>{call.held ? 'Снять' : 'Удержание'}</button>
                      <button onClick={() => setPad((p) => !p)} className={clsx('rounded-lg border py-2', pad && 'bg-black/5')}>Клавиши</button>
                    </div>
                  )}
                  {pad && call.state === 'talk' && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {keys.map((k) => <button key={k} onClick={() => dtmf(k)} className="rounded-lg border py-1.5 font-medium hover:bg-black/5">{k}</button>)}
                    </div>
                  )}
                  {call.state === 'talk' && (
                    <div className="flex gap-1.5">
                      <input value={xfer} onChange={(e) => setXfer(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && transfer()} placeholder="Перевести на вн. номер" className="min-w-0 flex-1 rounded-lg border bg-transparent px-2 py-1.5 text-xs" />
                      <button onClick={transfer} disabled={!xfer} className="rounded-lg border px-2 text-xs disabled:opacity-40">Перевести</button>
                    </div>
                  )}
                  <button onClick={hangup} className="w-full rounded-full bg-red-500 py-2 font-medium text-white hover:brightness-110">Завершить</button>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <input
                value={num}
                onChange={(e) => setNum(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && num) dial({ phone: num }); }}
                placeholder="Номер или вн. номер"
                className="w-full rounded-lg border bg-transparent px-3 py-2 text-base"
                autoFocus
              />
              <div className="grid grid-cols-3 gap-1.5">
                {keys.map((k) => <button key={k} onClick={() => setNum((n) => n + k)} className="rounded-lg border py-2 font-medium hover:bg-black/5">{k}</button>)}
              </div>
              <div className="flex gap-2">
                <button onClick={() => setNum((n) => n.slice(0, -1))} className="rounded-lg border px-3 text-xs">⌫</button>
                <button onClick={() => num && dial({ phone: num })} disabled={!num || reg !== 'ok'} className="flex-1 rounded-full bg-emerald-500 py-2 font-medium text-white disabled:opacity-40">Позвонить</button>
              </div>
              {reg === 'fail' && <p className="text-xs text-red-500">Телефон не подключился. Проверьте настройки телефонии у администратора.</p>}
            </div>
          )}
        </div>
      )}
    </>
  );
}
