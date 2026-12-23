#!/usr/bin/env bash
# SAFA CRM — телефония: Asterisk + Altel (Tele2) SIP транк + CRM-ге қоңырау журналы мен жазбалары.
# Құпиялар (Altel паролі, CRM API кілті) бұл файлда жоқ — оларды `safa-pbx-altel` және `safa-pbx-crmkey` сұрайды.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "root керек"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

PUBLIC_IP="$(curl -fsS4 --max-time 5 https://api.ipify.org || hostname -I | awk '{print $1}')"
ALTEL_IPS="217.76.70.8 217.76.70.108 185.57.74.8 185.57.74.108 212.96.77.188 212.96.77.238 212.96.68.158 212.96.68.168"
REC_DIR=/var/spool/asterisk/monitor
WEB_REC=/var/www/safa-rec

apt-get install -y -qq asterisk asterisk-core-sounds-ru-gsm sox lame jq >/dev/null

# ---------- Asterisk конфигурациясы ----------
install -d -o asterisk -g asterisk -m 750 /etc/asterisk "$REC_DIR"
install -d -o asterisk -g www-data -m 750 "$WEB_REC" 2>/dev/null || { mkdir -p "$WEB_REC"; chown asterisk:asterisk "$WEB_REC"; chmod 755 "$WEB_REC"; }

cat >/etc/asterisk/rtp.conf <<'EOF'
[general]
rtpstart=10002
rtpend=20000
icesupport=yes
stunaddr=stun.l.google.com:19302
EOF

cat >/etc/asterisk/pjsip.conf <<EOF
; SAFA CRM PBX — deploy/pbx-setup.sh жасаған. Altel кілттері: pjsip_altel.conf, ішкі нөмірлер: pjsip_ext.conf
[global]
type=global
user_agent=SAFA-PBX
endpoint_identifier_order=ip,username,anonymous
max_initial_qualify_time=0

[transport-udp]
type=transport
protocol=udp
bind=0.0.0.0:5060
external_media_address=$PUBLIC_IP
external_signaling_address=$PUBLIC_IP
local_net=10.0.0.0/8
local_net=172.16.0.0/12
local_net=192.168.0.0/16

#tryinclude pjsip_altel.conf
#tryinclude pjsip_ext.conf
EOF

cat >/etc/asterisk/extensions.conf <<'EOF'
; SAFA CRM диалплан
[general]
static=yes
writeprotect=yes

[globals]
; Кіріс қоңырау кімге түседі — safa-pbx-route өзгертеді (бос болса — барлық ішкі нөмірлер)
#tryinclude extensions_route.conf

[sub-record]
; Жазба: /var/spool/asterisk/monitor/<uuid>.wav
exten => s,1,Set(__REC_ID=${SHELL(cat /proc/sys/kernel/random/uuid | tr -d '\n')})
 same => n,Set(__REC_FILE=/var/spool/asterisk/monitor/${REC_ID}.wav)
 same => n,MixMonitor(${REC_FILE},b)
 same => n,Return()

[from-altel]
; Altel-ден кіріс қоңырау
exten => _[+0-9a-zA-Z].,1,NoOp(Incoming from ${CALLERID(num)} to ${EXTEN})
 same => n,Set(__CALL_DIR=in)
 same => n,Set(__CALL_PEER=${CALLERID(num)})
 same => n,Set(__CALL_START=${EPOCH})
 same => n,Set(CHANNEL(hangup_handler_push)=crm-hangup,s,1)
 same => n,Answer()
 same => n,Gosub(sub-record,s,1)
 same => n,Set(TARGETS=${IF($["${INBOUND_TARGETS}" != ""]?${INBOUND_TARGETS}:${SHELL(/usr/local/bin/safa-pbx-targets | tr -d '\n')})})
 same => n,GotoIf($["${TARGETS}" = ""]?nobody)
 same => n,Dial(${TARGETS},${IF($["${INBOUND_TIMEOUT}" != ""]?${INBOUND_TIMEOUT}:45)},tTr)
 same => n(nobody),Playback(vm-nobodyavail)
 same => n,Hangup()
exten => s,1,Goto(from-altel,${CALLERID(num)},1)

[from-internal]
; Менеджерден шығыс: 8XXXXXXXXXX / 7XXXXXXXXXX / +7XXXXXXXXXX → +7XXXXXXXXXX (Altel international11)
exten => _1XX,1,Dial(PJSIP/${EXTEN},30,tT)
 same => n,Hangup()
exten => _8XXXXXXXXXX,1,Goto(out,+7${EXTEN:1},1)
exten => _7XXXXXXXXXX,1,Goto(out,+${EXTEN},1)
exten => _+7XXXXXXXXXX,1,Goto(out,${EXTEN},1)
exten => _XXXXXXXXXX,1,Goto(out,+7${EXTEN},1)

[out]
exten => _+7XXXXXXXXXX,1,NoOp(Outgoing ${EXTEN} by ${CALLERID(num)})
 same => n,Set(__CALL_DIR=out)
 same => n,Set(__CALL_PEER=${EXTEN})
 same => n,Set(__CALL_EXT=${CALLERID(num)})
 same => n,Set(__CALL_START=${EPOCH})
 same => n,Set(CHANNEL(hangup_handler_push)=crm-hangup,s,1)
 same => n,Gosub(sub-record,s,1)
 same => n,Set(CALLERID(num)=${ALTEL_NUMBER})
 same => n,Dial(PJSIP/${EXTEN}@altel,90,T)
 same => n,Hangup()

[crm-hangup]
; Қоңырау біткенде — CRM-ге журнал + жазба
exten => s,1,Set(ANS=${IF($["${CALL_ANSWERED}" != ""]?${CALL_ANSWERED}:${CDR(billsec)})})
 same => n,System(/usr/local/bin/safa-call-hook "${CALL_DIR}" "${CALL_PEER}" "${CDR(billsec)}" "${DIALSTATUS}" "${REC_ID}" "${IF($["${CALL_EXT}" != ""]?${CALL_EXT}:${CUT(CUT(DIALEDPEERNAME,/,2),-,1)})}" "${UNIQUEID}" &)
 same => n,Return()
EOF

# Ішкі нөмірлер файлы (бос болса — құрамыз; пароль автоматты, тек root көреді)
if [ ! -f /etc/asterisk/pjsip_ext.conf ]; then
  : >/etc/asterisk/pjsip_ext.conf
fi

cat >/usr/local/bin/safa-pbx-addext <<'EOF'
#!/usr/bin/env bash
# Ішкі нөмір қосу: safa-pbx-addext 101 "manager@mail.kz"
set -euo pipefail
EXT="${1:?нөмір: 101}"; EMAIL="${2:-}"
F=/etc/asterisk/pjsip_ext.conf
grep -q "^\[$EXT\]" "$F" && { echo "$EXT бар"; exit 0; }
PASS="$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20)"
cat >>"$F" <<CONF

; email=$EMAIL
[$EXT]
type=endpoint
context=from-internal
disallow=all
allow=alaw,ulaw,opus
auth=$EXT
aors=$EXT
callerid="$EXT" <$EXT>
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
[$EXT]
type=auth
auth_type=userpass
username=$EXT
password=$PASS
[$EXT]
type=aor
max_contacts=3
remove_existing=yes
qualify_frequency=60
CONF
chown root:asterisk "$F"; chmod 640 "$F"
asterisk -rx 'pjsip reload' >/dev/null
echo "Ішкі нөмір $EXT қосылды. Логин: $EXT, пароль: $PASS, сервер: $(curl -fsS4 https://api.ipify.org):5060 (UDP)"
EOF

cat >/usr/local/bin/safa-pbx-targets <<'EOF'
#!/usr/bin/env bash
# Кіріс қоңырау: тіркелген (онлайн) барлық ішкі нөмірлер, PJSIP/101&PJSIP/102
asterisk -rx 'pjsip show contacts' 2>/dev/null | awk '/Contact:/ && $2 ~ /^1[0-9][0-9]\// {split($2,a,"/"); print "PJSIP/" a[1]}' | sort -u | paste -sd'&'
EOF

cat >/usr/local/bin/safa-pbx-altel <<'EOF'
#!/usr/bin/env bash
# Altel (Tele2) SIP транкты баптау — пароль осы жерде теріледі, ешқайда жіберілмейді
set -euo pipefail
read -r -p "Altel нөмірі (логин), мысалы 7000264290: " NUM </dev/tty
read -r -p "Авторизация логині [Enter = $NUM]: " AUTH </dev/tty; AUTH="${AUTH:-$NUM}"
read -r -s -p "Altel SIP паролі (көрінбейді): " PASS </dev/tty; echo
read -r -p "Сервер [Enter = almpbx.tele2.kz]: " SRV </dev/tty; SRV="${SRV:-almpbx.tele2.kz}"
F=/etc/asterisk/pjsip_altel.conf
umask 027
cat >"$F" <<CONF
[altel-reg]
type=registration
transport=transport-udp
outbound_auth=altel-auth
server_uri=sip:$SRV
client_uri=sip:$NUM@$SRV
contact_user=$NUM
retry_interval=30
forbidden_retry_interval=300
expiration=300
line=yes
endpoint=altel

[altel-auth]
type=auth
auth_type=userpass
username=$AUTH
password=$PASS

[altel]
type=aor
contact=sip:$SRV
qualify_frequency=60

[altel]
type=endpoint
transport=transport-udp
context=from-altel
disallow=all
allow=alaw,ulaw
outbound_auth=altel-auth
aors=altel
from_user=$NUM
from_domain=$SRV
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
send_pai=yes

[altel]
type=identify
endpoint=altel
match=217.76.70.8,217.76.70.108,185.57.74.8,185.57.74.108,212.96.77.188,212.96.77.238,212.96.68.158,212.96.68.168
CONF
chown root:asterisk "$F"; chmod 640 "$F"
grep -q '^ALTEL_NUMBER=' /etc/asterisk/extensions_route.conf 2>/dev/null \
  && sed -i "s/^ALTEL_NUMBER=.*/ALTEL_NUMBER=+$NUM/" /etc/asterisk/extensions_route.conf \
  || echo "ALTEL_NUMBER=+$NUM" >>/etc/asterisk/extensions_route.conf
chown root:asterisk /etc/asterisk/extensions_route.conf; chmod 640 /etc/asterisk/extensions_route.conf
asterisk -rx 'core reload' >/dev/null
sleep 6
asterisk -rx 'pjsip show registrations'
EOF

cat >/usr/local/bin/safa-pbx-crmkey <<'EOF'
#!/usr/bin/env bash
# CRM API кілті (Настройки → API и вебхуки): қоңыраулар CRM-ге түсуі үшін
set -euo pipefail
read -r -s -p "CRM API кілті (көрінбейді): " KEY </dev/tty; echo
umask 077
printf 'CRM_API_KEY=%s\nCRM_URL=%s\n' "$KEY" "${CRM_URL:-http://127.0.0.1:3000}" >/etc/safa-pbx.env
chown root:asterisk /etc/safa-pbx.env; chmod 640 /etc/safa-pbx.env
echo "Сақталды"
EOF

cat >/usr/local/bin/safa-call-hook <<'EOF'
#!/usr/bin/env bash
# Asterisk қоңырау біткенде шақырады: CRM /api/v1/calls-қа журнал + жазба
DIR="$1"; PEER="$2"; SEC="${3:-0}"; DSTAT="$4"; REC="$5"; EXT="$6"; UID_="$7"
[ -f /etc/safa-pbx.env ] || exit 0
# shellcheck disable=SC1091
. /etc/safa-pbx.env
LOG=/var/log/asterisk/safa-call-hook.log
sleep 2  # MixMonitor файлды жапсын
URL=""
if [ -n "$REC" ] && [ -s "/var/spool/asterisk/monitor/$REC.wav" ] && [ "${SEC:-0}" -gt 0 ]; then
  lame --quiet -V 6 "/var/spool/asterisk/monitor/$REC.wav" "/var/www/safa-rec/$REC.mp3" && rm -f "/var/spool/asterisk/monitor/$REC.wav"
  [ -s "/var/www/safa-rec/$REC.mp3" ] && URL="${REC_PUBLIC_BASE:-http://127.0.0.1:8089}/$REC.mp3"
else
  rm -f "/var/spool/asterisk/monitor/$REC.wav"
fi
case "$DSTAT" in ANSWER) ST=answered;; BUSY) ST=busy;; NOANSWER|CANCEL) ST=missed;; *) ST=$([ "${SEC:-0}" -gt 0 ] && echo answered || echo missed);; esac
EMAIL="$(awk -v e="[$EXT]" '/^; email=/{m=substr($0,10)} $0==e{print m; exit}' /etc/asterisk/pjsip_ext.conf 2>/dev/null)"
BODY="$(jq -n --arg d "$DIR" --arg p "$PEER" --arg s "$SEC" --arg st "$ST" --arg u "$URL" --arg e "$EMAIL" --arg id "pbx-$UID_" \
  '{direction:$d, phone:$p, duration:($s|tonumber? // 0), status:$st, recording_url:(if $u=="" then null else $u end), user_email:(if $e=="" then null else $e end), external_id:$id}')"
R="$(curl -sS -m 30 -X POST "$CRM_URL/api/v1/calls" -H "x-api-key: $CRM_API_KEY" -H 'content-type: application/json' -d "$BODY" 2>&1)"
echo "$(date '+%F %T') $DIR $PEER ext=$EXT sec=$SEC st=$ST -> $R" >>"$LOG"
EOF
chmod 755 /usr/local/bin/safa-pbx-* /usr/local/bin/safa-call-hook

# Жазбаларды CRM көшіріп алатын ішкі HTTP (тек localhost:8089) — CRM сол серверде
cat >/etc/caddy/rec.caddy <<'EOF'
:8089 {
	bind 127.0.0.1
	root * /var/www/safa-rec
	file_server
}
EOF
grep -q 'import /etc/caddy/rec.caddy' /etc/caddy/Caddyfile || echo 'import /etc/caddy/rec.caddy' >>/etc/caddy/Caddyfile
systemctl reload caddy

# Ескі жазбалар серверде 7 күн (CRM өзіне көшіріп алады)
echo '17 3 * * * root find /var/www/safa-rec -name "*.mp3" -mtime +7 -delete; find /var/spool/asterisk/monitor -name "*.wav" -mtime +2 -delete' >/etc/cron.d/safa-rec-clean

# ---------- Firewall: SIP тек Altel-ден, RTP ашық ----------
for ip in $ALTEL_IPS; do ufw allow from "$ip" to any port 5060 proto udp >/dev/null; done
ufw allow 10002:20000/udp >/dev/null

# ---------- fail2ban: SIP бұзу әрекеттері ----------
cat >/etc/fail2ban/jail.d/asterisk.local <<'EOF'
[asterisk]
enabled = true
filter = asterisk
logpath = /var/log/asterisk/security
maxretry = 5
bantime = 86400
EOF
grep -q '^security' /etc/asterisk/logger.conf || sed -i '/^\[logfiles\]/a security => security' /etc/asterisk/logger.conf
asterisk -rx 'logger reload' >/dev/null 2>&1 || true
systemctl restart fail2ban

systemctl enable asterisk >/dev/null
systemctl restart asterisk
sleep 3
asterisk -rx 'core show version'
echo "PBX дайын. Келесі: safa-pbx-altel (Altel паролін енгізу), safa-pbx-crmkey (CRM API кілті), safa-pbx-addext 101 email"
