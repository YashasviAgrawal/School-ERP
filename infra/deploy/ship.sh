#!/bin/sh
# Run by the deploy workflow on its runner: copies the server's files
# (infra/deploy, infra/nginx, infra/postgres) to the server and runs deploy.sh
# there over SSH.
#
#   infra/deploy/ship.sh <production|staging> <tag> <part>...   parts: server admin console backup edge
#
#   DEPLOY_HOST, DEPLOY_USER  the server and the deploy user (in the docker group)
#   DEPLOY_SSH_KEY            that user's private key (a key used for nothing else)
#   DEPLOY_KNOWN_HOSTS        the server's host keys (ssh-keyscan, checked once by hand):
#                             the connection is refused if the server's key differs
#   ERP_HOME                  where the platform lives on the server (default /srv/school-erp)
set -eu

usage() {
  echo "usage: ship.sh <production|staging> <tag> <part>..." >&2
  exit 2
}
[ "$#" -ge 3 ] || usage
stack="$1"
tag="$2"
shift 2
case "$stack" in production | staging) ;; *) usage ;; esac
printf '%s' "$tag" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$' || {
  echo "not an image tag: $tag" >&2
  exit 2
}
edge=no
parts=""
for p in "$@"; do
  case "$p" in
    edge) edge=yes ;;
    server | admin | console | backup) parts="$parts $p" ;;
    *)
      echo "unknown part: $p" >&2
      exit 2
      ;;
  esac
done
: "${DEPLOY_HOST:?}" "${DEPLOY_USER:?}" "${DEPLOY_SSH_KEY:?}" "${DEPLOY_KNOWN_HOSTS:?}"
home="${ERP_HOME:-/srv/school-erp}"

dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" >"$dir/key"
chmod 600 "$dir/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" >"$dir/known_hosts"
ssh_="ssh -i $dir/key -o UserKnownHostsFile=$dir/known_hosts -o StrictHostKeyChecking=yes -o BatchMode=yes -o ConnectTimeout=20"
target="$DEPLOY_USER@$DEPLOY_HOST"

echo "copying the server's files to $DEPLOY_HOST:$home/infra"
$ssh_ "$target" "mkdir -p '$home/infra'"
rsync -az --delete -e "$ssh_" infra/deploy infra/nginx infra/postgres "$target:$home/infra/"

if [ "$edge" = yes ]; then
  $ssh_ "$target" "ERP_HOME='$home' '$home/infra/deploy/deploy.sh' edge"
fi
if [ -n "$parts" ]; then
  # shellcheck disable=SC2029 # expanded here on purpose: every value was checked above
  $ssh_ "$target" "ERP_HOME='$home' '$home/infra/deploy/deploy.sh' $stack $tag$parts"
fi
