# Myelin syntax lexicon

## 0.8 development presentation

Explicit 0.8 adds container properties `layout "stack" | "row" | "grid"`,
`columns 1..6` (grid only), `density "compact" | "comfortable" | "spacious"`,
`measure "reading" | "content" | "full"`, and `surface "plain" | "subtle"`.
These are closed typed concepts, not CSS property bags. Existing `typography`
categories use neutral metrics, and `responsive` blocks may be component-local.
See [RFC 0010](rfcs/0010-neutral-typed-presentation.md) for exact placements,
typed token ranges, inheritance, legal breakpoint overlap and migration.

These forms are development semantics, not supported in earlier versions.
Legacy editorial `role`/`variant`, `brand` glyph, `user-toggle` and decorative
attachments are intentionally unavailable in 0.8.

## Presentation

- **presentation** — top-level 0.7 block for bounded specialized visuals.
- **attachment** — nominal compiler-owned visual surface contract.
- **profile** — trusted exact contract profile; never an implementation hook.
- **region** — Myelin semantic element identity that owns placement.
- **inputs** — closed snapshots: viewport, pointer, time, visibility, motion,
  data-saving, and capability.
- **lifecycle** — initialize, resize, render, pause, resume, destroy.
- **fallback** — deterministic renderer chain ending in CSS.
- **limits / resources** — nominal trusted budget and authority profiles.

This is a non-normative lookup reference for syntax implemented by the current parser, validator, resolver contract, and vanilla backend. The [normative language specification](specification.md) controls semantics. Anything marked **planned** is not accepted or enforced today.

For ordinary product work, begin with language version 0.6 `information`,
bounded product operations, and `rules`. The older `state`, capability, and
`await` forms remain current foundations and advanced syntax, not the preferred
product-facing starting point.

## Semantic document vocabulary (0.6)

- `header`, `nav`, `article`, `aside`, `footer`: semantic document landmarks.
- `link`: a safe static or typed string destination; script schemes are rejected.
- `list`, `ordered-list`, `list-item`: exact unordered/ordered list hierarchy.
- `description-list`, `term`, `description`: alternating definition relationships.
- `code`, `codeblock`: escaped inline and structured block code presentation.
- `phrase`, `label`: transparent and addressable inline text.
- `bold`, `strong`, `italic`, `emphasis`, `break`: native editorial semantics.
- `symbol`, `cue`: closed decorative glyphs hidden from the accessibility tree.
- `tabs`, `tab`, `panel`: generated tab semantics with closed association,
  focus, state, and static visibility policies.
- `role "<closed-role>"`: a compiler-owned editorial role, never a CSS class or raw declaration.
- `reveal true` or `reveal "once"`: one-time entrance reveal with immediate,
  failure, and reduced-motion fallbacks.
- `reveal "viewport"`: repeatable viewport entry/exit reveal with one generated
  observer owner.
- `transition "lift" | "surface" | "selection"`: closed interaction transition
  policies with active, focus, coarse-pointer, and reduced-motion behavior.
- `motion "user-toggle"`: system reduced-motion policy with a compiler-owned
  ambient-motion override.
- `motionControl true`: generated button control for that motion policy.
- `motion "user-pause"` (0.7): document-only manual pause of compiler decorative
  animations, reveals/transitions and worker scheduling; system reduction
  always wins. No storage or ambient override. The hub-approved scope revision
  leaves native fragments/focus/history/user/host scrolling available, including
  host-smooth same-root fragments; revised implementation is under review.
- `motionStatus` (0.7): owned leaf polite explanation target, separate from
  attachment renderer status.
- `motionFollowLabel`, `motionPausedLabel`, `motionReducedLabel`,
  `motionPausedReducedLabel` (0.7): required literal system/manual explanations;
  the native control's caption stays stable. Revised default/example wording is
  "Pause animations" with explicit continued navigation/scrolling guidance;
  copy remains source-authored, not hardcoded by the compiler.
- `copy <string-expression>`: a bounded post-commit clipboard action.
- `feedback "clipboard-status"` (explicit 0.7): persistent authored outcome of
  one direct copy, with required literal `feedbackTarget`, `feedbackPending`,
  `feedbackSuccess`, `feedbackFailure`, `feedbackRecovery`. The target is a
  same-owner polite/atomic leaf text or label; the native button name stays
  stable. No generic async, DOM, timer or screen-reader speech authority.

See [RFC 0006](rfcs/0006-semantic-documents-and-editorial-presentation.md)
for exact lowering and security boundaries.

## Classification

| Class | Meaning |
|---|---|
| **Soft** | Parsed into `softIntents`; requires a resolver decision before a normal build |
| **Strict** | Parsed and consumed by deterministic validation or compilation |
| **Recorded** | Parsed into the AST but not yet semantically evaluated |

## File and lexical forms

### Application

**Strict**

```myelin
app "Application name"
  # declarations
```

One application is supported per `.myl` file.

Application declarations and every other block header are followed by a newline and a block indented exactly two additional spaces. Tabs, skipped indentation levels, dedents that do not match an earlier level, and missing blocks are errors. Blank and comment-only lines are ignored for nesting.

### Comment

```myelin
# Text through the end of the line is ignored.
```

### Identifiers

Identifiers begin with a letter, `_`, or `-`, followed by letters, digits, `_`, or `-`.

```myelin
guestName
compact-nav
```

### Literals

| Type | Examples |
|---|---|
| String | `"Hello"`, `"12px"` |
| Number | `0`, `640`, `1.5` |
| Boolean | `true`, `false` |
| Bare identifier value | `continueFlow`, `guestName` |

Bare identifier values are stored as strings and are mainly used for references such as action names. Declarations are line-oriented. `NEWLINE`, `INDENT`, and `DEDENT` tokens delimit blocks.

## Soft declarations

### `feel`

**Soft / agent-resolved**

```myelin
feel "calm, trustworthy, and editorial"
```

Expresses holistic experiential intent. v0.1 resolvers return concrete literal decision values, currently used as design-token-like inputs.

Under explicit language version 0.5, the declaration requires an authored ID:

```myelin
feel "calm, trustworthy, and editorial" id journal-palette
```

The ID participates in resolution-v2 identity, context, approval,
materialization, preview and build receipts. It does not itself imply approval.

### `prefer`

**Soft / agent-resolved**

```myelin
prefer typography "serif-forward and readable"
```

Syntax:

```text
prefer <subject-identifier> "<preference>"
```

The deterministic mock has specific behavior for the `typography` subject. Other subjects are accepted by the parser but resolver behavior depends on the configured provider.

Under explicit language version 0.5, `prefer` also requires an authored ID and
the initial closed catalog accepts only `typography`:

```myelin
prefer typography "serif-forward and readable" id journal-type
```

## Strict declarations

### `information` (language version 0.6)

**Strict product information with deterministic state lowering**

```myelin
information
  query: temporary string = ""
  people: information list<string> = []
  preferredDensity: remembered string = "comfortable"
  visibleQuery: derived string = query
  view: status DirectoryView = ready | loading | loaded | offline
```

The four closed value categories are `information`, `remembered`, `temporary`,
and `derived`. A status declaration has a product-facing nominal type and at
least two unique ordered cases. The first case is recorded as the initial case;
every case records the same canonical string value as its identifier. The AST
preserves dedicated product nodes while executable 0.6 builds lower them to
the existing mutable-state or pure-derived model.

This layer is accepted only with explicit `languageVersion: "0.6"`. It
preserves source spans and deterministic JSON serialization, and the formatter
owns spaces around `|`. `remembered` never selects ambient persistence; only
an explicit product call through a trusted integration may persist it.

### `integration` (language version 0.6)

**Strict declaration with deterministic 0.4 lowering**

```myelin
integration teamDirectory
  class network
  requires authority teamDirectoryRead
  load people
    accepts record { query: string }
    returns list<Person>
    may be unavailable retryable
    safe to retry
```

An integration is a nominal contract. Its class, authority-profile name,
operation names, input/result shapes, failures, failure retryability, and
idempotency are explicit. The parser accepts only the RFC 0005 closed verb set;
verbs never infer providers, origins, routes, permissions, credentials,
storage namespaces, retries, timeouts, failures, or implementations.

Trusted `integrations.authorityProfiles`, `integrations.bindings`, and
`integrations.schemas` configuration lowers the declaration to the existing
0.4 capability contract and manifest model. Missing profiles or bindings,
class/profile mismatches, stale identities, permission widening or invalid
narrowing, unsupported targets, open schema aliases, and ambient bindings fail
closed.

### Product operations (language version 0.6)

**Strict bounded calls lowered to 0.4 tasks**

```myelin
load people from teamDirectory using { query: query }
  keep only newest
  while waiting
    set view = loading
  when loaded matches
    set people = matches
  when offline
    set view = offline
  when unavailable
    retry up to 2 times waiting 300ms
    set view = unavailable
  stop after 4s
  when cancelled
    set view = ready
```

Calls use only the closed RFC 0005 verbs and prepositions. Each call resolves
through one trusted, pinned integration declaration and lowers to its nominal
0.4 capability identity. Product source cannot provide adapters, origins,
routes, credentials, permissions, providers, or implementation options.

Every call requires exactly one `keep only newest` or `keep each by <key>`
policy, one success branch, every declared failure exactly once, and one
`when cancelled` branch. `while waiting` runs before the pre-await commit and
dispatch. Retry is positive, bounded, deterministic, failure-specific, and
legal only for a retryable failure on an operation declared `safe to retry`.
`stop after` uses the existing whole-sequence timeout, but product source sees
timeout only through `when cancelled`. `while waiting` is synchronous
pre-dispatch work and cannot itself contain another operation call; nested
calls are valid in typed terminal continuations.

### `rules` (language version 0.6)

**Strict executable acceptance criteria lowered to existing invariants and guards**

```myelin
rules
  after chooseCompact
    preferredDensity = "compact"
  after search phase people.success
    view = loaded
  while view = loading
    searchButton is disabled
  cannot search unless query != ""
```

The grammar is closed: synchronous or named-phase `after`, `while`, and
`cannot ... unless`. Product equality may use `=`; it lowers to typed equality.
Plain value names in an `after` assertion refer to the phase's `after`
snapshot, while explicit `before.value` remains available for transition
claims. A phase target is an authored 0.4 await-site name or one unique product
operation name in the action.

`while E` lowers to an `always` invariant `not E or assertions`.
`cannot A unless E` lowers to the action's `when E` header guard, so a false
predicate starts no transaction, mutation, product call, or async phase.
`element is disabled` is the only product binding-fact alias currently
accepted; it requires exactly one same-scope element with exactly one boolean
`disabled = <expression>` binding.

Whole-async-action postconditions, eventual assertions, `whenever changed`,
temporal operators, hidden observers, target hooks, inferred phase boundaries,
and arbitrary prose are rejected.

### Layer-6 tooling (no grammar additions)

`myelin review` compares 0.6 product information/status, integrations and exact
authority, operations/outcomes/policies, product rules, imported changes, and
strict lowering. Base and proposed previews are rendered separately only when
deterministic builds and exact trace equivalence are available.

`myelin migrate <0.4-entry> --output <report.json>` is an explicit analyzer,
not a formatter mode. It preserves source and reports ambiguous state intent,
integration/authority choices, product outcomes, and phase targets rather than
inventing them. `--apply` is refused when the report has no safe automatic
edits.

### `structure`

**Strict**

```myelin
structure
  screen home
    heading title "Welcome" level 1
    button continue "Continue" action continueFlow
```

General element form:

```text
<kind> <id> ["content"] [<property> <literal> ...]
  [indented children]
```

Implemented element kinds:

| Kind | Vanilla output | Important implemented properties |
|---|---|---|
| `screen` | `<main>` | Children |
| `section` | `<section>` | Optional content, children |
| `group` | `<div>` | Optional content, children |
| `heading` | `<h1>` through `<h6>` | Required `level` number from 1–6 |
| `text` | `<p>` | String content |
| `button` | `<button type="button">` | `action <actionName>` |
| `input` | Labeled `<input>` | Required non-empty `label "..."` |
| `image` | `<img>` | `src "..."`, `alt "..."` |
| `list` | `<ul>` | Children; dedicated list-item syntax is **planned** |

Element IDs must be unique. `action` references are validated against `behavior` declarations. Unknown properties are currently preserved by the parser but may be ignored by the backend; they should not be treated as portable language features.

### `state`

**Strict / typed**

```myelin
state
  confirmed: boolean = false
  count: number = 0
  message: string = ""
```

Implemented types are `boolean`, `number`, and `string`. Initial values are type-checked.

### `behavior`, `action`, `set`

**Strict**

```myelin
behavior
  action confirm
    set confirmed = true
    set count = 1
```

`set` requires an existing state name and a value matching its declared type. Operations execute in source order.

### `toggle`

**Strict**

```myelin
behavior
  action toggleDetails
    toggle detailsOpen
```

The referenced state must be boolean.

### `invariant`

**Recorded, not yet evaluated**

```myelin
invariant "Confirming records one response" assert action.confirm implies count = 1
```

The description and assertion tokens are stored in the AST. v0.1 does not parse or execute the expression after `assert`; do not rely on it for enforcement yet. A typed invariant expression language is **planned**.

The proposed 0.2 invariant classes and expression grammar are specified by
[RFC 0001](rfcs/0001-typed-semantic-core.md). They remain unavailable in the
current 0.1 parser and runtime.

### `accessibility`

**Strict metadata with selected validation/backend support**

```myelin
accessibility
  standard "WCAG 2.2 AA"
  require "keyboard-navigation"
  require "visible-focus"
```

Implemented forms are `standard "<text>"` and repeated `require "<text>"`. Input labels are independently validated, and the vanilla backend emits native controls and focus styles. The block does not prove complete accessibility conformance.

### `responsive`, `breakpoint`, `stack`, `hide`, `show`

**Strict**

```myelin
responsive
  breakpoint compact max 640
    stack actions
    hide supportingText
    show compactNav
```

`max` must be a positive number. Rules must reference existing element IDs. The vanilla backend emits a `max-width` media query:

| Operation | Effect |
|---|---|
| `stack <id>` | Flex column layout |
| `hide <id>` | `display: none` |
| `show <id>` | `display: revert` |

### `design`, `token`

**Strict**

```myelin
design
  token color.background = "#f5f2ea"
  token radius.control = "12px"
```

Token names are dot-separated identifiers. Values may use any implemented value form, though quoted strings and numbers are the practical token forms. Strict authored tokens override values proposed by the resolver.

## Resolution and build forms

These are CLI/toolchain forms, not `.myl` syntax:

```bash
myelin parse app.myl
myelin check app.myl
myelin check app.myl --allow-unresolved
myelin resolve app.myl --config myelin.config.ts
myelin build app.myl --config myelin.config.ts
```

Targets, output paths, styling strategy, resolver provider, and harness mode belong in `myelin.config.ts`, not source.

## Explicitly deferred

- SSR/server-executed effects, loaders, and pending-task hydration.
- Service-worker persistence, background sync, offline mutation queues,
  streams, subscriptions, task groups, and general `race`.
- Arbitrary fetch, storage, router, filesystem, provider-secret, ambient SDK,
  and target-language escape-hatch APIs.
- Framework compatibility adapters beyond the deterministic vanilla reference.
- Visual editing and a bidirectional canvas.
