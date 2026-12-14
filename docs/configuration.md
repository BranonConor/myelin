# Target and agent configuration

> **Current configuration reference.** Normative language, determinism, and
> target-adapter requirements are defined by the
> [language specification](specification.md) and
> [governance policy](governance.md).

Myelin discovers these files in order:

1. `myelin.config.ts`
2. `myelin.config.mjs`
3. `myelin.config.js`
4. `myelin.config.json`

An explicit `--config` path overrides discovery.

## Typed configuration

```ts
import type { MyelinConfig } from "./src/config.js";

export default {
  entries: ["examples/calm-journal.myl"],
  targets: [
    {
      id: "web",
      type: "vanilla",
      outDir: "generated/calm-journal",
      styling: "css-files",
      script: "module",
    },
  ],
  resolution: {
    lockDirectory: ".myelin",
    provider: {
      adapter: "mock",
    },
    harness: {
      mode: "cli",
    },
  },
} satisfies MyelinConfig;
```

The TypeScript loader supports data-oriented config files. Type-only imports are erased before evaluation. Runtime relative imports from a transpiled TypeScript data URL are intentionally not supported in v0.1; use a JavaScript config if runtime composition is necessary.

`myelin.config.ts` remains TypeScript intentionally. It is trusted project/build configuration, not Myelin product source, so TypeScript braces are unaffected by the indentation-only `.myl` grammar.

## Language version

The Current toolchain implements language version 0.1 and does not yet expose a
`languageVersion` option.

[RFC 0001](rfcs/0001-typed-semantic-core.md) specifies an explicit
`languageVersion: "0.2"` project option for the typed semantic core. Until that
RFC is implemented, adding the option is invalid configuration rather than a
feature flag. Once implemented, omitting it continues to select 0.1 until a
separate stabilization change updates the default.

## Targets

Vanilla HTML/CSS/JavaScript is the only supported target and the semantic reference backend. A target has:

- `id`: stable project-local target name.
- `type`: backend discriminator.
- `outDir`: output directory relative to the project root.

```ts
{
  id: "web",
  type: "vanilla",
  outDir: "generated/web",
  styling: "css-files", // or "inline"
  script: "module"      // or "classic"
}
```

The vanilla backend is implemented. It emits `index.html`, `app.js`, `myelin.manifest.json`, and optionally `styles.css`.

If `targets` is omitted, Myelin uses:

```ts
{
  id: "web",
  type: "vanilla",
  outDir: "dist",
  styling: "css-files",
  script: "module",
}
```

Unsupported framework target types are rejected during configuration loading. They are not exposed as normal typed options that knowingly fail later.

Future framework adapters may support SSR, hydration, ecosystem interoperability, or native integration. They must preserve the behavior and product semantics defined by the vanilla reference backend.

## Resolution provider

The built-in provider is:

```ts
provider: { adapter: "mock" }
```

An external provider names a local module:

```ts
provider: {
  adapter: "company-design-agent",
  module: "./tools/myelin-resolver.mjs",
  options: {
    model: "configured-outside-source",
  },
}
```

The module must default-export a factory or export `createResolver(options)`. The returned object implements:

```ts
interface AgentResolver {
  readonly id: string;
  readonly version: string;
  resolve(
    document: MyelinDocument,
    context: ResolutionContext,
  ): Promise<ResolutionDecision[]>;
}
```

Credentials belong in the adapter's environment or host credential system, never in `.myl` source or committed configuration.

## Harness mode

`resolution.harness.mode` documents the execution owner:

- `cli`: the Myelin CLI loads and invokes the adapter.
- `ide`: an IDE integration presents intents and writes a contract-compatible lock.
- `external`: an agent session or automation resolves intents outside the compiler process.

The MVP CLI invokes configured modules for all modes; mode is descriptive groundwork for policy enforcement. A future version can restrict which process is allowed to create or approve locks.

Harness configuration affects only `resolve`. It does not configure an agent for `parse`, `check`, materialization, preview, or `build`; those phases remain deterministic and model-free.

## Why configuration owns targets

Targets, output paths, and styling strategies are build topology. Putting them in source would couple product semantics to an implementation framework or styling library and make otherwise irrelevant infrastructure changes appear in the designer's specification diff.

The source remains portable; project configuration chooses how and where it is realized.
