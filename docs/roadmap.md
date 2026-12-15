# Myelin roadmap to 1.0

**Status:** Official implementation roadmap.

This roadmap orders work from the current prototype to a production-ready 1.0.
It references the [normative specification](specification.md) rather than
repeating semantic designs. Milestones are dependency gates, not date promises.

## Success definition

Myelin 1.0 is complete when a team can author, review, test, and ship a
production-quality stateful web interface without editing generated output.
The language remains bounded to UI structure, state, behavior, constraints,
accessibility, responsive design, declared capabilities, and approved soft
intent. General-purpose and backend programming remain non-goals.

## Dependency order

```mermaid
flowchart LR
  M0[M0 Prototype baseline] --> M1[M1 Semantic core]
  M1 --> M2[M2 Composition and reactive UI]
  M2 --> M3[M3 Effects and application capabilities]
  M3 --> MP[Next: Product vocabulary and dogfood]
  M1 --> M4[M4 Resolution governance]
  M2 --> M5[M5 Accessibility and conformance]
  M3 --> M5
  MP --> M5
  M4 --> M5
  M5 --> M6[M6 Authoring product]
  M6 --> M7[M7 1.0 stabilization]
```

Work may proceed in parallel only where the graph allows. Syntax implementation
must follow an accepted semantic contract and conformance plan.

## M0 — Prototype baseline

**Status:** Current.

**Scope**

- indentation-aware parser and typed prototype AST;
- strict scalar state and ordered `set`/`toggle` actions;
- semantic structure, accessibility metadata, responsive rules, and tokens;
- explicit soft intent and source-hash-bound lock;
- parse/check/resolve/build CLI;
- canonical formatter, shared construct metadata, single-file language server,
  and development-installable VS Code extension with diagnostics, formatting,
  syntax highlighting, completion, and hover;
- deterministic vanilla target;
- compiler/backend identity, source and configuration hashes, resolution hash,
  portable `myelin.sources.json` traceability, and explicit unsupported-semantics
  metadata;
- security validation for output-bound image URLs and CSS token values; and
- typed semantic conformance fixtures covering generated output, runtime action
  traces, accessibility metadata, unsupported semantics, escaping, security, and
  byte-identical clean builds.

**Exit criteria**

- `npm run test:all` passes;
- authoring-tooling workspace checks, tests, builds, and VS Code packaging pass;
- current syntax and limitations are accurately marked in the specification;
- check/build never invoke an agent;
- same accepted current inputs produce identical generated files; and
- conformance fixtures pass for validation, runtime traces, security boundaries,
  source traceability, and reproducibility;
- existing docs defer normative claims to the specification.

## M1 — Typed semantic core

**Depends on:** M0.

**Design contract:** [RFC 0001: Typed semantic core](rfcs/0001-typed-semantic-core.md).

**Status:** Current in explicit language version 0.2. Language version 0.1
remains the default compatibility mode.

**Scope**

- accepted RFC for typed values and pure expressions;
- expression AST, name resolution, type checker, and stable diagnostics;
- conditions, derived values, state-to-view bindings, and enforceable invariants;
- precise synchronous transaction and render observation points;
- strict token schemas and validation;
- language-version selection and formatter support for the accepted expression
  grammar.

**Measurable exit criteria**

- all proposed scalar/expression operators have positive and negative fixtures;
- ill-typed programs cannot reach target generation;
- condition and binding tests assert browser-observable vanilla behavior;
- invariant enforcement boundaries are tested and documented;
- formatter output is idempotent and preserves parsed semantics;
- every M1 diagnostic has a stable code and source span; and
- clean rebuilds pass byte-for-byte comparison.

## M2 — Components, lists, and modules

**Depends on:** M1.

**Design contract:**
[RFC 0002: Components, composition, keyed lists, and modules](rfcs/0002-components-composition-and-modules.md).

**Status:** Current for explicit language version 0.3. The accepted module
graph, checker, component runtime, slots, conditional lifecycle, typed event
delivery, dynamic keyed-list identity/reconciliation, graph-aware artifacts,
and browser-observable identity conformance are implemented.

**Scope**

- accepted RFC for components, inputs, slots, events, keyed lists, and modules;
- explicit component data flow and local-state isolation;
- conditional and repeated semantic structure;
- static import/export graph and transitive source identity;
- component accessibility contracts.

**Measurable exit criteria**

- a multi-file application compiles without source duplication;
- required/defaulted inputs, slot cardinality, and event payloads are type-checked;
- keyed reorder tests preserve semantic identity and local state;
- module graph diagnostics cover missing exports, cycles per policy, and duplicate
  names;
- transitive source changes correctly invalidate build and resolution inputs; and
- no component can access parent state or undeclared capabilities.

## M3 — Async effects and application capabilities

**Depends on:** M2.

**Design contract:**
[RFC 0003: Async effects and typed capability permissions](rfcs/0003-async-effects-and-typed-capabilities.md).

**Status:** Current for explicit language version 0.4. Contracts,
parser/formatter ASTs, static shape diagnostics, trusted permission binding,
canonical manifests, graph/source-map/review foundations, and editor awareness
are implemented. Slice 4 adds deterministic `latest` supersession, keyed
`all`, explicit and lifecycle cancellation, whole-sequence timeout, bounded
idempotent retry, one-winner race arbitration, stale-result suppression, and
browser/runtime conformance fixtures. Slice 5 adds trusted production vanilla
adapters for typed forms, navigation, storage, and network, with native
validation/focus, history and navigation cancellation, canonical versioned
storage, exact network operations, CSP reporting, and browser conformance.
Slice 6 adds consented typed analytics, trusted-provider authentication,
confirmed payment operations, user-mediated files, and registered custom
class/adapter enforcement with redacted deterministic conformance fixtures.
Slice 7 completes authority-aware semantic review and scripted mock previews,
project-wide capability navigation/references and config-aware diagnostics,
resolver authority restrictions, safe all-class examples, effective-authority
and CSP reports, deterministic packaging, and clean-checkout conformance.

**Scope**

- accepted structured-concurrency and capability RFCs;
- explicit success, failure, and cancellation handling;
- forms and validation;
- navigation;
- typed storage;
- allowlisted typed network operations;
- permission grants and capability manifests.

**Measurable exit criteria**

- every effect fixture proves success, typed failure, cancellation, and late-result
  suppression;
- the checker rejects unhandled reachable outcomes;
- permissions are denied by default and recorded in the build manifest;
- form fixtures meet native keyboard, labeling, error, and submission semantics;
- navigation fixtures cover history, focus, title, parameters, and cancellation;
- storage and network fixtures cannot exceed declared namespaces/origins; and
- a representative production-style application uses no generated-file edits or
  arbitrary JavaScript escape hatch.

## Next language milestone — Product vocabulary and dogfood

**Depends on:** M3.

**Design contract:**
[RFC 0005: Product vocabulary surface](rfcs/0005-product-vocabulary.md).

**Status:** Implementation layers 1-7 are Current for explicit language version
0.6: information/status declarations and runtime lowering, trusted integration
declarations and nominal 0.4 lowering, bounded product calls, exhaustive typed
outcomes, latest/keyed ownership, retry, unified timeout cancellation,
source-map/review/tooling correspondence, ordinary generated JavaScript,
executable synchronous and named-phase product rules, exact action guards, and
closed typed outcome bindings. Version 0.5 remains allocated to RFC 0004
authored intent identities. Layer 6 adds project-aware product intelligence,
product-specific before/after semantic comparison with dual deterministic
preview states, fail-closed trace equivalence across source/lowering/generated
artifacts, and an explicit analysis-first 0.4 migration report. The analyzer
refuses ambiguous rewrites and never infers authority, integrations, phase
targets, or product intent.
Layer 7 adds three substantial executable product applications, deterministic
trusted mock scripts, checked-in build/review/migration expectations, runtime
success/failure/cancellation coverage, and a 20-task authoring conformance
suite with separated ground truth and a read-only external-agent adapter.
Checked-in fixture conformance is not reported as live model performance.

The 0.4 capability and structured-concurrency machinery remains the semantic
foundation. The next public language milestone should make that power read like
a product specification rather than exposing the foundation as Myelin's
personality.

**Scope**

- a coherent product-native vocabulary for information, remembered values,
  temporary interaction values, derived information, and closed product status;
- bounded domain verbs such as `load`, `remember`, `forget`, `go to`, `sign in`,
  `choose a file`, `pay`, `submit`, and `record analytics`;
- experience-oriented waiting, success, failure, timeout, retry, and
  keep-newest wording with exact deterministic lowering to 0.4;
- executable product rules using synchronous/phase-specific `after`, `while`,
  and `cannot ... unless`;
- clear separation between ordinary product source, integration definitions,
  and trusted project bindings;
- visual before/after review showing that product meaning survives lowering;
- substantial dogfood applications covering directory/search, preferences,
  forms, navigation, checkout, offline behavior, and cancellation; and
- agent-authoring conformance proving agents produce bounded canonical source
  rather than falling back to capability mechanics or host-language code.

**Measurable exit criteria**

- product/design reviewers can explain representative diffs without reading
  capability declarations, `await`, promise-like terminology, or generated JS;
- every product form has a normative typed lowering to existing strict
  primitives with no inferred permissions, outcomes, retries, or concurrency;
- formatter, parser, checker, language server, semantic review, source maps,
  and conformance fixtures agree on the accepted grammar;
- at least three substantial dogfood applications use the product surface
  without arbitrary JavaScript or edits to generated files;
- before/after review tests preserve exact behavior, permissions, transaction
  boundaries, cancellation, and late-result suppression;
- agent conformance fixtures reject vague natural-language prompting,
  undeclared bridges, invented failures, and non-canonical technical syntax;
- current 0.4 source has a documented compatibility and migration path; and
- advanced technical syntax remains available as an explicit escape hatch,
  never the default shown to product authors.

M4 approval work is not removed or weakened. Legacy locks remain reviewable
prototype inputs rather than independent cryptographic approval; the Current
v2 path is an explicit opt-in with separate trust and build acceptance.

## M4 — Resolution provenance and approval

**Depends on:** M1. May proceed in parallel with M2 and M3.

**Design contract:**
[RFC 0004: Resolution artifact v2, provenance, and approval](rfcs/0004-resolution-artifact-v2.md).

**Status:** Current for explicit language version 0.5. [Issue #9](https://github.com/BranonConor/myelin/issues/9)
is closed by the completed [resolution-v2 contract](resolution-v2-foundation.md). Explicit 0.5 authored
IDs/registry, closed schemas, JCS/domain hashes, conservative context and
dependency graphs, typed proposal generation, selective retention, golden
vectors, producer trust, revocation, independently reconstructed BuildInput
approval, quorum, shared inspection, exact per-target BuildInput reconstruction,
closed materialization, deterministic preview/output identities, complete
inventories, atomic multi-target publication, stage and signed verification
receipts, analysis-first legacy migration, protected-base CI, clean-checkout
reproduction, package provenance verification, and the machine-readable
conformance matrix are available. Deployment still requires external GitHub
branch-protection configuration and enrollment of repository trust/review
principals; those hosted settings are not changed by repository code.

**Scope**

- stable authored intent identities (no heuristic identity/approval reuse);
- per-intent and transitive-context digests;
- typed decision schemas and allowed-decision catalog;
- complete provenance;
- proposal/approval separation and attestation;
- precise staleness and selective re-resolution;
- deterministic review and preview identity.

**Implementation slices:** schema/identity/canonical vectors; context and
bounded decisions; trust/approval/revocation; exact build and preview; migration
and CLI/IDE workflows; protected-policy CI and conformance closure. See
[RFC 0004's dependency and acceptance gates](rfcs/0004-resolution-artifact-v2.md#17-implementation-slices-and-dependencies).
Capability-sensitive invalidation and multi-approver approval depend on the
implemented M3 authority model. Every slice must land before M4 is Current.

**Measurable exit criteria**

- resolvers cannot emit code, permissions, strict behavior, or undeclared values;
- every artifact decision validates against a versioned schema;
- source, context, compiler, policy, and schema changes produce specific staleness
  diagnostics;
- unrelated edits retain only decisions proven unaffected;
- proposal authors cannot self-approve under enforced policy;
- capability-sensitive changes invalidate all affected-entry decisions and
  require independent strict-authority review and the required quorum;
- legacy locks cannot migrate approval, and retained values cannot reuse an
  approval for changed exact inputs;
- approved preview/build inputs have a verifiable digest; and
- CI can reject unapproved, stale, untrusted, or non-reproducible artifacts.

## M5 — Accessibility and target conformance expansion

**Depends on:** M2, M3, and M4.

**Scope**

- expand the current typed fixture harness into a browser-observation harness;
- versioned accessibility rule catalog and evidence obligations;
- complete vanilla conformance coverage for all stable features;
- adapter capability/deviation report format;
- one experimental non-vanilla adapter used to validate the conformance process,
  not to redefine semantics.

**Measurable exit criteria**

- stable features have normative vanilla fixtures and browser-observable tests;
- existing compiler/backend identity, hashes, source maps, unsupported-semantics
  metadata, security fixtures, runtime traces, and reproducibility checks remain
  mandatory regression coverage;
- automated checks cover names, roles, states, focus, keyboard flows, form errors,
  landmarks, headings, and declared contrast inputs where statically knowable;
- manual/runtime evidence obligations are explicit and cannot be reported as
  automatically proven;
- the experimental adapter passes the declared supported subset and fails closed
  for unsupported features;
- event, state, navigation, effect, and cancellation traces match vanilla; and
- conformance results are machine-readable and version-bound.

## M6 — Project-aware IDE and visual approval workflow

**Depends on:** M5.

**Scope**

- expand the current single-file language server with project indexing, symbol
  navigation, rename, refactoring, code actions, and semantic completion;
- IDE source/resolution distinction;
- resolution proposal, provenance, diff, and approval UI;
- exact-input deterministic preview;
- generated-output diagnostics/source mapping;
- initial bidirectional visual editing over `.myl` source.

**Measurable exit criteria**

- diagnostics match CLI codes and semantics;
- preview identifies exact source, artifact, compiler, capability, and target
  digests;
- approval UI cannot approve stale or policy-invalid proposals;
- text and visual edits round-trip without a second design format;
- common structure/state/behavior edits need no generated-code inspection; and
- CLI, IDE, and CI consume the same parser/checker/artifact contracts.

## M7 — 1.0 stabilization

**Depends on:** M6.

**Scope**

- specification closure and unresolved-question disposition;
- compatibility, deprecation, and migration rehearsal;
- security, accessibility, determinism, and performance hardening;
- representative application suite;
- release and adapter certification process.

**Measurable exit criteria**

- all 1.0 specification sections are Current or explicitly deferred beyond 1.0;
- no open P0/P1 correctness, permission, determinism, data-loss, or accessibility
  defects;
- at least three representative applications cover forms, navigation, storage,
  network failure/cancellation, responsive behavior, and approved soft intent;
- applications rebuild in clean environments with matching artifact digests;
- a previous prerelease source/artifact corpus has documented automated or
  deterministic manual migration;
- the vanilla target passes the full conformance suite on supported browsers;
- release artifacts publish complete version and capability metadata; and
- generated output is never a required authoring surface.

## Recommended dependent branch order

From the current 0.4 baseline, implementation should proceed in independently
reviewable layers:

1. **Complete:** accept RFC 0005 with a complete 0.6 grammar, closed AST, and
   normative 0.4 lowering snapshots;
2. **Complete:** add 0.6 selection plus parser/formatter support for information
   categories and closed status metadata, without changing 0.1-0.5 parsing;
3. **Complete:** add integration declarations, explicit effect
   class/authority profiles, and lowering to nominal 0.4 capability contracts
   and manifests;
4. **Complete:** add product calls, exhaustive outcomes,
   keep-newest/keyed-each policies, retry, timeout-to-cancelled behavior, and
   source-map preservation;
5. **Complete:** add synchronous and async-phase product rules plus exact
   action-guard and binding-alias lowering;
6. add language-server, semantic-review, migration, and before/after trace
   equivalence tooling;
7. build substantial dogfood applications and agent-authoring conformance;
8. finish resolution-v2 trust, independent approval, exact build, and CI
   closure, in parallel with steps 2-7 wherever its stated dependencies allow;
9. expand accessibility and target-conformance coverage;
10. complete the project-aware language service and visual approval workflow;
    and
11. stabilize representative applications and release processes for 1.0.

Resolution artifact closure may proceed in parallel where its dependencies
allow, but expanding security machinery should support the product language
rather than displacing designer comprehension, dogfood evidence, and authoring
quality as the next public milestone.
