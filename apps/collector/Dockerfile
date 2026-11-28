FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/contracts ./packages/contracts
COPY packages/telemetry ./packages/telemetry
COPY apps/collector ./apps/collector
RUN npm ci --workspace @incidentiq/collector --include-workspace-root --ignore-scripts --no-audit --no-fund
RUN npm run build -w @incidentiq/collector

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY packages/contracts ./packages/contracts
COPY packages/telemetry ./packages/telemetry
COPY apps/collector/package.json ./apps/collector/package.json
RUN npm ci --omit=dev --workspace @incidentiq/collector --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/apps/collector/dist ./apps/collector/dist
WORKDIR /app/apps/collector
USER node
EXPOSE 8787
CMD ["node", "dist/server.js"]
