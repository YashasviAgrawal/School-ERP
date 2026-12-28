# syntax=docker/dockerfile:1.7
# The admin panel or the console for a free test copy on Render (render.yaml).
# WEB_APP picks which one: Render passes a service's variables as build arguments.
#   docker build -f infra/render/web.Dockerfile --build-arg WEB_APP=admin .
FROM node:22-alpine AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1 NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo
COPY . .
ARG WEB_APP
RUN pnpm install --frozen-lockfile --filter=school-erp --filter="@erp/$WEB_APP..."
# Next fixes the API's address when it builds; start-web.mjs puts the real one in
ENV API_URL=http://api-address.invalid
RUN case "$WEB_APP" in admin|console) ;; *) echo "WEB_APP must be admin or console" >&2; exit 1 ;; esac \
 && pnpm turbo run build --env-mode=loose --filter="@erp/$WEB_APP" \
 && mkdir -p /out \
 && cp -r "apps/$WEB_APP/.next/standalone/." /out/ \
 && cp -r "apps/$WEB_APP/.next/static" "/out/apps/$WEB_APP/.next/static" \
 && cp -r "apps/$WEB_APP/public" "/out/apps/$WEB_APP/public"

FROM node:22-alpine
WORKDIR /app
ARG WEB_APP
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 WEB_APP=$WEB_APP
COPY --from=build --chown=node:node /out ./
COPY --chown=node:node infra/render/start-web.mjs ./start-render.mjs
USER node
EXPOSE 3000
CMD ["node", "start-render.mjs"]
