# SAB KUCH API image. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t sab-kuch-api .
# On start it applies database migrations + seeds (once each), then runs the API.
FROM node:22-alpine AS base
RUN npm install -g pnpm@9.12.0
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @sab/api...
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @sab/shared build && pnpm --filter @sab/api build

FROM base AS runtime
ENV NODE_ENV=production PORT=4000
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --prod --filter @sab/api... && pnpm store prune
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY apps/api/scripts apps/api/scripts
COPY packages/db packages/db
RUN mkdir -p /data/storage && chown -R node:node /data
USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/v1/health" >/dev/null || exit 1
CMD ["sh", "-c", "node scripts/migrate.js && exec node dist/main.js"]
