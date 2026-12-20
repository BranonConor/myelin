# Myelin tutorial: from an empty file to a running app

Want to learn by making small edits first? Start with the
[local interactive course](../course/README.md): eight short lessons using
current 0.6 product vocabulary, real compiler diagnostics, and an isolated
working preview. From a source checkout with dependencies installed, run
`npm run course:dev` and open <http://127.0.0.1:4176/myelin/learn/>.
The course is local-only; the tutorial below remains the from-empty-file and
soft-intent walkthrough.

## Optional: add a bounded decorative attachment

In 0.7, product source may request a predeclared decorative canvas profile.
Keep the page complete without it, bind the profile in trusted configuration,
and review `myelin.attachments.json` before shipping. Do not put renderer code,
module paths, URLs, selectors, globals, or shaders in `.myl` source. The
compiler creates the surface and worker and keeps CSS as the final fallback.

This tutorial starts from a clean checkout and an empty `playground/`
directory. It uses the current CLI reference engine, deterministic mock
resolver, and vanilla target. It teaches the soft-intent lifecycle after the
product-first workflow below; it is not the canonical 0.6 product vocabulary
example.

## 0. Start with product meaning and semantic review

Before building from an empty file, run the 0.6
[publishing-policy example](../examples/policy-settings/README.md):

```bash
npm install
npm run policy:check
npm run policy:build
npm run policy:review
```

It demonstrates the preferred authoring surface: `information` for what the
interface knows, `behavior` for what it does, and executable `rules` for what
it guarantees. The local reviewer compares those product concepts and separate
deterministic previews before generated JavaScript. The rest of this tutorial
then shows how explicitly delegated soft visual intent becomes reviewed data.

## 1. Install and build the CLI

```bash
npm install
npm run build
mkdir -p playground
```

## 2. Create a Myelin source file

```bash
cat > playground/hello.myl <<'MYELIN'
app "Hello Myelin"
  feel "warm, clear, and optimistic"

  structure
    screen home
      section welcome
        heading title "Hello from Myelin" level 1
        text explanation "This interface is defined by a .myl file."
        button continue "Continue" action continueFlow

  state
    continued: boolean = false

  behavior
    action continueFlow
      set continued = true

  accessibility
    standard "WCAG 2.2 AA"
    require "keyboard-navigation"
    require "visible-focus"

  responsive
    breakpoint compact max 640
      stack welcome

  design
    token color.accent = "#7357c8"
MYELIN
```

Soft intent (`feel`) permits resolver judgment. Structure, state, behavior, accessibility, responsive rules, and the explicit design token are strict compiler input.

Myelin blocks use exactly two spaces per level. Do not use tabs, braces, or trailing colons on block headers. Blank and comment-only lines do not affect nesting.

## 3. Create target configuration

```bash
cat > playground/myelin.config.ts <<'TS'
import type { MyelinConfig } from "../src/config.js";

export default {
  entries: ["playground/hello.myl"],
  targets: [
    {
      id: "hello-web",
      type: "vanilla",
      outDir: "playground/dist",
      styling: "css-files",
      script: "module",
    },
  ],
  resolution: {
    lockDirectory: "playground/.myelin",
    provider: { adapter: "mock" },
    harness: { mode: "cli" },
  },
} satisfies MyelinConfig;
TS
```

Targets live in configuration rather than source so authored product semantics do not depend on a framework or styling library. The configuration remains TypeScript; the brace-free rule applies only to `.myl` source.

## 4. Parse the source

```bash
node dist/cli.js parse playground/hello.myl
node dist/cli.js parse playground/hello.myl --json
```

`parse` performs no model call. The JSON form exposes the unresolved AST, including separate `softIntents` and strict declarations.

## 5. Check strict semantics

First, observe the intentional unresolved-intent error:

```bash
node dist/cli.js check playground/hello.myl
```

The command exits nonzero with `MYL2100` because `feel` has not been resolved. To validate strict declarations while authoring:

```bash
node dist/cli.js check playground/hello.myl --allow-unresolved
```

`check` never invokes an agent. `--allow-unresolved` is an explicit authoring escape hatch, not approval of any design decision.

## 6. Resolve soft intent

```bash
node dist/cli.js resolve playground/hello.myl \
  --config playground/myelin.config.ts
```

The deterministic mock resolver writes:

```text
playground/.myelin/hello.lock.json
```

Review it:

```bash
cat playground/.myelin/hello.lock.json
```

Look for:

- The exact `sourceHash`.
- Resolver ID and version.
- One decision for each soft intent.
- Concrete token values and rationale.

A real model-backed provider may make different proposals across runs. The accepted lock turns one proposal into concrete reviewable data.

## 7. Build deterministically

```bash
node dist/cli.js build playground/hello.myl \
  --config playground/myelin.config.ts
```

This writes `index.html`, `styles.css`, `app.js`, and `myelin.manifest.json` under `playground/dist`.

`build` does not invoke an agent or model. It validates the source and lock, materializes a resolved IR, and runs the target compiler.

## 8. Open and test the result

```bash
node scripts/serve-static.mjs playground/dist 4174
```

Open [http://localhost:4174](http://localhost:4174), click **Continue**, and inspect generated state in the browser console:

```js
JSON.parse(document.documentElement.dataset.myelinState)
```

The `continued` value should be `true`.

Stop the server with `Ctrl-C`.

## When must you resolve again?

The v0.1 lock binds to the hash of the entire source file.

| Change | Resolve again? | Why |
|---|---|---|
| Change `feel` or `prefer` | Yes | The requested judgment changed |
| Change strict structure, state, behavior, text, tokens, accessibility, or responsive rules in a file that has soft intent | Yes | Any source-byte change invalidates the current whole-file lock |
| Change only `myelin.config.ts` output path or target option | No | The source hash and accepted soft decisions are unchanged |
| Run `build` again with unchanged source, lock, config, and compiler | No | Compilation is deterministic |
| Remove all soft declarations | No lock required | There is no agent-resolved intent to materialize |

Finer-grained intent hashing is planned; v0.1 deliberately chooses the safer whole-file invalidation rule.

## Approved resolution v2 build

Language 0.5 uses authored intent IDs, a committed identity registry, detached
producer evidence, exact-input approval attestations, and protected trust
inputs. After `resolution approve`, the same proposal can be validated through
each distinct stage:

```bash
node dist/cli.js resolution preview app.myl --proposal proposal.json --json
node dist/cli.js resolution materialize app.myl --proposal proposal.json --json
node dist/cli.js build app.myl --artifact-version 2 --proposal proposal.json --json
```

Each command reconstructs the current source/import/config/authority/toolchain
input and current trust/quorum. Preview and build report the same deterministic
output inventory and preview identity. Build publishes all selected targets
only after every target validates and emits a stage receipt under the
proposal's `receipts/` directory. `--allow-unresolved` cannot bypass this gate.
See [Resolution artifact v2](resolution-v2-foundation.md) for protected
environment variables and the complete trust setup.

## Run the 0.6 product applications

The RFC 0005 dogfood set uses product-facing information, integrations,
operations, outcomes, and rules end to end:

```bash
npm run example:product:check
npm run example:product:build
node --import tsx --test test/product-dogfood.test.ts
```

See [the product dogfood guide](../examples/product-dogfood/README.md) for the
approval workflow, support directory, and workshop checkout. Their
`mocks.json` files provide deterministic success, failure, and cancellation
outcomes without credentials or network access.

To evaluate checked-in or externally produced candidate source without a live
model call:

```bash
npm run conformance:agent
```

The [conformance guide](../examples/agent-authoring-conformance/README.md)
documents the seven scoring dimensions and read-only external adapter. Fixture
results demonstrate toolchain behavior, not the quality of an unmeasured model.

## Author a 0.6 product operation

Language version 0.6 can declare a trusted integration contract and invoke it
with bounded product syntax:

```myelin
information
  query: temporary string = ""
  people: information list<string> = []
  view: status DirectoryView = ready | loading | loaded | unavailable

integration teamDirectory
  class network
  requires authority teamDirectoryRead
  load people
    accepts record { query: string }
    returns record { people: list<string> }
    may be unavailable retryable
    safe to retry

behavior
  action search
    load people from teamDirectory using { query: query }
      keep only newest
      while waiting
        set view = loading
      when loaded result
        set people = result.people
        set view = loaded
      when unavailable
        retry up to 2 times waiting 300ms
        set view = unavailable
      stop after 4s
      when cancelled
        set view = ready

structure
  screen directory
    button searchButton "Search" disabled = view == loading action search

rules
  while view = loading
    searchButton is disabled
  after search phase people.success
    view = loaded
```

The declaration does not select a provider, URL, credential, permission,
timeout, retry policy, storage namespace, or implementation. Add the trusted
`integrations.authorityProfiles` and `integrations.bindings` configuration
shown in [Configuration](configuration.md), using the digest returned by
`lowerIntegrationDeclaration`. The call cannot override any trusted binding
detail. It requires explicit concurrency, one success branch, every declared
failure exactly once, and one cancellation branch. Retry is legal only for a
retryable failure on a `safe to retry` operation. `stop after` is observed only
through cancellation.

The `rules` block is executable, not documentation. The `while` rule lowers to
the existing always-invariant boundary and the phase rule lowers to the exact
success continuation for the unique `people` product call. A mismatch rolls
back only that atomic phase. Use `cannot search unless <boolean>` for an
authoritative entry guard. Whole-task async `after search`, eventual claims,
inferred phase names, and prose rules are rejected.

A successful build emits the exact lowered
nominal contract, requested/effective authority, adapter and implementation
identities, authority-profile name, timeout/retry policies, and complete
product-to-task source mapping in the capability and source manifests.

Review a 0.4 migration without changing source:

```bash
node dist/cli.js migrate path/to/app.myl --output migration-report.json
```

The report lists exact derived candidates, state declarations that require an
explicit `information`/`temporary`/`remembered` decision, and capability/task
constructs that cannot be converted without authored integration, authority,
outcome, and phase choices. `--apply` fails when no semantics-preserving edit
can avoid those inferences. Author the 0.6 candidate separately, then run
`myelin review` against the preserved 0.4 source before replacing anything.

```bash
npm run example:resolve
npm run example:build
npm run example:test
npm run example:serve
```

See [`examples/myelin-tour/README.md`](../examples/myelin-tour/README.md).

## Explore all 0.4 capability classes safely

The local capability workbench uses no real credentials or services:

```bash
npm run example:capabilities
```

See [`examples/capability-workbench/README.md`](../examples/capability-workbench/README.md)
for forms, navigation, storage, network, consented analytics, safe mock
authentication/payment/files/custom contracts, exhaustive outcomes,
concurrency/cancellation, manifests, traces, effective authority, CSP, and
source-map reports.
