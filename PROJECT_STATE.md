# IncidentIQ project state

## Completed

- Verified official Firebase hybrid Web APIs and current model list on 2026-11-29.
- Confirmed SDK requires Firebase JS v12.5.0+, Chrome Desktop 139+, and user-activated device model initialization.
- Defined strict shared telemetry, incident, evidence, inference, and recovery contracts.
- Implemented Firebase AI Logic modes, App Check, five responsibilities in two model calls, evidence validation, and deterministic fallback.
- Implemented responsive React PWA, complete IndexedDB hydration, hosted replay, and authenticated connected monitoring.
- Implemented privacy firewall, collector, real Docker services, three failure modes, and approved recovery.
- Passed lint, typecheck, 70 unit/integration tests, 2 benchmark tests, 3 demo tests, 14 local E2E tests, production build, and Compose validation.
- Started all eight Docker services; verified sustained traffic, telemetry, incident grouping, recovery, and three post-recovery checkout checks.
- Verified production application-shell reload offline.
- Configured Firebase project `incidentiq-59bfc` locally with reCAPTCHA Enterprise App Check.
- Verified successful Firebase AI Logic `gemini-3.5-flash-lite` calls and SDK-reported `IN_CLOUD` metadata.
- Verified Hybrid automatic cloud fallback in a fresh Chrome context where the local model was unavailable.
- Added model-specific quota cooldown, prompt budgets, duplicate clustering, queue bounds, concurrency isolation, and Outage Survival Mode.
- Deployed Firebase Hosting at `https://incidentiq-59bfc.web.app` and verified production App Check exchange.
- Redeployed combined optimized build; hosted E2E passed 16/16 across desktop and mobile.
- Added fresh screenshots captured from successful deployed cloud inference.

## Decisions

- P0 first; Firebase Gemini Developer API through `firebase/ai` only.
- Hybrid maps to `PREFER_ON_DEVICE`, private to `ONLY_ON_DEVICE`, cloud to `ONLY_IN_CLOUD`.
- Cloud model: stable `gemini-3.5-flash-lite`; on-device model is Chrome-managed Gemini Nano 4.
- IndexedDB remains source of truth; optional cloud sync is out of P0.

## Blockers

- Chrome 153 reports `LanguageModel.availability()` as `unavailable` on this host. Only 5.6 GB disk was free; Chrome documents 22 GB.
- Firebase transitive Firestore/gRPC dependencies have four high advisories without a nonbreaking current-SDK fix.

## Remaining

- Verify on-device and offline inference on compatible Gemini Nano 4 hardware.
