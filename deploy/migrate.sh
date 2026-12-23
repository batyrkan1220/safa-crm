#!/usr/bin/env bash
# Өз серверіміздегі базаға жаңа миграцияларды қолдану (safa-deploy шақырады, жаңа нұсқа іске қосылмас бұрын).
# Қолданылғандары supabase_migrations.schema_migrations кестесінде сақталады.
# Қолдану: safa-migrate <migrations папкасы> [--mark-all-applied]
set -euo pipefail
DIR="${1:?migrations папкасы}"
PSQL=(docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -c "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations (version text primary key, name text, applied_at timestamptz default now())" >/dev/null
applied="$("${PSQL[@]}" -At -c "select version from supabase_migrations.schema_migrations")"
for f in $(ls "$DIR"/*.sql | sort); do
  base="$(basename "$f" .sql)"; ver="${base%%_*}"
  grep -qx "$ver" <<<"$applied" && continue
  if [ "${2:-}" != "--mark-all-applied" ]; then
    echo "migrate: $base"
    { cat "$f"; echo; echo "insert into supabase_migrations.schema_migrations(version, name) values ('$ver', '$base');"; } | "${PSQL[@]}" --single-transaction -f -
  else
    "${PSQL[@]}" -c "insert into supabase_migrations.schema_migrations(version, name) values ('$ver', '$base')" >/dev/null
  fi
done
"${PSQL[@]}" -c "notify pgrst, 'reload schema'" >/dev/null
echo "migrate: ok"
