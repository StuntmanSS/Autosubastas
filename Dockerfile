# Multi-stage Dockerfile para TURBO / Alternativa B (Node 24 LTS + bun.lock congelado)
# Conserva bun.lock como único lockfile sin introducir package-lock.json.

# 1. Instalación determinista completa de dependencias para compilación
FROM oven/bun:1-slim AS deps-builder
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# 2. Compilación independiente de frontend (dist/) y backend (dist-server/server.mjs) en Node 24 LTS
FROM node:24-slim AS builder
WORKDIR /app
COPY --from=deps-builder /app/node_modules ./node_modules
COPY . .
RUN npm run build

# 3. Instalación determinista exclusiva de dependencias de producción desde bun.lock
FROM oven/bun:1-slim AS deps-prod
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# 4. Imagen final de runtime Node 24 LTS sin privilegios
FROM node:24-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=deps-prod --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/dist-server ./dist-server
COPY --chown=node:node package.json ./

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '3000') + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist-server/server.mjs"]
