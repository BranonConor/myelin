# Compiler architecture and trust boundary

## Phases

```mermaid
flowchart LR
  A[PromptScript source] --> B[Lexer and bounded parser]
  B --> C[Unresolved AST]
  C --> D[Strict semantic validation]
  C --> E[Agent resolver adapter]
  E --> F[Resolution lock]
  C --> G[Source hash check]
  F --> G
  G --> H[Resolved IR]
  H --> I[Target backend]
  I --> J[Generated files]
```

### 1. Parse

`src/lexer.ts` and `src/parser.ts` convert text into `PromptScriptDocument`. The AST has separate `softIntents` and strict fields rather than representing all declarations as generic nodes.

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

### 4. Materialization

`src/resolved.ts` combines reviewed decisions with strict design tokens. Strict authored tokens win. The result is `ResolvedPromptScript`, the input to all deterministic target backends.

### 5. Generation

Backends implement `TargetBackend<TConfig>` and return an in-memory list of paths and contents. `src/build.ts` writes those files. The vanilla backend emits HTML, CSS, JavaScript, and a generation manifest.

The React backend exists as a typed adapter boundary but throws diagnostic `PS4001`; the MVP does not pretend an unimplemented backend works.

## Determinism statement

For a fixed:

- PromptScript compiler version,
- source byte sequence,
- accepted resolution lock,
- configuration,
- target backend version, and
- filesystem-independent target options,

the parse, validation, materialization, and vanilla generation outputs are deterministic.

A model invocation is outside that statement. Re-running a model may produce a different proposal even with the same prompt. PromptScript handles this by requiring the proposal to become a reviewable lock before deterministic compilation.

The mock resolver is deterministic by construction and is intended for tests, examples, and offline prototyping. It is not evidence that model-backed resolution is deterministic.

## Security and trust considerations

Resolution decisions are plain literals, not source code. The current backend only consumes known token values. External resolver modules are executable project configuration and therefore belong to the same trust category as build plugins; projects should pin and review them.

TypeScript configuration loading transpiles a local config file and evaluates its default export. For a data-only configuration, use `promptscript.config.json`. The TypeScript form is useful for editor checks but should be treated as trusted build configuration.

Generated JavaScript contains only compiler-owned runtime code plus serialized strict literal values. The behavior language cannot inject arbitrary JavaScript.

## Module map

| Module | Responsibility |
|---|---|
| `src/lexer.ts` | Tokenization, source positions, lexical diagnostics |
| `src/parser.ts` | Bounded grammar and unresolved AST construction |
| `src/types.ts` | AST, resolved IR, diagnostics, and lock types |
| `src/validate.ts` | Strict semantic and lock validation |
| `src/resolver.ts` | Resolver contract, lock creation, deterministic mock |
| `src/resolved.ts` | Resolution materialization and precedence |
| `src/config.ts` | Typed target and agent configuration |
| `src/config-loader.ts` | `.ts`, `.mjs`, `.js`, and `.json` configuration loading |
| `src/targets/*` | Deterministic target adapter boundary and implementations |
| `src/cli.ts` | Parse/check/resolve/build orchestration |
