import { describe, expect, it } from "vitest";
import { ConfigError, DEV_TOKEN, loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("uses the development token only outside production", () => {
    const config = loadConfig({ NODE_ENV: "development" });
    expect(config.token).toBe(DEV_TOKEN);
    expect(config.usingDevToken).toBe(true);
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(ConfigError);
  });

  it("rejects short tokens and malformed URLs", () => {
    expect(() => loadConfig({ COLLECTOR_TOKEN: "short" })).toThrow("at least 12");
    expect(() => loadConfig({ SCENARIO_CONTROLLER_URL: "not a url" })).toThrow("SCENARIO_CONTROLLER_URL");
  });

  it("reads prefixed .env names before the Compose names", () => {
    const config = loadConfig({
      COLLECTOR_HOST: "0.0.0.0",
      HOST: "127.0.0.1",
      COLLECTOR_PORT: "9000",
      COLLECTOR_TOKEN: "a-long-enough-token",
      ALLOWED_ORIGINS: "http://a.test, http://b.test,,",
      SCENARIO_CONTROLLER_URL: "http://scenarios:8790/"
    });
    expect(config).toMatchObject({
      host: "0.0.0.0",
      port: 9000,
      usingDevToken: false,
      allowedOrigins: ["http://a.test", "http://b.test"],
      scenarioControllerUrl: "http://scenarios:8790"
    });
  });

  it("treats empty variables as unset", () => {
    expect(loadConfig({ COLLECTOR_TOKEN: "", PORT: "" })).toMatchObject({ token: DEV_TOKEN, port: 8787 });
  });
});
