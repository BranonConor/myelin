# Compiler architecture and trust boundary

> **Informative architecture.** The
> [normative language specification](specification.md) defines language and
> target semantics. The [governance policy](governance.md) defines compatibility
> and adapter conformance.

## The three layers in plain language

**Product source** is the ordinary `.myl` that product designers, PMs,
developers, and agents change frequently. It says what people see, what the
interface knows or remembers, what happens, visible outcomes, and product
rules. It should read like the product, not like transport or framework code.

**Integration definitions** give external abilities small product-facing names
such as `teamDirectory`, `preferences`, or `checkout`. An engineer or
technically inclined product developer defines each bridge once: the
information it accepts, what it returns, and a closed set of safe named
failures. Ordinary product source can then say conceptually “load people from
teamDirectory” without containing HTTP, SDK, database, auth-token, promise, or
adapter details. Definitions may be authored Myelin declarations, generated
from an API schema, or supplied by a package. The provider implementation stays
normal JavaScript/TypeScript or another host language outside product source.

**Trusted project setup** connects those names to real services and
permissions. It chooses the URL/provider/SDK implementation, exact origins and
routes, storage scopes, credential source, and operational defaults. This
configuration is reviewed infrequently and does not belong in ordinary product
diffs. Candidate source and resolver output are untrusted: they cannot install,
broaden, or rewrite bindings, and missing or incompatible setup fails closed.

Real external systems therefore require some engineering setup, but it is
one-time boundary work—not engineers rewriting the product UI in Myelin or
designers managing transport details. Pure/local UIs require little or none.

## Product architecture

Myelin is a language/toolchain first. Its primary intended surface is an IDE and later a visual editor. The CLI is the current headless reference implementation of the same engine, suitable for local scripts and CI. An agent provider is a replaceable dependency of one command, `resolve`; it is not the compiler and is not part of `check` or `build`.

If forced to choose between an IDE product and an agent-harness product, Myelin chooses the **IDE/visual editor**. Agent harnesses are interchangeable ways to propose resolutions for soft intent.

```mermaid
flowchart TB
  subgraph ProductSurfaces[Product surfaces]
    IDE[VS Code text extension\ncurrent]
    VIS[Visual editor and bidirectional canvas\nfuture]
    CLI[CLI reference engine\ncurrent]
    CI[CI and automation\ncurrent]
  end

  subgraph Core[Myelin language toolchain]
    PARSE[Parser and AST]
    CHECK[Deterministic checker]
    MAT[Resolution materializer]
    BUILD[Deterministic vanilla compiler]
  end

  subgraph ResolveOnly[Replaceable resolve infrastructure]
    ADAPTER[Resolver adapter]
    MODEL[Agent or model provider]
  end

  SRC[.myl source] --> PARSE
  PARSE --> CHECK
  CHECK --> MAT
  MAT --> BUILD
  BUILD --> OUT[Generated application]

  IDE --> PARSE
  VIS --> PARSE
  CLI --> PARSE
  CI --> CHECK
  CI --> BUILD

  PARSE -->|soft intents, explicit resolve only| ADAPTER
  ADAPTER --> MODEL
  MODEL --> LOCK[Reviewable resolution lock]
  LOCK --> MAT
```

The arrows to the resolver exist only during an explicit resolution operation. There is intentionally no path from `check` or `build` to an agent or model.

## Where each component runs

| Component | Status | Typical location | Calls an agent/model? |
|---|---|---|---|
| `.myl` source and resolution lock | Current | Repository/workspace | No |
| Parser, AST, and semantic checker | Current | CLI process today; IDE language service and CI later | No |
| CLI reference engine | Current | Developer machine or CI runner | Only when the user runs `resolve` |
| Vanilla compiler backend | Current | CLI process or CI runner | No |
| Framework compatibility adapters | Future | CLI process or CI runner | No |
| Resolver adapter/provider | Current boundary; mock included | CLI, IDE host, or external harness | Yes, only for `resolve` |
| Formatter and language server | Current, single-file | CLI or IDE extension host | No |
| VS Code text extension | Current development package | Code editor | No |
| Visual review UI | Future | IDE or dedicated desktop/web surface | No |
| Preview runtime | Future | Local browser or IDE preview panel | No |
| Bidirectional canvas | Future | Visual editor backed by `.myl` source | No; it edits source and may explicitly request resolution |

## Current prototype versus intended product

**Current prototype**

- Textual `.myl` language.
- Headless CLI for parse, check, resolve, and build.
- Typed AST, indentation-aware diagnostics, lockfile contract, mock resolver, and deterministic vanilla backend.
- Shared formatter, single-file language server, and development-installable VS Code extension.
- Files and diffs as the review surface.
- An explicit 0.3 project-graph and component AST foundation: exact relative
  imports, normalized project-relative module identities, deterministic graph
  ordering/hashing, graph-aware source identity, and parser/formatter/tooling
  awareness for accepted component syntax.

The 0.3 checker resolves the complete deterministic module graph and validates
component contracts, lexical privacy, input/slot/event wiring, keyed-list
identity rules, and composition cycles. `myelin build` executes deterministic
component composition, caller-owned slot projection, private
instance-local state, conditional teardown/recreation, and committed FIFO event
delivery through separate atomic parent transactions. Retained static DOM nodes
and keyed roots are reconciled in place by source identity plus opaque typed-key
identity. Keyed moves preserve component state, DOM objects, focus, and
browser-owned control state; duplicate dynamic keys roll back atomically with
`MYLR4001`.
Lock v1 remains the current reviewable prototype input; it does not prove
independent approval. The v2 proposal/approval boundary and deployable build
acceptance remain unfinished and fail closed.

**Future product expansion**

- Project-aware language service with symbol navigation, rename, refactoring, and
  semantic completion.
- IDE extension that distinguishes strict declarations from soft decisions.
- Visual lock-diff and approval UI.
- Deterministic preview runtime tied to exact source, lock, compiler, and target versions.
- Bidirectional canvas that reads and writes the same `.myl` source.

## Compiler phases

```mermaid
flowchart LR
  A[Myelin source] --> B[Parse]
  B --> C[Unresolved AST]
  C --> D[Check strict semantics]
  C -->|explicit resolve only| E[Resolve soft intent]
  E --> F[Review and accept lock]
  C --> G[Validate accepted lock]
  F --> G
  G --> H[Materialize resolved IR]
  H --> I[Build with vanilla backend]
  I --> J[Generated files]
```

### 1. Parse

`src/lexer.ts` and `src/parser.ts` convert text into `MyelinDocument`. The AST has separate `softIntents` and strict fields rather than representing all declarations as generic nodes.

### 2. Strict validation

`src/validate.ts` checks:

- Unique element IDs.
- Element-to-action references.
- Heading levels and input labels.
- State initial-value types.
- Behavior state references and operation types.
- Responsive element references, operations, and widths.
- Resolution presence, source hash, and decision coverage.

Validation does not invoke an agent.

### 3. Resolution

An `AgentResolver` receives the unresolved document and a `ResolutionContext`. It returns typed `ResolutionDecision[]`. The compiler wraps those decisions with resolver identity, version, source hash, and lock version.

This is the only intentionally probabilistic phase when a real model-backed adapter is used. It may run in the CLI process, an IDE host, or an external agent harness. It must not write generated implementation files directly.

Resolution is never implicit. `check` validates source without calling this phase. `build` consumes an already accepted lock or rejects unresolved source.

### 4. Materialization

`src/resolved.ts` combines reviewed decisions with strict design tokens. Strict authored tokens win. The result is `ResolvedMyelin`, the input to the deterministic backend boundary.

### 5. Generation

Backends implement `TargetBackend<TConfig>` and return an in-memory list of paths and contents. `src/build.ts` writes those files. The vanilla backend emits ordinary portable HTML, CSS, JavaScript, and a
generation manifest. Generated JavaScript includes a small compiler-owned
runtime where state, events, components, or effects need it. It requires no
React or framework runtime, but it is derived compiler output rather than a
one-to-one or deliberately hand-written-looking translation of `.myl`.

Vanilla is not merely the first convenient emitter. It is the semantic reference backend for the MVP: browser primitives make generated behavior inspectable, minimize hidden runtime semantics, and provide the clearest environment for proving deterministic correspondence from source plus lock to output.

Framework adapters may be valuable later for SSR, hydration, established component ecosystems, or native integration. They remain compatibility layers and must match the semantics defined by the vanilla backend. No framework target is currently part of the typed configuration or accepted by the loader.

Generation is a compiler operation, not an agent-generation operation. The backend receives typed resolved data and emits files without model participation. The adapter boundary remains clean so future integrations do not contaminate authored product semantics.

### Semantic conformance suite

`test/conformance` defines backend-neutral fixtures containing Myelin source, an optional approved resolution, expected validation diagnostics, generated artifacts, and observable runtime state transitions. Every successful fixture is built twice in separate directories and compared byte-for-byte. The vanilla backend is the only current consumer and remains the semantic reference.

Future target adapters must run these same fixtures through their backend and demonstrate equivalent structure, styling tokens, accessibility metadata, state transitions, and event behavior. Adapter-specific serialization may differ, but the fixture's observable assertions may not be weakened. This is a compatibility requirement for future adapters, not a claim that any non-vanilla adapter exists today.

## IDE-first and agent-first workflows

Both workflows use the same `.myl` source, AST, checker, lock schema, and vanilla compiler.

### IDE-first

1. A designer edits text or a future visual canvas.
2. The language service parses continuously and shows deterministic diagnostics.
3. Strict declarations can be checked immediately without an agent.
4. The designer explicitly requests resolution for soft declarations.
5. The IDE presents proposed concrete values and a lock diff for acceptance.
6. Preview and build run from accepted source plus lock without a model call.

### Agent-first

1. An agent authors or edits ordinary `.myl` source through an external harness.
2. The headless checker validates strict declarations.
3. A resolver proposes concrete decisions only for soft declarations.
4. A human reviews and accepts the lock artifact.
5. The same deterministic checker and vanilla compiler used by the IDE produce the application.

The agent-first path changes who authors source and who invokes `resolve`; it does not replace the language or compiler.

## Determinism statement

For a fixed:

- Myelin compiler version,
- source byte sequence,
- accepted resolution lock,
- configuration,
- target backend version, and
- filesystem-independent target options,

the parse, validation, materialization, and vanilla generation outputs are deterministic.

A model invocation is outside that statement. Re-running a model may produce a different proposal even with the same prompt. Myelin handles this by requiring the proposal to become a reviewable lock before deterministic compilation.

The mock resolver is deterministic by construction and is intended for tests, examples, and offline prototyping. It is not evidence that model-backed resolution is deterministic.

## Security and trust considerations

Resolution decisions are plain literals, not source code. The current backend only consumes known token values. External resolver modules execute only during the explicit proposal-generation phase. Status, review, approval, preview, materialization, and build reconstruct their identity by hashing bytes without importing the module.

Configuration loading statically evaluates a closed literal subset for JSON,
TypeScript, JavaScript, and MJS files. Runtime imports, calls, accessors, and
computed values are rejected, so candidate configuration is never executed by
checking, review, IDE, approval, or build paths.

Generated JavaScript contains only compiler-owned runtime code plus serialized strict literal values. The behavior language cannot inject arbitrary JavaScript.

## Module map

| Module | Responsibility |
|---|---|
| `src/lexer.ts` | Tokenization, source positions, lexical diagnostics |
| `src/parser.ts` | Bounded grammar and unresolved AST construction |
| `src/project.ts` | Deterministic 0.3 module discovery, graph diagnostics, ordering, and hashing |
| `src/source-map.ts` | Graph-aware 0.3 source identity and declaration/use-site mapping foundation |
| `src/types.ts` | AST, resolved IR, diagnostics, and lock types |
| `src/validate.ts` | Strict semantic and lock validation |
| `src/resolver.ts` | Resolver contract, lock creation, deterministic mock |
| `src/resolved.ts` | Resolution materialization and precedence |
| `src/config.ts` | Typed target and agent configuration |
| `src/config-loader.ts` | `.ts`, `.mjs`, `.js`, and `.json` configuration loading |
| `src/targets/*` | Deterministic backend boundary and vanilla reference implementation |
| `src/cli.ts` | Parse/check/resolve/build orchestration |
