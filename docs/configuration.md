# Target and agent configuration

## Neutral presentation (0.8 development)

Set `languageVersion: "0.8"` explicitly to use the neutral presentation
contract. This does not change the omitted-version default (`0.1`).
Layout, density, measure, surface and typed design decisions belong in `.myl`,
not a marketing/theme switch in target configuration. See
[RFC 0010](rfcs/0010-neutral-typed-presentation.md) for the accepted token types,
scope and migration rules and
[the contrasting examples](../examples/neutral-presentation/README.md).

0.8 currently rejects `presentation` attachment configuration. Existing 0.7
projects may keep their exact pinned compiler and bindings; a new compiler
identity must not be substituted under an old exact toolchain binding.
The compiler/backend development identities are not release authorization.

## Trusted presentation bindings (0.7)

`presentation` is trusted declarative setup with four closed maps: `profiles`,
`limits`, `resources`, and `bindings`. A binding pins the source contract
module/name/digest, nominal profile, implementation module/export/SRI digest,
and toolchain ID/version/build digest. Implementation paths are project
relative, traversal and symlink root escape are rejected, and review exposes a
redacted public module identity rather than the private path.

The compiler embeds the verified implementation source in the generated
runtime, verifies the full SHA-256 digest again before worker import, and uses a
blob worker so the generated document CSP applies to worker execution. The
separately emitted content-addressed module remains auditable output, not the
runtime trust root.

Profiles must exactly equal the authored kind, typed inputs, lifecycle,
fallback, limits name, hidden accessibility, and resource name. Limits are
subject to compiler hard ceilings (8,294,400 pixels, DPR 2, desktop 60 fps,
mobile 30 fps, finite initialization/render timeouts, 240 messages/sec, and
16 KiB messages). Configured bindings not requested by source are rejected as
ambient authority.

## Trusted asset bindings (0.7)

`assets.bindings` maps a source identity such as `asset:myelin-icon` to exact
project- or installed-package-owned bytes. Each binding pins a portable path,
SHA-256 SRI value, `image/svg+xml` or `image/png` media type, intrinsic width
and height, allowed decorative/content roles, fitting semantics, and optional
named variants. `assets.favicon` may select one binding for generated document
metadata.

The compiler rejects traversal, absolute paths, symlink escape, stale bytes,
dimension spoofing, invalid PNG headers, unsafe SVG content, role broadening,
mixed variants, missing bindings, and ambient unused bindings. Successful
builds emit content-addressed asset files and `myelin.assets.json`, then use
output-relative URLs so package and Pages subpaths do not change asset
identity.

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
  languageVersion: "0.2",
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

The configuration loader statically evaluates closed data. Type-only imports,
`const` bindings, literals, arrays, objects, spreads of already evaluated data,
and `satisfies`/type assertions are supported. Runtime imports, calls, computed
values, accessors, and other executable code are rejected for TypeScript,
JavaScript, and MJS configurations.

`myelin.config.ts` remains useful for editor type checks while staying
non-executable at load time. TypeScript braces are unaffected by the
indentation-only `.myl` grammar.

## Language version

The current toolchain implements language versions `0.1` through `0.7` as
explicit compatibility selections. The 0.4 implementation includes contracts, trusted permission
binding, queued async phases, structured concurrency, and trusted vanilla
browser capability adapters.
`languageVersion: "0.2"` enables the typed semantic core from
[RFC 0001](rfcs/0001-typed-semantic-core.md). Omitting the option continues to
select `0.1`; there is no implicit migration of legacy invariants, conditions,
or optional values.

`languageVersion: "0.3"` additionally enables deterministic modules,
components, private local state, named structural slots, conditional component
lifecycle, typed FIFO events, and mandatory-key list rendering with stable
component and DOM identity.

`languageVersion: "0.4"` enables parsing, formatting, project-graph analysis,
source maps, review ASTs, editor diagnostics, trusted adapter binding,
deny-by-default grants, target enforceability checks, and canonical capability
manifest preflight. `check` and `build` succeed only when all reachable
authority is explicitly forwarded, bound, compatible, enforceable, and granted
without broadening source. Trusted built-in adapters implement `form`,
`navigation`, `storage`, `network`, `analytics`, `authentication`, `payments`,
and `files`. Custom adapters remain denied unless trusted policy registers the
class, exact adapter identity, operations, resources, redaction, runtime
enforcement, and compatible targets.

Every checker-approved 0.4 build also emits:

- `myelin.capabilities.json`, the canonical requested/effective capability manifest;
- `myelin.authority.json`, a focused effective-authority export;
- `myelin.csp.json`, defense-in-depth connectivity and form-action directives; and
- `myelin.sources.json`, portable source mappings for contracts, operations,
  await sites, policies, outcomes, and generated entities.

`languageVersion: "0.5"` selects the RFC 0004 authored-intent identity and
resolution-v2 foundation. Exact approval, preview, materialization, and atomic
vanilla build acceptance are implemented. Legacy migration and protected-policy
CI closure remain deferred.

`languageVersion: "0.6"` implements RFC 0005 roadmap layers 1-7:
application- and component-local `information` blocks, the `information`,
`remembered`, `temporary`, and `derived` categories, and closed nominal
`status` metadata with canonical string case values, plus exact integration
declarations with explicit effect classes and authority-profile names.
Information/status declarations lower deterministically to existing state and
derived-value semantics. Valid integrations lower to nominal 0.4 capability
contracts and manifests. Bounded product calls require explicit latest/keyed
ownership, exhaustive declared outcomes and cancellation, and may use explicit
safe bounded retry and unified timeout cancellation. Bounded `rules` lower
exactly to synchronous or named-phase after invariants, always invariants, and
action-header guards; product success/failure bindings remain branch-local
closed typed values and cannot shadow source values or expose authority fields.
Layer-6 tooling provides product before/after review and an explicit
analysis-first migration report. Migration does not mutate configuration or
source, infer an authority profile/binding, or automatically apply ambiguous
rewrites. Layer 7 adds representative executable product applications and
bounded authoring-conformance fixtures.

## Integration authority profiles and bindings

RFC 0005 integration source names an authority profile but cannot define or
broaden its authority. Trusted project configuration supplies:

```ts
integrations: {
  authorityProfiles: {
    teamDirectoryRead: {
      effectClass: "network",
      permissions: {
        origin: ["https://api.example.test"],
        method: ["GET"],
      },
    },
  },
  schemas: {
    Person: {
      module: "@company/directory-schemas",
      name: "Person",
      type: {
        record: {
          id: "string",
          name: "string",
        },
      },
    },
  },
  bindings: {
    teamDirectory: {
      contract: {
        module: "app.myl",
        name: "teamDirectory",
        digest: "<integration declaration digest>",
      },
      authorityProfile: "teamDirectoryRead",
      adapter: {
        id: "company.team-directory",
        version: "1.0.0",
        integrity: "sha256-<base64 digest>",
        targets: ["vanilla"],
      },
      implementation: {
        module: "@company/team-directory-adapter",
        export: "createTeamDirectory",
        integrity: "sha256-<base64 digest>",
      },
      credentialSource: { id: "team-directory-service-account" },
      grant: {
        operations: ["people"],
        permissions: {
          origin: ["https://api.example.test"],
          method: ["GET"],
        },
      },
    },
  },
},
```

`lowerIntegrationDeclaration(modulePath, declaration, config)` returns the
canonical lowered 0.4 contract, its exact capability digest, and an integration
declaration digest used by the trusted binding. The declaration digest also
pins the authority-profile name, domain-verb mapping, and imported nominal
schema identities so candidate source cannot reuse a stale binding after
changing those semantics. Emitted manifests retain the exact lowered
capability digest and expose the declaration digest in integration metadata.
Schema entries are
trusted imported aliases and accept only finite closed `string`, `number`,
`boolean`, `list`, `optional`, and `record` structures. Configuration rejects
secret-shaped public options; credentials are referenced by non-secret ID and
never embedded in public configuration or manifests.

## Capability bindings and grants

Capability configuration is trusted build policy, never authored product
semantics. Bind each application alias to an exact nominal contract identity
and a pinned adapter identity, then grant exactly the reachable operations and
source-requested permissions:

In product terms, a capability contract is an **integration definition**: a
small named bridge that says what information goes in, what comes back, and the
safe named ways it can fail. It may be written in Myelin, generated from an API
schema, or supplied by a package. Its provider implementation remains ordinary
host-language code outside product source.

The `capabilities.bindings`, `grants`, and `policy` sections are **trusted
project setup**. An engineer or admin uses them to connect names such as
`teamDirectory` to real URLs, providers, SDKs, routes, storage scopes,
credential sources, and operational defaults. Ordinary product authors do not
write HTTP, database, token, promise, or adapter code. Missing, mismatched, or
over-broad setup is an error; candidate source and resolver output cannot repair
or widen it.

```ts
capabilities: {
  bindings: {
    orders: {
      contract: {
        module: "capabilities/orders.myl",
        name: "Orders",
        digest: "<sha256 contract digest>",
      },
      adapter: {
        id: "company.orders",
        version: "1.2.0",
        integrity: "sha256-<base64 digest>",
        targets: ["vanilla"],
      },
      publicOptions: { region: "test" },
      source: {
        module: "./adapters/orders.mjs",
        export: "createOrdersAdapter",
        integrity: "sha256-<base64 digest>",
      },
    },
  },
  grants: {
    orders: {
      operations: ["list"],
      permissions: {
        origin: ["https://api.example.test"],
        method: ["GET"],
      },
    },
  },
  policy: {
    allowLoopbackDevelopmentOrigins: false,
    customClasses: {
      "com.example.catalog": {
        operations: ["read"],
        resources: ["products"],
        redaction: "opaque",
        targets: ["vanilla"],
        enforcement: "runtime",
        adapters: [{
          id: "company.catalog",
          version: "1.0.0",
          integrity: "sha256-<base64 digest>",
          targets: ["vanilla"],
        }],
      },
    },
  },
}
```

`publicOptions` is recursively JSON-only and rejects secret-shaped keys.
Public options for trusted built-in browser adapters enter the capability
manifest because they define reviewable route, operation, serialization, and
validation tables. They remain recursively JSON-only and secret-shaped keys
are rejected. Credentials, headers, cookies, tokens, private keys, provider
assertions, payment data, filenames, and runtime values belong in the adapter
host environment and must not appear in source or public artifacts.

The exported `BUILT_IN_BROWSER_ADAPTERS` catalog provides the exact trusted
ID, version, integrity digest, and target list for each built-in binding.
Analytics additionally requires enumerated event/property authority and
explicit granted consent. Authentication and payments require trusted provider
integrity, exact redirect/origin and scope or amount/currency constraints, and
never expose provider secrets. Payments cross an observable native user
confirmation boundary. Files use only user-mediated open/save surfaces and
return opaque handles bounded by accepted type, count, and size.
Generated output embeds no project adapter source or credential. The vanilla
target also emits `myelin.csp.json`, whose `connect-src` report is derived from
effective grants and is explicitly defense in depth rather than authority.

The selected version is included in the manifest and target configuration
identity. The VS Code extension defaults diagnostics to `0.1`; set
`myelin.languageVersion` to match the project configuration when authoring a
`0.2`, `0.3`, `0.4`, `0.5`, or `0.6` project.

Language `0.5` requires `resolution.artifactVersion: 2`, a pinned lowercase
UUID `resolution.projectId`, and a closed versioned `resolution.identityRegistry`.
See the [current v2 foundation and exact-build guidance](resolution-v2-foundation.md).
This opt-in enables authored-ID checking, bounded proposal generation and
context/dependency inspection, offline producer/approval trust verification,
and exact approved preview/materialization/build for the vanilla target.
`--allow-unresolved` never bypasses v2 acceptance and no legacy lock can satisfy
it. Omitting these settings preserves 0.1-0.4 behavior.

Repository-verifiable trust is configured only with public repository data and
protected verification inputs:

```ts
resolution: {
  // ...artifactVersion, projectId, identityRegistry, provider, harness...
  trust: {
    producerAttestations: [
      ".myelin/resolutions/<entry-key>/proposal-attestations/<digest>.json",
    ],
    approvals: [
      ".myelin/resolutions/<entry-key>/approvals/<digest>.json",
    ],
    retainedOrigins: [{
      proposal: ".myelin/resolutions/<prior-entry-key>/proposal.json",
      producerAttestations: [
        ".myelin/resolutions/<prior-entry-key>/proposal-attestations/<digest>.json",
      ],
    }],
  },
}
```

These are candidate evidence locations only. All paths are portable
project-relative paths. Candidate configuration cannot name the repository
identity, trust policy, verification context, baseline receipt, trust digest or
minimum epoch. The CLI/verifier receives those values separately from a
protected runner or protected base revision through `MYELIN_PROTECTED_*`
environment and checks explicit policy and verification-context digest pins.
Command-line flags cannot establish those pins. A bare bootstrap/current policy is accepted
only when its exact digest is protected. Every later `trust/1` transition is
verified in order from that pinned predecessor using the predecessor's
administrator quorum.

Trust policies contain only public keys, principal mappings, scopes, quorum and
revocation state. Private keys, credentials and signer-agent configuration are
forbidden from committed configuration.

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

The vanilla backend is implemented. It emits ordinary portable `index.html`,
`app.js`, `myelin.manifest.json`, and optionally `styles.css`. `app.js`
contains a small compiler-owned runtime where behavior needs it. No React or
framework runtime is required, and the generated JavaScript is not intended to
look hand-written or map one-to-one to source lines.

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
