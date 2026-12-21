# syntax=docker/dockerfile:1.7
# One Dockerfile, one image per part (build with --target):
#   migrate       applies migrations and row-level security (owner role)
#   api, worker   NestJS API and the BullMQ worker (same code)
#   admin, console  Next.js standalone servers
# Build from the repo root: docker build -f infra/docker/Dockerfile --target api .

ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1 NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo

# ---- build everything once -------------------------------------------------
FROM base AS build
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
# error reports from the admin panel and console (Sentry DSN; empty: off) are baked in at build time
ARG NEXT_PUBLIC_SENTRY_DSN=""
ARG NEXT_PUBLIC_APP_VERSION=""
RUN pnpm turbo run build --filter=@erp/api --filter=@erp/worker --filter=@erp/admin --filter=@erp/console
# self-contained production folders (only runtime dependencies)
RUN pnpm --filter=@erp/api --prod deploy --legacy /out/api \
 && pnpm --filter=@erp/worker --prod deploy --legacy /out/worker

# ---- database migrations (run once per deploy, as the owner role) ----------
FROM build AS migrate
ENV NODE_ENV=production
CMD ["pnpm", "--filter", "@erp/db", "run", "migrate"]

# ---- API -------------------------------------------------------------------
FROM ${NODE_IMAGE} AS api
WORKDIR /app
ENV NODE_ENV=production PORT=4000
COPY --from=build --chown=node:node /out/api ./
# the files volume (local storage driver) must be writable by the app user
RUN mkdir -p /data/files && chown node:node /data/files
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4000/api/v2/health || exit 1
CMD ["node", "dist/main.js"]

# ---- worker ----------------------------------------------------------------
FROM ${NODE_IMAGE} AS worker
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /out/worker ./
RUN mkdir -p /data/files && chown node:node /data/files
USER node
CMD ["node", "dist/main.js"]

# ---- admin panel -----------------------------------------------------------
FROM ${NODE_IMAGE} AS admin
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/admin/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/admin/.next/static ./apps/admin/.next/static
COPY --from=build --chown=node:node /repo/apps/admin/public ./apps/admin/public
USER node
EXPOSE 3000
CMD ["node", "apps/admin/server.js"]

# ---- platform console ------------------------------------------------------
FROM ${NODE_IMAGE} AS console
WORKDIR /app
ENV NODE_ENV=production PORT=3001 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/console/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/console/.next/static ./apps/console/.next/static
COPY --from=build --chown=node:node /repo/apps/console/public ./apps/console/public
USER node
EXPOSE 3001
CMD ["node", "apps/console/server.js"]

# ---- nightly backup and the quarterly restore drill (infra/backup) ---------
# Its own small image: the Postgres 16 client (pg_dump must not be older than
# the server), the AWS CLI for the second-region bucket, and busybox crond.
FROM postgres:16-alpine AS backup
RUN apk add --no-cache aws-cli curl tzdata
ENV TZ=Asia/Kolkata BACKUP_DIR=/backups
COPY --chmod=755 infra/backup/backup.sh infra/backup/restore-check.sh /usr/local/bin/
COPY infra/backup/crontab /etc/crontabs/root
VOLUME /backups
ENTRYPOINT []
CMD ["crond", "-f", "-l", "8"]
