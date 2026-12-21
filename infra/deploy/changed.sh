#!/bin/sh
# Which parts of the platform a range of commits changes, so a deploy builds
# and restarts only those (tech plan: "Next.js apps and the API ship separately").
#
#   infra/deploy/changed.sh <from-commit> <to-commit>     prints e.g. "server admin"
#
# Parts: server (the migrate, api and worker images, which always ship
# together), admin, console, backup, and edge (Nginx and certificates, no image).
# Anything every image is built from (the lockfile, the Dockerfile, a shared
# config) ships every image part. A <from> this checkout doesn't have (the
# first push, a force push) ships everything. The mobile app ships through EAS
# updates, not this.
set -eu

from="${1:?usage: changed.sh <from-commit> <to-commit>}"
to="${2:?usage: changed.sh <from-commit> <to-commit>}"
everything="server admin console backup edge"

if [ "$from" = "0000000000000000000000000000000000000000" ] || ! git cat-file -e "$from^{commit}" 2>/dev/null; then
  echo "$everything"
  exit 0
fi

parts=""
add() {
  for p in "$@"; do
    case " $parts " in
      *" $p "*) ;;
      *) parts="${parts:+$parts }$p" ;;
    esac
  done
}

files="$(git diff --name-only "$from" "$to")"
while IFS= read -r f; do
  case "$f" in
    apps/api/* | apps/worker/* | packages/db/*) add server ;;
    apps/admin/*) add admin ;;
    apps/console/*) add console ;;
    packages/ui/* | packages/api-client/*) add admin console ;;
    packages/contracts/*) add server admin console ;;
    packages/* | package.json | pnpm-lock.yaml | pnpm-workspace.yaml | turbo.json | .dockerignore | infra/docker/*) add server admin console backup ;;
    infra/deploy/stack.yml) add server admin console backup ;;
    infra/backup/*) add backup ;;
    infra/deploy/edge.yml | infra/deploy/edge/* | infra/nginx/proxy.conf) add edge ;;
  esac
done <<FILES
$files
FILES

# keep a fixed order, whatever order the files came in
out=""
for p in $everything; do
  case " $parts " in *" $p "*) out="${out:+$out }$p" ;; esac
done
echo "$out"
