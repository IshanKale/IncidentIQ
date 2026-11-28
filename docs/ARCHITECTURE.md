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
  F --> G[Gemini 3.8 Flash]
  I --> DB[(IndexedDB)]
  A --> DB
  DB --> UI[React dashboard]
```

## Data flow

1. Hosted replay or the collector supplies schema-validated telemetry.
2. Normalization assigns stable event IDs and bounded metadata.
3. Deterministic rules update service health and group temporally related failures.
4. The privacy firewall creates stable placeholders before any cloud request.
5. The investigation state machine runs at most one pass through five named stages.
6. Each model response records the SDK-provided `inferenceSource`.
7. Evidence references are checked against the incident before display.
8. Incidents, settings, sanitized telemetry, results, queues, and metrics persist in IndexedDB with bounded retention.

## Frontend

The Vite React application uses functional route views behind a shared sidebar and compact status bar. Expensive views load lazily. Hosted replay is the safe default; connected mode consumes the local collector SSE endpoint. The source label never calls replay data live production data.

The service map renders configured dependencies. AI-proposed relationships remain hypotheses and do not alter this graph.

## Collector

The Fastify collector accepts bounded JSON events, validates them with shared Zod contracts, assigns stable IDs, streams them over SSE, and keeps a capped memory buffer. Strict origins, a bearer token, request limits, and rate limits protect local ingestion. It exposes only allowlisted scenario actions.

## Inference routing

| Product mode | Firebase SDK mode | Cloud allowed | Failure behavior |
|---|---|---|---|
| Hybrid | `PREFER_ON_DEVICE` | Sanitized input with consent | Official automatic cloud fallback |
| Private | `ONLY_ON_DEVICE` | Never | Deterministic analysis continues |
| Cloud | `ONLY_IN_CLOUD` | Sanitized input with consent | Clear bounded error |

The browser invokes `initializeDeviceModel()` only from a user action. Chrome owns Gemini Nano 4 download and availability. Firebase AI Logic uses `GoogleAIBackend`; cloud inference uses stable `gemini-3.8-flash`. The system trusts only `response.inferenceSource`, never connectivity guesses.

## Investigation agents

The application agents are bounded pipeline stages, not autonomous recursive actors:

1. Log analysis extracts significant patterns and event references.
2. Root cause ranks origins versus downstream symptoms.
3. Debugging lists checks and missing evidence.
4. Recovery creates safe checks and structured recovery proposals.
5. Verification challenges evidence references and contradictions.

Structured output is parsed and validated. Invalid output degrades to deterministic conclusions and cannot crash the UI. Telemetry is quoted as untrusted data inside prompts. Log instructions cannot change system policy or authorize actions.

## Privacy firewall

Deterministic patterns cover bearer tokens, JWTs, authorization headers, passwords, API keys, connection strings, private keys, email addresses, and configured customer IDs. Stable typed placeholders preserve correlation. Cloud and sync paths fail closed when sanitization or consent checks fail. Original-versus-sanitized previews remain local.

Detection reduces risk but is not claimed infallible. Private mode creates no application cloud inference path.

Downloads go through the same firewall. **Download sanitized** on the logs page and the Markdown and JSON incident reports redact every string field separately, so a pattern cannot consume a JSON quote, and one firewall per file keeps placeholders consistent. Reports include the timeline, evidence with its verification status, hypotheses with their source and uncertainty, and the inference record for that incident.

## Offline behavior

The service worker precaches the application shell and static build assets. IndexedDB supports incident history, replay, deterministic investigation, exports, and pending cloud stages while offline. On-device inference additionally needs Chrome Desktop 139+, flags, downloaded model, compatible hardware, and prior user initialization. Cloud work resumes only after connectivity and consent checks.

## Recovery authorization

Model output cannot become a command. The browser displays structured recommendations. Only known scenario action types may reach the collector. The incident page names the sandbox target before the user approves, and the user must approve each action. The audit record stores proposal, reason, approval time, result, and health verification. Production targets remain manual guidance.

## Cross-platform extension

Shared Zod contracts and investigation result shapes do not depend on React. Future native clients can reuse the protocol and policies while replacing browser storage and Firebase platform adapters. Android and iOS are intentionally outside this submission.
