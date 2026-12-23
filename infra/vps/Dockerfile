# Build context: the repository root (see compose.yml).
# Node 24 (npm 11): the lock file is not accepted by the npm that ships with Node 22.
FROM node:24-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Web bundle plus `wrangler deploy --dry-run`: the same Worker bundle Cloudflare would receive.
RUN WRANGLER_SEND_METRICS=false npm run build
# Runtime dependencies: only Miniflare (workerd), at the version locked by the project.
RUN mkdir /runtime && cd /runtime && npm install --no-audit --no-fund \
  "miniflare@$(node -p "require('/src/node_modules/miniflare/package.json').version")"

FROM node:24-bookworm-slim
# workerd verifies outbound TLS (SMTP, payments, geocoding) against the system certificates.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /runtime/node_modules ./node_modules
COPY --from=build /src/dist ./dist
COPY --from=build /src/web/dist ./web/dist
COPY infra/vps/server.mjs ./server.mjs
RUN mkdir /data && chown node:node /data
USER node
ENV PORT=3000 DATA_DIR=/data NODE_ENV=production
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.mjs"]
