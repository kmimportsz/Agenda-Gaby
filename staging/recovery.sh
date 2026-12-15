#!/usr/bin/env bash
# Somente bancos descartáveis em socket Unix local.
set -euo pipefail
umask 077
[[ ${GABY_SOCKET:-} == /* && ${1:-} =~ ^trial[0-9]+$ ]] || exit 2
export PGHOST="$GABY_SOCKET" PGPORT=55432 PGUSER=postgres PGDATABASE="$1"
d=$(mktemp -d)
trap 'rm -f "$d/private" "$d/archive.age"; rmdir "$d"' EXIT
age-keygen -o "$d/private" 2>/dev/null
pg_dump -Fc --no-owner | age -r "$(age-keygen -y "$d/private")" -o "$d/archive.age"
target="restore$(date +%s%N)"
createdb "$target"
age -d -i "$d/private" "$d/archive.age" | pg_restore --single-transaction --no-owner -d "$target"
fingerprint(){
 psql -XAt -v ON_ERROR_STOP=1 -d "$1" <<'SQL'
select format('select %L,count(*),md5(coalesce(string_agg(to_jsonb(t)::text,chr(10) order by to_jsonb(t)::text),'''')) from agenda_gaby.%I t',tablename,tablename) from pg_tables where schemaname='agenda_gaby' order by tablename
\gexec
SQL
}
source_sum=$(fingerprint "$1")
destination_sum=$(fingerprint "$target")
[[ -n $source_sum && $source_sum == "$destination_sum" ]]
echo "Restauração conferida em $(wc -l <<< "$source_sum") tabelas"
