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

The Vite React application uses functional route views behind a shared sidebar and compact status bar. Hosted replay is the safe default. The source label never calls replay data live production data.

Connected mode subscribes to the collector's `/v1/stream` with `fetch`, because `EventSource` cannot send the `x-incidentiq-token` header. It loads `/v1/snapshot` after the stream opens, so nothing published in between is lost. When the stream is unavailable, the status bar shows `polling`: the app refreshes the snapshot every five seconds and retries the stream with exponential backoff up to 30 seconds. Stream messages are validated against the shared contracts before they reach state.

Connected incidents are investigated after they stop growing for 2.5 seconds, and no later than 6 seconds after a run becomes due, because steady traffic can keep an incident growing indefinitely. An incident that grows by half again is investigated once more. The investigation also receives events that share a trace with the incident, so a successful sibling call can count as contradicting evidence. Investigation hypotheses are kept per incident and survive collector refreshes.

Settings load from IndexedDB before anything is written, so defaults never overwrite a saved choice. An error boundary keeps one broken view from blanking the app.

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

## Offline behavior

The service worker precaches the application shell and the build assets that `index.html` references, so the first visit is enough to work offline. Navigations are network-first with the cached shell as fallback, and hashed `/assets/` files are cache-first. Cross-origin requests (collector, Firebase, reCAPTCHA) bypass the worker, so telemetry and model responses never enter Cache Storage.

IndexedDB holds incidents, their telemetry, investigation results, inference metrics, and settings. Replay history, including investigation results, is restored on reload and filtered by source so replay and connected data never mix. Retention applies to incidents, telemetry, metrics, and investigations. On-device inference additionally needs Chrome Desktop 139+, flags, downloaded model, compatible hardware, and prior user initialization. Cloud work resumes only after connectivity and consent checks.

## Recovery authorization

Model output cannot become a command. The browser displays structured recommendations. Only known scenario action types may reach the collector. The user must approve each action. The audit record stores proposal, reason, approval time, result, and health verification. Production targets remain manual guidance.

## Cross-platform extension

Shared Zod contracts and investigation result shapes do not depend on React. Future native clients can reuse the protocol and policies while replacing browser storage and Firebase platform adapters. Android and iOS are intentionally outside this submission.
