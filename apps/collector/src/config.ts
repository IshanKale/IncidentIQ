import { z } from "zod";

export const DEV_TOKEN = "incidentiq-demo-token";

const csv = z
  .string()
  .transform((value) => value.split(",").map((item) => item.trim()).filter(Boolean));

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(0).max(65_535).default(8787),
  COLLECTOR_TOKEN: z.string().optional(),
  ALLOWED_ORIGINS: csv.default(["http://localhost:5173", "http://127.0.0.1:5173"]),
  SCENARIO_CONTROLLER_URL: z.url().optional(),
  SCENARIO_TOKEN: z.string().optional(),
  MAX_EVENTS: z.coerce.number().int().min(100).max(100_000).default(2_000),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(100_000).default(1_200)
});

export interface CollectorConfig {
  host: string;
  port: number;
  token: string;
  usingDevToken: boolean;
  allowedOrigins: string[];
  scenarioControllerUrl: string | undefined;
  scenarioToken: string;
  maxEvents: number;
  rateLimitPerMinute: number;
}

export class ConfigError extends Error {}

/**
 * Reads collector settings from the environment. Production refuses to start
 * without an explicit token so a forgotten variable never exposes ingestion
 * behind a well-known default.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): CollectorConfig {
  const values = withoutEmptyValues(env);
  // .env.example uses prefixed names; Compose passes HOST and PORT.
  const parsed = envSchema.safeParse({
    ...values,
    HOST: values.COLLECTOR_HOST ?? values.HOST,
    PORT: values.COLLECTOR_PORT ?? values.PORT
  });
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new ConfigError(`Invalid collector configuration: ${fields}`);
  }
  const config = parsed.data;
  const production = config.NODE_ENV === "production";

  if (!config.COLLECTOR_TOKEN && production) {
    throw new ConfigError("COLLECTOR_TOKEN is required when NODE_ENV=production");
  }
  if (config.COLLECTOR_TOKEN !== undefined && config.COLLECTOR_TOKEN.length < 12) {
    throw new ConfigError("COLLECTOR_TOKEN must be at least 12 characters");
  }

  return {
    host: config.HOST,
    port: config.PORT,
    token: config.COLLECTOR_TOKEN ?? DEV_TOKEN,
    usingDevToken: config.COLLECTOR_TOKEN === undefined,
    allowedOrigins: config.ALLOWED_ORIGINS,
    scenarioControllerUrl: config.SCENARIO_CONTROLLER_URL?.replace(/\/+$/u, ""),
    scenarioToken: config.SCENARIO_TOKEN ?? "",
    maxEvents: config.MAX_EVENTS,
    rateLimitPerMinute: config.RATE_LIMIT_PER_MINUTE
  };
}

function withoutEmptyValues(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "")
  );
}
