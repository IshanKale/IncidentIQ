# Root-cause accuracy benchmark

This test-only evaluator compares completed investigation outputs with four known demo scenario origins. Runtime code does not import the expectation manifest. The scenario controller identity and expected origin must be joined only after an investigation completes; neither value belongs in telemetry or prompts.

For each real run, record the scenario name, ranked `affectedService` values, referenced evidence IDs, and observed telemetry IDs. Pass those observations to `scoreRootCauseBenchmark`. Report top-one accuracy, top-three accuracy, and evidence-reference validity only from recorded runs.

Run the evaluator tests with:

```bash
npx vitest run tests/benchmark/root-cause.test.ts
```

The checked-in fixture validates scoring behavior. It is not an observed AI accuracy result.
