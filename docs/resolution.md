# Agent resolution lifecycle

> **Current lifecycle guide.** The normative staged model, allowed decision
> boundaries, provenance, approval, and staleness contracts are defined in the
> [language specification](specification.md#9-soft-intent-and-staged-resolution).

The normative proposal for M4 is
[RFC 0004: Resolution artifact v2](rfcs/0004-resolution-artifact-v2.md).
It is **Current, with slices 1-6 implemented**: authored IDs, closed schemas,
canonical hashing, exact-byte `whole-source/1` context/dependency digests, bounded typed
proposal generation, safe selective decision retention, detached producer
signatures, repository-pinned trust, independent approval/quorum and revocation,
exact BuildInput reconstruction, output inventories, deterministic stage
receipts, signed receipt verification, atomic approved vanilla builds,
analysis-first legacy migration, protected-base CI, clean-checkout reproduction
and package/conformance closure. See the
[v2 contract](resolution-v2-foundation.md). Repository adoption still requires
external branch-protection and trust/reviewer enrollment;
v1 lock presence is not independent approval.

For v2, the approved target identity includes its exact output directory.
Publication accepts only a direct child of the trusted project root, refuses
unrelated existing files, reloads source and configuration immediately before
the atomic rename, and treats deterministic stage receipts as non-authorizing
audit records.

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

The lock uses source-order soft-intent IDs and sorted backend token output
where applicable. IDs can shift when intents are inserted; they are not stable
across refactors. RFC 0004 specifies authored IDs without granting module-local
soft intent or allowing old approvals to follow moved decisions.

## CLI, IDE, and external harnesses

The resolver boundary is transport-agnostic:

- **CLI:** `myelin resolve` loads an adapter and writes the lock.
- **IDE:** an extension can parse the file, present each soft intent as a decision card, call an agent, and save the same lock schema.
- **External agent session:** an agent can receive the unresolved AST and context, return `ResolutionDecision[]`, and hand the result to a trusted writer.

In all cases, the deterministic compiler begins at an accepted source-plus-lock pair. The identity of the process that produced the proposal does not change the trust model.

The IDE and external harness are not competing compilers. They are different clients of the same parser, checker, resolver contract, lock format, and build engine. The intended primary client is an IDE/visual editor; the external harness is replaceable infrastructure for agent-first authoring or resolution.

## Approval and policy

Legacy builds consume valid locks but verify no independent approval. This is a
prototype limitation, not the 1.0 approval contract. The v2 artifact requires proposal/approval
separation and bound provenance. Production systems will need:

- Signatures or provenance for locks.
- Policy checks on allowed resolver IDs and versions.
- Explicit reviewer metadata.
- Value schemas and allowlists by decision kind.
- Separate proposal and approval files or states.
- CI checks that regenerate and compare outputs.

RFC 0004 implements these rules with a closed presentation-only catalog,
detached Ed25519 producer/approval attestations, protected repository trust
roots, revocation and independent signer policy. Every capability-sensitive
change invalidates all decisions in the affected entry and requires strict
authority review and the designated multi-approver quorum.

Legacy `resolve` emits `lockVersion: 1`; explicit v2 `resolve` emits an
unapproved `artifactVersion: 2` proposal. The graph-only `lockVersion: 2`
described in RFC 0002 is not implemented and is not the new
`artifactVersion: 2` proposal format. Legacy `check` validates source without
loading a resolution lock unless `--lock` is explicit; `build` loads the lock.
V2 check/status load an explicitly selected proposal, recompute conservative
context and expose dependency/retention/provenance data. With pinned trust
configuration they also verify producer signatures, approval roles/scopes,
quorum, revocation and expiry offline. `resolution approve` reconstructs and
signs the exact current BuildInput rather than accepting digest arguments.
Preview, output verification, materialization and build use the same exact-input
acceptance engine and remain fail closed without current producer trust,
independent approvals, quorum, protected baseline evidence and reproducible
output.

[Migration](rfcs/0004-resolution-artifact-v2.md#12-migration-from-myelinlockjson)
preserves old files, assigns reviewed authored IDs, converts only exactly
representable values, rebuilds complete provenance and context, and obtains
fresh approval. No current lock or Git review becomes a v2 approval automatically. Use
`myelin resolution migrate` with an explicit mapping file to produce a
machine-readable plan and optional isolated output tree. Retention saves
unchanged values, not the review of a changed exact build snapshot.
