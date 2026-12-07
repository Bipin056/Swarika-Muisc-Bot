FROM node:24-alpine

WORKDIR /app

RUN apk add --no-cache ffmpeg python3 py3-pip ca-certificates

COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts

COPY . .

RUN addgroup -S botgroup && adduser -S botuser -G botgroup \
    && mkdir -p database logs audio_cache \
    && chown -R botuser:botgroup /app

USER botuser

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "process.exit(0)"

CMD ["npm", "start"]
