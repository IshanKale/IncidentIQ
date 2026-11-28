# IncidentIQ architecture

IncidentIQ is a browser-first incident investigation system. The browser owns inference, privacy policy, reports, and durable local state. The collector never receives model credentials and never runs AI.

```mermaid
flowchart LR
  D[Demo services] -->|JSON telemetry| C[Local collector]
  R[Hosted replay] --> N[Normalizer]
  C -->|SSE| N
  N --> P[Privacy firewall]
  N --> X[Deterministic detector]
  X --> I[Incident state machine]
  I --> A[Five-stage investigation]
  P --> A
  A -->|PREFER_ON_DEVICE / ONLY_ON_DEVICE| N4[Chrome Gemini Nano 4]
  A -->|sanitized + consent| F[Firebase AI Logic]
  F --> G[Gemini 3.5 Flash-Lite]
  I --> DB[(IndexedDB)]
  A --> DB
  DB --> UI[React dashboard]
```

## Data flow

1. Hosted replay or the collector supplies schema-validated telemetry.
2. Normalization assigns stable event IDs and bounded metadata.
3. Deterministic rules update service health and group temporally related failures.
4. The privacy firewall creates stable placeholders before any cloud request.
5. The investigation state machine preserves five named responsibilities in at most two model calls.
6. Each model response records the SDK-provided `inferenceSource`.
7. Evidence references are checked against the incident before display.
8. Incidents, settings, sanitized telemetry, results, queues, and metrics persist in IndexedDB with bounded retention.

## Frontend

The Vite React application uses functional route views behind a shared sidebar and compact status bar. Expensive views load lazily. Hosted replay is the safe default; connected mode consumes the local collector SSE endpoint. The source label never calls replay data live production data.

The service map renders configured dependencies. AI-proposed relationships remain hypotheses and do not alter this graph.

## Collector

The Fastify collector accepts bounded JSON events, validates them with the shared `telemetryEventSchema`, assigns stable IDs, streams them over SSE, and keeps a capped memory buffer. Strict origins, the `x-incidentiq-token` header, request limits, and rate limits protect local ingestion. Recovery uses the same allowlist as `isRecoveryAllowed` in `packages/telemetry`.

| Endpoint | Purpose |
|---|---|
| `GET /health` | Liveness. No token required. |
| `GET /v1/snapshot` | Buffered events, service nodes, and incidents. |
| `GET /v1/events?limit=<n>` | The latest `<n>` events, from 1 to 500. |
| `POST /v1/telemetry` | Ingest one event. Returns `202`. |
| `POST /v1/ingest/file` | Ingest NDJSON as `{"content": "<lines>"}`. Returns `207` when some lines are rejected. |
| `GET /v1/stream` | Server-sent events: `telemetry`, `service`, `incident`, `recovery`, and `scenario`. |
| `GET /v1/scenarios`, `POST /v1/scenarios` | Read or inject a sandbox failure through the scenario controller. |
| `POST /v1/recovery` | Run an approved, allowlisted recovery for an open incident. |

Client errors return `4xx` with a JSON `error` field: `400` for invalid input, `401` for a missing token, `403` for a blocked origin or action, `409` for a resolved incident or an action that does not match the active failure, `413` for oversized bodies, and `429` when the rate limit is hit.

The stream sends an `id` with every message. A client that reconnects with `Last-Event-ID` receives the messages it missed from a 500-message buffer. If the gap is larger, the collector sends `reset` and the client reloads the snapshot.

Service health is the worst severity a service reported in the last 60 seconds: `critical` is `down`, `warn` or `error` is `degraded`. An approved recovery restarts that window. Dependencies that never report telemetry, such as PostgreSQL in the Docker demo, appear as `unknown` nodes.

A failure joins an open incident when it shares a trace, or when it comes from the same or a directly dependent service within 120 seconds of the incident's last failure. The incident title follows its most severe event type.

Production builds (`NODE_ENV=production`) refuse to start without `COLLECTOR_TOKEN`. Local development falls back to the public demo token from `.env.example` and logs a warning. `npm run dev:collector` also reads the repository `.env` when it exists.

## Inference routing

| Product mode | Firebase SDK mode | Cloud allowed | Failure behavior |
|---|---|---|---|
| Hybrid | `PREFER_ON_DEVICE` | Sanitized input with consent | Official automatic cloud fallback |
| Private | `ONLY_ON_DEVICE` | Never | Deterministic analysis continues |
| Cloud | `ONLY_IN_CLOUD` | Sanitized input with consent | Clear bounded error |

The browser invokes `initializeDeviceModel()` only from a user action. Chrome owns Gemini Nano 4 download and availability. Firebase AI Logic uses `GoogleAIBackend`; cloud inference uses stable `gemini-3.5-flash-lite`. The system trusts only `response.inferenceSource`, never connectivity guesses.

Duplicate telemetry is clustered before prompt construction. Local prompts are capped near 3,000 estimated tokens; cloud prompts near 8,000. The first call handles log analysis. The second handles root cause, debugging, recovery, and verification. A quota circuit honors retry hints, caps cooldown at 24 hours, and prevents repeated requests.

## Investigation agents

The application agents are bounded pipeline stages, not autonomous recursive actors:

1. Log analysis extracts significant patterns and event references.
2. Root cause ranks origins versus downstream symptoms.
3. Debugging lists checks and missing evidence.
4. Recovery creates safe checks and structured recovery proposals.
5. Verification challenges evidence references and contradictions.

Cloud and device constraints request structured output through official SDK configuration. Output is parsed and validated. Invalid output is recorded as an inference failure, then degrades to deterministic conclusions without crashing. Telemetry is quoted as untrusted data inside prompts. Log instructions cannot change system policy or authorize actions.

## Privacy firewall

Deterministic patterns cover bearer tokens, JWTs, authorization headers, passwords, API keys, connection strings, private keys, email addresses, and configured customer IDs. Stable typed placeholders preserve correlation. Cloud and sync paths fail closed when sanitization or consent checks fail. Original-versus-sanitized previews remain local.

Detection reduces risk but is not claimed infallible. Private mode creates no application cloud inference path.

Downloads go through the same firewall. **Download sanitized** on the logs page and the Markdown and JSON incident reports redact every string field separately, so a pattern cannot consume a JSON quote, and one firewall per file keeps placeholders consistent. Reports include the timeline, evidence with its verification status, hypotheses with their source and uncertainty, and the inference record for that incident.

## Offline behavior

The service worker precaches the application shell and static build assets. IndexedDB stores incidents, telemetry, investigation results, metrics, settings, and a bounded pending queue. Outage Survival Mode forces local-only routing. Pending cloud work resumes only after connectivity and consent checks. On-device inference additionally needs Chrome Desktop 139+, flags, downloaded model, compatible hardware, and prior user initialization.

## Recovery authorization

Model output cannot become a command. The browser displays structured recommendations. Only known scenario action types may reach the collector. The incident page names the sandbox target before approval. The collector requires three consecutive post-action checkout checks before resolving an incident. The audit record stores proposal, reason, approval time, result, and health verification. Production targets remain manual guidance.

## Cross-platform extension

Shared Zod contracts and investigation result shapes do not depend on React. Future native clients can reuse the protocol and policies while replacing browser storage and Firebase platform adapters. Android and iOS are intentionally outside this submission.
