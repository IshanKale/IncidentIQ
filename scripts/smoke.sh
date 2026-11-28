#!/usr/bin/env bash
# End-to-end check of the running Docker demo: inject a database outage,
# confirm the collector groups it into a critical incident, approve the
# allowlisted recovery, and confirm checkout works again.
set -euo pipefail

COLLECTOR_URL="${COLLECTOR_URL:-http://127.0.0.1:8787}"
SCENARIO_URL="${SCENARIO_URL:-http://127.0.0.1:8790}"
GATEWAY_URL="${GATEWAY_URL:-http://127.0.0.1:4100}"
COLLECTOR_TOKEN="${COLLECTOR_TOKEN:-incidentiq-demo-token}"
SCENARIO_TOKEN="${SCENARIO_TOKEN:-incidentiq-scenario-token}"

fail() { echo "FAIL: $*" >&2; exit 1; }
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

wait_for() {
  local url="$1"
  for _ in $(seq 1 60); do
    [ "$(status "$url")" = "200" ] && return 0
    sleep 2
  done
  fail "$url did not become healthy"
}

wait_for "$COLLECTOR_URL/health"
wait_for "$GATEWAY_URL/health"
echo "Services are healthy."

[ "$(status "$GATEWAY_URL/checkout")" = "200" ] || fail "baseline checkout did not return 200"
echo "Baseline checkout succeeded."

curl -sf -X POST "$SCENARIO_URL/inject" \
  -H 'content-type: application/json' -H "x-scenario-token: $SCENARIO_TOKEN" \
  -d '{"scenario":"database-outage"}' >/dev/null || fail "could not inject database-outage"
for _ in 1 2 3; do
  [ "$(status "$GATEWAY_URL/checkout")" = "503" ] || fail "checkout did not fail during the outage"
done
echo "Database outage injected; checkout returns 503."

incident=""
for _ in $(seq 1 20); do
  incident="$(curl -sf "$COLLECTOR_URL/v1/snapshot" -H "x-incidentiq-token: $COLLECTOR_TOKEN" | node -e '
    let raw = "";
    process.stdin.on("data", (chunk) => (raw += chunk)).on("end", () => {
      const open = JSON.parse(raw).incidents.filter((item) => item.status !== "resolved" && item.severity === "critical");
      process.stdout.write(open.at(-1)?.id ?? "");
    });')"
  [ -n "$incident" ] && break
  sleep 1
done
[ -n "$incident" ] || fail "collector did not report a critical incident"
echo "Collector grouped the outage into $incident."

code="$(status -X POST "$COLLECTOR_URL/v1/recovery" \
  -H 'content-type: application/json' -H "x-incidentiq-token: $COLLECTOR_TOKEN" \
  -d "{\"incidentId\":\"$incident\",\"type\":\"restore-dependency\",\"target\":\"database\",\"approved\":true}")"
[ "$code" = "200" ] || fail "approved recovery returned HTTP $code"
[ "$(status "$GATEWAY_URL/checkout")" = "200" ] || fail "checkout still failing after recovery"
echo "Approved recovery succeeded; checkout returns 200."
