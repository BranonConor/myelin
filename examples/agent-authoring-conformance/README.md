# Agent-authoring conformance

This suite evaluates checked-in candidate `.myl` outputs deterministically. It
does not call an agent or model in ordinary CI.

```bash
npm run conformance:agent
```

The 20 bounded tasks cover parse, check, product lowering, trusted authority,
exhaustive outcomes, synchronous and named async rules, deterministic build,
runtime state, semantic review, accessibility requirements, and security
rejections. Public prompts and candidates live here; expected outcomes are
separated under `test/agent-conformance/ground-truth.json`.

Every task receives one point for each exact dimension:

1. syntactic validity;
2. type and semantic correctness;
3. authority compliance;
4. outcome exhaustiveness;
5. product-rule correctness;
6. accessibility requirements; and
7. byte-stable build plus trace equivalence.

`results.json` is stable machine-readable output. The checked-in fixtures
currently match all 20 expected success/rejection decisions and score 117/140.
Rejection candidates intentionally lose dimensions, so 120/140 is not a model
quality score. No live-agent performance is recorded or claimed.

## External agent adapter

An external system may write candidate files with the same basenames into an
isolated directory, then invoke:

```bash
npm run conformance:agent -- \
  --candidate-dir /absolute/path/to/candidates \
  --output /absolute/path/to/results.json
```

The adapter reads files only. It supplies test-owned deterministic trusted
bindings after parsing and never gives candidate source build-time authority,
provider installation, credentials, network access, or secrets. Keep model
name, version, prompt provenance, sampling settings, and run time in a separate
run record if publishing measurements; do not overwrite the checked-in fixture
result with an unattributed live run.
