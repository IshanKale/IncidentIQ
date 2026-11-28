import { createServer } from "node:http";
import { createController } from "./controller.mjs";

const port = Number(process.env.PORT ?? 8790);
const controller = createController(process.env.SCENARIO_TOKEN ?? "incidentiq-scenario-token");

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  if (url.pathname === "/health") return json(response, 200, { status: "ok" });
  if (!controller.authorized(request.headers["x-scenario-token"])) return json(response, 401, { error: "Unauthorized" });
  if (request.method === "GET" && url.pathname === "/state") return json(response, 200, controller.state());
  if (request.method === "POST" && url.pathname === "/inject") {
    const body = await readBody(request);
    const result = controller.inject(body?.scenario);
    return json(response, result.status, result.ok ? result.value : { error: "Unknown scenario" });
  }
  if (request.method === "POST" && url.pathname === "/recover") {
    const body = await readBody(request);
    const result = controller.recover(body?.action, body?.target);
    return json(response, result.status, result.ok ? result.value : { error: "Recovery action not allowed for active scenario" });
  }
  return json(response, 404, { error: "Not found" });
});

function readBody(request) {
  return new Promise((resolve) => {
    let content = "";
    request.on("data", (chunk) => {
      content += chunk;
      if (content.length > 8_192) request.destroy();
    });
    request.on("end", () => {
      try { resolve(JSON.parse(content)); } catch { resolve(null); }
    });
  });
}

function json(response, status, value) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

server.listen(port, "0.0.0.0", () => console.log(`Scenario controller listening on ${port}`));
process.on("SIGTERM", () => server.close());
