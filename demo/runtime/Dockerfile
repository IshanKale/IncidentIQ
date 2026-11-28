FROM node:24-alpine
WORKDIR /app
# Install from the repository lockfile so the image gets the same pg version as local development.
COPY package.json package-lock.json ./
COPY demo/runtime/package.json ./demo/runtime/package.json
RUN npm ci --omit=dev --workspace @incidentiq/demo-runtime --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY demo/runtime/src ./demo/runtime/src
WORKDIR /app/demo/runtime
USER node
CMD ["node", "src/service.mjs"]
