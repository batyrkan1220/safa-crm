#!/usr/bin/env bash
# SAFA CRM — Supabase (бұлт) деректер базасын осы серверге көшіру үшін толық дамп.
# Құпия (бұлттағы базаның паролі бар қосылу жолы) тек осы жерде сұралады, экранға шықпайды,
# /root/.sb-cloud-url файлында (600) сақталады — ауысу күні соңғы деректерді қайта алу үшін.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "root керек"; exit 1; }
OUT=/root/sbmig
mkdir -p "$OUT"; chmod 700 "$OUT"

if [ ! -s /root/.sb-cloud-url ]; then
  echo "Supabase → Project → Connect → «Session pooler» қосылу жолын қойыңыз"
  echo "([YOUR-PASSWORD] орнына базаның паролін жазып). Экранда көрінбейді:"
  read -rs URL; echo
  [ -n "$URL" ] || { echo "Бос"; exit 1; }
  umask 077; printf '%s' "$URL" >/root/.sb-cloud-url
fi
URL="$(cat /root/.sb-cloud-url)"
PG=supabase/postgres:17.6.1.136

echo "== Қосылуды тексеру"
docker run --rm --network host -e U="$URL" "$PG" sh -c 'psql "$U" -Atc "select version()"' || { echo "Қосылмады — жолды/парольді тексеріңіз"; rm -f /root/.sb-cloud-url; exit 1; }

cd "$OUT"
echo "== Рөлдер";   supabase db dump --db-url "$URL" -f roles.sql --role-only
echo "== Схема";    supabase db dump --db-url "$URL" -f schema.sql
echo "== Деректер (бірнеше минут)"
supabase db dump --db-url "$URL" -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vectors_indexes"
ls -lh "$OUT"
echo "ДАЙЫН. Claude-қа «дамп дайын» деп жазыңыз."
