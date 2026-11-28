# IncidentIQ demo script — under three minutes

Preflight Firebase and App Check. Use a compatible Chrome device only if `ON_DEVICE` was observed. Otherwise show the documented hardware blocker and never imply offline AI succeeded.

## 0:00–0:20 — Healthy baseline

Open Overview. State: “When infrastructure fails, cloud-only intelligence can fail with it.” Show service health, labeled telemetry source, privacy state, and actual model readiness.

## 0:20–0:45 — Real failure

Inject the payment configuration scenario with the `curl` command in the README. The traffic service keeps checkouts flowing, so failures appear within a second. Open Live Logs. Show correlated errors, stable IDs, and the synthetic API key and email. Open Service Map to show configured downstream impact.

## 0:45–1:15 — Privacy-first investigation

Open the incident. Show sanitized preview and stable redaction placeholders. Start Hybrid investigation. Explain that duplicate logs are clustered and five agent responsibilities use at most two requests. Open an evidence link to its real telemetry event.

## 1:15–1:40 — Real cloud fallback

Use a fresh Chrome profile without a ready local model. Enable consent and run Hybrid. Show Firebase SDK-reported `IN_CLOUD`, measured request latency, and distinct failures if any. Never infer source from network state.

## 1:40–2:05 — Outage survival

Enable Outage Survival Mode. Disconnect the network and reload. Show cached shell, hydrated incident history, deterministic findings, reports, and queued enhancement. If a prepared device reports `ON_DEVICE`, run local AI and show that metadata. Otherwise show readiness `unavailable` and state the exact blocker.

## 2:05–2:35 — Approved recovery

Reconnect. Review the predefined recovery action and approve it. Show that no model-generated command executes. Show the collector's three consecutive post-action checkout checks and resolved status.

## 2:35–2:55 — Evidence and report

Open Reports. Show root cause, evidence IDs, verification result, recovery audit, and actual local/cloud latency breakdown. Export Markdown.

## 2:55–3:00 — Close

“IncidentIQ keeps incident intelligence private, evidence-backed, and resilient when infrastructure fails.”
