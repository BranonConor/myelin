<p align="center">
  <img src="brand/assets/myelin-icon.svg" width="144" alt="Myelin logo">
</p>

<h1 align="center">Myelin</h1>

<p align="center">
  <strong>DESCRIBE IT. SHIP IT SAFELY.</strong>
</p>

<p align="center">
  A readable programming language for building web interfaces with AI agents.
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

Myelin lets people and AI agents build interfaces together without hiding
product decisions inside generated code. You write what people see, what the
interface knows or remembers, what happens, visible outcomes, and product rules
in readable `.myl` source. Agents can suggest only the creative choices you
deliberately leave open. You review those choices before the compiler produces
ordinary portable HTML, CSS, and JavaScript, including a small generated runtime
where behavior needs it. No React or framework runtime is required.

## From idea to interface

| 01 · Describe the product | 02 · Review every choice | 03 · Compile with confidence |
| --- | --- | --- |
| Write concise `.myl` source for what people see, remember, do, and experience. | See the exact values and reasoning an agent proposes before accepting them into the current prototype lock. | `check` and `build` never call a model. The same source and reviewed lock reproduce the same output. |

```mermaid
flowchart LR
  I[Describe] --> S[Readable Myelin source]
  S --> R[Review agent suggestions]
  R --> C[Compile source plus reviewed inputs]
  C --> O[Standard web application]
```

> [!IMPORTANT]
> Myelin is a real language and deterministic toolchain. AI can propose bounded
> creative choices, but it is not part of the production compiler or runtime.

## Try Myelin in five minutes

```bash
npm install
npm run example:build
npm run example:test
npm run example:serve
```

Open [localhost:4173](http://localhost:4173), then explore:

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
  stage receipts, conservative legacy migration, signed receipt verification,
  protected-base CI, package provenance checks, and machine-readable RFC 0004
  conformance.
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

The CLI, text-authoring tools, and first local source-and-resolution review UI
exist today. The intended product progression continues toward a bidirectional
canvas that edits the same `.myl` source rather than creating a separate design
format.

Legacy v1 locks remain reviewable prototype inputs and are never proof of
independent approval. Resolution v2 ships a separate cryptographic
producer/approval/build boundary: only exact current inputs with protected
public trust data, quorum, reproducible output, and verified receipts can pass.
Repository adoption still requires maintainers to configure GitHub branch
protection and enroll trust/review principals; the repository workflow cannot
configure those hosted settings for itself.

## Product source and engineering boundaries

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

## A small example

```myelin
app "Calm Journal"
  feel "calm, trustworthy, and editorial"
  prefer typography "serif-forward and readable"

  structure
    screen home
      section hero
        heading title "A quieter place to think" level 1
        input entry "Journal entry" label "Journal entry"
        button save "Save entry" action saveEntry

  state
    entrySaved: boolean = false

  behavior
    action saveEntry
      set entrySaved = true

  accessibility
    standard "WCAG 2.2 AA"
    require "keyboard-navigation"
    require "programmatic-input-labels"

  responsive
    breakpoint compact max 640
      stack hero
```

Myelin source uses `.myl`. The extension is short enough for frequent authoring, directly recognizable as Myelin, and unlikely to be confused with a general-purpose implementation language.

The visual distinction is intentional:

- `feel` and `prefer` are soft, generative declarations. They cannot reach a production build until a resolver has turned them into concrete values.
- Two-space indentation is syntax. Blocks such as `structure`, `state`, and `behavior` have parser, type, reference, and compiler semantics.
- The lockfile contains the resolver's concrete choices, rationale, identity, version, and source hash.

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
- [RFC 0004: Resolution artifact v2 (Current; external branch protection and signer enrollment required)](docs/rfcs/0004-resolution-artifact-v2.md)
- [RFC 0005: Product vocabulary surface (0.6 layers 1-7 current)](docs/rfcs/0005-product-vocabulary.md)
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
