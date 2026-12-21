#!/bin/sh
# Nightly backup of the whole database (tech plan: "a nightly pg_dump copied to
# an S3 bucket in a second region, kept 90 days").
#
#   BACKUP_DATABASE_URL   postgresql://erp_backup:<password>@<host>:5432/erp  (required)
#   BACKUP_S3_URI         s3://<bucket-in-another-region>/pg  (empty: keep the dump on this machine only)
#   BACKUP_DIR            where dumps are written first (default /backups)
#   BACKUP_KEEP_LOCAL     how many dumps to keep on this machine (default 3)
#   BACKUP_HEARTBEAT_URL  pinged after a good backup; a missed ping alerts (optional)
#
# The dump runs as erp_backup, which reads every row through its own read-only
# policy. Before dumping, the script checks that every school table has that
# policy: without it a table would be dumped empty, silently. After dumping it
# counts the rows in the file and compares them with the live tables, so a
# backup that lost a table fails loudly instead of being uploaded.
set -eu

: "${BACKUP_DATABASE_URL:?set BACKUP_DATABASE_URL (the erp_backup role)}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_KEEP_LOCAL="${BACKUP_KEEP_LOCAL:-3}"
BACKUP_S3_URI="${BACKUP_S3_URI:-}"
BACKUP_HEARTBEAT_URL="${BACKUP_HEARTBEAT_URL:-}"

log() { printf '{"time":"%s","job":"backup","msg":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() {
  log "FAILED: $*"
  exit 1
}

stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
day="$(date -u +%Y/%m/%d)"
mkdir -p "$BACKUP_DIR"
dump="$BACKUP_DIR/erp-$stamp.dump"
counts="$BACKUP_DIR/erp-$stamp.counts.tsv"
q() { psql "$BACKUP_DATABASE_URL" -X -A -t -v ON_ERROR_STOP=1 -c "$1"; }

# 1. every school table must be readable in full by this role
missing="$(q "select string_agg(c.relname, ', ' order by c.relname) from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attname = 'school_id' and not a.attisdropped
  where n.nspname = 'public' and c.relkind in ('r','p') and not exists (
    select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'backup_read_all')")" || fail "can't reach the database"
[ -z "$missing" ] || fail "no backup_read_all policy on: $missing (run: select erp_secure_school_tables(); as the owner)"

# 2. the dump: custom format (compressed; pg_restore can pick single tables), rows as this role sees them
log "dumping to $dump"
pg_dump --format=custom --compress=6 --enable-row-security --file="$dump" "$BACKUP_DATABASE_URL" || fail "pg_dump"
pg_restore --list "$dump" >/dev/null || fail "the dump can't be read back"

# 3. rows per table in the file (COPY blocks), compared with the live tables
pg_restore --data-only --file=- "$dump" | awk '
  /^COPY / { t = $2; sub(/^public\./, "", t); gsub(/"/, "", t); n = 0; inside = 1; next }
  inside && /^\\\.$/ { print t "\t" n; inside = 0; next }
  inside { n++ }' | sort >"$counts"
tables="$(wc -l <"$counts" | tr -d ' ')"
[ "$tables" -gt 0 ] || fail "no table data in the dump"
empty_but_live=""
while IFS="$(printf '\t')" read -r t n; do
  [ "$n" = "0" ] || continue
  live="$(q "select count(*) from public.\"$t\"")"
  [ "$live" = "0" ] || empty_but_live="$empty_but_live $t($live)"
done <"$counts"
[ -z "$empty_but_live" ] || fail "empty in the dump but not in the database:$empty_but_live"
rows="$(awk -F '\t' '{ s += $2 } END { print s + 0 }' "$counts")"
size="$(du -h "$dump" | cut -f1)"
(cd "$BACKUP_DIR" && sha256sum "$(basename "$dump")" "$(basename "$counts")" >"erp-$stamp.sha256")
log "dump ok: $tables tables, $rows rows, $size"

# 4. off this machine, to the bucket in the second region (its lifecycle rule keeps 90 days)
if [ -n "$BACKUP_S3_URI" ]; then
  dest="${BACKUP_S3_URI%/}/$day"
  for f in "$dump" "$counts" "$BACKUP_DIR/erp-$stamp.sha256"; do
    aws s3 cp --only-show-errors --storage-class STANDARD_IA "$f" "$dest/$(basename "$f")" || fail "upload of $(basename "$f")"
  done
  log "uploaded to $dest"
else
  log "BACKUP_S3_URI is empty: the dump stays on this machine only"
fi

# 5. keep the newest few on this machine
# (names carry the UTC time, so newest sorts last)
find "$BACKUP_DIR" -maxdepth 1 -name 'erp-*.dump' | sort -r | tail -n +"$((BACKUP_KEEP_LOCAL + 1))" | while read -r old; do
  base="${old%.dump}"
  rm -f "$old" "$base.counts.tsv" "$base.sha256"
done

if [ -n "$BACKUP_HEARTBEAT_URL" ]; then curl -fsS -m 10 --retry 3 "$BACKUP_HEARTBEAT_URL" >/dev/null || log "heartbeat ping failed"; fi
log "done"
