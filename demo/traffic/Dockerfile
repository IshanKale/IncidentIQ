FROM node:24-alpine
WORKDIR /app
COPY demo/traffic/package.json ./package.json
COPY demo/traffic/src ./src
USER node
CMD ["node", "src/traffic.mjs"]
