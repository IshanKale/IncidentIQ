# Demo scenarios

All controller calls require `x-scenario-token`. The defaults below are development-only.

```bash
curl -X POST http://localhost:8790/inject \
  -H 'content-type: application/json' \
  -H 'x-scenario-token: incidentiq-scenario-token' \
  -d '{"scenario":"database-outage"}'

curl http://localhost:4100/checkout
```

Valid scenarios: `database-outage`, `payment-latency`, `payment-config`, and `dependency-failure`.
Recovery goes through the collector approval endpoint. The controller accepts only predefined action/target pairs.
