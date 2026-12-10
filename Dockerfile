# Vectra-XMD multi-user production container.
# Credentials and private account state are mounted at runtime, never copied into this image.
FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    HOME=/tmp \
    VECTRA_PORT=8787

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg imagemagick webp \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
    && npm cache clean --force

COPY --chown=node:node . .

RUN mkdir -p /app/auth /app/private \
    && chown node:node /app/auth /app/private

USER node

EXPOSE 8787

STOPSIGNAL SIGTERM

CMD ["node", "src/app/runProductionLocal.js"]
