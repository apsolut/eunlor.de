# Eunlor — production image (mock/local defaults, no paid APIs)
FROM node:24-bookworm-slim AS deps
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --frozen-lockfile=false --ignore-scripts

FROM deps AS build
COPY tsconfig.json ./
COPY src ./src
RUN pnpm build

FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate \
  && apt-get update && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 eunlor \
  && useradd --system --uid 1001 --gid eunlor --home /app --shell /usr/sbin/nologin eunlor
COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --prod --frozen-lockfile=false --ignore-scripts
COPY --from=build /app/dist ./dist
COPY docker/entrypoint.sh /entrypoint.sh
COPY fixtures ./fixtures
COPY scenarios ./scenarios
COPY baselines ./baselines
RUN mkdir -p runs data && chown -R eunlor:eunlor /app && chmod 755 /entrypoint.sh
# Start as root so bind mounts can be made world-writable (no chown), then drop to UID 1001.
USER root
ENTRYPOINT ["/entrypoint.sh"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/cli/index.js", "serve", "--mock"]
