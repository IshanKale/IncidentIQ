# Verification record

Verified locally on 2026-11-29. Host: Linux, Node.js 20.19.5, npm 11.11.0, Google Chrome 153.0.8010.36, Docker 29.8.0.

## Automated results

| Command | Result |
|---|---|
| `npm install` | Completed; lockfile present |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed all workspaces |
| `npm test` | Passed: 19 files, 70 tests |
| `npm run test:benchmark` | Passed: 1 file, 2 known-scenario benchmark tests |
| `npm run test:demo` | Passed: 3 Node demo tests |
| `npm run build` | Passed; largest chunk 261.65 kB raw / 83.23 kB gzip |
| `npm run test:e2e` | Passed: 14 local tests; hosted run passed all 16 desktop/mobile tests |
| `npm run docker:validate` | Passed |
| `docker compose up --build -d` | Passed; all eight services healthy |
| `npm audit --omit=dev` | 4 high, 0 critical; Firebase Firestore/grpc transitive chain |

Coverage includes normalization, privacy redaction, incident grouping, routing policy, cloud consent, evidence validation, malformed output, prompt budgets, duplicate clustering, quota cooldown, concurrency isolation, persistence hydration, queue retry bounds, collector ingestion, recovery authorization, and sustained verification.

The benchmark evaluates expected originating services for known synthetic scenarios. Expected answers exist only in test fixtures and never enter model prompts.

## Integrated Docker verification

- Injected `payment-config`; gateway checkout returned HTTP 503 and collector created a payments incident.
- Submitted an approved, allowlisted `clear-config-failure` action.
- Collector ran three consecutive real gateway checkout probes.
- Recovery returned `passedChecks: 3`, `requiredChecks: 3`, then persisted incident status `resolved`.
- The scenario controller never exposes its known injected cause to an investigation prompt.

## Docker smoke test

`npm run smoke` checks a running Compose stack end to end. It waits for the collector and gateway health checks, confirms a baseline checkout returns 200, injects `database-outage`, confirms checkout returns 503, waits for the collector to report an open critical incident, approves `restore-dependency` on `database`, and confirms checkout returns 200 again. CI runs it in the `docker-smoke` job after `docker compose up --build --detach --wait`.

Run on 2026-11-28 on macOS with Docker 28.5.1 and Node.js 26.13.1, against a fresh `docker compose up --build`: all eight services started, the traffic service sent checkouts, and every smoke step passed. The same run passed `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:demo`, `npm run build`, `npm run test:e2e`, and `npm run docker:validate`.

## Real Firebase inference

Verified against Firebase project `incidentiq-59bfc` on 2026-11-29. Public Firebase configuration, the reCAPTCHA Enterprise site key, and a registered localhost App Check debug token were supplied only through ignored local environment data.

Explicit Cloud mode:

- Two real Firebase AI Logic calls returned HTTP 200.
- `Log-Analysis`: `gemini-3.5-flash-lite`, success, 4,249 ms.
- `Root-Cause` batch: `gemini-3.5-flash-lite`, success, 3,353 ms.
- All five logical stage outputs reported SDK metadata `IN_CLOUD`.
- Official response-schema configuration produced valid parsed structured output.

Automatic Hybrid fallback:

- Tested in a fresh Chrome context where `LanguageModel.availability()` returned `unavailable`.
- Hybrid used `InferenceMode.PREFER_ON_DEVICE` with consent.
- Two real calls succeeded in 4,047 ms and 3,760 ms.
- Firebase SDK metadata reported `IN_CLOUD` for every logical stage.
- No application connectivity guess was used to label the source.

App Check initialized without rejection. Production token exchange previously passed on `incidentiq-59bfc.web.app`. No debug token or private credential is stored in the repository.

After the final 2026-11-29 deployment, a production Cloud-mode investigation again succeeded: log analysis took 5,440 ms and the four-stage root-cause batch took 4,053 ms. The hosted UI displayed `IN CLOUD` on all five stages. Fresh production screenshots were captured from these observed results. Hosted first-time-judge, route, mobile, export, pause, recovery, and persistence E2E checks passed `16/16`.

## On-device and offline verification

`ON_DEVICE` and offline Nano inference remain externally blocked on this host. Chrome exposes `LanguageModel`, but `LanguageModel.availability()` returns `unavailable`. The machine has 14 GiB RAM, 16 CPU cores, and an RTX 3050 Mobile GPU, but only 5.6 GB disk was free. Chrome documents at least 22 GB free storage for the initial Gemini Nano download.

The production application shell and IndexedDB state were verified across reloads. This is not claimed as offline AI proof.

Manual compatible-device procedure:

1. Use Chrome Desktop 139+ with at least 22 GB free storage and supported hardware.
2. Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, then restart Chrome.
3. Select Private mode and click **Initialize local model** from Settings.
4. Wait until `LanguageModel.availability()` returns `available`.
5. Run an investigation and confirm Firebase SDK metadata reports `ON_DEVICE`.
6. Disconnect networking, reload the previously loaded app, and run another Private investigation.
7. Confirm `ON_DEVICE`, no Firebase cloud request, and retained local incident state.
8. Reconnect and verify queued enhancement resumes only with current consent.

Do not claim offline AI success until steps 5–7 are observed on compatible hardware.

## Security and dependency review

- Hybrid prompts are sanitized before any route that may reach cloud.
- Private and Outage Survival modes map to local-only policy and never silently fall back.
- Cloud mode fails closed without explicit consent.
- Quota exhaustion opens a bounded model cooldown and prevents repeated requests.
- Telemetry remains untrusted prompt data; model output cannot execute commands.
- Collector authentication uses timing-safe comparison, strict origins, rate limits, body limits, and bounded buffers.
- Recovery requires `approved: true`, an allowlisted action-target pair, an existing incident, and sustained health checks.
- Four high audit findings originate in Firebase's bundled Firestore/`@grpc/grpc-js` dependency chain. The app does not import Firestore. `firebase` is current; npm's suggested remediation would install an incompatible older Firebase version without the required hybrid SDK. No unsafe downgrade was applied.

## Remaining external verification

- Run the compatible-device Nano procedure and record `ON_DEVICE` plus offline results.
- Recheck production App Check and hosted E2E after future deployments.
