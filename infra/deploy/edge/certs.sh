#!/bin/sh
# Certificates for the edge (Let's Encrypt), issued and renewed by the certs
# container in infra/deploy/edge.yml (the certbot/dns-route53 image):
#
#   ours           one wildcard certificate for BASE_DOMAIN, *.BASE_DOMAIN and
#                  *.staging.BASE_DOMAIN, by DNS (Route 53, through the
#                  server's instance role)
#   school domains one certificate each, by HTTP, a few minutes after a school's
#                  own domain is set in the console and its DNS points here
#
#   BASE_DOMAIN     yourerp.in (required)
#   ACME_EMAIL      where Let's Encrypt writes about expiring certificates (required)
#   EDGE_TOKEN      the production API's EDGE_TOKEN, to read the schools' domains
#                   (empty: only our own certificate)
#   EDGE_API        default http://production-api:4000
#   ACME_SERVER     another ACME directory, e.g. Let's Encrypt's staging one for a trial
#   SYNC_EVERY      seconds between looks at the schools' domains (default 300)
#   RENEW_EVERY     seconds between renewal runs (default 43200, twice a day)
#   RETRY_AFTER     seconds before trying a failed domain again (default 3600;
#                   Let's Encrypt allows 5 failures per domain an hour)
#   DNS_RECHECK     seconds before looking again at a domain whose DNS doesn't
#                   point here yet (default 600; this costs Let's Encrypt nothing)
#
# Nginx reads the certificate files per connection, so nothing needs a reload.
set -eu

: "${BASE_DOMAIN:?set BASE_DOMAIN (yourerp.in)}"
: "${ACME_EMAIL:?set ACME_EMAIL}"
EDGE_TOKEN="${EDGE_TOKEN:-}"
EDGE_API="${EDGE_API:-http://production-api:4000}"
ACME_SERVER="${ACME_SERVER:-}"
SYNC_EVERY="${SYNC_EVERY:-300}"
RENEW_EVERY="${RENEW_EVERY:-43200}"
RETRY_AFTER="${RETRY_AFTER:-3600}"
DNS_RECHECK="${DNS_RECHECK:-600}"
WEBROOT="${WEBROOT:-/var/www/certbot}"
LE_DIR="${LE_DIR:-/etc/letsencrypt}"
LIVE="$LE_DIR/live"
STATE="$LE_DIR/erp"

log() {
  msg="$(printf '%s' "$*" | sed 's/\\/\\\\/g; s/"/\\"/g')"
  printf '{"time":"%s","job":"certs","msg":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$msg"
}
certbot_() {
  if [ -n "$ACME_SERVER" ]; then
    certbot "$@" --server "$ACME_SERVER"
  else
    certbot "$@"
  fi
}
trap 'log "stopping"; exit 0' TERM INT

mkdir -p "$WEBROOT/.well-known/acme-challenge" "$STATE/failed" "$STATE/waiting"
# a file only this server serves, to see whether a domain's DNS points here yet
probe="$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
printf '%s' "$probe" >"$WEBROOT/.well-known/acme-challenge/erp-probe"

ours() {
  certbot_ certonly --non-interactive --agree-tos -m "$ACME_EMAIL" --keep-until-expiring \
    --dns-route53 --cert-name "$BASE_DOMAIN" \
    -d "$BASE_DOMAIN" -d "*.$BASE_DOMAIN" -d "*.staging.$BASE_DOMAIN" >/dev/null &&
    log "our certificate is in place ($BASE_DOMAIN, *.$BASE_DOMAIN, *.staging.$BASE_DOMAIN)"
}

# a plain lower-case domain outside ours (anything else is skipped, never passed to certbot)
school_domain() {
  printf '%s' "$1" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$' || return 1
  case "$1" in "$BASE_DOMAIN" | *".$BASE_DOMAIN") return 1 ;; esac
  return 0
}

# true when the marker file is younger than the given seconds
recent() { [ -f "$1" ] && [ $(($(date +%s) - $(cat "$1"))) -lt "$2" ]; }

one() {
  d="$1"
  [ -f "$LIVE/$d/fullchain.pem" ] && return 0
  recent "$STATE/failed/$d" "$RETRY_AFTER" && return 0
  recent "$STATE/waiting/$d" "$DNS_RECHECK" && return 0
  now="$(date +%s)"
  if [ "$(wget -qO- -T 10 "http://$d/.well-known/acme-challenge/erp-probe" 2>/dev/null)" != "$probe" ]; then
    [ -f "$STATE/waiting/$d" ] || log "waiting for $d to point at this server (its DNS)"
    echo "$now" >"$STATE/waiting/$d"
    return 0
  fi
  if certbot_ certonly --non-interactive --agree-tos -m "$ACME_EMAIL" --keep-until-expiring \
    --webroot -w "$WEBROOT" --cert-name "$d" -d "$d" >/dev/null; then
    rm -f "$STATE/failed/$d" "$STATE/waiting/$d"
    log "issued a certificate for $d"
  else
    echo "$now" >"$STATE/failed/$d"
    log "FAILED: a certificate for $d (trying again in ${RETRY_AFTER}s)"
  fi
}

schools() {
  [ -n "$EDGE_TOKEN" ] || return 0
  json="$(wget -qO- -T 10 --header "X-Edge-Token: $EDGE_TOKEN" "$EDGE_API/api/v2/internal/custom-domains" 2>/dev/null)" || {
    log "can't read the schools' domains from $EDGE_API (is production running?)"
    return 0
  }
  list="$(printf '%s' "$json" | python3 -c 'import json, sys; print("\n".join(json.load(sys.stdin)["domains"]))' 2>/dev/null)" || {
    log "FAILED: the schools' domains came back unreadable"
    return 0
  }
  # a name that isn't a plain domain is noted once, when the list changes
  same=0
  [ -f "$STATE/domains" ] && [ "$(cat "$STATE/domains")" = "$list" ] && same=1
  printf '%s\n' "$list" >"$STATE/domains"
  while IFS= read -r d; do
    [ -n "$d" ] || continue
    if school_domain "$d"; then
      one "$d"
    elif [ "$same" = 0 ]; then
      log "skipping \"$d\" (not a plain domain outside $BASE_DOMAIN)"
    fi
  done <<LIST
$list
LIST
}

# a certificate no school uses any more stays until removed by hand (it fails to renew once its DNS moves)
unused() {
  [ -f "$STATE/domains" ] || return 0
  for dir in "$LIVE"/*/; do
    [ -d "$dir" ] || continue
    name="$(basename "$dir")"
    [ "$name" = "$BASE_DOMAIN" ] && continue
    grep -qxF "$name" "$STATE/domains" || log "no school uses $name now; remove it with: certbot delete --cert-name $name"
  done
}

ours || log "FAILED: our certificate (check the instance role's Route 53 access); retrying at the next renewal"
last_renew="$(date +%s)"
while :; do
  schools
  now="$(date +%s)"
  if [ $((now - last_renew)) -ge "$RENEW_EVERY" ]; then
    ours || true
    if certbot_ renew --non-interactive >/dev/null; then log "renewal run done"; else log "FAILED: some certificates didn't renew (see above)"; fi
    unused
    last_renew="$now"
  fi
  sleep "$SYNC_EVERY" &
  wait $! || true
done
