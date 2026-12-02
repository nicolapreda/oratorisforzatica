# Fase 1: installa le dipendenze (better-sqlite3 va compilato, servono python e g++)
FROM node:22-bookworm-slim AS dipendenze
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --omit=dev

# Fase 2: immagine finale, senza strumenti di compilazione
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=dipendenze /app/node_modules ./node_modules
COPY . .
RUN mkdir -p data && chown -R node:node /app
USER node
EXPOSE 3040
CMD ["node", "server.js"]
