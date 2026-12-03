FROM node:24-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY web-backend/package.json web-backend/package.json
COPY web-frontend/package.json web-frontend/package.json
RUN npm ci
COPY web-backend web-backend
RUN npm run build -w web-backend

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=4000 STORAGE_PATH=/app/storage
COPY package.json package-lock.json ./
COPY web-backend/package.json web-backend/package.json
COPY web-frontend/package.json web-frontend/package.json
RUN npm ci --omit=dev && mkdir -p /app/storage && chown node:node /app/storage
COPY --from=builder /app/web-backend/dist ./web-backend/dist
COPY web-backend/migrations ./web-backend/dist/migrations
USER node
WORKDIR /app/web-backend
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","dist/src/server.js"]
