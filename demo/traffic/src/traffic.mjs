// Sends steady checkout traffic through the demo gateway so injected
// failures show up in telemetry without anyone running curl in a loop.
import { pathToFileURL } from "node:url";

export function config(env = process.env) {
  const interval = Number(env.TRAFFIC_INTERVAL_MS ?? 1_000);
  return {
    target: env.TRAFFIC_TARGET ?? "http://gateway:4100/checkout",
    intervalMs: Number.isFinite(interval) && interval >= 100 ? interval : 1_000,
    timeoutMs: 6_000,
    reportEveryMs: 30_000
  };
}

/** Issues one request and classifies the outcome; never throws. */
export async function checkout(target, timeoutMs, fetchImpl = fetch) {
  try {
    const response = await fetchImpl(target, { signal: AbortSignal.timeout(timeoutMs) });
    await response.arrayBuffer();
    return response.ok ? "ok" : `http_${response.status}`;
  } catch (error) {
    return error instanceof Error && error.name === "TimeoutError" ? "timeout" : "unreachable";
  }
}

export function startTraffic({ target, intervalMs, timeoutMs, reportEveryMs }, log = console.log) {
  let counts = {};
  let inFlight = 0;
  const tick = setInterval(() => {
    // Cap concurrency so a slow scenario cannot pile up unbounded requests.
    if (inFlight >= 5) return;
    inFlight += 1;
    void checkout(target, timeoutMs)
      .then((outcome) => {
        counts[outcome] = (counts[outcome] ?? 0) + 1;
      })
      .finally(() => {
        inFlight -= 1;
      });
  }, intervalMs);
  const report = setInterval(() => {
    log(`checkout outcomes in the last ${reportEveryMs / 1_000}s: ${JSON.stringify(counts)}`);
    counts = {};
  }, reportEveryMs);
  return () => {
    clearInterval(tick);
    clearInterval(report);
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const settings = config();
  console.log(`Sending checkout traffic to ${settings.target} every ${settings.intervalMs}ms`);
  const stop = startTraffic(settings);
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => {
    stop();
    process.exit(0);
  });
}
