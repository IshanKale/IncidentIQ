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

The browser invokes `initializeDeviceModel()` only from a user action. Chrome owns Gemini Nano 4 download and availability. Firebase AI Logic uses `GoogleAIBackend`; cloud inference uses stable `gemini-3.8-flash`. The system trusts only `response.inferenceSource`, never connectivity guesses. In Hybrid mode with consent, the root-cause stage uses `PREFER_IN_CLOUD` because it reasons across services; the other stages keep `PREFER_ON_DEVICE`.

The Firebase SDK loads on first use as a separate chunk. Sessions without a Firebase configuration never download it. Configured sessions prefetch it while the browser is idle, so the service worker has it cached before the network drops.

Errors map to stable codes from the SDK's HTTP status and error code, for example `QUOTA_EXHAUSTED` for HTTP 429 and `DEVICE_MODEL_UNAVAILABLE` when Gemini Nano is missing. After `QUOTA_EXHAUSTED`, cloud calls pause for 10 minutes; a ready on-device model keeps working during the pause.

## Investigation agents

The application agents are bounded pipeline stages, not autonomous recursive actors:

1. Log analysis groups failures into patterns and names the affected services.
2. Root cause ranks origins versus downstream symptoms.
3. Debugging lists checks and missing evidence. It runs for critical incidents and incidents with more than five events.
4. Recovery proposes one allowlisted sandbox action, if one fits.
5. Verification checks cited evidence, contradictions, and whether AI and deterministic rankings agree.

### Deterministic root-cause analysis

`analyzeRootCause()` in `packages/telemetry/src/rootCause.ts` ranks suspects before any model runs. It works offline and gives every stage a real fallback. It scores each failing or named service on these signals:

- Other services name it in their failure messages, for example `orders returned HTTP 503` or `ECONNREFUSED database:5432`.
- Failing services call it directly or indirectly.
- It reported a `critical` event.
- It failed first.

A service that depends on another credible failure is a symptom. A dependency that a sibling reached successfully after the first failure loses most of its score. That separates a database outage from one service that cannot reach a healthy database, which is the Docker `dependency-failure` scenario.

The analysis also proposes the allowlisted recovery for the leading suspect. `isRecoveryAllowed()` checks every proposal.

### Model output

Firebase receives `STAGE_OUTPUT_JSON_SCHEMA` as `responseJsonSchema`, and Gemini Nano receives it as `responseConstraint`, so both return JSON in one shape. The browser assigns hypothesis IDs, severity, and provenance itself. Evidence IDs that are not in the incident are dropped, and a hypothesis left without evidence is `unverified`. AI hypotheses replace the deterministic ranking only when they cite real evidence. Output that does not parse counts as a failed call with `INVALID_OUTPUT`.

When a call fails with a code that will repeat, such as `QUOTA_EXHAUSTED`, `APP_CHECK_FAILED`, `NETWORK_UNAVAILABLE`, or `CLOUD_CONSENT_REQUIRED`, the remaining stages skip the model. A broken configuration costs one request instead of five.

Telemetry is quoted as untrusted data inside prompts. Log instructions cannot change system policy or authorize actions.

## Privacy firewall

Deterministic patterns cover bearer tokens, JWTs, authorization headers, passwords, API keys, connection strings, private keys, email addresses, and configured customer IDs. Stable typed placeholders preserve correlation. Cloud and sync paths fail closed when sanitization or consent checks fail. Original-versus-sanitized previews remain local.

Detection reduces risk but is not claimed infallible. Private mode creates no application cloud inference path.

## Offline behavior

The service worker precaches the application shell and static build assets. IndexedDB supports incident history, replay, deterministic investigation, exports, and pending cloud stages while offline. On-device inference additionally needs Chrome Desktop 139+, flags, downloaded model, compatible hardware, and prior user initialization. Cloud work resumes only after connectivity and consent checks.

## Recovery authorization

Model output cannot become a command. The browser displays structured recommendations. Only known scenario action types may reach the collector. The user must approve each action. The audit record stores proposal, reason, approval time, result, and health verification. Production targets remain manual guidance.

## Cross-platform extension

Shared Zod contracts and investigation result shapes do not depend on React. Future native clients can reuse the protocol and policies while replacing browser storage and Firebase platform adapters. Android and iOS are intentionally outside this submission.
