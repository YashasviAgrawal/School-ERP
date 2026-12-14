#!/usr/bin/env bash
# Creates the database and its two roles for local development.
#   vps_owner : owns the tables, runs migrations and seeds
#   vps_app   : what the running app connects as; NOT the owner and NOT a
#               superuser, so PostgreSQL row-level security always applies.
# Usage: bash scripts/db-setup.sh [--reset]
# Set PG_SUPER_URL (e.g. postgres://postgres:pw@localhost:5432/postgres) to use a URL
# instead of the local `postgres` OS user.
set -euo pipefail

DB_NAME="${DB_NAME:-vps_erp}"
OWNER_PW="${OWNER_PW:-vps_owner_dev}"
APP_PW="${APP_PW:-vps_app_dev}"

# psql_super <database> : runs SQL from stdin as a superuser
psql_super() {
  local db="$1"
  if [ -n "${PG_SUPER_URL:-}" ]; then
    psql "${PG_SUPER_URL%/*}/$db" -v ON_ERROR_STOP=1 -q
  elif [ "$(id -u)" = "0" ] && id postgres >/dev/null 2>&1; then
    su postgres -c "psql -d $db -v ON_ERROR_STOP=1 -q"
  else
    psql -U postgres -d "$db" -v ON_ERROR_STOP=1 -q
  fi
}

if [ "${1:-}" = "--reset" ]; then
  echo "Dropping database $DB_NAME"
  echo "DROP DATABASE IF EXISTS $DB_NAME WITH (FORCE);" | psql_super postgres
fi

psql_super postgres <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vps_owner') THEN
    CREATE ROLE vps_owner LOGIN PASSWORD '$OWNER_PW';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vps_app') THEN
    CREATE ROLE vps_app LOGIN PASSWORD '$APP_PW' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END \$\$;
SELECT 'CREATE DATABASE $DB_NAME OWNER vps_owner'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$DB_NAME') \gexec
SQL

psql_super "$DB_NAME" <<SQL
GRANT CONNECT ON DATABASE $DB_NAME TO vps_app;
GRANT USAGE ON SCHEMA public TO vps_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vps_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vps_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vps_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO vps_app;
SQL

echo "Database $DB_NAME ready (owner: vps_owner, app role: vps_app)."
