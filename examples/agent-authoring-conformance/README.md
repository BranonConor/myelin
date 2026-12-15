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

The output must be outside the candidate directory and cannot overwrite a
candidate, manifest, ground-truth, or harness source file. Candidate files must
be regular files and may not import ambient project files. The adapter supplies
only task-owned contract digests and deterministic trusted bindings; candidate
source cannot broaden a contract and receive authority for the broadened shape.
It never gives candidate source provider installation, credentials, network
access, or secrets.

The report records stable candidate-set, task-manifest, ground-truth, and
harness digests. Keep model name, version, prompt provenance, sampling settings,
and run time in a separate run record if publishing measurements; do not
overwrite the checked-in fixture result with an unattributed live run.
