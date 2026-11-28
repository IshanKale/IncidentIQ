import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import pg from "pg";

const service = process.env.SERVICE_NAME ?? "gateway";
const port = Number(process.env.PORT ?? 4100);
const collectorUrl = process.env.COLLECTOR_URL ?? "http://collector:8787";
const collectorToken = process.env.COLLECTOR_TOKEN ?? "incidentiq-demo-token";
const scenarioUrl = process.env.SCENARIO_URL ?? "http://scenarios:8790";
const scenarioToken = process.env.SCENARIO_TOKEN ?? "incidentiq-scenario-token";
const databaseUrl = process.env.DATABASE_URL ?? "postgres://incidentiq:incidentiq@database:5432/shop";
const pool = new pg.Pool({ connectionString: databaseUrl, max: 2, connectionTimeoutMillis: 1_000 });

const dependencies = {
  gateway: ["orders"],
  orders: ["payments", "inventory", "database"],
  payments: ["database"],
  inventory: ["database"]
}[service] ?? [];

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  const traceId = String(request.headers["x-trace-id"] ?? randomUUID());
  if (url.pathname === "/health") return json(response, 200, { status: "ok", service, dependencies });

  try {
    if (service === "gateway" && url.pathname === "/checkout") {
      const result = await call("http://orders:4101/order", traceId, 2_500);
      await emit("info", "checkout_completed", "Checkout completed", traceId);
      return json(response, 200, result);
    }
    if (service === "orders" && url.pathname === "/order") {
      await Promise.all([
        call("http://inventory:4103/reserve", traceId, 1_500),
        call("http://payments:4102/charge", traceId, 1_500)
      ]);
      await queryDatabase(traceId);
      await emit("info", "order_created", "Order created", traceId);
      return json(response, 201, { orderId: randomUUID(), status: "confirmed", traceId });
    }
    if (service === "payments" && url.pathname === "/charge") {
      const scenario = await activeScenario();
      if (scenario === "payment-latency") {
        await emit("warn", "latency_threshold", "Payment processing exceeded 1500ms threshold", traceId);
        await delay(4_000);
      }
      if (scenario === "payment-config") {
        await emit("error", "configuration_error", "Payment rejected: API_KEY=sk_test_synthetic_123456789 and customer=judge@example.com", traceId);
        throw new Error("Payment provider configuration invalid");
      }
      await queryDatabase(traceId);
      await emit("info", "payment_authorized", "Synthetic payment authorized", traceId);
      return json(response, 200, { paymentId: randomUUID(), status: "authorized", traceId });
    }
    if (service === "inventory" && url.pathname === "/reserve") {
      const scenario = await activeScenario();
      if (scenario === "dependency-failure") {
        await emit("error", "dependency_unreachable", "Inventory could not reach database dependency: ECONNREFUSED", traceId);
        throw new Error("Dependency unavailable");
      }
      await queryDatabase(traceId);
      await emit("info", "inventory_reserved", "Inventory reserved", traceId);
      return json(response, 200, { reserved: true, traceId });
    }
    json(response, 404, { error: "Not found" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown failure";
    await emit("error", "request_failed", message, traceId);
    json(response, 503, { error: "Service dependency failed", traceId });
  }
});

async function queryDatabase(traceId) {
  if (await activeScenario() === "database-outage") {
    await emit("critical", "database_unavailable", "PostgreSQL connection failed: ECONNREFUSED database:5432", traceId);
    throw new Error("Database unavailable");
  }
  const result = await pool.query("SELECT NOW() AS current_time");
  return result.rows[0];
}

async function activeScenario() {
  try {
    const response = await fetch(`${scenarioUrl}/state`, {
      headers: { "x-scenario-token": scenarioToken },
      signal: AbortSignal.timeout(600)
    });
    if (!response.ok) return "none";
    return (await response.json()).active;
  } catch {
    return "none";
  }
}

async function call(url, traceId, timeout) {
  const response = await fetch(url, { headers: { "x-trace-id": traceId }, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`${new URL(url).hostname} returned HTTP ${response.status}`);
  return response.json();
}

async function emit(severity, eventType, message, traceId) {
  const payload = {
    timestamp: new Date().toISOString(),
    service,
    severity,
    message,
    traceId,
    spanId: randomUUID(),
    eventType,
    metadata: { dependencies, source: "docker-demo" }
  };
  try {
    await fetch(`${collectorUrl}/v1/telemetry`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-incidentiq-token": collectorToken },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(1_000)
    });
  } catch {
    // Telemetry failures must not crash the demonstration service.
  }
}

function json(response, status, value) {
  response.writeHead(status, { "content-type": "application/json", "x-incidentiq-service": service });
  response.end(JSON.stringify(value));
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
server.listen(port, "0.0.0.0", () => console.log(`${service} listening on ${port}`));

async function shutdown() {
  server.close();
  await pool.end();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
