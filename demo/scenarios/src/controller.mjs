import { timingSafeEqual } from "node:crypto";

export const scenarios = new Set(["none", "database-outage", "payment-latency", "payment-config", "dependency-failure"]);

export function createController(expectedToken) {
  let active = "none";
  return {
    authorized(supplied) {
      if (typeof supplied !== "string") return false;
      const left = Buffer.from(supplied);
      const right = Buffer.from(expectedToken);
      return left.length === right.length && timingSafeEqual(left, right);
    },
    state() { return { active }; },
    inject(scenario) {
      if (!scenarios.has(scenario) || scenario === "none") return { ok: false, status: 400 };
      active = scenario;
      return { ok: true, status: 202, value: { status: "injected", scenario } };
    },
    recover(action, target) {
      const allowed = (
        (active === "database-outage" && ["restore-dependency", "restore-service"].includes(action) && target === "database") ||
        (["payment-latency", "payment-config"].includes(active) && ["reset-latency", "clear-config-failure", "restore-service"].includes(action) && target === "payments") ||
        (active === "dependency-failure" && ["restore-dependency", "restore-service"].includes(action) && target === "inventory")
      );
      if (!allowed) return { ok: false, status: 403 };
      active = "none";
      return { ok: true, status: 200, value: { status: "recovered", target } };
    }
  };
}
