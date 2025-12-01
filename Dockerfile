# Dockerfile optimizado para VPS con recursos limitados
FROM node:20-slim

# Instalar dependencias del sistema incluyendo yt-dlp
RUN apt-get update && apt-get install -y \
    chromium \
    ffmpeg \
    python3 \
    python3-pip \
    --no-install-recommends \
    && pip3 install --break-system-packages yt-dlp \
    && rm -rf /var/lib/apt/lists/* \
    && apt-get clean

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

WORKDIR /app

# Copiar package.json primero para cache
COPY package.json ./

# Instalar dependencias (sin dev)
RUN npm install --omit=dev --no-optional

# Copiar el resto
COPY . .

# Crear directorios necesarios
RUN mkdir -p backend/temp backend/data

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000

CMD ["node", "backend/server.js"]
