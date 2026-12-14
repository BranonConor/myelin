# Myelin governance and compatibility policy

**Status:** Normative project policy.

This policy governs language changes, compatibility, deprecation, migration,
resolution schemas, and target adapters. The
[language specification](specification.md) defines semantics; this document
defines how those semantics evolve.

## 1. Authority and release artifacts

The Myelin project recognizes these authorities, in order:

1. a released language specification and approved errata;
2. accepted RFCs incorporated into that specification;
3. the versioned vanilla conformance suite;
4. the reference implementation; and
5. explanatory documentation and examples.

Prototype behavior that is not documented as **Current** is not a compatibility
promise. Proposed and unresolved material is never promoted implicitly.

Each release SHOULD publish:

- language version;
- compiler/checker version;
- resolution-artifact schema versions;
- vanilla semantic-contract version;
- conformance-suite version;
- supported feature and capability matrix; and
- migration notes.

## 2. Versioning

Myelin uses semantic versioning for the toolchain and an explicit language
version for source semantics.

- A **patch** may fix implementation defects where the released specification
  already determines the correct behavior. It must not reject previously valid
  source or change observable conforming behavior.
- A **minor** may add backward-compatible syntax, declarations, diagnostics,
  capabilities, or resolution schemas. New strict diagnostics that reject
  previously accepted portable source require deprecation first unless they
  close a security or data-loss defect.
- A **major** may remove deprecated behavior or make incompatible semantic,
  grammar, artifact, or adapter-contract changes.

Before 1.0, breaking prototype changes are permitted, but every release MUST
state them and provide a migration path when practical. The project will not use
pre-1.0 status to obscure known incompatibility.

Language, lock/artifact schema, compiler, and adapter contract versions are
related but independent. A compiler MUST declare the ranges it accepts and emits.

## 3. Compatibility

Compatibility is evaluated across:

- source parsing and static semantics;
- diagnostics that affect build success;
- resolution-artifact reading and staleness;
- resolved IR and capability contracts;
- browser-observable vanilla behavior;
- target-adapter conformance; and
- deterministic build identity.

A change is breaking if a conforming program with accepted inputs:

- no longer parses or checks;
- produces a different state transition, event order, accessible behavior,
  permission requirement, failure/cancellation outcome, or target observation;
- requires a new approval without a documented staleness rule;
- cannot read an artifact previously promised as supported; or
- produces non-equivalent target behavior.

Formatting, diagnostic wording, generated implementation structure, and
non-normative performance may change when stable codes, semantics, and declared
resource limits remain compatible.

## 4. Deprecation and migration

A deprecation MUST include:

- the deprecated contract and replacement;
- first warning release;
- earliest removal version;
- deterministic detection where possible;
- migration instructions;
- formatter or codemod support when mechanically safe; and
- resolution-artifact implications.

The normal post-1.0 removal window is at least one minor release and 90 days,
whichever is longer. Security, privacy, corruption, or standards-compliance
issues may use an accelerated process with a published rationale.

Compilers SHOULD be able to check source under an explicitly selected language
version. Automatic migration MUST preserve semantics or stop with a diagnostic;
it must never silently guess between materially different meanings.

## 5. RFC process

An RFC is required for:

- new or changed syntax;
- type-system or expression changes;
- component, event, module, or effect semantics;
- capability and permission categories;
- new resolver-owned decision categories;
- resolution provenance or approval changes;
- build-determinism input changes;
- compatibility or deprecation policy changes; and
- target-observable semantic changes.

Small clarifications and defect corrections may use a specification pull request
when they do not create a new design choice.

RFCs progress through:

1. **Draft:** problem, constraints, alternatives, compatibility, security,
   accessibility, determinism, resolution boundary, and conformance plan.
2. **Review:** public discussion and reference-prototype evidence where useful.
3. **Accepted:** maintainers record the decision and required specification,
   tests, migration, and implementation work.
4. **Implemented:** the reference implementation and conformance tests satisfy
   the accepted text behind any required feature gate.
5. **Stabilized:** released as Current semantics.
6. **Rejected**, **Withdrawn**, or **Superseded:** retained for decision history.

Acceptance does not make a feature current. Specification status changes only
when the release includes the required implementation and conformance evidence.

## 6. RFC decision criteria

Reviewers evaluate:

- fit with the bounded UI-language domain and explicit non-goals;
- deterministic semantics and actionable diagnostics;
- accessible default behavior and evidence obligations;
- strict/soft boundary and resolver decision limits;
- capability least privilege;
- failure and cancellation completeness;
- compatibility and migration cost;
- vanilla reference semantics;
- target-adapter testability; and
- implementation complexity relative to user value.

Designs that require arbitrary generated code, ambient authority, or editing
generated output are out of scope for 1.0.

## 7. Resolution and approval governance

Resolution schemas are versioned language-adjacent contracts. Adding a
resolver-owned category requires an RFC that defines:

- strict source authorization;
- complete value schema and limits;
- forbidden decisions;
- provenance and context inputs;
- deterministic materialization and precedence;
- staleness conditions;
- approval presentation;
- vanilla realization; and
- conformance tests.

Resolver providers do not define language semantics. A provider may produce a
proposal only; it cannot mark its own output approved. Project policy determines
who may approve and which resolver identities, models, contexts, and schema
versions are allowed.

## 8. Target-adapter conformance

Vanilla web is the normative Myelin 1.x target. An adapter may claim conformance
only for a named language and target-contract version after it:

1. passes the shared parse/check fixtures applicable to target input;
2. passes browser-observable semantic tests against the vanilla oracle;
3. demonstrates equivalent accessible names, roles, states, focus behavior,
   keyboard behavior, and form outcomes;
4. demonstrates equivalent action, event, async, failure, and cancellation order;
5. enforces identical capability and permission decisions;
6. reports unsupported features before generation;
7. passes deterministic rebuild checks under its declared artifact model; and
8. publishes a machine-readable capability and deviation report.

Allowed differences are implementation details that are not observable through
the specification's semantic model. DOM shape, class names, file layout, and
framework runtime may differ unless a specification feature makes them
observable.

An adapter MUST NOT:

- redefine a feature;
- silently approximate unsupported semantics;
- require framework-specific source;
- broaden permissions;
- call an agent during check/build; or
- claim full conformance from partial test coverage.

Adapter certification is version-specific and must be rerun when the language,
target contract, adapter, or relevant platform behavior changes.

## 9. Governance of unresolved questions

Unresolved questions remain explicit in the specification and roadmap. Examples
and experimental branches MAY explore alternatives, but documentation MUST label
them experimental. Maintainers SHOULD prefer the smallest contract that supports
the 1.0 domain and leaves room for compatible extension.
