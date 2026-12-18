# Myelin roadmap to 1.0

**Status:** Official product and implementation roadmap.

Myelin 1.0 succeeds when a team can author, review, test, and ship a
production-quality stateful web interface from readable product intent without
editing generated output. The language remains bounded to UI structure,
information, behavior, outcomes, rules, accessibility, responsive design,
declared integrations, and approved soft choices.

The [product principles](product-principles.md) are the evaluation lens. New
infrastructure is valuable when it makes product source more readable, semantic
review more trustworthy, generated vanilla UI better, or shipping more
reliable. Infrastructure breadth is not an end in itself.

## Current foundation

The following shipped capabilities remain part of the product:

- **0.1-0.2:** parser, formatter, typed values and expressions, bindings,
  conditions, atomic actions, guards, and executable invariant classes;
- **0.3:** modules, reusable components, slots, events, and keyed lists with
  stable semantic and browser identity;
- **0.4:** typed capabilities, explicit outcomes, structured task ownership,
  cancellation, retry/timeout, trusted adapters, deny-by-default grants, source
  maps, manifests, and runtime traces;
- **0.5 / resolution v2 foundation:** stable authored intent identity, closed
  decisions, provenance, producer/approval trust, exact preview and BuildInput
  binding, atomic vanilla publication, inventories, and stage receipts;
- **0.6:** product information/status, integration declarations, bounded
  product operations, executable product rules, project-aware tooling,
  semantic before/after review, migration analysis, dogfood applications, and
  authoring conformance;
- **0.7:** typed bounded presentation attachments with compiler-owned surfaces,
  dedicated worker/OffscreenCanvas isolation, exact trusted implementation and
  toolchain identity, resource budgets, lifecycle, deterministic fallback,
  source maps, manifests, semantic review, and tooling; and
- **tooling:** CLI, language server, VS Code package, deterministic vanilla
  backend, local sandboxed semantic review, conformance fixtures, and
  byte-stable builds.

Resolution-v2 legacy migration and protected-policy CI closure are not current
on `main`. They remain isolated in open PR #65. The shipped approval and exact
build guarantees are not removed, but they should support rather than dominate
the public product direction.

## Product priorities

### P0 — Myelin Compiles Myelin

The current production site at `/myelin/` is hand-authored under `site/src`.
`site/app.myl` currently compiles only a semantic companion at
`/myelin-reference/`. That boundary is honest but not the destination.

The central milestone now includes `/myelin-compiled/` as a candidate generated
from Myelin source while the handcrafted site remains the exact
visual/behavioral/structural oracle. The compiled route must not read, copy,
transform, or package `site/src/index.html`, `site/src/styles.css`, or
`site/src/main.js`. It may not contain duplicated hand-authored HTML, CSS, or
ordinary interaction JavaScript.

**Current convergence slice:** the generated candidate now covers all
nine editorial themes with semantic landmarks, inline heading/action composition, safe links,
code/diff presentation, ARIA tabs, a typed clipboard action, closed editorial
roles, responsive mobile presentation, repeatable viewport reveals, closed
hover/focus/active transitions, reduced-motion ambient override behavior,
deterministic output, exact Pages-subpath routing, and a compiler process that
cannot read `site/src`. Complete compiler-owned semantic HTML now exists before
JavaScript, static mode preserves the authored initial projection (including
the generated panel's `staticHidden true`), and the runtime validates
source/instance ownership before attaching behavior. The restricted build
worker and TypeScript compiler remain covered by the same boundary and
adversarial mutation test. The runtime now has one deterministic reveal/listener
owner, stale-node guards, visibility pause/resume, a bounded fallback timer, and
complete `pagehide`/destroy cleanup. The machine-readable parity inventory
reports 31 exact, 0 substantial, and 2 component-reuse gaps: an imported
`SectionHeading` is unused and no `ActionLinks` component exists. Inline
duplication does not establish candidate reuse. A separately scoped use of
existing components/slots could close these gaps without a new language feature.
The typed GPU presentation
attachment is current in 0.7. The `myelin-web-visual-conformance/1` methodology pins Chrome,
viewports, device scale, fonts, color profile, motion/time/input state,
renderer modes, stabilization, baseline integrity, geometry/style/accessibility
projections, and strict pixel thresholds. The final pinned detached-package
matrix passes all 288 regions and 12 focus cases without changing thresholds
or the oracle baseline. All 18 hero paint failures are closed through existing
semantic composition and generalized editorial roles. The visual report's
automated readiness is true. The bounded 0.7 `clipboard-success` button policy
now shows transient feedback only after actual clipboard fulfillment, with
per-control latest-activation ownership, a checked reset duration, current-content
restoration, explicit failure and teardown protection. Native clipboard
write/read and pointer/keyboard activation are covered alongside deterministic
race, timing, instance and hydration contracts. Broader product readiness
remains false pending component reuse and independent acceptance, not an
outstanding clipboard I/O/lifetime implementation gap. The selected next design
is a separate local enhanced candidate with system-respecting page pause and
persistent authored clipboard outcomes, alongside a legacy parity fixture.
[Draft RFC 0009](rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md)
defines the proposed opt-ins, transparent distinct acceptance, and existing-slot
reuse plan; none is implemented by that design document. Manual
assistive-technology evidence is pending. Independent final
visual/product/security review is still required, followed by separate
explicit user approval before any route swap.

Myelin must author or generate all meaningful:

- content, semantic document structure, links, code presentation, and review
  tabs;
- layout, composition, responsive variants, styling, and design tokens;
- accessibility metadata and keyboard/focus behavior;
- state, interactions, clipboard affordance, transitions/reveal behavior, and
  ordinary lifecycle behavior; and
- deterministic vanilla output, manifests, and source correspondence.

The GPU contour field may remain a bounded typed **presentation attachment**
implemented in hand-authored WebGPU/WebGL host code. Its inputs, output
canvas/DOM ownership, lifecycle, fallback, resource budget, and authority must
be declared and reviewable. The compiled route may import host code only through
that feature; it may not expose an arbitrary script, DOM, HTML, CSS, or
JavaScript escape hatch.

Parity evidence must include:

- visual comparison at a declared desktop/mobile viewport matrix;
- semantic DOM and meaningful-content comparison;
- interaction, keyboard, focus, clipboard, and review-tab scenarios;
- accessibility checks and explicit manual evidence obligations;
- reduced-motion, WebGPU, WebGL, CSS/static fallback, visibility, resize, and
  teardown behavior;
- byte-stable clean builds and exact `/myelin-compiled/` Pages-path smoke tests;
  and
- an automated assertion that the compiled build never reads or copies the
  handcrafted site source files.

Work backward from parity failures. Likely bounded language/backend needs
include rich semantic document/content elements, links, code blocks, tabs,
reusable editorial components, layout/composition, product-facing presentation
vocabulary, responsive variants, transitions/reveal behavior, clipboard
interaction, experiential lifecycle hooks, and typed presentation attachments.
Do not prescribe all syntax in advance: each addition must remain intent
oriented, typed, reviewable, and deterministically lowered.

After independent parity verification, a separate explicit deployment PR may
propose that `/myelin-compiled/` replace the handcrafted production
implementation. The old handcrafted site becomes a reference fixture only
after user review of that deployment decision.

### P0 — Make product source the default

- Lead tutorials, examples, completion, hover, and documentation with 0.6
  product vocabulary.
- Remove engineering terms from ordinary source when an exact product-native
  form exists.
- Improve syntax and diagnostics that still require authors to understand
  capability lowering, phase identities, configuration digests, or compiler
  topology for common work.
- Preserve advanced 0.4 syntax as an explicit boundary/escape surface.

**Exit:** a designer or PM can explain representative source and changes in
terms of the product without reading generated JavaScript or capability syntax.

### P1 — Make semantic review the adoption wedge

- Produce concise product-level summaries for visible structure, information,
  actions, outcomes, and guarantees.
- Add durable reviewer-supplied decision context and stable rule identities.
- Complete graph-shaped source navigation and distinguish product change,
  integration contract change, trusted setup change, and generated evidence.
- Improve deterministic desktop/mobile before/after previews, responsive
  presets, keyboard flows, and state/outcome scenarios.
- Keep review descriptive: never infer rationale or present review as approval.

**Exit:** a team can use Myelin first to review a meaningful UI change even
before adopting it as the only authoring surface.

### P2 — Raise generated vanilla UI quality

- Improve accessible form, validation, status, error, empty, loading, and
  cancellation presentation.
- Establish useful responsive and visual defaults without hiding strict source
  meaning.
- Expand browser-observable conformance for focus, keyboard interaction,
  navigation, forms, accessibility metadata, and runtime state transitions.
- Keep output portable, inspectable, and framework-free.

**Exit:** representative applications are credible products, not compiler
demos, and require no generated-file edits.

### P3 — Prove authoring quality with representative products

- Grow the policy settings, support directory, approval workflow, checkout, and
  onboarding/settings corpus.
- Measure whether people can comprehend semantic changes and whether agents
  produce canonical bounded source rather than host-language or low-level
  capability code.
- Publish current fixture evidence accurately; do not turn checked-in agent
  fixtures into claims about live model quality.

**Exit:** at least three production-shaped applications cover local and
  integrated flows, success/failure/cancellation, responsive behavior,
  accessibility, and semantic review.

### P4 — Deliver the authoring product

- Add project-wide refactors and code actions that operate on product concepts.
- Embed semantic review and exact previews in the editor.
- Add a bidirectional visual editor over the same `.myl` source, not a second
  design format.
- Make trusted setup discoverable without placing provider mechanics in
  ordinary product source.

**Exit:** text, semantic review, and visual editing round-trip through one
canonical program.

### P5 — Stabilize shipping and 1.0

- Complete compatibility, migration, accessibility, performance, determinism,
  and release conformance.
- Continue resolution-v2 migration/protected CI work after independent review
  and repository policy setup.
- Certify the vanilla reference target. Consider other adapters only when they
  preserve the same observable semantics and serve demonstrated adoption needs.

**Exit:** all stable features have normative browser-observable fixtures;
release artifacts identify exact inputs; no open P0/P1 correctness,
accessibility, permission, determinism, or data-loss defects remain.

## Concrete next sequence

1. Continue **Myelin Compiles Myelin** through RFC 0009's serial contract,
   motion, clipboard-outcome, local enhanced build/acceptance, and existing
   component-reuse PRs. Keep the legacy fixture on the unchanged full parity
   profile; report intentional enhanced mismatches separately. Complete manual
   and independent acceptance before any separately approved production change.
2. Refine the policy-settings flagship and product-first tutorial path.
3. Stabilize product rule identity and reviewer-supplied decision context.
4. Add graph-complete semantic summaries and desktop/mobile review scenarios.
5. Improve generated form/status/error/responsive primitives and conformance.
6. Expand product applications and comprehension/agent-authoring evaluation.
7. Integrate semantic review into the editor, then prototype visual editing.
8. Finish independently reviewed migration/protected-CI closure and 1.0 release
   hardening without displacing the product milestones above.

## Explicitly deprioritized

- framework adapters without a demonstrated product need;
- broader orchestration or general-purpose programming;
- backend, database, infrastructure, or arbitrary JavaScript authoring;
- security/research machinery that does not directly protect a current product
  workflow;
- additional approval protocols before the shipped workflow is usable and
  understandable; and
- syntax expansion that is not exercised by a representative application and
  semantic-review story.
