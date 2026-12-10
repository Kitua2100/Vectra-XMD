FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    VECTRA_CONTAINER_MODE=1 \
    VECTRA_PORT=8787 \
    VECTRA_PRIVATE_DIR=/data/private \
    VECTRA_AUTH_DIR=/data/auth

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg imagemagick webp \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY --chown=node:node . .

RUN mkdir -p /data/auth /data/private \
    && chown -R node:node /app /data \
    && chmod 0700 /data/auth /data/private

USER node

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/app/runProductionLocal.js"]
