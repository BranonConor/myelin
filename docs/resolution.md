# Agent resolution lifecycle

> **Current lifecycle guide.** The normative staged model, allowed decision
> boundaries, provenance, approval, and staleness contracts are defined in the
> [language specification](specification.md#9-soft-intent-and-staged-resolution).

Resolution is an optional toolchain phase for source that contains soft intent. It is not the Myelin execution model. Myelin source remains a real language parsed, checked, previewed, and built by deterministic tooling; the resolver only proposes concrete data for declarations that intentionally permit judgment.

## Lifecycle

1. A designer authors strict declarations and optional soft declarations.
2. `parse` produces an unresolved AST. No agent is called.
3. `check --allow-unresolved` validates all strict semantics while acknowledging unresolved intent.
4. `resolve` passes soft intents to the configured resolver.
5. The resolver returns concrete typed decisions.
6. Myelin writes a resolution lock bound to the exact source hash.
7. A human reviews the lock diff.
8. `build` verifies the hash and decision coverage, materializes a resolved IR, and invokes the deterministic vanilla backend.

Steps 2, 3, 6, 7, and 8 do not require a model. In particular, `check` and `build` never call a resolver implicitly.

If source changes, the hash changes and the old lock is rejected with `MYL2101`. This deliberately forces re-resolution and review even when the change appears unrelated; finer-grained intent hashing is a roadmap item.

## Lock format

```json
{
  "lockVersion": 1,
  "sourceFile": "examples/calm-journal.myl",
  "sourceHash": "…",
  "resolver": {
    "id": "mock",
    "version": "1"
  },
  "decisions": [
    {
      "softIntentId": "soft-1",
      "kind": "feel",
      "prompt": "calm, trustworthy, and editorial",
      "values": {
        "color.background": "#f5f2ea",
        "color.accent": "#365f4b"
      },
      "rationale": "The deterministic mock selected its calm editorial preset."
    }
  ]
}
```

The lock is analogous to a package lockfile:

- Authored source says what may be chosen.
- The resolver proposes exact choices.
- The lock records what was chosen.
- The compiler consumes the locked values rather than asking again.

Projects should commit locks when they commit source. Generated target files may be committed or rebuilt according to project policy.

## Designer review model

A useful review has three layers:

1. **Myelin diff:** Did product structure, states, behavior, constraints, or open-ended intent change?
2. **Resolution-lock diff:** What exact choices did the agent add, remove, or alter? Did its rationale and resolver identity change?
3. **Rendered preview:** Does the deterministic output realize the approved source and lock acceptably?

Ordinary generated HTML/CSS/JS remains available for engineers, but it is not the primary designer review surface.

The lock uses stable soft-intent IDs and sorted backend token output where applicable, keeping diffs readable. The MVP's source-order IDs can shift when intents are inserted; explicit authored intent IDs are a likely future improvement.

## CLI, IDE, and external harnesses

The resolver boundary is transport-agnostic:

- **CLI:** `myelin resolve` loads an adapter and writes the lock.
- **IDE:** an extension can parse the file, present each soft intent as a decision card, call an agent, and save the same lock schema.
- **External agent session:** an agent can receive the unresolved AST and context, return `ResolutionDecision[]`, and hand the result to a trusted writer.

In all cases, the deterministic compiler begins at an accepted source-plus-lock pair. The identity of the process that produced the proposal does not change the trust model.

The IDE and external harness are not competing compilers. They are different clients of the same parser, checker, resolver contract, lock format, and build engine. The intended primary client is an IDE/visual editor; the external harness is replaceable infrastructure for agent-first authoring or resolution.

## Approval and policy

v0.1 treats presence of a valid lock as approval. This is a prototype limitation,
not the 1.0 approval contract. The proposed artifact requires proposal/approval
separation and bound provenance. Production systems will need:

- Signatures or provenance for locks.
- Policy checks on allowed resolver IDs and versions.
- Explicit reviewer metadata.
- Value schemas and allowlists by decision kind.
- Separate proposal and approval files or states.
- CI checks that regenerate and compare outputs.

Those features should strengthen the review boundary without allowing the resolver to emit executable target code.
