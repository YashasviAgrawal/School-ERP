#!/bin/sh
# Ships a build to one stack on this server, or updates the edge. The deploy
# workflow (.github/workflows/deploy.yml) runs it over SSH; run it by hand for
# a rollback or to look around.
#
#   deploy.sh <production|staging> <tag> <part>...   parts: server admin console backup, or all
#   deploy.sh <production|staging> rollback          the parts' tags from before the last deploy
#   deploy.sh <production|staging> status            which build of each part runs, and its state
#   deploy.sh <production|staging> restart           the same builds with changed settings files
#   deploy.sh <production|staging> first-admin <email> "<name>"   the console's first super admin
#   deploy.sh edge                                   Nginx and the certificates job (edge.yml)
#
# Shipping: log in to ECR, pull the new images, run the migrations (server),
# restart only the parts named and wait until each is healthy; the API must
# answer /api/v2/health with status ok and the new version. If a part doesn't
# come up, every part named goes back to the build it had and the script
# fails. Migrations are not undone, so write them to work with the previous
# build too (add a column and ship; drop the old one in a later release).
#
#   ERP_HOME        /srv/school-erp, holding <stack>.env, <stack>.app.env,
#                   edge.env, the <stack>.tags this script keeps, and infra/
#   HEALTH_TIMEOUT  seconds to wait for each part to be healthy (default 180)
#   SETTLE          seconds a part without a health check (worker, backup)
#                   must keep running without a restart (default 15)
set -eu

ERP_HOME="${ERP_HOME:-/srv/school-erp}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-180}"
SETTLE="${SETTLE:-15}"
here="$(cd "$(dirname "$0")" && pwd)"
export ERP_HOME

log() {
  msg="$(printf '%s' "$*" | sed 's/\\/\\\\/g; s/"/\\"/g')"
  printf '{"time":"%s","job":"deploy","msg":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$msg"
}
fail() {
  log "FAILED: $*"
  exit 1
}
usage() {
  sed -n '6,11p' "$0" | sed 's/^#   //' >&2
  exit 2
}

# KEY's value in an env file (the last one wins, as in Compose)
setting() { sed -n "s/^$1=//p" "$2" | tail -n 1; }

# one deploy at a time on this server
lock() {
  mkdir "$ERP_HOME/.deploy.lock" 2>/dev/null || fail "another deploy is running (or one was killed: remove $ERP_HOME/.deploy.lock)"
  trap 'rmdir "$ERP_HOME/.deploy.lock" 2>/dev/null || true' EXIT
}

network() { docker network inspect erp-edge >/dev/null 2>&1 || docker network create erp-edge >/dev/null; }

ecr_login() {
  registry="$1"
  region="$2"
  aws ecr get-login-password --region "$region" | docker login --username AWS --password-stdin "$registry" >/dev/null ||
    fail "can't log in to $registry (does the server's instance role allow ECR pulls?)"
}

# CloudWatch keeps each log group 30 days (tech plan: "kept 30 days")
retention() {
  aws logs create-log-group --region "$2" --log-group-name "$1" >/dev/null 2>&1 || true
  aws logs put-retention-policy --region "$2" --log-group-name "$1" --retention-in-days 30 >/dev/null 2>&1 ||
    log "couldn't set 30-day retention on $1 (does the instance role allow logs:PutRetentionPolicy?)"
}

# ---- the edge ----------------------------------------------------------------
edge() {
  envf="$ERP_HOME/edge.env"
  [ -f "$envf" ] || fail "no $envf (start from infra/deploy/edge.env.example)"
  ec() { docker compose -p erp-edge -f "$here/edge.yml" --env-file "$envf" "$@"; }
  lock
  network
  retention /school-erp/edge "$(setting AWS_REGION "$envf")"
  ec pull --quiet
  # check the settings in a throwaway container first, so a mistake never reaches the running Nginx
  out="$(ec run --rm --no-deps -T nginx nginx -t 2>&1)" || {
    printf '%s\n' "$out" >&2
    fail "the edge's Nginx settings don't pass nginx -t; nothing was changed"
  }
  ec up -d --remove-orphans
  # the template is filled in when the container starts; do it again for a running one, then reload
  ec exec -T nginx sh -c '/docker-entrypoint.d/20-envsubst-on-templates.sh >/dev/null && nginx -t -q && nginx -s reload' ||
    fail "Nginx didn't take the new settings"
  # a changed certs.sh is read when the job starts
  ec restart certs >/dev/null
  log "the edge is up to date"
}

# ---- a stack -------------------------------------------------------------------
stack="${1:-}"
[ -n "$stack" ] || usage
if [ "$stack" = "edge" ]; then
  edge
  exit 0
fi
case "$stack" in production | staging) ;; *) usage ;; esac
what="${2:-}"
[ -n "$what" ] || usage
shift 2

envf="$ERP_HOME/$stack.env"
[ -f "$envf" ] || fail "no $envf (start from infra/deploy/stack.env.example)"
[ -f "$ERP_HOME/$stack.app.env" ] || fail "no $ERP_HOME/$stack.app.env (start from infra/deploy/stack.app.env.example)"
cur="$ERP_HOME/$stack.tags"
prev="$ERP_HOME/$stack.tags.prev"
next="$ERP_HOME/$stack.tags.next"
[ -f "$cur" ] || : >"$cur"
export STACK="$stack"
TAGS="$cur"
sc() { docker compose -p "erp-$stack" -f "$here/stack.yml" --env-file "$envf" --env-file "$TAGS" "$@"; }

key_of() {
  case "$1" in
    server) echo SERVER_TAG ;;
    admin) echo ADMIN_TAG ;;
    console) echo CONSOLE_TAG ;;
    backup) echo BACKUP_TAG ;;
    *) return 1 ;;
  esac
}
services_of() {
  case "$1" in
    server) echo "api worker" ;;
    *) echo "$1" ;;
  esac
}
set_tag() { # file key value
  grep -v "^$2=" "$1" >"$1.tmp" || true
  echo "$2=$3" >>"$1.tmp"
  mv "$1.tmp" "$1"
}
all_tagged() { # file: every part has a build
  for k in SERVER_TAG ADMIN_TAG CONSOLE_TAG BACKUP_TAG; do
    [ -n "$(setting "$k" "$1")" ] || return 1
  done
}

# a part is up when Docker calls it healthy (api, admin, console have checks),
# or, without a check, when it keeps running for SETTLE seconds without a restart
up_and_healthy() {
  for svc in "$@"; do
    id="$(sc ps -q "$svc")"
    [ -n "$id" ] || {
      log "$svc isn't running"
      return 1
    }
    deadline=$(($(date +%s) + HEALTH_TIMEOUT))
    while :; do
      st="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")"
      case "$st" in
        healthy) break ;;
        running)
          sleep "$SETTLE"
          [ "$(docker inspect -f '{{.State.Status}} {{.RestartCount}}' "$id")" = "running 0" ] && break
          log "$svc keeps restarting"
          return 1
          ;;
        starting) ;;
        *)
          log "$svc is $st"
          return 1
          ;;
      esac
      [ "$(date +%s)" -lt "$deadline" ] || {
        log "$svc wasn't healthy after ${HEALTH_TIMEOUT}s"
        return 1
      }
      sleep 3
    done
    if [ "$svc" = api ]; then
      want="$(setting SERVER_TAG "$TAGS")"
      h="$(sc exec -T api wget -qO- http://127.0.0.1:4000/api/v2/health 2>/dev/null || true)"
      case "$h" in
        *'"status":"ok"'*'"version":"'"$want"'"'*) ;;
        *)
          log "the API's health answer isn't ok for build $want: $h"
          return 1
          ;;
      esac
    fi
  done
}

case "$what" in
  status)
    log "builds: $(tr '\n' ' ' <"$cur")"
    sc ps --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}'
    exit 0
    ;;
  restart)
    all_tagged "$cur" || fail "nothing has been deployed to $stack yet"
    lock
    ecr_login "$(setting ECR_REGISTRY "$envf")" "$(setting AWS_REGION "$envf")"
    base="redis"
    case ",$(setting COMPOSE_PROFILES "$envf")," in *,local-db,*) base="postgres redis" ;; esac
    # shellcheck disable=SC2086 # a list of service names
    sc up -d --wait $base >/dev/null
    # Compose recreates only the containers whose settings changed
    sc up -d --no-deps api worker admin console backup
    up_and_healthy api worker admin console backup || fail "not every part is healthy after the restart (docker compose -p erp-$stack logs)"
    log "$stack runs with the current settings"
    exit 0
    ;;
  first-admin)
    [ "$#" -ge 2 ] || usage
    all_tagged "$cur" || fail "deploy every part to $stack first"
    ecr_login "$(setting ECR_REGISTRY "$envf")" "$(setting AWS_REGION "$envf")"
    # refuses while an active super admin exists; prints the password and key once
    sc run --rm -T first-admin "$@" || fail "no super admin added"
    exit 0
    ;;
  rollback)
    if ! [ -f "$prev" ] || ! all_tagged "$prev"; then fail "no earlier deploy to go back to"; fi
    lock
    ecr_login "$(setting ECR_REGISTRY "$envf")" "$(setting AWS_REGION "$envf")"
    log "going back to: $(tr '\n' ' ' <"$prev")"
    cp "$cur" "$next"
    cp "$prev" "$cur"
    mv "$next" "$prev"
    sc pull --quiet api worker admin console backup
    sc up -d --no-deps api worker admin console backup
    up_and_healthy api worker admin console backup || fail "rolled back, but not every part is healthy (docker compose -p erp-$stack logs)"
    log "rolled back; run rollback again to return to the newer builds"
    exit 0
    ;;
esac

tag="$what"
printf '%s' "$tag" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$' || fail "not an image tag: $tag"
[ "$#" -gt 0 ] || usage
parts=""
for p in "$@"; do
  if [ "$p" = all ]; then
    parts="server admin console backup"
    break
  fi
  key_of "$p" >/dev/null || fail "unknown part: $p (server admin console backup, or all)"
  parts="${parts:+$parts }$p"
done
services=""
for p in $parts; do services="${services:+$services }$(services_of "$p")"; done

lock
registry="$(setting ECR_REGISTRY "$envf")"
region="$(setting AWS_REGION "$envf")"
[ -n "$registry" ] && [ -n "$region" ] || fail "set ECR_REGISTRY and AWS_REGION in $envf"
log "shipping $tag to $stack: $parts"
ecr_login "$registry" "$region"
network
retention "/school-erp/$stack" "$region"

cp "$cur" "$next"
for p in $parts; do set_tag "$next" "$(key_of "$p")" "$tag"; done
all_tagged "$next" || {
  rm -f "$next"
  fail "the first deploy to $stack must ship every part (all)"
}

TAGS="$next"
pulls="$services"
case " $parts " in *" server "*) pulls="migrate $pulls" ;; esac
# shellcheck disable=SC2086 # a list of service names
sc pull --quiet $pulls || {
  rm -f "$next"
  fail "couldn't pull build $tag (did the workflow push it?)"
}

# the databases first (staging's own Postgres, and Redis)
base="redis"
case ",$(setting COMPOSE_PROFILES "$envf")," in *,local-db,*) base="postgres redis" ;; esac
# shellcheck disable=SC2086
sc up -d --wait $base >/dev/null

case " $parts " in
  *" server "*)
    log "running the migrations"
    sc run --rm migrate || {
      rm -f "$next"
      fail "the migrations failed; nothing was restarted"
    }
    ;;
esac

cp "$cur" "$prev"
mv "$next" "$cur"
TAGS="$cur"
log "restarting: $services"
# shellcheck disable=SC2086
sc up -d --no-deps $services
# shellcheck disable=SC2086
if ! up_and_healthy $services; then
  if all_tagged "$prev"; then
    log "going back to the earlier builds for: $parts"
    cp "$prev" "$cur"
    # shellcheck disable=SC2086
    sc up -d --no-deps $services
    # shellcheck disable=SC2086
    up_and_healthy $services || log "still not healthy after going back (docker compose -p erp-$stack logs)"
    fail "build $tag didn't come up on $stack; back on the earlier builds for: $parts"
  fi
  fail "build $tag didn't come up on $stack, and there is no earlier build to go back to"
fi

docker image prune -af --filter "until=168h" >/dev/null 2>&1 || true
log "$stack runs $tag for: $parts"
