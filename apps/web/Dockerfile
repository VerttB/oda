FROM node:22-alpine AS base
ARG PNPM_VERSION=11.7.0
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare "pnpm@${PNPM_VERSION}" --activate

FROM base AS production-dependencies
WORKDIR /app
ENV CI=true
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json ./apps/web/
COPY shared/shared-types/package.json ./shared/shared-types/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @oda/web... install --prod --frozen-lockfile

FROM base AS build
WORKDIR /app
ENV CI=true

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json ./apps/web/
COPY shared/shared-types/package.json ./shared/shared-types/

RUN pnpm config set package-import-method copy
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @oda/web... install --frozen-lockfile

COPY shared/shared-types/ ./shared/shared-types/
COPY apps/web/ ./apps/web/

ARG VITE_PUBLIC_BASE_URL=http://localhost:3000
ENV VITE_PUBLIC_BASE_URL=$VITE_PUBLIC_BASE_URL
RUN pnpm --filter @oda/web... build

FROM node:22-alpine AS prod
ENV NODE_ENV=production
ENV PORT=4000
WORKDIR /app/apps/web

COPY --from=production-dependencies --chown=node:node /app/node_modules /app/node_modules
COPY --from=production-dependencies --chown=node:node /app/apps/web/node_modules ./node_modules
COPY --from=production-dependencies --chown=node:node /app/shared/shared-types/node_modules /app/shared/shared-types/node_modules
COPY --from=build --chown=node:node /app/shared/shared-types/package.json /app/shared/shared-types/package.json
COPY --from=build --chown=node:node /app/shared/shared-types/dist /app/shared/shared-types/dist
COPY --from=build --chown=node:node /app/apps/web/package.json ./package.json
COPY --from=build --chown=node:node /app/apps/web/dist ./dist
COPY --from=build --chown=node:node /app/apps/web/server.mjs ./server.mjs

USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz',{signal:AbortSignal.timeout(2000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
