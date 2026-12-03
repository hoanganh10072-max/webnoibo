FROM node:24-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 API_INTERNAL_URL=http://api:4000
ARG NEXT_PUBLIC_API_PREFIX=/api
ENV NEXT_PUBLIC_API_PREFIX=${NEXT_PUBLIC_API_PREFIX}
COPY package.json package-lock.json ./
COPY web-backend/package.json web-backend/package.json
COPY web-frontend/package.json web-frontend/package.json
RUN npm ci
COPY web-frontend web-frontend
RUN mkdir -p web-frontend/public && npm run build -w web-frontend

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
COPY --from=builder --chown=node:node /app/web-frontend/.next/standalone ./
COPY --from=builder --chown=node:node /app/web-frontend/.next/static ./web-frontend/.next/static
COPY --from=builder --chown=node:node /app/web-frontend/public ./web-frontend/public
USER node
EXPOSE 3000
CMD ["node","web-frontend/server.js"]
