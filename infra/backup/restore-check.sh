#!/bin/sh
# The restore drill (tech plan: "restore a backup into staging once a quarter
# to prove it works"). Restores a dump into a scratch database, checks it, and
# drops it again.
#
#   restore-check.sh [latest | s3://.../erp-<stamp>.dump | /path/erp-<stamp>.dump] [--keep]
#
#   RESTORE_ADMIN_URL     postgresql://<admin>@<staging host>:5432/postgres  a role that may create databases (required)
#   RESTORE_DB            the scratch database (default erp_restore_check); dropped first if it exists
#   BACKUP_S3_URI         where backup.sh uploads, for "latest"
#   RESTORE_HEARTBEAT_URL pinged after a good drill (optional)
#
# Run it against staging or a spare server, never production: it drops and
# creates RESTORE_DB. The roles of infra/postgres/init.sql must exist there,
# because the dump's row-level security policies name them.
#
# What it proves: the file is intact (sha256), every table restores, every
# table has the same number of rows as when it was dumped, every school table
# still has forced row-level security and the school policy, and the database
# is at the latest migration. It ends with a short report per school.
set -eu

: "${RESTORE_ADMIN_URL:?set RESTORE_ADMIN_URL (a role that may create databases, on staging)}"
RESTORE_DB="${RESTORE_DB:-erp_restore_check}"
BACKUP_S3_URI="${BACKUP_S3_URI:-}"
RESTORE_HEARTBEAT_URL="${RESTORE_HEARTBEAT_URL:-}"
src="${1:-latest}"
keep="${2:-}"

log() { printf '{"time":"%s","job":"restore-check","msg":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() {
  log "FAILED: $*"
  [ -z "${created:-}" ] || log "$RESTORE_DB is left for a look; the next drill drops it first"
  exit 1
}
case "$RESTORE_DB" in erp | erp_production | postgres) fail "RESTORE_DB must be a scratch database, not $RESTORE_DB" ;; esac

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# 1. the file (and its counts and checksums, when they sit beside it)
fetch() { # fetch <uri or path> <dest>: false when it isn't there
  case "$1" in
    s3://*) aws s3 cp --only-show-errors "$1" "$2" 2>/dev/null ;;
    *) [ -f "$1" ] && cp "$1" "$2" ;;
  esac
}
if [ "$src" = "latest" ]; then
  [ -n "$BACKUP_S3_URI" ] || fail "give a dump, or set BACKUP_S3_URI to use the latest"
  key="$(aws s3 ls --recursive "${BACKUP_S3_URI%/}/" | awk '/\.dump$/ { print $4 }' | sort | tail -n 1)"
  [ -n "$key" ] || fail "no dump under $BACKUP_S3_URI"
  bucket="$(printf '%s' "$BACKUP_S3_URI" | sed -E 's#^s3://([^/]+).*#\1#')"
  src="s3://$bucket/$key"
fi
base="$(basename "$src" .dump)"
dir="${src%/*}"
fetch "$src" "$work/$base.dump" || fail "can't fetch $src"
fetch "$dir/$base.counts.tsv" "$work/$base.counts.tsv" || true
if fetch "$dir/$base.sha256" "$work/$base.sha256"; then
  (cd "$work" && grep -F -- "$base.dump" "$base.sha256" | sha256sum -c - >/dev/null) || fail "checksum mismatch: the file is damaged"
  log "checksum ok"
fi
log "restoring $src into $RESTORE_DB"

# 2. a fresh scratch database
admin() { psql "$RESTORE_ADMIN_URL" -X -A -t -v ON_ERROR_STOP=1 -c "$1"; }
admin "drop database if exists \"$RESTORE_DB\" with (force)" >/dev/null
admin "create database \"$RESTORE_DB\"" >/dev/null
created=1
scratch="$(printf '%s' "$RESTORE_ADMIN_URL" | sed -E "s#/[^/?]*(\?|$)#/$RESTORE_DB\1#")"
q() { psql "$scratch" -X -A -t -F "$(printf '\t')" -v ON_ERROR_STOP=1 -c "$1"; }

# 3. restore: owned by the drill's role, without the grants; stop at the first error
started="$(date +%s)"
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$scratch" "$work/$base.dump" || fail "pg_restore stopped with an error"
log "restored in $(($(date +%s) - started)) s"

# 4. the database's own locks came back with it
unsafe="$(q "select string_agg(c.relname, ', ' order by c.relname) from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attname = 'school_id' and not a.attisdropped
  where n.nspname = 'public' and c.relkind in ('r','p') and not (c.relrowsecurity and c.relforcerowsecurity and exists (
    select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'school_isolation'))")"
[ -z "$unsafe" ] || fail "school tables without forced row-level security after restore: $unsafe"
migration="$(q "select migration_name from _prisma_migrations where finished_at is not null order by migration_name desc limit 1")"
[ -n "$migration" ] || fail "no applied migrations in the restored database"
log "row-level security in place; latest migration $migration"

# 5. the same rows as the dump held. This copy is a throwaway, so the drill's
#    role (its owner) stops being bound by row-level security to count them.
q "select format('alter table %I no force row level security', c.relname) from pg_class c
   join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relforcerowsecurity" |
  while read -r stmt; do q "$stmt" >/dev/null; done
if [ ! -f "$work/$base.counts.tsv" ]; then
  log "no counts file beside the dump: counting the dump itself"
  pg_restore --data-only --file=- "$work/$base.dump" | awk '
    /^COPY / { t = $2; sub(/^public\./, "", t); gsub(/"/, "", t); n = 0; inside = 1; next }
    inside && /^\\\.$/ { print t "\t" n; inside = 0; next }
    inside { n++ }' | sort >"$work/$base.counts.tsv"
fi
diffs=""
total=0
while IFS="$(printf '\t')" read -r t want; do
  got="$(q "select count(*) from public.\"$t\"")"
  total=$((total + got))
  [ "$got" = "$want" ] || diffs="$diffs $t(dump $want, restored $got)"
done <"$work/$base.counts.tsv"
[ -z "$diffs" ] || fail "row counts differ:$diffs"
log "every table has the rows it was dumped with ($total rows)"

# 6. a short report a person can read
echo "--- schools in the backup"
q "select s.status, s.code, s.name,
     (select count(*) from students st where st.school_id = s.id and st.status = 'active') as students,
     (select count(*) from memberships m where m.school_id = s.id) as people
   from schools s order by s.status, s.code" | awk -F '\t' '{ printf "  %-9s %-12s %-40s %6s students  %6s people\n", $1, $2, $3, $4, $5 }'

if [ "$keep" = "--keep" ]; then
  log "kept $RESTORE_DB for a look; drop it when done"
else
  admin "drop database \"$RESTORE_DB\" with (force)" >/dev/null
  log "dropped $RESTORE_DB"
fi
if [ -n "$RESTORE_HEARTBEAT_URL" ]; then curl -fsS -m 10 --retry 3 "$RESTORE_HEARTBEAT_URL" >/dev/null || log "heartbeat ping failed"; fi
log "drill passed"
