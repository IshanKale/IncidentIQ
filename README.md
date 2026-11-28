# IncidentIQ

**When your infrastructure fails, your intelligence shouldn't.**

IncidentIQ is a privacy-first, outage-resilient AI site reliability engineer for the Firebase #BuildHybridAI Hackathon. It detects incidents from multi-service telemetry, investigates them through Gemini Nano 4 and Firebase AI Logic, validates every evidence reference, and requires human approval before any sandbox recovery.

**Live demo:** https://incidentiq-59bfc.web.app

![IncidentIQ overview dashboard](docs/screenshots/overview.png)

![IncidentIQ evidence-backed investigation](docs/screenshots/investigation.png)

## Why it matters

Cloud-only incident assistants can become unavailable during network failures. Raw operational logs can also contain credentials and customer data. IncidentIQ keeps deterministic detection, privacy controls, local history, reports, and supported on-device investigation in the browser. Sanitized cloud reasoning is optional and consent-gated.

## Key features

- Genuine Firebase AI Logic hybrid inference in the Web runtime.
- Gemini Nano 4 through Chrome's official on-device Prompt API path.
- Stable `gemini-3.5-flash-lite` cloud fallback through Firebase AI Logic.
- Hybrid, strict local-only, and explicit cloud modes.
- SDK-reported `ON_DEVICE` or `IN_CLOUD` source metadata.
- Five logical investigation stages in at most two bounded model calls.
- Deterministic secret redaction with stable placeholders.
- Real-time collector, SSE, service health, and incident grouping.
- Hosted synthetic replay and connected Docker demo modes.
- PostgreSQL-backed e-commerce failure scenarios.
- Human-approved allowlisted recovery actions.
- IndexedDB hydration, bounded consent-aware queue, and offline application shell.
- Outage Survival Mode that forces local-only policy and queues optional cloud enhancement.
- Markdown and JSON incident report export.

## Architecture

```mermaid
flowchart LR
  S[Demo services] -->|JSON telemetry| C[Fastify collector]
  H[Hosted replay] --> D[Deterministic detector]
  C -->|SSE| D
  D --> P[Local privacy firewall]
  P --> A[Five-stage investigation]
  A -->|PREFER_ON_DEVICE| N[Gemini Nano 4]
  A -->|sanitized + consent| F[Firebase AI Logic]
  F --> G[Gemini 3.5 Flash-Lite]
  A --> I[(IndexedDB)]
  I --> U[React PWA]
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for security boundaries and data flow.

## Requirements

- Node.js 24.12 or newer (`.nvmrc` pins 24, so `nvm use` selects it)
- npm 11 or newer
- Chrome Desktop 139 or newer for on-device inference
- Docker with Compose for the connected demo
- A Firebase project for real AI inference

On-device inference also requires compatible hardware, sufficient model storage, and the Chrome flag `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`.

## Install and run

```bash
npm install
cp .env.example apps/web/.env.local
npm run dev
```

Open `http://localhost:5173`. The web app starts in clearly labeled hosted replay mode when the collector is unavailable.

Run only one component:

```bash
npm run dev:web
npm run dev:collector
```

## Firebase setup

1. Create or select a Firebase project.
2. Open **AI Services > AI Logic** and complete setup with the Gemini Developer API.
3. Register a Web app and copy its public configuration into `apps/web/.env.local`.
4. In **Security > App Check**, register the Web app with reCAPTCHA Enterprise.
5. Set `VITE_FIREBASE_APPCHECK_SITE_KEY` to the public site key.
6. Confirm Firebase AI Logic enforcement under App Check's APIs tab.
7. For localhost only, set `VITE_FIREBASE_APPCHECK_DEBUG=true`, load the app, copy the console debug token, and register it in App Check.
8. Never commit the debug token. Disable debug mode in production.

Firebase AI Logic initializes with `GoogleAIBackend`. Product modes map directly to official SDK modes:

| IncidentIQ | Firebase `InferenceMode` |
|---|---|
| Hybrid | `PREFER_ON_DEVICE` |
| Private | `ONLY_ON_DEVICE` |
| Cloud | `ONLY_IN_CLOUD` |

Private mode never creates an application cloud fallback path. When local inference is unavailable, deterministic analysis continues with a visible error.

The pipeline clusters duplicate logs and budgets prompt context before inference. It uses one request for local-first log analysis and one request for root-cause, debugging, recovery, and verification. Quota exhaustion opens a model-specific cooldown circuit instead of repeatedly sending doomed requests.

## Initialize Gemini Nano 4

1. Use Chrome Desktop 139+.
2. Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` and restart Chrome.
3. Open Settings in IncidentIQ.
4. Select **Initialize local model**. This user action is required by Chrome.
5. Keep the page open while the official SDK reports download progress.
6. Run a Private-mode investigation and confirm response source `ON_DEVICE`.

The application does not download or identify a custom model. Chrome and Firebase manage Gemini Nano 4.

## Connected Docker demonstration

```bash
cp .env.example .env
npm run demo
```

The compose environment starts gateway, orders, payments, inventory, PostgreSQL, the collector, the constrained scenario controller, and a traffic service. The traffic service sends one checkout through the gateway every second (`TRAFFIC_INTERVAL_MS`), so injected failures produce telemetry without manual requests. Compose reads `COLLECTOR_TOKEN`, `SCENARIO_TOKEN`, and `POSTGRES_PASSWORD` from `.env` and falls back to the demo values.

To watch the demo in the browser:

1. Run `npm run dev:web` and open `http://localhost:5173`.
2. Select **Connected collector** in the top bar.
3. Inject a failure:

   ```bash
   curl -X POST http://localhost:8790/inject \
     -H 'content-type: application/json' \
     -H 'x-scenario-token: incidentiq-scenario-token' \
     -d '{"scenario":"database-outage"}'
   ```

4. Open **Incidents** and approve the proposed recovery.

The web app sends `VITE_COLLECTOR_TOKEN` to the collector. Keep it equal to `COLLECTOR_TOKEN` if you change either one.

Available scenarios:

- Database outage: downstream order and payment failures.
- Payment latency/configuration failure: timeouts degrade order processing.
- Dependency failure: inventory cannot reach its dependency.

Scenarios generate actual service telemetry. The scenario controller does not reveal the injected cause to the model. Recovery accepts only predefined actions and always requires browser approval.

Validate Compose without starting it:

```bash
npm run docker:validate
```

Check the running stack end to end. The script injects a database outage, waits for the collector to report a critical incident, approves the allowlisted recovery, and confirms checkout succeeds again:

```bash
npm run smoke
```

## Testing

```bash
npm run lint
npm run typecheck
npm run test
npm run test:demo
npm run test:benchmark
npx playwright install chromium
npm run test:e2e
npm run build
npm run docker:validate
```

`npm run lint` checks every workspace, the demo services, and the tests. `npm run test:demo` runs the Node test runner suites in `demo/`. The end-to-end tests use the installed Google Chrome through Playwright's `chrome` channel.

CI runs these checks on every pull request in three jobs: validation, end-to-end tests, and a Docker smoke test that runs `npm run smoke` against the full stack.

Automated tests use doubles only around isolated SDK boundaries. Production and hosted demo inference paths do not return simulated model responses. Real AI checks require Firebase configuration and compatible hardware; record results in [docs/VERIFICATION.md](docs/VERIFICATION.md).

## Offline verification

1. Build and serve the production app.
2. Load every needed view once while online.
3. Initialize the local model from Settings and confirm `ON_DEVICE` once.
4. In DevTools, select Network > Offline.
5. Reload and confirm the app shell and stored incident history load.
6. Run a Private-mode investigation.
7. Confirm it completes with source `ON_DEVICE`; otherwise record the exact limitation.
8. Reconnect and confirm pending cloud work asks for current consent before resuming.

Do not treat PWA shell caching alone as proof of offline AI inference.

## Build and deploy

```bash
npm run build
npx firebase-tools login
npx firebase-tools use --add
npx firebase-tools deploy --only hosting
```

The public demo is deployed at https://incidentiq-59bfc.web.app. Its production domains use a project-owned score-based reCAPTCHA Enterprise key. Debug mode remains development-only. `firebase.json` serves `apps/web/dist` with SPA rewrites and security headers. No automatic production deployment is configured.

## Security model

- Inputs are schema-validated, bounded, and treated as untrusted.
- Secret redaction occurs before cloud inference or optional sync.
- Cloud paths fail closed without sanitization and consent.
- Prompt boundaries explicitly prevent telemetry instructions from changing policy.
- Model evidence IDs must exist in the incident.
- AI output cannot execute commands.
- Collector origins, bearer token, rate, request size, and buffers are constrained.
- Raw telemetry stays local under implemented flows.

Secret detection reduces exposure but is not infallible. Review sanitized previews before first cloud authorization.

## Repository map

```text
apps/web             React PWA, Firebase inference, local storage
apps/collector       Fastify telemetry collector and SSE
packages/contracts   Shared Zod contracts
packages/privacy     Local privacy firewall
packages/telemetry   Detection, reports, and recovery policies
demo                 Docker e-commerce services and scenarios
tests                Integration and Playwright tests
docs                 Architecture, demo, verification, Devpost copy
```

## Known limitations

- Firebase credentials and App Check registration are project-specific.
- On-device inference depends on Chrome, flags, model availability, storage, and compatible hardware.
- This development host cannot verify Nano: Chrome reports `unavailable`, and only 5.6 GB storage was free versus Chrome's documented 22 GB requirement.
- Hosted replay is synthetic and always labeled; connected mode is required for real service failure injection.
- Firestore sync and Remote Config are intentionally outside P0.
- Recovery is limited to the demonstration sandbox. Production remediation remains manual.

## Hackathon material

- [Demo script](docs/DEMO_SCRIPT.md)
- [Devpost submission](docs/DEVPOST_SUBMISSION.md)
- [Verification record](docs/VERIFICATION.md)
- [Apache 2.0 license](LICENSE)

Built for Web/Chrome. Licensed under Apache 2.0.
