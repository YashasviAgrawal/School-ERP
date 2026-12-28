# syntax=docker/dockerfile:1.7
# The parents', teachers' and students' app as a web page, for the free test copy on
# Render (render.yaml). Phones get the real app from EAS builds instead.
#   docker build -f infra/render/app.Dockerfile .
FROM node:22-alpine AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1 EXPO_NO_TELEMETRY=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter=school-erp --filter="@erp/mobile..."
RUN pnpm turbo run build --filter="@erp/mobile^..."
# Expo fixes the API's address when it builds; start-app.mjs puts this page's own in
RUN cd apps/mobile && EXPO_PUBLIC_API_URL=http://app-address.invalid npx expo export --platform web --output-dir /out

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=build --chown=node:node /out ./public
COPY --chown=node:node infra/render/start-app.mjs ./start-render.mjs
USER node
EXPOSE 3000
CMD ["node", "start-render.mjs"]
