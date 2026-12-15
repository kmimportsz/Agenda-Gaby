#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
container="$(docker run --rm -d -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17)"
trap 'docker stop "$container" >/dev/null' EXIT
for ((i=0; i<40; i++)); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep .25
done
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 <<'SQL'
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
SQL
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < "$(find supabase/migrations -name '20261210001317_agenda.sql')"
# The production Cron extension is absent in the vanilla PostgreSQL test image.
{
  sed '/^create extension if not exists pg_cron;$/,$d' supabase/migrations/*_agenda_daily_backups.sql
  printf 'commit;\n'
} | docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < supabase/migrations/*_agenda_private_link.sql
node tests/postgres.mjs "$container"
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < tests/private-link.sql

docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < supabase/migrations/*_agenda_waitlist_goals.sql
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < supabase/migrations/*_agenda_ticket_mobile_refinement.sql
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < supabase/migrations/*_agenda_waitlist_delete_optional_fields.sql
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < tests/business.sql
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < tests/waitlist-corrections.sql

docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < supabase/migrations/*_online_agenda.sql
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < supabase/migrations/*_horarios_inteiros.sql
docker exec -i "$container" psql -U postgres -q -v ON_ERROR_STOP=1 < supabase/migrations/*_push_queue.sql
