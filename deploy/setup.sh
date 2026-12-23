#!/usr/bin/env bash
# SAFA CRM — серверді бірінші рет орнату (Ubuntu 22.04 / 24.04).
# Іске қосу (root ретінде):
#   curl -fsSL https://raw.githubusercontent.com/batyrkan1220/safa-crm/main/deploy/setup.sh -o setup.sh && bash setup.sh
# Скрипт 3 мәнді сұрайды (Supabase URL, anon key, service role key) — оларды Render → Environment-тен көшіресіз.
# Бұл файлда ешқандай құпия жоқ: репозиторий ашық.
set -euo pipefail

APP_DIR="/opt/safa-crm"
ENV_FILE="/etc/safa-crm.env"
APP_USER="crm"
NODE_MAJOR=22

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m✓ %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "root ретінде іске қосыңыз: sudo bash setup.sh"
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || die "Тек Ubuntu қолдау табады (қазір: ${PRETTY_NAME:-белгісіз})"
export DEBIAN_FRONTEND=noninteractive

# ---------- 1. Баптау мәндері ----------
IP="$(curl -fsS4 --max-time 5 https://api.ipify.org || hostname -I | awk '{print $1}')"
DEFAULT_DOMAIN="${IP//./-}.sslip.io"

if [ -f "$ENV_FILE" ]; then
  ok "Баптау файлы бар ($ENV_FILE) — қайта сұрамаймын"
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  DOMAIN="${APP_DOMAIN:-$DEFAULT_DOMAIN}"
else
  say "Баптау мәндері (Render → safa-crm → Environment бөлімінен көшіріңіз)"
  read -r -p "Домен [Enter = $DEFAULT_DOMAIN]: " DOMAIN </dev/tty
  DOMAIN="${DOMAIN:-$DEFAULT_DOMAIN}"
  read -r -p "NEXT_PUBLIC_SUPABASE_URL: " SB_URL </dev/tty
  read -r -p "NEXT_PUBLIC_SUPABASE_ANON_KEY: " SB_ANON </dev/tty
  read -r -s -p "SUPABASE_SERVICE_ROLE_KEY (жазғанда көрінбейді): " SB_SERVICE </dev/tty; echo
  read -r -p "NEXT_PUBLIC_ROOT_DOMAIN (бос қалдыруға болады): " ROOT_DOMAIN </dev/tty
  [[ "$SB_URL" =~ ^https://[a-z0-9]+\.supabase\.co/?$ ]] || die "Supabase URL дұрыс емес (мысалы https://xxxx.supabase.co)"
  [ ${#SB_ANON} -gt 40 ] || die "anon key тым қысқа"
  [ ${#SB_SERVICE} -gt 40 ] || die "service role key тым қысқа"
  umask 077
  cat >"$ENV_FILE" <<EOF
NODE_ENV=production
PORT=3000
APP_DOMAIN=$DOMAIN
NEXT_PUBLIC_APP_URL=https://$DOMAIN
NEXT_PUBLIC_SUPABASE_URL=${SB_URL%/}
NEXT_PUBLIC_SUPABASE_ANON_KEY=$SB_ANON
SUPABASE_SERVICE_ROLE_KEY=$SB_SERVICE
NEXT_PUBLIC_ROOT_DOMAIN=$ROOT_DOMAIN
CRM_TIMEZONE=Asia/Almaty
NEXT_TELEMETRY_DISABLED=1
EOF
  umask 022
  ok "Баптау сақталды: $ENV_FILE (тек root оқи алады)"
fi

# ---------- 2. Жүйе ----------
say "Жүйені жаңарту және керек бағдарламалар"
apt-get update -y
apt-get upgrade -y
apt-get install -y curl git ca-certificates gnupg ufw fail2ban unattended-upgrades debian-keyring debian-archive-keyring apt-transport-https jq
timedatectl set-timezone Asia/Almaty || true
dpkg-reconfigure -f noninteractive unattended-upgrades || true

# Swap 2 ГБ (құрастыру кезінде жады жетпей қалмасын)
if ! grep -q '/swapfile' /proc/swaps; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  sysctl -w vm.swappiness=10 >/dev/null && echo 'vm.swappiness=10' >/etc/sysctl.d/99-swap.conf
fi
ok "Swap дайын"

# Node.js
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt "$NODE_MAJOR" ]; then
  say "Node.js $NODE_MAJOR орнату"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
ok "Node $(node -v)"

# Caddy (HTTPS автоматты)
if ! command -v caddy >/dev/null; then
  say "Caddy (HTTPS) орнату"
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' >/etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi
ok "Caddy орнатылды"

# ---------- 3. Firewall ----------
say "Firewall"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null
systemctl enable --now fail2ban >/dev/null
ok "Тек SSH, 80, 443 ашық; fail2ban қосулы"

# ---------- 4. Қолданба ----------
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$APP_DIR/releases"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
chgrp "$APP_USER" "$ENV_FILE" && chmod 640 "$ENV_FILE"

install -m 755 /dev/stdin /usr/local/bin/safa-deploy <<'DEPLOY'
#!/usr/bin/env bash
# GitHub main-нен жаңа нұсқа болса — бөлек папкада құрастырып, ауыстырады (үзіліссіз дерлік).
set -euo pipefail
REPO="https://github.com/batyrkan1220/safa-crm.git"
APP_DIR="/opt/safa-crm"
LOCK=/run/safa-deploy.lock
exec 9>"$LOCK"; flock -n 9 || exit 0
cd "$APP_DIR"
[ -d repo/.git ] || sudo -u crm git clone --quiet "$REPO" repo
cd repo
sudo -u crm git fetch --quiet origin main
NEW="$(sudo -u crm git rev-parse origin/main)"
CUR="$(readlink -f "$APP_DIR/current" 2>/dev/null | xargs -r basename || true)"
[ "${1:-}" = "--force" ] || [ "$NEW" != "$CUR" ] || exit 0
echo "$(date '+%F %T') deploy $NEW (was ${CUR:-none})"
REL="$APP_DIR/releases/$NEW"
rm -rf "$REL"
sudo -u crm mkdir -p "$REL"
sudo -u crm git archive "$NEW" | sudo -u crm tar -x -C "$REL"
cd "$REL"
set -a; . /etc/safa-crm.env; set +a
export NODE_OPTIONS="--max-old-space-size=3072"
if ! sudo -u crm --preserve-env env HOME=/home/crm npm ci --include=dev --no-audit --no-fund --loglevel=error >/tmp/safa-build.log 2>&1 \
   || ! sudo -u crm --preserve-env env HOME=/home/crm npm run build >>/tmp/safa-build.log 2>&1; then
  echo "BUILD FAILED — ескі нұсқа жұмысын жалғастырады. Лог: /tmp/safa-build.log"
  tail -n 40 /tmp/safa-build.log
  rm -rf "$REL"
  exit 1
fi
ln -sfn "$REL" "$APP_DIR/current.new" && mv -Tf "$APP_DIR/current.new" "$APP_DIR/current"
systemctl restart safa-crm
systemctl try-restart safa-pbx-agent 2>/dev/null || true
# Тексеру
for i in $(seq 1 30); do
  if curl -fsS -o /dev/null --max-time 3 http://127.0.0.1:3000/login; then echo "OK: $NEW"; break; fi
  sleep 2
done
# Ескі нұсқалар: соңғы 3-і қалады
ls -1dt "$APP_DIR"/releases/*/ | tail -n +4 | xargs -r rm -rf
DEPLOY

cat >/etc/systemd/system/safa-crm.service <<EOF
[Unit]
Description=SAFA CRM (Next.js)
After=network-online.target
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR/current
EnvironmentFile=$ENV_FILE
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=3
LimitNOFILE=65535
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

# GitHub-қа push → 2 минут ішінде өзі жаңарады
cat >/etc/systemd/system/safa-deploy.service <<'EOF'
[Unit]
Description=SAFA CRM auto-deploy from GitHub
[Service]
Type=oneshot
ExecStart=/usr/local/bin/safa-deploy
EOF
cat >/etc/systemd/system/safa-deploy.timer <<'EOF'
[Unit]
Description=Check GitHub for new SAFA CRM version every 2 minutes
[Timer]
OnBootSec=1min
OnUnitActiveSec=2min
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable safa-crm >/dev/null

say "CRM құрастыру (5–10 минут)"
/usr/local/bin/safa-deploy --force

# ---------- 5. HTTPS ----------
mkdir -p /etc/caddy/site-extra && touch /etc/caddy/site-extra/00-empty.caddy
cat >/etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode zstd gzip
	import /etc/caddy/site-extra/*.caddy
	reverse_proxy 127.0.0.1:3000
	header {
		Strict-Transport-Security "max-age=31536000"
		-Server
	}
}
EOF
systemctl reload caddy || systemctl restart caddy
systemctl enable --now safa-deploy.timer >/dev/null

# ---------- 6. Нәтиже ----------
sleep 5
if curl -fsS -o /dev/null --max-time 15 "https://$DOMAIN/login"; then
  ok "ДАЙЫН: https://$DOMAIN"
else
  echo "HTTPS әлі дайын емес (сертификат 1–2 минутта шығады). Тексеру: curl -I https://$DOMAIN/login"
fi
echo
echo "Пайдалы командалар:"
echo "  systemctl status safa-crm        — CRM күйі"
echo "  journalctl -u safa-crm -n 100    — CRM логы"
echo "  safa-deploy --force              — қолмен жаңарту"
echo "  journalctl -u safa-deploy -n 50  — авто-жаңарту логы"
