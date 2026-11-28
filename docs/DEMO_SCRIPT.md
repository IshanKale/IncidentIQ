# IncidentIQ demo script — under three minutes

Use Chrome Desktop 139+ with Gemini Nano 4 prepared. Configure Firebase and complete the verification checklist first.

## 0:00–0:20 — Problem and healthy baseline

Open Overview. State: “When infrastructure fails, cloud-only intelligence can fail with it.” Point out healthy services, connected telemetry source, network state, privacy status, and model readiness.

## 0:20–0:50 — Inject a real failure

Inject the database outage with the `curl` command in the README. The traffic service keeps checkouts flowing, so failures appear within a second. Open Live Logs. Show correlated IDs and actual database connection errors flowing through gateway, orders, and payments. Open the service map and show downstream degradation.

## 0:50–1:20 — Local-first investigation

Open the incident and start investigation. Show the log-analysis stage and its evidence links. Point out `ON_DEVICE` only if SDK metadata reports it. Open one evidence link to the exact telemetry event.

## 1:20–1:45 — Privacy and cloud correlation

Open sanitized preview. Show synthetic bearer token and database credential replaced by stable placeholders. With cloud consent enabled, continue root-cause analysis. Point out `IN_CLOUD` only when reported by Firebase AI Logic. Show database as a ranked, evidence-backed hypothesis rather than a scripted answer.

## 1:45–2:10 — Offline resilience

Switch to Private mode after local model readiness is confirmed. Disconnect network, reload, and show cached application shell plus incident history. Run preliminary investigation. State only the capability observed during verification.

Reconnect. On a browser without a ready local model, run Hybrid mode and show Firebase's automatic cloud fallback through the reported `IN_CLOUD` source.

## 2:10–2:35 — Human-approved recovery

Open Recovery. Review the allowlisted “restore simulated dependency” action. Approve it. Show the recorded approval, execution result, and post-action service health. No model-generated command executes.

## 2:35–2:55 — Verified postmortem

Open Reports. Show the resolution timeline, evidence, recovery audit, verification result, and local/cloud inference breakdown. Export Markdown.

## 2:55–3:00 — Close

“IncidentIQ keeps incident intelligence private, evidence-backed, and available when the network is not.”
