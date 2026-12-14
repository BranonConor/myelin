# Async phase runtime example

Build with:

```bash
node --import tsx ../../src/cli.ts build app.myl --config myelin.config.json --allow-unresolved
```

The generated page exposes the deterministic slice 3 mock protocol through
`myelin.installMockAdapter(alias, script)` and advances scripted logical turns
with `myelin.advanceMockScheduler()`. The start phase commits `status =
"loading"` before adapter dispatch; the terminal branch later runs as a fresh
atomic phase.

This example intentionally uses only one active `latest` task. Supersession,
keyed `all`, timeout, retry, explicit cancellation, and teardown cancellation
remain fail-closed until structured-concurrency slice 4.
