# Admin or vendor (pharmacy) web panel. Build from the repository root:
#   docker build -f apps/panel.Dockerfile --build-arg APP=admin-panel \
#     --build-arg NEXT_PUBLIC_API_URL=https://<api-domain>/v1 --build-arg NEXT_PUBLIC_WS_URL=https://<api-domain> .
# APP is admin-panel or vendor-panel. NEXT_PUBLIC_* values are baked in at build time,
# so rebuild (redeploy) the panel after the API address changes.
FROM node:22-alpine AS base
RUN npm install -g pnpm@9.12.0 --fetch-retries=6 --fetch-retry-mintimeout=15000 --fetch-timeout=300000
WORKDIR /app

FROM base AS build
ARG APP=admin-panel
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_WS_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL NEXT_TELEMETRY_DISABLED=1
COPY .npmrc pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/$APP/package.json apps/$APP/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @sab/$APP...
COPY packages/shared packages/shared
COPY apps/$APP apps/$APP
RUN test -n "$NEXT_PUBLIC_API_URL" || (echo "Set NEXT_PUBLIC_API_URL (e.g. https://api.example.com/v1)" && exit 1)
RUN pnpm --filter @sab/shared build && pnpm --filter @sab/$APP build && mv apps/$APP apps/panel

FROM base AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
COPY --from=build /app /app
USER node
WORKDIR /app/apps/panel
EXPOSE 3000
CMD ["sh", "-c", "exec node_modules/.bin/next start -H 0.0.0.0 -p ${PORT}"]
