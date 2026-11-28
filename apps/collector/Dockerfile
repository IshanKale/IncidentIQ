FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/contracts ./packages/contracts
COPY apps/collector ./apps/collector
RUN npm install --workspace @incidentiq/collector --include-workspace-root
RUN npm run build -w @incidentiq/collector

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
COPY packages/contracts ./packages/contracts
COPY apps/collector/package.json ./apps/collector/package.json
RUN npm install --omit=dev --workspace @incidentiq/collector --include-workspace-root
COPY --from=build /app/apps/collector/dist ./apps/collector/dist
WORKDIR /app/apps/collector
EXPOSE 8787
CMD ["node", "dist/server.js"]
