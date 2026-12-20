<p align="center">
  <img src="brand/assets/myelin-icon.svg" width="144" alt="Myelin logo">
</p>

<h1 align="center">Myelin</h1>

<p align="center">
  <strong>PROGRAM THE INTENT. COMPILE THE IMPLEMENTATION.</strong>
</p>

<p align="center">
  An experimental programming language for executable product intent.
</p>

<p align="center">
  <a href="docs/specification.md"><strong>Specification</strong></a>
  ·
  <a href="docs/tutorial.md"><strong>Tutorial</strong></a>
  ·
  <a href="site/README.md"><strong>Website</strong></a>
  ·
  <a href="https://branonconor.github.io/myelin/"><strong>Live site</strong></a>
  ·
  <a href="docs/roadmap.md"><strong>Roadmap</strong></a>
  ·
  <a href="examples/myelin-tour/README.md"><strong>RSVP tour</strong></a>
  ·
  <a href="examples/product-dogfood/README.md"><strong>0.6 dogfood</strong></a>
</p>

<p align="center">
  <a href="https://github.com/BranonConor/myelin/actions/workflows/pages.yml"><img src="https://github.com/BranonConor/myelin/actions/workflows/pages.yml/badge.svg" alt="GitHub Pages deployment status"></a>
</p>

---

Myelin lets teams author and review what a product shows, knows or remembers,
does, and guarantees without hiding those decisions inside implementation code.
People and agents can write bounded `.myl` source; agents can suggest only the
creative choices deliberately left open. Deterministic compilation then emits
ordinary portable HTML, CSS, and JavaScript, including a small generated runtime
where behavior needs it. No framework runtime is required.

Start with the [policy settings example](examples/policy-settings/README.md) to
compile a local interaction and review a proposed rule change. Read the
[product principles and boundaries](docs/product-principles.md) for what the
language can and cannot guarantee.

**Development 0.8:** [Neutral typed presentation](docs/rfcs/0010-neutral-typed-presentation.md)
corrects the legacy compiler's unrequested marketing aesthetics. Explicit
`languageVersion: "0.8"` uses readable neutral defaults, typed reusable layout,
hierarchy, appearance and responsive concepts, with opt-in effects. The
[reading, operations and settings examples](examples/neutral-presentation/README.md)
use different authored decisions and the same vocabulary. This is a bounded
development contract, not a release or proof of arbitrary-interface coverage.
Omitted versions remain 0.1; legacy presentation remains versioned, and exact
historical bytes require the exact historical compiler and inputs.

The deployed marketing site remains hand-authored under `site/src`;
`site/app.myl` compiles a separate semantic companion, and `site/compiled`
produces the isolated `/myelin-compiled/` replacement candidate. The
**Myelin Compiles Myelin** convergence stage now has a versioned deterministic
visual-conformance harness and an explicit oracle baseline. The pinned automated
matrix passes 288 region and 12 focus cases at unchanged thresholds. Candidate
component-reuse gaps and independent product, accessibility, and security
acceptance remain; route replacement requires separate explicit user approval.

## From idea to interface

| 01 · Describe the product | 02 · Review every choice | 03 · Compile with confidence |
| --- | --- | --- |
| Write concise `.myl` source for structure, information, actions, outcomes, and product rules. | Review product meaning, exact source changes, delegated choices, and deterministic before/after previews. | `check` and `build` never call a model. Exact accepted inputs reproduce the same portable output. |

```mermaid
flowchart LR
  I[Describe] --> S[Readable Myelin source]
  S --> R[Review product meaning]
  R --> C[Compile source plus reviewed inputs]
  C --> O[Standard web application]
```

> [!IMPORTANT]
> Myelin is a real language and deterministic toolchain. AI can propose bounded
> creative choices, but it is not part of the production compiler or runtime.

## Try Myelin in five minutes

```bash
npm install
npm run policy:check
npm run policy:build
npm run policy:review
```

Open [localhost:4174](http://localhost:4174) to compare the policy proposal, then explore:

- the [from-empty-file tutorial](docs/tutorial.md);
- the Myelin-authored [RSVP tour](examples/myelin-tour/README.md);
- the [0.3 keyed task list](examples/keyed-task-list/README.md);
- the [0.4 capability workbench](examples/capability-workbench/README.md);
- the three [0.6 product dogfood applications](examples/product-dogfood/README.md);
- the deterministic [agent-authoring conformance suite](examples/agent-authoring-conformance/README.md);
- the exact implemented forms in the [syntax lexicon](docs/lexicon.md).

## What the MVP includes

- A bounded `.myl` language with soft `feel` and `prefer` declarations.
- Strict structure, state, behavior, invariants, accessibility, responsive rules, and design tokens.
- Explicit language version 0.2 with typed pure expressions, optionals, lists,
  structural records, derived values, bindings, structural conditions, guards,
  atomic transactions, and enforced invariant classes.
- Explicit language version 0.3 with deterministic modules, reusable
  components, private local state, slots, typed FIFO events, and keyed lists
  whose component, DOM, focus, and browser-owned control identity follows the
  key across reorder.
- Explicit language version 0.4 with nominal typed capabilities, deny-by-default
  grants, queued structured concurrency, and trusted vanilla adapters for
  accessible forms, typed navigation, canonical browser storage, and exact
  allowlisted network operations, consented typed analytics, safe authentication
  sessions, confirmed payments, and user-mediated files. Custom classes require
  exact registered policy and host-installed adapter identities.
- Explicit language version 0.6 with product information/status declarations,
  trusted integration definitions, bounded product operations and outcomes,
  executable synchronous or named-phase product rules, and exact action guards,
  all lowered to the existing typed 0.4 semantic and runtime core.
- A typed AST that keeps soft intent separate from strict declarations.
- An opt-in [0.5 resolution-v2 foundation](docs/resolution-v2-foundation.md):
  authored stable intent IDs, closed schemas, canonical hash vectors, exact
  approval, deterministic preview/output identities, atomic vanilla builds and
  stage receipts. Migration and protected-policy CI closure remain deferred.
- A JSON resolution lock that materializes agent choices and binds them to a source hash.
- `parse`, `check`, `format`, `resolve`, and `build` CLI commands.
- A deterministic mock resolver requiring no credentials.
- A deterministic vanilla HTML/CSS/JavaScript backend that defines the reference semantics.
- A language server and development-installable VS Code extension for `.myl` diagnostics, formatting, highlighting, completion, and hover.
- A backend-free local semantic review UI with source/lock comparison,
  sandboxed vanilla preview, state/action inspection, relationship
  visualization, conformance reporting, and stable source navigation.
- A typed semantic conformance baseline with 0.1 compatibility and 0.2 runtime
  traces, rollback/event checks, security validation,
  portable source maps, compiler/backend identity, and byte-identical rebuild
  checks.
- Focused parser, validation, resolution, generation, and review-workflow tests.
- Three substantial 0.6 product applications with deterministic trusted mocks,
  checked-in build/review/migration expectations, and a 20-task agent-authoring
  conformance suite. The checked-in fixture result is not a live-model score.

The CLI, project-aware text tooling, product vocabulary, dogfood applications,
and local semantic review UI exist today. The next product work improves
product-level review summaries, generated vanilla UI quality, representative
applications, and editor workflows before a bidirectional canvas edits the same
`.myl` source.

The current v1 lock is a reviewable input, not proof of independent approval.
V2 supports signed approval, exact preview and atomic vanilla builds; protected
policy CI enforcement and legacy migration remain deferred.

## Product source and implementation boundaries

Myelin separates three kinds of work:

1. **Product source** is ordinary product/design-facing `.myl`. It describes
   what people see, what the interface knows or remembers, what happens, visible
   outcomes, and product rules.
2. **Integration definitions** are small named bridges such as
   `teamDirectory`. An engineer or technically inclined product developer
   defines what information a bridge accepts, what it returns, and the safe
   named ways it can fail. The definition may be written as a Myelin
   declaration, generated from an API schema, or supplied by a package.
   Provider implementation remains normal JavaScript/TypeScript or another host
   language outside product source.
3. **Trusted project setup** connects those names to real services and
   permissions: which URL, provider, SDK, route, or storage area implements the
   bridge; where credentials come from; and which operational defaults apply.
   It is reviewed infrequently, stays out of ordinary product diffs, and fails
   closed when a binding or grant is missing.

Yes, real external systems require some engineering setup. It is one-time
boundary work, not engineers rewriting the product UI in Myelin or designers
managing HTTP, SDKs, databases, auth tokens, promises, or adapters. Pure and
local interfaces require little or none.

## Quickstart

Requires Node.js 20 or newer.

```bash
npm install
npm run build

# Inspect the parsed unresolved representation.
node dist/cli.js parse examples/calm-journal.myl --json

# Strict checks pass only when unresolved intent is permitted.
node dist/cli.js check examples/calm-journal.myl --allow-unresolved

# Check or write canonical two-space formatting.
node dist/cli.js format examples/calm-journal.myl --check
node dist/cli.js format examples/calm-journal.myl --write

# Materialize soft intent with the deterministic mock resolver.
node dist/cli.js resolve examples/calm-journal.myl

# Build deterministic assets from source + reviewed lock. No model is called.
node dist/cli.js build
```

Generated files appear in `generated/calm-journal`. The resolution artifact appears at `.myelin/calm-journal.lock.json`.

During development, `npm run cli -- <command>` runs the TypeScript entrypoint directly:

```bash
npm run cli -- resolve examples/calm-journal.myl
npm run cli -- build
npm run review:example
```

## A small product example

```myelin
app "Policy settings"
  information
    changeSummary: temporary string = "Require review before publishing"
    reviewStatus: status ReviewStatus = draft | reviewed | saved
  structure
    screen settings
      heading title "Policy settings" level 1
      text status content = reviewStatus
      button review "Mark reviewed" action reviewChange
      button save "Save change" disabled = reviewStatus != reviewed action save
  behavior
    action reviewChange
      set reviewStatus = reviewed
    action save
      set reviewStatus = saved
  rules
    cannot save unless reviewStatus = reviewed
    after save
      reviewStatus = saved
```

Myelin source uses `.myl`. The extension is short enough for frequent authoring, directly recognizable as Myelin, and unlikely to be confused with a general-purpose implementation language.

The visual distinction is intentional:

- `information` distinguishes product information, remembered values,
  temporary interaction values, derived values, and closed visible statuses.
- `rules` are executable acceptance criteria, not documentation prose.
- Two-space indentation is syntax. Structure, information, behavior, and rules
  have parser, type, reference, and compiler semantics.

The brace-free rule applies to `.myl` product source. `myelin.config.ts` uses TypeScript object-literal syntax, but Myelin statically evaluates only closed declarative data; imports of runtime values, calls, computed values, accessors, and other executable code are rejected.

## Commands

| Command | Purpose |
|---|---|
| `myelin parse <file> [--json]` | Parse source and inspect the unresolved AST. |
| `myelin check <file> [--allow-unresolved]` | Validate strict semantics. By default, unresolved soft declarations are errors. |
| `myelin format <file> [--check \| --write]` | Print, verify, or write canonical two-space Myelin formatting. |
| `myelin resolve <file> [--config file] [--lock file]` | Invoke the configured resolver and write a reviewable lock. |
| `myelin build [file] [--config file] [--lock file]` | Validate source plus lock and run the configured deterministic vanilla target. |
| `myelin review <base.myl> <proposed.myl> [review options]` | Run the local semantic source, resolution-artifact, conformance, and preview review UI. |
| `myelin resolution attest <file> ...` | Create a detached producer attestation with an external Ed25519 key. |
| `myelin resolution approve <file>` | Reconstruct and sign the exact current proposal/build-input identity under protected trust; caller-supplied digest payloads are rejected. |
| `myelin resolution verify <file> --proposal <file> ...` | Verify producer provenance, protected trust pins, scopes, revocation and approval quorum offline. |

`--allow-unresolved` is an explicit prototyping escape hatch. Backends then use deterministic defaults, but the result no longer represents reviewed agent decisions.

## Where determinism begins

Parsing, strict validation, source hashing, lock validation, resolved-token precedence, and vanilla generation are deterministic for the same Myelin version, source, lock, and configuration. `check` and `build` never invoke a resolver. An agent resolver is not deterministic merely because it is callable from the toolchain, so Myelin isolates that call inside the explicit `resolve` phase and stores its result as data rather than executable code.

The included mock resolver is deterministic so examples and tests are reproducible. A real model-backed resolver remains probabilistic and must produce the same `ResolutionDecision[]` contract for review.

## Documentation

- [Normative language specification](docs/specification.md)
- [RFC 0001: Typed semantic core](docs/rfcs/0001-typed-semantic-core.md)
- [RFC 0004: Resolution artifact v2 (through layer 8b; migration and protected CI deferred)](docs/rfcs/0004-resolution-artifact-v2.md)
- [RFC 0005: Product vocabulary surface (0.6 layers 1-7 current)](docs/rfcs/0005-product-vocabulary.md)
- [RFC 0007: Typed bounded presentation attachments (0.7 current)](docs/rfcs/0007-typed-presentation-attachments.md)
- [RFC 0009: Accessible page controls and distinct enhancement acceptance (draft; not implemented)](docs/rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md)
- [Governance, compatibility, RFC, and adapter policy](docs/governance.md)
- [Official roadmap to 1.0](docs/roadmap.md)
- [Language overview](docs/language.md)
- [Step-by-step tutorial](docs/tutorial.md)
- [Syntax lexicon and lookup reference](docs/lexicon.md)
- [Compiler architecture and trust boundary](docs/architecture.md)
- [Target and agent configuration](docs/configuration.md)
- [Resolution lifecycle, lockfile review, IDEs, and harnesses](docs/resolution.md)
- [Local semantic review UI, run instructions, and limitations](docs/semantic-review.md)
- [Formatter, language server, and VS Code development guide](docs/authoring-tooling.md)
- [Myelin-built RSVP tour](examples/myelin-tour/README.md)

## Development

```bash
npm run check
npm run test:tooling
npm run build:tooling
npm run package:vscode
```

The client-facing marketing site is isolated in [`site/`](site/README.md). Run
`npm run site:dev` for its WebGPU-first local preview or `npm run site:check`
for the focused site validation and deterministic production build.

The prototype intentionally favors a narrow coherent language over broad syntax.
Editor support is text-focused but project-aware for configured diagnostics,
cross-module capability/component navigation and references, completions, and
authority hover. The local semantic reviewer provides deterministic sandboxed
preview and mock task controls; visual editing remains deferred. Vanilla HTML/CSS/JavaScript is the sole supported target and semantic reference
backend. It emits ordinary portable web files plus compiler-owned runtime code
where needed; generated JavaScript is derived implementation, not a promise of
hand-written-looking or one-to-one source translation. Future framework
adapters must preserve authored product semantics rather than becoming peer
source models.
