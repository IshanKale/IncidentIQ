import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";
import { ConfigError, loadConfig } from "./config.js";

// Local development reads the repository's .env so `npm run dev` shares one
// token with the web app. Containers receive their variables from Compose.
const rootEnv = fileURLToPath(new URL("../../../.env", import.meta.url));
if (process.env.NODE_ENV !== "production" && existsSync(rootEnv)) process.loadEnvFile(rootEnv);

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
}

const { app } = await buildApp({
  ...config,
  logger: { level: process.env.LOG_LEVEL ?? "info" }
});

if (config.usingDevToken) {
  app.log.warn("COLLECTOR_TOKEN is not set; using the public development token. Set it before exposing the collector.");
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "Shutting down collector");
  await app.close();
  process.exit(0);
};
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
