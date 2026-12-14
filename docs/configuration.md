# Target and agent configuration

PromptScript discovers these files in order:

1. `promptscript.config.ts`
2. `promptscript.config.mjs`
3. `promptscript.config.js`
4. `promptscript.config.json`

An explicit `--config` path overrides discovery.

## Typed configuration

```ts
import type { PromptScriptConfig } from "./src/config.js";

export default {
  entries: ["examples/calm-journal.ps"],
  targets: [
    {
      id: "web",
      type: "vanilla",
      outDir: "generated/calm-journal",
      styling: "css-files",
      script: "module",
    },
    {
      id: "future-react",
      type: "react",
      outDir: "generated/react",
      styling: "css-modules",
      componentFormat: "tsx",
    },
  ],
  resolution: {
    lockDirectory: ".promptscript",
    provider: {
      adapter: "mock",
    },
    harness: {
      mode: "cli",
    },
  },
} satisfies PromptScriptConfig;
```

The TypeScript loader supports data-oriented config files. Type-only imports are erased before evaluation. Runtime relative imports from a transpiled TypeScript data URL are intentionally not supported in v0.1; use a JavaScript config if runtime composition is necessary.

## Targets

All targets have:

- `id`: stable project-local target name.
- `type`: backend discriminator.
- `outDir`: output directory relative to the project root.

### Vanilla

```ts
{
  id: "web",
  type: "vanilla",
  outDir: "generated/web",
  styling: "css-files", // or "inline"
  script: "module"      // or "classic"
}
```

The vanilla backend is implemented. It emits `index.html`, `app.js`, `promptscript.manifest.json`, and optionally `styles.css`.

### React

```ts
{
  id: "react-app",
  type: "react",
  outDir: "generated/react",
  styling: "css-modules", // or "plain-css"
  componentFormat: "tsx"
}
```

The type and adapter exist to establish the configuration shape. Generation fails explicitly with `PS4001` in v0.1.

## Resolution provider

The built-in provider is:

```ts
provider: { adapter: "mock" }
```

An external provider names a local module:

```ts
provider: {
  adapter: "company-design-agent",
  module: "./tools/promptscript-resolver.mjs",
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
    document: PromptScriptDocument,
    context: ResolutionContext,
  ): Promise<ResolutionDecision[]>;
}
```

Credentials belong in the adapter's environment or host credential system, never in `.ps` source or committed configuration.

## Harness mode

`resolution.harness.mode` documents the execution owner:

- `cli`: the PromptScript CLI loads and invokes the adapter.
- `ide`: an IDE integration presents intents and writes a contract-compatible lock.
- `external`: an agent session or automation resolves intents outside the compiler process.

The MVP CLI invokes configured modules for all modes; mode is descriptive groundwork for policy enforcement. A future version can restrict which process is allowed to create or approve locks.

## Why configuration owns targets

Targets, output paths, and styling strategies are build topology. Putting them in source would couple product semantics to React or a styling library and make otherwise irrelevant infrastructure changes appear in the designer's specification diff.

The source remains portable; project configuration chooses how and where it is realized.
