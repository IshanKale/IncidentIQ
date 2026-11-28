import test from "node:test";
import assert from "node:assert/strict";
import { createController } from "./controller.mjs";

test("scenario injection and recovery are constrained", () => {
  const controller = createController("secret");
  assert.equal(controller.authorized("wrong"), false);
  assert.equal(controller.inject("database-outage").status, 202);
  assert.equal(controller.state().active, "database-outage");
  assert.equal(controller.recover("reset-latency", "payments").status, 403);
  assert.equal(controller.recover("restore-dependency", "database").status, 200);
  assert.equal(controller.state().active, "none");
});
