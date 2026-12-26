#!/usr/bin/env bash
# SAFA CRM — телефония: Asterisk + Altel (Tele2) SIP транк + CRM-ге қоңырау журналы мен жазбалары.
# Altel паролі мен баптаулар CRM-де (Настройки → Телефония), серверде оларды safa-pbx-agent қолданады.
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
; Docker / ішкі интерфейстер ICE-ке қосылмайды (әйтпесе «Error sending STUN request: Invalid argument» → браузерде дыбыс жоқ)
ice_blacklist=172.16.0.0/12
ice_blacklist=10.0.0.0/8
ice_blacklist=192.168.0.0/16
ice_blacklist=::/0
EOF

cat >/etc/asterisk/pjsip.conf <<EOF
; SAFA CRM PBX — deploy/pbx-setup.sh. Транк пен ішкі нөмірлерді агент жазады (CRM → Настройки → Телефония)
[global]
type=global
user_agent=SAFA-PBX
endpoint_identifier_order=ip,username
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

; Браузер (WebRTC): wss://домен/ws -> Caddy -> ws://127.0.0.1:8088/ws
[transport-ws]
type=transport
protocol=ws
bind=0.0.0.0:8088
external_media_address=$PUBLIC_IP

#tryinclude pjsip_trunks.conf
#tryinclude pjsip_ext.conf
EOF

cat >/etc/asterisk/http.conf <<'EOF'
[general]
enabled=yes
bindaddr=127.0.0.1
bindport=8088
EOF

cat >/etc/asterisk/extensions.conf <<'EOF'
; SAFA CRM диалплан. Компаниялардың контексттері — extensions_safa.conf (агент жазады)
[general]
static=yes
writeprotect=yes

[globals]

[sub-record]
exten => s,1,Set(__REC_ID=${SHELL(cat /proc/sys/kernel/random/uuid | tr -d '\n')})
 same => n,MixMonitor(/var/spool/asterisk/monitor/${REC_ID}.wav,b)
 same => n,Return()

[crm-hangup]
; Қоңырау біткенде — CRM-ге журнал + жазба
exten => s,1,System(/usr/local/bin/safa-call-hook "${TENANT}" "${CALL_DIR}" "${CALL_PEER}" "${CDR(billsec)}" "${DIALSTATUS}" "${REC_ID}" "${IF($["${CALL_EXT}" != ""]?${CALL_EXT}:${CUT(CUT(DIALEDPEERNAME,/,2),-,1)})}" "${UNIQUEID}" "${CALL_LEAD}" &)
 ; Кім үзді (оператор / браузер) — диагностика үшін: journalctl -t safa-hangup
 same => n,System(/usr/bin/logger -t safa-hangup "ch=${CHANNEL(name)} src=${CHANNEL(hangupsource)} cause=${HANGUPCAUSE} dial=${DIALSTATUS} sec=${CDR(billsec)} peer=${CALL_PEER}")
 ; Altel «ADMIN DEREGISTRATION» (cause 31) сөйлесуді үзсе — тіркеуді бірден қалпына келтіреміз (келесі қоңырау 403 алмасын)
 same => n,ExecIf($["${HANGUPCAUSE}"="31" & "${DIALSTATUS}"="ANSWER" & "${TENANT}"!=""]?System(asterisk -rx "pjsip send register trunk-${TENANT}-reg"))
 same => n,Return()

#tryinclude extensions_safa.conf
EOF

rm -f /usr/local/bin/safa-pbx-addext /usr/local/bin/safa-pbx-targets /usr/local/bin/safa-pbx-altel /usr/local/bin/safa-pbx-crmkey /etc/asterisk/pjsip_altel.conf /etc/asterisk/extensions_route.conf

# CRM мен Asterisk арасындағы ішкі токен (тек осы серверде)
grep -q '^PBX_TOKEN=' /etc/safa-crm.env || { echo "PBX_TOKEN=$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 40)" >>/etc/safa-crm.env; systemctl restart safa-crm; }
# Asterisk (hook) тек осы токенді оқиды, service key бар env-ті емес
grep '^PBX_TOKEN=' /etc/safa-crm.env | cut -d= -f2- >/etc/asterisk/safa-pbx-token
chown root:asterisk /etc/asterisk/safa-pbx-token; chmod 640 /etc/asterisk/safa-pbx-token

cat >/usr/local/bin/safa-call-hook <<'EOF'
#!/usr/bin/env bash
# Asterisk қоңырау біткенде шақырады -> CRM (/api/pbx/call)
TENANT="$1"; DIR="$2"; PEER="$3"; SEC="${4:-0}"; DSTAT="$5"; REC="$6"; EXT="${7#w}"; UID_="$8"; LEAD="${9//[^0-9]/}"
[ -n "$TENANT" ] || exit 0
TOKEN="$(cat /etc/asterisk/safa-pbx-token)"
LOG=/var/log/asterisk/safa-call-hook.log
sleep 2
URL=""
if [ -n "$REC" ] && [ -s "/var/spool/asterisk/monitor/$REC.wav" ] && [ "${SEC:-0}" -gt 0 ]; then
  lame --quiet -V 6 "/var/spool/asterisk/monitor/$REC.wav" "/var/www/safa-rec/$REC.mp3" && rm -f "/var/spool/asterisk/monitor/$REC.wav"
  [ -s "/var/www/safa-rec/$REC.mp3" ] && URL="http://127.0.0.1:8089/$REC.mp3"
else
  [ -n "$REC" ] && rm -f "/var/spool/asterisk/monitor/$REC.wav"
fi
case "$DSTAT" in ANSWER) ST=answered;; BUSY) ST=busy;; NOANSWER|CANCEL) ST=missed;; CONGESTION|CHANUNAVAIL) ST=failed;; *) ST=$([ "${SEC:-0}" -gt 0 ] && echo answered || echo missed);; esac
USER_ID="$(awk -v e="$EXT" '$1==e{print $3; exit}' /etc/asterisk/safa-ext-map 2>/dev/null)"
BODY="$(jq -n --arg t "$TENANT" --arg d "$DIR" --arg p "$PEER" --arg s "$SEC" --arg st "$ST" --arg u "$URL" --arg usr "$USER_ID" --arg id "pbx-$UID_" --arg lead "$LEAD" \
  '{tenant_id:($t|tonumber), direction:$d, phone:$p, duration:($s|tonumber? // 0), status:$st, recording_url:(if $u=="" then null else $u end), user_id:(if $usr=="" then null else $usr end), external_id:$id, lead_id:(if $lead=="" then null else ($lead|tonumber) end)}')"
R="$(curl -sS -m 60 -X POST http://127.0.0.1:3000/api/pbx/call -H "x-pbx-token: $TOKEN" -H 'content-type: application/json' -d "$BODY" 2>&1)"
echo "$(date '+%F %T') t=$TENANT $DIR $PEER ext=$EXT sec=$SEC st=$ST -> $R" >>"$LOG"
EOF
chmod 755 /usr/local/bin/safa-call-hook

# Жазбаларды CRM көшіріп алатын ішкі HTTP (тек localhost:8089) — CRM сол серверде
cat >/etc/caddy/rec.caddy <<'EOF'
:8089 {
	bind 127.0.0.1
	root * /var/www/safa-rec
	file_server
}
EOF
grep -q 'import /etc/caddy/rec.caddy' /etc/caddy/Caddyfile || echo 'import /etc/caddy/rec.caddy' >>/etc/caddy/Caddyfile
mkdir -p /etc/caddy/site-extra
cat >/etc/caddy/site-extra/pbx.caddy <<'EOF'
handle /ws* {
	# Asterisk HTTP сервері үлкен cookie-ді (CRM сессиясы) көтермей, WebSocket-ті үзеді — алып тастаймыз
	reverse_proxy 127.0.0.1:8088 {
		header_up -Cookie
		header_up -Authorization
	}
}
EOF
grep -q 'site-extra' /etc/caddy/Caddyfile || sed -i '0,/encode zstd gzip/s//encode zstd gzip\n\timport \/etc\/caddy\/site-extra\/*.caddy/' /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 && systemctl reload caddy

# Агент: CRM баптауын Asterisk-ке жазады (коды CRM-мен бірге жаңарады)
cat >/etc/systemd/system/safa-pbx-agent.service <<'EOF'
[Unit]
Description=SAFA PBX agent (CRM settings -> Asterisk)
After=asterisk.service network-online.target
[Service]
ExecStart=/usr/bin/node /opt/safa-crm/current/deploy/pbx-agent.mjs
Restart=always
RestartSec=10
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload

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

# Ескі chan_sip 5060 мен WebSocket-ті pjsip-тен тартып алады — өшіреміз
grep -q '^noload => chan_sip.so' /etc/asterisk/modules.conf || sed -i '/^\[modules\]/a noload => chan_sip.so' /etc/asterisk/modules.conf
systemctl enable asterisk >/dev/null
systemctl restart asterisk
sleep 3
systemctl enable --now safa-pbx-agent >/dev/null
systemctl restart safa-pbx-agent
asterisk -rx 'core show version'
echo "PBX дайын. Баптау: CRM -> Настройки -> Телефония"
