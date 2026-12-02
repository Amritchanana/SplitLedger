FROM node:22-bookworm-slim

ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    CHROMIUM_NO_SANDBOX=true

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        chromium \
        fonts-liberation \
        fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
COPY shared/package.json ./shared/package.json
COPY scripts/patch-whatsapp-client.cjs ./scripts/patch-whatsapp-client.cjs

RUN npm ci --include=dev

COPY . .

RUN npm run db:generate --workspace=backend \
    && npm run build:shared \
    && npm run build:backend

ENV NODE_ENV=production \
    HOST=0.0.0.0

EXPOSE 10000

CMD ["sh", "-c", "npm run db:deploy --workspace=backend && node backend/dist/index.js"]
