import test from "node:test";
import assert from "node:assert/strict";
import { checkout, config } from "./traffic.mjs";

test("config falls back to safe defaults", () => {
  assert.equal(config({}).intervalMs, 1_000);
  assert.equal(config({ TRAFFIC_INTERVAL_MS: "5" }).intervalMs, 1_000);
  assert.equal(config({ TRAFFIC_INTERVAL_MS: "250" }).intervalMs, 250);
});

test("checkout classifies outcomes without throwing", async () => {
  const respond = (status) => async () => new Response("{}", { status });
  assert.equal(await checkout("http://x", 100, respond(200)), "ok");
  assert.equal(await checkout("http://x", 100, respond(503)), "http_503");
  assert.equal(await checkout("http://x", 100, async () => { throw new TypeError("fetch failed"); }), "unreachable");
  const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
  assert.equal(await checkout("http://x", 100, async () => { throw timeout; }), "timeout");
});
