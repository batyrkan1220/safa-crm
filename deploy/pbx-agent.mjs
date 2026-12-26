#!/usr/bin/env node
/**
 * SAFA PBX агенті (серверде root ретінде, systemd: safa-pbx-agent).
 * Әр 15 секунд: CRM-нен (Supabase) телефония баптауын оқиды → Asterisk конфигтерін жазады → өзгерсе reload.
 * Күйді (оператор тіркелуі, онлайн ішкі нөмірлер) CRM-ге қайта жазады — «Настройки → Телефония» бетінде көрінеді.
 * Құпиялар файлда жоқ: /etc/safa-crm.env (SUPABASE URL + service key) оқылады.
 */
import { readFileSync, writeFileSync, existsSync, chmodSync, chownSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';

const ENV = Object.fromEntries(
  readFileSync('/etc/safa-crm.env', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const SB = ENV.NEXT_PUBLIC_SUPABASE_URL;
const KEY = ENV.SUPABASE_SERVICE_ROLE_KEY;
/** Сервердің көпшілік IP-і (WebRTC дыбысы осыған байланады) */
const PUB_IP = process.env.PBX_PUBLIC_IP || '77.110.80.11';
const ALTEL_IPS = '217.76.70.8,217.76.70.108,185.57.74.8,185.57.74.108,212.96.77.188,212.96.77.238,212.96.68.158,212.96.68.168';
const DIR = '/etc/asterisk';
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function rest(path, init = {}) {
  const r = await fetch(`${SB}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY, authorization: `Bearer ${KEY}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const txt = r.status === 204 ? '' : await r.text();
  return txt ? JSON.parse(txt) : null;
}
const ast = (cmd) => {
  try { return execFileSync('asterisk', ['-rx', cmd], { encoding: 'utf8', timeout: 10000 }); } catch { return ''; }
};
const clean = (v) => String(v ?? '').replace(/[^\w.@+\-:]/g, ''); // конфигке тек қауіпсіз таңбалар
/** 7000264290 → +77000264290 (Altel international11) */
const e164 = (n) => { const d = String(n).replace(/\D/g, ''); return d.length === 10 ? `+7${d}` : `+${d}`; };
const cleanPass = (v) => String(v ?? '').replace(/[\r\n;\[\]]/g, '');
let publicIp = '';

/**
 * Тірі қоңырауды тыңдау (тек әкімші / РОП, тек өз компаниясының ішкі нөмірлері):
 *   *55<ext> — тыңдау (менеджер де, клиент те естімейді)
 *   *56<ext> — суфлёр (тек менеджер естиді)
 */
function spy(t, mine, roles) {
  const bosses = mine.filter((e) => ['admin', 'rop'].includes(roles[e.user_id])).map((e) => clean(e.ext)).filter(Boolean);
  const all = mine.map((e) => clean(e.ext)).filter(Boolean);
  if (!bosses.length || !all.length) return '';
  const blk = (code, opts, label) => `exten => _${code}X.,1,NoOp(SPY ${label} \${EXTEN:3} by \${CALLERID(num)})
 same => n,GotoIf(\${REGEX("^(${bosses.join('|')})$" \${CALLERID(num)})}?who)
 same => n,Hangup(21)
 same => n(who),Set(T=\${EXTEN:3})
 same => n,GotoIf(\${REGEX("^(${all.join('|')})$" \${T})}?find)
 same => n,Hangup(1)
 same => n(find),Set(PFX=PJSIP/w\${T}-)
 same => n,GotoIf($["\${CHANNELS(^PJSIP/w\${T}-)}" != ""]?go)
 same => n,Set(PFX=PJSIP/\${T}-)
 same => n,GotoIf($["\${CHANNELS(^PJSIP/\${T}-)}" != ""]?go)
 same => n,Hangup(18)
 same => n(go),Answer()
 same => n,ChanSpy(\${PFX},${opts})
 same => n,Hangup()
`;
  return blk('*55', 'qES', 'listen') + blk('*56', 'qESw', 'whisper');
}

/** Altel транкінің тұрақты UDP порты (5100–5999) */
const trunkPort = (t) => 5100 + (Number(t) % 900);

function render(settings, exts, roles = {}) {
  const trunks = [];
  const ext = [];
  const dial = [];
  const map = [];
  const altelTenants = settings.filter((s) => /tele2\.kz$/.test(s.sip_server));
  for (const s of settings) {
    const t = s.tenant_id;
    const num = clean(s.sip_number);
    // Altel: тіркелу SIP логинімен, ал шығыс қоңыраудың From-ы — нөмір +77… (international11), әйтпесе 403 «Invalid User»
    const login = clean(s.sip_login) || num;
    const srv = clean(s.sip_server) || 'almpbx.tele2.kz';
    // Altel/Tele2: тіркелуді ~1–2 мин қана ұстайды → 60 с сайын жаңартамыз (әйтпесе INVITE «403 Invalid User»).
    // Altel/Tele2: пайдаланушы домені — pbx.tele2.kz (almpbx/astpbx тек прокси). Басқа доменмен тіркелсе — 200 OK, бірақ шығыс INVITE «403 Invalid User»
    const dom = /tele2\.kz$/.test(srv) ? 'pbx.tele2.kz' : srv;
    if (!login || !s.sip_password) continue;
    const tele2 = dom === 'pbx.tele2.kz';
    // Altel: әр компанияның транкі өз UDP портынан тіркеледі. Бір IP:5060-тан бірнеше аккаунт тіркелсе, Altel SBC
    // байланыстарды шатастырып, «ADMIN DEREGISTRATION» деп сөйлесіп жатқан қоңырауды үзеді.
    const tp = tele2 ? `transport-trunk-${t}` : 'transport-udp';
    if (tele2) trunks.push(`
[transport-trunk-${t}]
type=transport
protocol=udp
bind=0.0.0.0:${trunkPort(t)}
external_media_address=${PUB_IP}
external_signaling_address=${PUB_IP}
local_net=10.0.0.0/8
local_net=172.16.0.0/12
local_net=192.168.0.0/16
`);
    trunks.push(`
[trunk-${t}-reg]
type=registration
transport=${tp}
outbound_auth=trunk-${t}-auth
server_uri=sip:${dom}
outbound_proxy=sip:${srv}\\;lr
client_uri=sip:${login}@${dom}
contact_user=${login}
retry_interval=${tele2 ? 5 : 30}
max_retries=100000
auth_rejection_permanent=no
forbidden_retry_interval=${tele2 ? 10 : 120}
fatal_retry_interval=${tele2 ? 30 : 300}
expiration=${tele2 ? 60 : 300}
${dom === 'pbx.tele2.kz' ? '; Tele2: тіркелу Contact-ы INVITE Contact-ымен бірдей болуы керек (;line= жоқ), кіріс IP арқылы танылады' : 'line=yes\nendpoint=trunk-' + t}

[trunk-${t}-auth]
type=auth
auth_type=userpass
username=${login}
password=${cleanPass(s.sip_password)}

[trunk-${t}]
type=aor
contact=sip:${srv}
qualify_frequency=${dom === 'pbx.tele2.kz' ? 0 : 60}

[trunk-${t}]
type=endpoint
transport=${tp}
context=from-trunk-${t}
disallow=all
allow=alaw,ulaw
outbound_auth=trunk-${t}-auth
aors=trunk-${t}
from_user=${login}
from_domain=${dom}
outbound_proxy=sip:${srv}\\;lr
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
send_pai=${dom === 'pbx.tele2.kz' ? 'no' : 'yes'}
`);
    // Бір ғана Altel клиенті болса — IP бойынша да танимыз (line параметрі жоғалса да кіріс жетеді)
    if (altelTenants.length === 1 && altelTenants[0].tenant_id === t) trunks.push(`\n[trunk-${t}]\ntype=identify\nendpoint=trunk-${t}\nmatch=${ALTEL_IPS}\n`);
    // Бірнеше Altel клиенті: IP бірдей → кіріс INVITE-ті «To» тақырыбындағы нөмір/логин бойынша ажыратамыз
    // (әйтпесе «No matching endpoint» — клиенттің кері қоңырауы қабылданбайды)
    else if (tele2) {
      const ids = [...new Set([login, num, num.replace(/^\+/, ''), e164(num || login).replace(/^\+/, '')].map((v) => String(v).replace(/[^\w]/g, '')).filter((v) => v.length >= 5))];
      if (ids.length) trunks.push(`\n[trunk-${t}]\ntype=identify\nendpoint=trunk-${t}\nmatch=${ALTEL_IPS}\nmatch_header=To: /(${ids.join('|')})@/\n`);
    }

    const mine = exts.filter((e) => e.tenant_id === t);
    const targetsExt = s.inbound_mode === 'list' && s.inbound_users?.length ? mine.filter((e) => s.inbound_users.includes(e.user_id)) : mine;
    const targets = targetsExt.map((e) => `PJSIP/${e.ext}&PJSIP/w${e.ext}`).join('&');
    const rec = s.record_calls ? ' same => n,Gosub(sub-record,s,1)\n' : '';
    const timeout = Math.min(180, Math.max(10, Number(s.inbound_timeout) || 40));
    dial.push(`
[from-trunk-${t}]
exten => _[+0-9a-zA-Z].,1,NoOp(IN tenant ${t} from \${CALLERID(num)})
 same => n,Set(__TENANT=${t})
 same => n,Set(__CALL_DIR=in)
 same => n,Set(__CALL_PEER=\${CALLERID(num)})
 same => n,Set(CHANNEL(hangup_handler_push)=crm-hangup,s,1)
 ; Answer() жоқ: клиент оператордың гудогын естиді, менеджер көтергенде ғана сөйлесу (және тарификация) басталады
${rec} same => n,${targets ? `Dial(${targets},${timeout},tTr)` : 'NoOp(no extensions)'}
 same => n,GotoIf($["\${DIALSTATUS}"="ANSWER"]?done)
 ; Ешкім көтермеді / бәрі бос емес — клиентке «бос емес» сигналы (Altel өз хабарламасын ойнатады)
 same => n,Hangup(17)
 same => n(done),Hangup()
exten => s,1,Goto(from-trunk-${t},\${CALLERID(num)},1)

[from-internal-${t}]
exten => _[1-9]XX,1,Dial(PJSIP/\${EXTEN}&PJSIP/w\${EXTEN},30,tT)
 same => n,Hangup()
exten => _[1-9]XXX,1,Dial(PJSIP/\${EXTEN}&PJSIP/w\${EXTEN},30,tT)
 same => n,Hangup()
${spy(t, mine, roles)}
exten => _8XXXXXXXXXX,1,Goto(out-${t},+7\${EXTEN:1},1)
exten => _7XXXXXXXXXX,1,Goto(out-${t},+\${EXTEN},1)
exten => _+7XXXXXXXXXX,1,Goto(out-${t},\${EXTEN},1)
exten => _XXXXXXXXXX,1,Goto(out-${t},+7\${EXTEN},1)

[out-${t}]
exten => _+7XXXXXXXXXX,1,NoOp(OUT tenant ${t} \${EXTEN} by \${CALLERID(num)})
 same => n,Set(__TENANT=${t})
 same => n,Set(__CALL_DIR=out)
 same => n,Set(__CALL_PEER=\${EXTEN})
 same => n,Set(__CALL_EXT=\${CALLERID(num)})
 same => n,Set(__CALL_LEAD=\${PJSIP_HEADER(read,X-CRM-Lead)})
 same => n,Set(CHANNEL(hangup_handler_push)=crm-hangup,s,1)
${rec}${num ? ` same => n,Set(CALLERID(num)=${e164(num)})\n` : ''}
 same => n,Set(TRY=0)
 ; Altel (Tele2) әр қоңыраудан кейін тіркелуді түсіреді → «403 Invalid User».
 ; 403 болса — қайталаймыз. Тіркелуді жаңарту (unregister+register) басқа менеджерлердің сөйлесіп жатқан
 ; қоңырауларын үзеді, сондықтан оны тек транкте басқа қоңырау жоқ кезде ғана жасаймыз.
 same => n(dial),Set(TRY=$[\${TRY}+1])
 same => n,Dial(PJSIP/\${EXTEN}@trunk-${t},90,T)
 ; Оператордың нақты жауабы (мыс. «SIP 403 Forbidden», «SIP 480 Temporarily Unavailable»)
 same => n,Set(SIPCAUSE=\${HANGUPCAUSE(\${CUT(HANGUPCAUSE_KEYS(),\\,,1)},tech)})
 same => n,NoOp(DIAL \${DIALSTATUS} / \${HANGUPCAUSE} / \${SIPCAUSE})
 ; Тек 403 (тіркелу түсіп қалған) қайталанады; өшірулі / бос емес / жоқ нөмір — бірден браузерге нақты себеп
 same => n,GotoIf($["\${SIPCAUSE:0:7}"="SIP 403" & \${TRY} < 3]?retry)
${tele2 ? ` ; Altel сөйлесу кезінде «ADMIN DEREGISTRATION» (Q.850 31) деп үзсе — аккаунт тіркеуден шығарылған: бірден қайта тіркелеміз,
 ; әйтпесе келесі қоңыраулар 403 алады
 same => n,GotoIf($["\${DIALSTATUS}"="ANSWER" & "\${HANGUPCAUSE}"="31"]?rereg)
` : ''}
 same => n,GotoIf($["\${DIALSTATUS}"="BUSY"]?busy)
 same => n,GotoIf($["\${DIALSTATUS}"="NOANSWER"]?noans)
 same => n,Hangup(\${HANGUPCAUSE})
 same => n(busy),Hangup(17)
 same => n(noans),Hangup(18)
${tele2 ? ` same => n(rereg),System(asterisk -rx "pjsip send register trunk-${t}-reg")
 same => n,Hangup(31)
` : ''}
${tele2 ? ` same => n(retry),GotoIf($["\${CHANNELS(^PJSIP/trunk-${t}-)}" != ""]?rwait)
 same => n,System(asterisk -rx "pjsip send register trunk-${t}-reg")
 same => n(rwait),Wait(4)` : ' same => n(retry),Wait(1)'}
 same => n,Goto(dial)
`);
    for (const e of mine) {
      const x = clean(e.ext);
      const pass = clean(e.secret);
      map.push(`${x} ${t} ${e.user_id}`);
      // Софтфон (UDP) және браузер (WebRTC, w-префикс) — бір логин/пароль
      ext.push(`
[${x}]
type=endpoint
transport=transport-udp
context=from-internal-${t}
disallow=all
allow=alaw,ulaw
auth=${x}
aors=${x}
callerid="${x}" <${x}>
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
[${x}]
type=auth
auth_type=userpass
username=${x}
password=${pass}
[${x}]
type=aor
max_contacts=2
remove_existing=yes
qualify_frequency=60

[w${x}]
type=endpoint
transport=transport-ws
context=from-internal-${t}
disallow=all
allow=opus,alaw,ulaw
auth=w${x}
aors=w${x}
callerid="${x}" <${x}>
webrtc=yes
dtls_auto_generate_cert=yes
; WS транспорты 127.0.0.1-де (Caddy прокси) — дыбыс сокеті соған байланбасын, көпшілік IP-ге
media_address=${PUB_IP}
bind_rtp_to_media_address=yes
direct_media=no
; Браузер жабылса/қайта жүктелсе — клиенттің желісі «ілулі» қалмасын: 30 с дыбыс болмаса аяқтаймыз
rtp_timeout=30
[w${x}]
type=auth
auth_type=userpass
username=w${x}
password=${pass}
[w${x}]
type=aor
max_contacts=3
remove_existing=yes
`);
    }
  }
  return {
    'pjsip_trunks.conf': trunks.join(''),
    'pjsip_ext.conf': ext.join(''),
    'extensions_safa.conf': dial.join(''),
    'safa-ext-map': map.join('\n') + '\n',
  };
}

/** Сипуниге 8XXXXXXXXXX форматы */
const sipuniNum = (n) => { const d = String(n).replace(/\D/g, ''); return d.length === 10 ? `7${d}` : d.length === 11 && d.startsWith('8') ? `7${d.slice(1)}` : d; };

/**
 * Сипуни SIP: әр лицензиялы қызметкердің Сипуни-линиясын Asterisk тіркейді, CRM-дегі сол пайдаланушының
 * браузеріне (w<ext>) қосады. Бір линия = бір CRM пайдаланушы (Сипуни лицензиясы бойынша).
 * Журнал мен жазбаны Сипуни вебхугы жазады — мұнда CRM-хук жоқ (қайталанбасын).
 */
function renderSipuni(lines, exts) {
  const trunks = [], ext = [], dial = [], map = [];
  for (const l of lines) {
    const e = exts.find((x) => x.user_id === l.user_id && x.tenant_id === l.tenant_id);
    if (!e) continue; // пайдаланушы CRM-ді әлі ашпаған — ішкі нөмір жоқ
    const t = l.tenant_id, x = clean(e.ext), id = `sipuni-${t}-${clean(l.internal_number)}`;
    const srv = clean(l.sip_server) || 'ats01.kz.sipuni.com', login = clean(l.sip_login);
    if (!login || !l.sip_password) continue;
    map.push(`${x} ${t} ${e.user_id}`);
    trunks.push(`
[${id}-reg]
type=registration
transport=transport-udp
outbound_auth=${id}-auth
server_uri=sip:${srv}
client_uri=sip:${login}@${srv}
contact_user=${login}
retry_interval=30
max_retries=100000
auth_rejection_permanent=no
expiration=300
line=yes
endpoint=${id}

[${id}-auth]
type=auth
auth_type=userpass
username=${login}
password=${cleanPass(l.sip_password)}

[${id}]
type=aor
contact=sip:${srv}
qualify_frequency=60

[${id}]
type=endpoint
transport=transport-udp
context=from-${id}
disallow=all
allow=alaw,ulaw
outbound_auth=${id}-auth
aors=${id}
from_user=${login}
from_domain=${srv}
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
`);
    dial.push(`
[from-${id}]
exten => _[+0-9a-zA-Z*#].,1,NoOp(SIPUNI IN ${id} from \${CALLERID(num)})
 same => n,Dial(PJSIP/${x}&PJSIP/w${x},60,tT)
 same => n,Hangup()
exten => s,1,Dial(PJSIP/${x}&PJSIP/w${x},60,tT)
 same => n,Hangup()

[from-user-${x}]
exten => _[1-9]XX,1,Dial(PJSIP/\${EXTEN}&PJSIP/w\${EXTEN},30,tT)
 same => n,Hangup()
exten => _[1-9]XXX,1,Dial(PJSIP/\${EXTEN}&PJSIP/w\${EXTEN},30,tT)
 same => n,Hangup()
exten => _X.,1,Set(NUM=\${FILTER(0-9,\${EXTEN})})
 ; Сипуни тек 8XXXXXXXXXX форматын қабылдайды (7... — 603 Declined)
 same => n,ExecIf($[\${LEN(\${NUM})} = 10]?Set(NUM=8\${NUM}))
 same => n,ExecIf($[\${LEN(\${NUM})} = 11 & "\${NUM:0:1}" = "7"]?Set(NUM=8\${NUM:1}))
 same => n,Dial(PJSIP/\${NUM}@${id},90,T)
 same => n,Hangup()
exten => _+X.,1,Goto(from-user-${x},\${EXTEN:1},1)
`);
    const pass = clean(e.secret);
    ext.push(`
[${x}]
type=endpoint
transport=transport-udp
context=from-user-${x}
disallow=all
allow=alaw,ulaw
auth=${x}
aors=${x}
callerid="${x}" <${x}>
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
[${x}]
type=auth
auth_type=userpass
username=${x}
password=${pass}
[${x}]
type=aor
max_contacts=2
remove_existing=yes
qualify_frequency=60

[w${x}]
type=endpoint
transport=transport-ws
context=from-user-${x}
disallow=all
allow=opus,alaw,ulaw
auth=w${x}
aors=w${x}
callerid="${x}" <${x}>
webrtc=yes
dtls_auto_generate_cert=yes
; WS транспорты 127.0.0.1-де (Caddy прокси) — дыбыс сокеті соған байланбасын, көпшілік IP-ге
media_address=${PUB_IP}
bind_rtp_to_media_address=yes
direct_media=no
; Браузер жабылса/қайта жүктелсе — клиенттің желісі «ілулі» қалмасын: 30 с дыбыс болмаса аяқтаймыз
rtp_timeout=30
[w${x}]
type=auth
auth_type=userpass
username=w${x}
password=${pass}
[w${x}]
type=aor
max_contacts=3
remove_existing=yes
`);
  }
  return { trunks, ext, dial, map };
}

let lastHash = '';
let lastFiles = null;
let lastStatus = {};
async function tick() {
  // Тұрақты рет: әйтпесе конфиг әр тикте «өзгереді» → pjsip/тіркелу 30 с сайын қайта жүктеліп, Altel сөйлесіп жатқан қоңырауларды үзеді
  const settings = await rest('pbx_settings?enabled=eq.true&provider=eq.own&select=tenant_id,sip_server,sip_number,sip_login,sip_password,inbound_mode,inbound_users,inbound_timeout,record_calls&order=tenant_id');
  const tenants = settings.map((s) => s.tenant_id);
  const exts = tenants.length
    ? await rest(`pbx_extensions?enabled=eq.true&tenant_id=in.(${tenants.join(',')})&select=tenant_id,user_id,ext,secret&order=tenant_id,ext`)
    : [];
  const uids = [...new Set(exts.map((e) => e.user_id))];
  const roles = uids.length ? Object.fromEntries((await rest(`profiles?id=in.(${uids.join(',')})&select=id,role`)).map((p) => [p.id, p.role])) : {};
  extMap = new Map(exts.map((e) => [String(e.ext), e]));
  const files = render(settings, exts, roles);
  // Сипуни (SIP арқылы браузерге)
  const sipTenants = (await rest('pbx_settings?enabled=eq.true&provider=eq.sipuni&select=tenant_id')).map((x) => x.tenant_id);
  const lines = sipTenants.length
    ? await rest(`binotel_employees?provider=eq.sipuni&tenant_id=in.(${sipTenants.join(',')})&user_id=not.is.null&sip_password=not.is.null&select=tenant_id,user_id,internal_number,sip_server,sip_login,sip_password&order=tenant_id,user_id`)
    : [];
  const users = [...new Set(lines.map((l) => l.user_id))];
  const sipExts = users.length ? await rest(`pbx_extensions?enabled=eq.true&user_id=in.(${users.join(',')})&select=tenant_id,user_id,ext,secret&order=ext`) : [];
  const sp = renderSipuni(lines, sipExts);
  files['pjsip_trunks.conf'] += sp.trunks.join('');
  files['pjsip_ext.conf'] += sp.ext.join('');
  files['extensions_safa.conf'] += sp.dial.join('');
  files['safa-ext-map'] += sp.map.length ? sp.map.join('\n') + '\n' : '';
  await allowSipServers(lines.map((l) => clean(l.sip_server) || 'ats01.kz.sipuni.com'));
  const hash = createHash('sha256').update(JSON.stringify(files)).digest('hex');
  if (hash !== lastHash) {
    // Тек өзгерген бөлікті қайта жүктейміз: тіркелу модулін қайта жүктеу Altel-де қоңырауларды үзеді
    const fh = (n) => createHash('sha256').update(files[n] ?? '').digest('hex');
    // Агент қайта іске қосылғанда: дискідегі файлдармен салыстырамыз (бірдей болса — қайта жүктемейміз)
    const HDR = '; SAFA PBX agent — қолмен өзгертпеңіз\n';
    const prev = lastFiles ?? Object.fromEntries(Object.keys(files).map((n) => {
      try { return [n, createHash('sha256').update(readFileSync(`${DIR}/${n}`, 'utf8').replace(HDR, '')).digest('hex')]; } catch { return [n, '']; }
    }));
    const next = Object.fromEntries(Object.keys(files).map((n) => [n, fh(n)]));
    // Транк (тіркелу) өзгерісін сөйлесу кезінде қолданбаймыз — қоңыраулар үзіледі. Бос кезде (немесе 10 мин кейін) қолданамыз.
    if (prev['pjsip_trunks.conf'] !== next['pjsip_trunks.conf'] && /PJSIP\/trunk-/.test(ast('core show channels concise')) && Date.now() - (tick.waitSince ??= Date.now()) < 600000) {
      log('trunk config changed — waiting for active calls to finish');
      return;
    }
    tick.waitSince = undefined;
    lastFiles = next;
    const ch = (n) => prev[n] !== lastFiles[n];
    for (const [name, body] of Object.entries(files)) {
      const p = `${DIR}/${name}`;
      writeFileSync(p, `; SAFA PBX agent — қолмен өзгертпеңіз\n${body}`);
      chmodSync(p, 0o640);
      try { chownSync(p, 0, Number(execFileSync('id', ['-g', 'asterisk'], { encoding: 'utf8' }).trim())); } catch { /* */ }
    }
    if (ch('pjsip_trunks.conf') || ch('pjsip_ext.conf')) ast('module reload res_pjsip.so');
    // Тіркелу (server_uri/client_uri) өзгерсе ғана — res_pjsip reload оны қолданбайды
    if (ch('pjsip_trunks.conf')) ast('module reload res_pjsip_outbound_registration.so');
    if (ch('extensions_safa.conf') || ch('safa-ext-map')) ast('dialplan reload');
    lastHash = hash;
    log(`config applied: ${settings.length} trunk(s), ${exts.length} extension(s), sipuni lines: ${sp.trunks.length}`);
  }

  // Күй → CRM
  const regs = ast('pjsip show registrations');
  const contacts = ast('pjsip show contacts');
  await sipuniStatus(regs, contacts, sipTenants, lines, sipExts).catch((e) => log('sipuni status:', e.message));
  const onlineAll = new Set([...contacts.matchAll(/Contact:\s+w?(\d+)\/\S+\s+\S+\s+(Avail|NonQual|Unknown)/g)].map((m) => m[1]));
  for (const s of settings) {
    const t = s.tenant_id;
    const m = regs.match(new RegExp(`trunk-${t}-reg/\\S+\\s+\\S+\\s+(\\w[\\w ]*?)\\s{2,}`)) ?? regs.match(new RegExp(`trunk-${t}-reg/\\S+\\s+\\S+\\s+(\\S+)`));
    const registration = m ? m[1].trim() : 'Unknown';
    const online = exts.filter((e) => e.tenant_id === t && onlineAll.has(String(e.ext))).map((e) => String(e.ext));
    const key = JSON.stringify({ registration, online });
    const prev = lastStatus[t];
    if (!prev || prev.key !== key || Date.now() - prev.at > 60000) {
      await rest(`pbx_settings?tenant_id=eq.${t}`, {
        method: 'PATCH',
        headers: { prefer: 'return=minimal' },
        body: JSON.stringify({ status: { registration, online, at: new Date().toISOString(), ip: publicIp } }),
      });
      lastStatus[t] = { key, at: Date.now() };
    }
  }
}

/** Сипуни SIP серверлерінен 5060 портқа рұқсат (ufw), бір рет */
const allowed = new Set();
async function allowSipServers(hosts) {
  for (const h of new Set(hosts)) {
    let ips = [];
    try { ips = (await lookup(h, { all: true, family: 4 })).map((a) => a.address); } catch { continue; }
    for (const ip of ips) {
      if (allowed.has(ip)) continue;
      try {
        execFileSync('ufw', ['allow', 'from', ip, 'to', 'any', 'port', '5060', 'proto', 'udp'], { timeout: 10000 });
        execFileSync('ufw', ['allow', 'from', ip, 'to', 'any', 'port', '5100:5999', 'proto', 'udp'], { timeout: 10000 });
        allowed.add(ip);
        log(`ufw: allowed ${h} ${ip}`);
      } catch { /* */ }
    }
  }
}

/** Сипуни линияларының тіркелу күйі → CRM */
async function sipuniStatus(regs, contacts, sipTenants, lines, sipExts) {
  for (const t of sipTenants) {
    const mine = lines.filter((l) => l.tenant_id === t);
    const regsOk = mine.map((l) => new RegExp(`sipuni-${t}-${clean(l.internal_number)}-reg/\\S+\\s+\\S+\\s+Registered`).test(regs));
    const registration = !mine.length ? 'Unknown' : regsOk.every(Boolean) ? 'Registered' : regsOk.some(Boolean) ? 'Partial' : 'Rejected';
    const online = sipExts.filter((e) => e.tenant_id === t && new RegExp(`Contact:\\s+w?${e.ext}/`).test(contacts)).map((e) => String(e.ext));
    await rest(`pbx_settings?tenant_id=eq.${t}`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ status: { registration, online, lines: mine.length, at: new Date().toISOString(), ip: publicIp } }) });
  }
}

/* ── Тірі қоңыраулар → CRM (pbx_live), әр 3 с ── */
let extMap = new Map();
let liveLast = '';
async function live() {
  const out = ast('core show channels concise');
  const rows = out.split('\n').filter(Boolean).map((l) => {
    const f = l.split('!');
    return { ch: f[0], ctx: f[1], exten: f[2], state: f[4], app: f[5], cid: f[7], dur: Number(f[11]) || 0, bridge: f[12] };
  }).filter((r) => r.ch);
  const byBridge = new Map();
  for (const r of rows) if (r.bridge) { if (!byBridge.has(r.bridge)) byBridge.set(r.bridge, []); byBridge.get(r.bridge).push(r); }
  const now = Date.now();
  const res = new Map();
  for (const r of rows) {
    const m = r.ch.match(/^PJSIP\/w?(\d+)-/);
    if (!m || r.app === 'ChanSpy') continue;
    const e = extMap.get(m[1]);
    if (!e) continue;
    const other = r.bridge ? (byBridge.get(r.bridge) ?? []).find((x) => x.ch !== r.ch) : null;
    // AppDial — шақырылған (кіріс) аяқ; қалғаны — менеджердің өзі бастаған (шығыс) қоңырау
    const out = r.app !== 'AppDial';
    const peer = out ? (r.exten && r.exten !== 's' ? r.exten : other?.cid) : (other?.cid || r.cid);
    const st = r.bridge && other ? 'talk' : 'ringing';
    if (st === 'ringing' && !['Dial', 'AppDial'].includes(r.app)) continue;
    const prev = res.get(m[1]);
    if (prev && prev.state === 'talk') continue;
    res.set(m[1], { tenant_id: e.tenant_id, ext: m[1], user_id: e.user_id, peer: String(peer ?? '').replace(/[^\d+]/g, '').slice(0, 20) || null, direction: out ? 'out' : 'in', state: st, started_at: new Date(now - r.dur * 1000).toISOString() });
  }
  const list = [...res.values()];
  const key = JSON.stringify(list.map((x) => [x.ext, x.peer, x.state]));
  // Өзгермесе де 10 с сайын «тірі» белгісін жаңартамыз (CRM 20 с ескі жолдарды көрсетпейді)
  if (key === liveLast && now - (live.at ?? 0) < 10000) return;
  live.at = now;
  liveLast = key;
  await rest('pbx_live?ext=neq.__none__', { method: 'DELETE', headers: { prefer: 'return=minimal' } }).catch(() => {});
  if (list.length) {
    const stamp = new Date().toISOString();
    await rest('pbx_live', { method: 'POST', headers: { prefer: 'return=minimal,resolution=merge-duplicates' }, body: JSON.stringify(list.map((x) => ({ ...x, updated_at: stamp }))) });
  }
}

async function main() {
  if (!SB || !KEY) throw new Error('/etc/safa-crm.env: Supabase URL/key жоқ');
  try { publicIp = (await (await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(5000) })).text()).trim(); } catch { /* */ }
  if (!existsSync(`${DIR}/pjsip.conf`)) throw new Error('Asterisk орнатылмаған');
  log('agent started');
  (async () => { for (;;) { try { if (extMap.size) await live(); } catch (e) { log('live:', e.message); } await new Promise((r) => setTimeout(r, 3000)); } })();
  for (;;) {
    try { await tick(); } catch (e) { log('error:', e.message); }
    await new Promise((r) => setTimeout(r, 15000));
  }
}
main();
