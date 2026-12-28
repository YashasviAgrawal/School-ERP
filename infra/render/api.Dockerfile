# syntax=docker/dockerfile:1.7
# The API for a free test copy on Render (render.yaml): one container that prepares
# the database (roles, migrations, demo data), then runs the API and the worker in
# one process, because Render has no free background workers. Production uses
# infra/docker/Dockerfile. Build from the repo root:
#   docker build -f infra/render/api.Dockerfile .
FROM node:22-alpine AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo
COPY . .
# exactly the lockfile's versions; the isolated layout installs only what the API and
# the database scripts need (the workspace's flat one brings in Expo and Next.js too)
RUN pnpm install --frozen-lockfile --config.node-linker=isolated --filter=school-erp --filter="@erp/api..." --filter="@erp/db..."
RUN pnpm turbo run build --filter=@erp/api

FROM node:22-alpine
WORKDIR /repo/apps/api
ENV NODE_ENV=production PORT=4000 STORAGE_DIR=/data/files DB_DIR=/repo/packages/db
COPY --from=build --chown=node:node /repo/node_modules /repo/node_modules
COPY --from=build --chown=node:node /repo/packages /repo/packages
COPY --from=build --chown=node:node /repo/apps/api /repo/apps/api
COPY --chown=node:node infra/render/start-api.mjs ./start-render.mjs
RUN mkdir -p /data/files && chown node:node /data/files
USER node
EXPOSE 4000
CMD ["node", "start-render.mjs"]
