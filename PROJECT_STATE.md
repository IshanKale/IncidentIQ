# IncidentIQ project state

## Completed

- Verified official Firebase hybrid Web APIs and current model list on 2026-11-28.
- Confirmed SDK requires Firebase JS v12.5.0+, Chrome Desktop 139+, and user-activated device model initialization.
- Defined strict shared telemetry, incident, evidence, inference, and recovery contracts.
- Implemented Firebase AI Logic modes, App Check, five-stage investigation, evidence validation, and deterministic fallback.
- Implemented responsive React PWA, IndexedDB retention, hosted replay, and authenticated connected monitoring.
- Implemented privacy firewall, collector, real Docker services, three failure modes, and approved recovery.
- Passed lint, typecheck, 24 unit tests, 4 E2E tests, production build, and Compose validation.
- Started all seven Docker services; verified telemetry, incident grouping, recovery, and post-recovery checkout.
- Verified production application-shell reload offline.
- Configured Firebase project `incidentiq-59bfc` locally with reCAPTCHA Enterprise App Check.
- Verified real Firebase AI Logic requests reached `gemini-3.8-flash`; quota errors fail safely into deterministic analysis.
- Deployed Firebase Hosting at `https://incidentiq-59bfc.web.app` and verified production App Check exchange.
- Added screenshots captured from the deployed application.

## Decisions

- P0 first; Firebase Gemini Developer API through `firebase/ai` only.
- Hybrid maps to `PREFER_ON_DEVICE`, private to `ONLY_ON_DEVICE`, cloud to `ONLY_IN_CLOUD`.
- Cloud model: stable `gemini-3.8-flash`; on-device model is Chrome-managed Gemini Nano 4.
- IndexedDB remains source of truth; optional cloud sync is out of P0.

## Blockers

- Firebase free-tier daily `generateContent` quota is exhausted; successful cloud output must wait for reset.
- Chrome 153 reports `LanguageModel.availability()` as `unavailable` on this host.
- Firebase transitive Firestore/gRPC dependencies have four high advisories without a nonbreaking current-SDK fix.

## Remaining

- After quota reset, verify successful cloud inference, official fallback, and `IN_CLOUD` source metadata.
- Verify on-device and offline inference on compatible Gemini Nano 4 hardware.
