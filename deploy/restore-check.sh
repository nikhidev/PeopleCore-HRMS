#!/usr/bin/env bash
set -euo pipefail
source="${1:?Pass a backup file}"
database="people_restore_$(date +%s)_$$"
test -s "$source"
docker compose exec -T db createdb -U people "$database"
trap 'docker compose exec -T db dropdb -U people "$database"' EXIT
docker compose exec -T db pg_restore -U people --exit-on-error -d "$database" < "$source"
docker compose exec -T db psql -U people -d "$database" -v ON_ERROR_STOP=1 -c 'SELECT version FROM schema_migrations ORDER BY version; SELECT count(*) FROM employees;'
