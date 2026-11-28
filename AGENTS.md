# IncidentIQ agent boundaries

- Firebase and Architecture: `apps/web/src/firebase`, `apps/web/src/inference`, `apps/web/src/agents`, Firebase config.
- Frontend: remaining `apps/web` files and visual tests.
- Backend and DevOps: `apps/collector`, `demo`, Docker, CI.
- Security and QA: `packages/privacy`, `packages/telemetry`, root tests, security review.
- Shared contracts in `packages/contracts` are orchestrator-owned. Request contract changes instead of editing them.
- Do not spawn subagents.
