# IncidentIQ

**Tagline:** When your infrastructure fails, your intelligence shouldn't.

## Elevator pitch

IncidentIQ is a privacy-first AI site reliability engineer that keeps investigating outages when cloud access fails. It correlates real service telemetry, runs preliminary reasoning through Gemini Nano 4 on supported Chrome devices, and uses Firebase AI Logic for automatic sanitized cloud fallback.

## Inspiration

Outages combine two bad conditions: incomplete evidence and unreliable dependencies. Existing assistants often require sending raw logs to a cloud model exactly when connectivity is degraded. IncidentIQ treats privacy and offline resilience as core incident-response requirements.

## What it does

- Receives or replays structured multi-service telemetry.
- Detects anomalies and groups incidents deterministically.
- Redacts secrets locally with stable correlation placeholders.
- Preserves five evidence-backed agent responsibilities in at most two model calls.
- Routes through on-device, hybrid, or explicit cloud inference.
- Shows the actual SDK-reported inference source.
- Requires approval for allowlisted sandbox recovery.
- Verifies recovery and exports Markdown or JSON postmortems.
- Hydrates bounded local history and queues consent-aware cloud enhancement.
- Provides an explicit Outage Survival Mode.

## How it was built

The TypeScript npm-workspace monorepo contains a Vite React PWA, Fastify telemetry collector, shared Zod contracts, privacy and telemetry packages, and Docker Compose e-commerce services backed by PostgreSQL. Firebase AI Logic runs only in the browser. IndexedDB is the local source of truth.

Firebase integration uses `getAI`, `GoogleAIBackend`, and `getGenerativeModel` from `firebase/ai`. Hybrid uses `InferenceMode.PREFER_ON_DEVICE`; private uses `ONLY_ON_DEVICE`; cloud uses `ONLY_IN_CLOUD`. The cloud override is `gemini-3.5-flash-lite`. The application calls `initializeDeviceModel()` from an explicit user interaction and records `response.inferenceSource`.

Firebase App Check initializes before AI Logic. Production uses reCAPTCHA Enterprise; localhost supports Firebase's registered debug-token workflow.

## Challenges

- Preserving evidence references across local and cloud model outputs.
- Enforcing privacy policy before every possible cloud route.
- Separating deterministic incident facts from AI hypotheses.
- Providing a judgeable hosted replay while retaining a real connected demo.
- Testing hardware-dependent on-device inference honestly.

## Accomplishments

- Verified Firebase cloud inference and official automatic fallback with SDK-reported `IN_CLOUD`.
- Local deterministic privacy firewall and consent gate.
- Real service failures, correlated telemetry, and constrained recovery.
- Evidence validation and verification stage.
- Offline application shell and persistent incident workflows.

## What we learned

Hybrid inference works best when routing is a product policy, not a connectivity shortcut. The model execution source must come from SDK metadata. Deterministic analysis remains essential because it supplies trustworthy evidence and a usable fallback.

## Future improvements

- Optional sanitized Firestore report sync.
- Remote Config model selection.
- Native Android and iOS clients using the same contracts.
- Additional OpenTelemetry adapters and safe recovery integrations.

## Technologies

TypeScript, React, Vite, Firebase AI Logic, Gemini Nano 4, Gemini 3.5 Flash-Lite, Firebase App Check, IndexedDB, Service Worker, Fastify, Zod, SSE, PostgreSQL, Docker Compose, Vitest, Playwright, GitHub Actions.

## Compliance checklist

- [x] Web/Chrome application
- [x] Firebase AI Logic SDK runtime integration
- [x] Gemini Nano 4 configured through official Chrome on-device path
- [x] Supported cloud Gemini model through Firebase AI Logic
- [x] Firebase App Check integration
- [x] Official automatic cloud fallback
- [x] Private local-only and explicit cloud modes
- [x] Offline-capable app shell and local workflows
- [x] Public repository-ready source and Apache 2.0 license
- [x] Setup, test, demo, and hosting configuration
- [x] Live Firebase project verification recorded
- [ ] Compatible-device offline inference verification recorded
- [x] Public Firebase Hosting URL: https://incidentiq-59bfc.web.app
