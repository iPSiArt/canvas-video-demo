# Node 26 LTS + Alpine ffmpeg (patikrinta 2026-11-29: node v26.13.1, ffmpeg 8.1.3 su libx264).
FROM node:26-alpine

RUN apk add --no-cache ffmpeg

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js ./
COPY lib ./lib
COPY public ./public
COPY site ./site

ENV HOST=0.0.0.0 \
    PORT=8080 \
    NODE_ENV=production
EXPOSE 8080
USER node
CMD ["node", "server.js"]
