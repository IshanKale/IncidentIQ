FROM node:22-alpine
WORKDIR /app
COPY demo/runtime/package.json ./package.json
RUN npm install --omit=dev
COPY demo/runtime/src ./src
USER node
CMD ["node", "src/service.mjs"]
