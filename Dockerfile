FROM node:24-alpine

WORKDIR /app

RUN apk add --no-cache ffmpeg python3 py3-pip ca-certificates

COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm rebuild youtube-dl-exec

COPY . .

RUN addgroup -S botgroup && adduser -S botuser -G botgroup \
    && mkdir -p database logs audio_cache \
    && chown -R botuser:botgroup /app

USER botuser

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "const p=process.env.PORT||process.env.WEB_PORT||3000;fetch('http://127.0.0.1:'+p+'/health').then(r=>process.exit(r.status===200||r.status===503?0:1)).catch(()=>process.exit(1))"

CMD ["node", "index.js"]
