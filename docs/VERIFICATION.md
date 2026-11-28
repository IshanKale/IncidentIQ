# Verification record

Verified locally on 2026-11-28. Host: Linux, Node.js 20.19.5, npm 11.11.0, Google Chrome 153, Docker 29.8.0.

## Automated results

| Command | Result |
|---|---|
| `npm install` | Completed; lockfile generated |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed all five workspaces |
| `npm test` | Passed: 8 files, 24 tests |
| `npm run build` | Passed; web bundle 490.14 kB raw / 151.96 kB gzip at this run |
| `npm run test:e2e` | Passed: 4 tests across desktop Chrome and Pixel 7 viewport |
| `npm run docker:validate` | Passed |
| `docker compose up --build -d` | Passed after fixing collector workspace packaging and IPv4 health checks |
| `npm audit --omit=dev` | 4 high advisories in Firebase's bundled Firestore/grpc dependency chain; npm offers no nonbreaking current-SDK fix |

Unit coverage includes normalization, stable secret redaction, customer identifiers, malformed-private-key fail-closed behavior, incident grouping, severity, hybrid/private/cloud routing, cloud consent, evidence validation, structured-output fallback, recovery allowlist, retention, offline queue retry bounds, collector authentication, ingestion, and recovery approval.

E2E coverage verifies startup, source labeling, navigation, logs, settings, cloud consent visibility, desktop layout, and mobile navigation. System Chrome is selected through Playwright's `chrome` channel; CI may instead install Playwright Chromium and remove that override.

Integrated Docker and browser smoke checks verified:

- All seven Compose services reached healthy state.
- A normal gateway checkout produced correlated payment, inventory, order, and gateway telemetry.
- Database-outage injection returned HTTP 503 and grouped six events into one critical four-service incident.
- Browser connected mode authenticated, loaded the bounded snapshot, showed exact connected-source labels, and ran five deterministic investigation stages.
- An approved allowlisted recovery reset the scenario, and the next checkout succeeded.
- The production service worker controlled the page and reloaded the application shell offline.

## Docker smoke test

`npm run smoke` checks a running Compose stack end to end. It waits for the collector and gateway health checks, confirms a baseline checkout returns 200, injects `database-outage`, confirms checkout returns 503, waits for the collector to report an open critical incident, approves `restore-dependency` on `database`, and confirms checkout returns 200 again. CI runs it in the `docker-smoke` job after `docker compose up --build --detach --wait`.

Run on 2026-11-28 on macOS with Docker 28.5.1 and Node.js 26.13.1, against a fresh `docker compose up --build`: all eight services started, the traffic service sent checkouts, and every smoke step passed. The same run passed `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:demo`, `npm run build`, `npm run test:e2e`, and `npm run docker:validate`.

## Real Firebase inference

Partially verified against Firebase project `incidentiq-59bfc` on 2026-11-28. Public web configuration, a reCAPTCHA Enterprise App Check site key, and a registered localhost debug token were supplied through ignored local environment data.

- App Check initialized without an App Check rejection.
- The official Firebase AI Logic SDK sent real requests to `firebasevertexai.googleapis.com` for `gemini-3.8-flash`.
- Firebase Hosting deployed successfully at `https://incidentiq-59bfc.web.app`.
- The production domain uses a score-based reCAPTCHA Enterprise key owned by `incidentiq-59bfc`; hosted App Check token exchange passed.
- The deployed service worker reloaded the application offline with navigation intact.
- The service returned HTTP 429 `RESOURCE_EXHAUSTED`: the free-tier daily limit of 20 `generateContent` requests had been consumed.
- The UI handled quota exhaustion without crashing and recorded deterministic fallback metrics.
- A successful `IN_CLOUD` response and automatic hybrid fallback remain unverified until quota resets.

Automated tests do not substitute model responses in the production path. No debug token or private credential is stored in the repository.

## Manual cloud verification

1. Use Node.js 24.12+ for the current Firebase 13.4 toolchain.
2. Wait for the Firebase free-tier daily quota to reset, or explicitly choose an authorized billing plan.
3. Start the app with the ignored local Firebase configuration.
4. Enable cloud consent, select Cloud mode, and investigate the Payment latency hosted scenario.
5. Confirm a successful result reports `IN_CLOUD`, model `gemini-3.8-flash`, and a nonzero redaction count.
6. Confirm App Check metrics show the request. Remove the localhost debug token after testing.

## On-device and offline verification

Chrome 153 exposes `LanguageModel`, but `LanguageModel.availability()` returned `unavailable` on this host. Actual Nano inference and offline AI therefore remain unverified. Offline application-shell reload was verified separately.

1. Use Chrome Desktop 139+ on compatible hardware with sufficient storage.
2. Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` and restart Chrome.
3. In Settings, select Private mode and click **Initialize local model**. This user action is required.
4. Wait until readiness reports complete. Verify `await LanguageModel.availability()` returns `available` in DevTools.
5. Run an investigation and confirm Firebase returns `ON_DEVICE`.
6. In DevTools Network, enable Offline. Reload the previously loaded app.
7. Verify the shell and local incident history load. Run another private investigation and confirm `ON_DEVICE`.
8. Confirm no Firebase cloud request occurs and deterministic analysis remains available if the model fails.
9. Reconnect, select Hybrid with consent, test on a browser without a ready local model, and confirm automatic fallback reports `IN_CLOUD`.

Do not claim offline AI success unless steps 5–8 are observed on the target device.

## Security review

Confirmed:

- Hybrid prompts are sanitized before either local execution or possible cloud fallback.
- Private mode maps to `ONLY_ON_DEVICE` and cannot silently use cloud.
- Cloud mode fails without explicit consent.
- Stable deterministic placeholders preserve correlation.
- Residual private-key, connection-string, bearer-token, and JWT patterns fail closed.
- Collector ingestion requires a timing-safe token check, strict origin policy, bounded bodies, rate limiting, and capped buffers.
- Recovery requires `approved: true`, an allowlisted action-target pair, and an existing incident.
- AI prompts label telemetry untrusted and evidence references are validated before display.
- Mobile UI keeps telemetry source visible.

Limitations:

- Secret detection reduces risk but cannot guarantee detection of every proprietary credential format.
- Firebase 13.4 declares Node.js 24.12+; this host used Node 20.19.5 and emitted engine warnings.
- Current Firebase transitive audit advisories need an upstream compatible release; the app does not import Firestore.
- Recovery marks the affected demo incident resolved after controller success; full sustained-health verification needs a follow-up telemetry window.
- Browser-level offline application-shell reload passed. Offline Nano inference remains blocked by local model availability.
- Cloud authorization reached Firebase AI Logic, but successful model output is blocked until daily quota resets.
