# Myelin language overview

## Presentation attachments (0.7)

Use `presentation` only for a specialized visual product contract that cannot
be expressed by semantic structure and closed editorial presentation. The
declaration names a Myelin-owned region, typed environmental snapshots, exact
lifecycle, deterministic fallback, nominal budget/resource profiles, and
hidden decorative accessibility. Implementation details remain exclusively in
trusted configuration. See RFC 0007.

> **Informative overview.** The
> [normative language specification](specification.md) defines current, proposed,
> and unresolved semantics. If this overview conflicts with it, the specification
> wins.

## Semantic documents and editorial presentation

Language version 0.6 also provides bounded experiential policies on semantic
elements:

```myl
screen main motion "user-toggle"
  heading title "A visible product state" level 1 reveal "viewport"
  link continue "Continue" href "#next" transition "lift"
  button motionToggle "Enable motion" motionControl true
```

`reveal` accepts compatible `true`, `"once"`, or repeatable `"viewport"`.
`transition` accepts `"lift"`, `"surface"`, or `"selection"`.
`motion "user-toggle"` and `motionControl true` expose the compiler-owned
reduced-motion ambient override. These declarations do not accept selectors,
CSS, storage keys, callbacks, or JavaScript. A document has at most one motion
policy, declared on a screen; its controls are ordinary buttons within that
screen. The legacy policy changes its label and reloads the page; it does not
use `aria-pressed`.

The explicit-0.7 `user-pause` property family implements the hub-approved
compiler-animation scope revision. Revised runtime and authored fixture copy
are under independent implementation review, not aggregate acceptance:

```myl
screen main motion "user-pause"
  button pause "Pause animations" motionControl true motionStatus "explanation" motionFollowLabel "Decorative animations follow your system setting. Navigation and scrolling remain available." motionPausedLabel "Decorative animations paused. Navigation and scrolling remain available." motionReducedLabel "Decorative animations are reduced by your system setting. Navigation and scrolling remain available." motionPausedReducedLabel "Decorative animations paused. Your system also requests reduced motion. Navigation and scrolling remain available."
  text explanation "Decorative animations are off. Animation controls are unavailable. Navigation and scrolling remain available." live "polite"
```

System reduced motion always wins. The stable native button's pressed state is
the person's manual pause, kept only in this document. Clearing pause follows
the system; no storage or reload is involved. The status must be a distinct
unconditional document-owned leaf, not attachment renderer status. No-JS and
failed hydration leave the control disabled and the authored guidance visible.
Caption and guidance remain configurable source strings, not compiler-hardcoded
copy. The promise covers decorative CSS, worker scheduling, reveals and
transitions. Emitted navigation defaults to auto, but native fragments,
focus/history/user/host scrolling remain available, including same-root
fragments made smooth by host CSS. The revised controller leaves links native;
it does not freeze the viewport, intercept navigation or cancel native scrolls.
The earlier owned-scroll cancellation requirement failed and is explicitly
retired by this design decision, not recorded as fixed. See the
[alternate observatory product](../examples/page-motion/README.md) and
[normative contract](specification.md#document-page-pause-explicit-07).
Enhanced-site integration and component reuse in RFC0009 remain proposed.

Language version 0.6 includes closed semantic-document primitives:
`header`, `nav`, `article`, `aside`, `footer`, safe `link`, `code`,
structured `codeblock`, unordered and ordered lists, explicit list items,
description lists, transparent phrases, addressable labels, native
bold/strong/italic/emphasis runs, breaks, decorative symbols/cues, and
`tabs`/`tab`/`panel`. Tabs choose explicit or positional association and roving
or sequential keyboard focus through closed properties. Compiler-owned editorial
roles provide bounded presentation without CSS selectors or declaration bags.
`reveal true` lowers to reduced-motion-aware generated lifecycle behavior, and
the typed `copy <string-expression>` action writes to the clipboard only after
the atomic action commits from a trusted generated-control activation. See
[RFC 0006](rfcs/0006-semantic-documents-and-editorial-presentation.md).

In 0.7, a copy button can add `feedback "clipboard-success"`
`feedbackLabel "Copied"` `feedbackDuration 1600`. This closed policy displays
success only after the actual write fulfills, then restores current authored
content. It requires one direct copy in a parameterless local action, has
per-control latest-activation/timer ownership, and exposes no general timer or
arbitrary action-success inference. Unsupported or rejected writes retain the
explicit failure event. All three properties are literals; duration is an
integer number of milliseconds from 1 to 2147483647.

Explicit 0.7 also supports `feedback "clipboard-status"` with the required
`feedbackTarget`, `feedbackPending`, `feedbackSuccess`, `feedbackFailure` and
`feedbackRecovery` literal strings. The button keeps its name and focus while
one locally owned polite/atomic text or label publishes pending and the actual
latest live clipboard settlement. Failure joins its message and recovery with
one space; terminal output persists, with no reset timer. Static output disables
the button and preserves authored manual-copy guidance and selectable content.
Component instances and caller slot fills remain independently qualified; there
is no global target fallback. See the [parcel reference example](../examples/clipboard-status/README.md)
and [normative contract](specification.md#persistent-clipboard-status-explicit-07).
Manual AT/designer acceptance remains pending.

## Goals and non-goals

Myelin is a review language between a human-authored product specification and generated implementation code. It aims to let a designer review product structure and behavior without reviewing framework mechanics. Its 1.0 domain is production-quality stateful web interfaces, not arbitrary application or backend programming.

The MVP is not a general-purpose language, a replacement for JavaScript, or a claim that visual quality can be made deterministic. It is a bounded declarative language with an explicit phase where an agent may exercise judgment.

## Source model

Myelin files use the `.myl` extension. It is concise, unambiguously tied to the language name, and unlikely to be confused with a general-purpose implementation language.

Each file contains one application:

```myelin
app "Application name"
  # declarations
```

Comments begin with `#` and continue to the end of the line. Declarations are line-oriented, and indentation delimits nested blocks.

- Use exactly two spaces for each nesting level.
- Tabs are invalid anywhere in `.myl` source.
- A nested block starts on the line after its header and must be indented one level.
- Dedentation must return to a previous indentation level.
- Blank lines and comment-only lines do not open, close, or alter blocks.
- Inline comments end a logical line after its declaration.
- Block headers do not use `{`, `}`, or a trailing `:`.

The lexer emits logical `NEWLINE`, `INDENT`, and `DEDENT` tokens with source spans. The parser consumes those tokens directly; indentation is grammar, not a preprocessing translation to braces.

Identifiers use letters, numbers, `_`, and `-`. Version 0.1 literal values are
strings, numbers, and booleans. Version 0.2 adds `none`, lists, records,
interpolation, and pure expressions. A colon remains part of typed declarations
because `name: type = value` improves readability.

## Soft declarations

Soft declarations are proposals for an agent resolver, not compiler instructions.

```myelin
feel "calm, trustworthy, and editorial"
prefer typography "serif-forward, readable, and unhurried"
```

`feel` expresses holistic experiential intent. `prefer <subject>` scopes an open-ended preference. The parser assigns each declaration a stable source-order ID (`soft-1`, `soft-2`, and so on). The resolver must return concrete values for every ID.

The MVP resolver contract emits design-token-like values because that is enough to demonstrate materialization. Future contracts may support typed asset, content, layout, and component-choice decisions, but every new decision category must remain data with a schema.

## Strict declarations

### Structure

`structure` defines a portable semantic UI tree:

```myelin
structure
  screen home
    section hero
      heading title "Welcome" level 1
      text intro "A short introduction."
      input email "Email" label "Email address"
      button submit "Continue" action submitForm
```

Base element kinds are `screen`, `section`, `group`, `heading`, `text`,
`button`, `input`, `image`, and `list`. The complete 0.6 semantic-document
vocabulary is defined above and in RFC 0006.

Each element has an ID, optional string content, optional properties, and optional children. Properties use `name value` pairs. Currently meaningful properties include:

- `level <number>` on headings; required and constrained to 1–6.
- `action <identifier>` on interactive elements; validated against declared actions.
- `label <string>` on inputs; required and non-empty.
- `src <string>` and `alt <string>` on images.

Element IDs are globally unique within a file.

### State and derived values

```myelin
state
  submitted: boolean = false
  count: number = 0
  message: string = ""
```

Version 0.1 supports `boolean`, `number`, and `string` with literal
initializers. Version 0.2 additionally supports `T?`, `list<T>`, and structural
`record { field: T }` types. Initializers are pure compile-time expressions.

Version 0.2 derived values are typed, pure, read-only, and may reference state
and other derived values:

```myelin
derived
  displayName: string = trim("${firstName} ${lastName}")
  canRetry: boolean = attempts < 3
```

### Behavior

```myelin
behavior
  action submitForm
    set submitted = true
    set count = 1
    toggle expanded
```

Actions contain ordered operations. `set` is type-checked against the state
declaration. `toggle` is valid only for boolean state. In 0.2, `set`
right-hand sides are expressions over the transaction working state and actions
may use boolean `when` or `unless` guards.

Every unguarded 0.2 action uses an atomic transaction. Later operations observe
earlier writes, invariant or evaluation failure rolls back the complete action,
reentrant invocations queue FIFO, and a successful action produces one final
render observation.

The behavior model remains deliberately bounded: no arbitrary code, network
requests, loops, time, randomness, DOM access, or ambient capabilities can
enter expressions.

### Conditions and bindings

Version 0.2 supports structural `when` and `unless` blocks. Absent branches
contribute no DOM, accessibility-tree, focus-order, form, or browser-local
identity. Portable expression bindings use `property = expression` for text
content, disabled state, input labels, and image alternative text.

### Invariants

```myelin
invariant "Saving records an entry" assert action.save implies count >= 1
```

Version 0.1 preserves the description and assertion text as declarative
metadata and does not evaluate it. Version 0.2 requires an explicit class:

```myelin
invariant "Limit is positive" static assert 3 > 0
invariant "Count stays nonnegative" always assert count >= 0
invariant "Retry increments" after retry assert after.count == before.count + 1
```

`static` is checked at compile time. `always` is checked after initialization
and at action commit boundaries. `after` checks one action using explicit
`before` and `after` snapshots plus `changed(stateName)`. Runtime failures roll
back and emit redacted `myelin:invariant-violation` events.

### Accessibility

```myelin
accessibility
  standard "WCAG 2.2 AA"
  require "keyboard-navigation"
  require "visible-focus"
  require "programmatic-input-labels"
```

The block records the target standard and named requirements. The strict validator independently enforces labels for inputs. The vanilla backend emits native controls and visible focus styles. v0.1 does not claim complete WCAG conformance from these declarations.

### Responsive layout

```myelin
responsive
  breakpoint compact max 640
    stack hero
    hide intro
    show compactNav
```

Breakpoint widths must be positive. Rules must reference existing element IDs. The vanilla backend deterministically maps `stack`, `hide`, and `show` to media-query CSS.

### Design tokens

```myelin
design
  token color.background = "#f5f2ea"
  token radius.control = "12px"
```

Strict authored tokens override values proposed by a resolver. This lets a designer leave broad visual judgment soft while pinning decisions that have become product constraints.

## Why targets are not source syntax

Compiler targets live in project configuration, not `.myl` files. The authored source describes product semantics; DOM realization, styling strategy, and output directories are deployment concerns.

Keeping those concerns separate provides:

1. Portability: authored semantics do not depend on an implementation framework.
2. Review clarity: a framework migration does not rewrite product semantics.
3. Agent discipline: resolvers cannot hide framework code inside product intent.
4. Testing: future adapters can be checked against one resolved IR and the vanilla reference behavior.

Source may eventually declare portable capabilities, such as persistence or navigation, but not implementation brands.

Vanilla HTML/CSS/JavaScript is the v0.x semantic reference backend because it exposes browser behavior directly and makes deterministic source-to-output correspondence easiest to prove. Framework adapters may be useful later for SSR, hydration, ecosystem integration, or native targets, but they must reproduce the vanilla-defined semantics rather than changing the language model.

## Current 0.3 composition design

[RFC 0002](rfcs/0002-components-composition-and-modules.md) defines the
current explicit language version 0.3 contract for components, typed inputs and events,
named structural slots, private local state, mandatory keyed lists, and static
modules. It preserves the 0.2 atomic action boundary: an emitter commits and
renders before a separately atomic parent handler runs.

## Current 0.5 authored intent identity and exact build foundation

The [RFC 0004 foundation](resolution-v2-foundation.md) adds explicit
entry-only `feel "..." id palette` and `prefer typography "..." id typography`
declarations under language version 0.5. IDs are project-unique, registered
and preserved by formatting and entry moves. Modules and components cannot
declare soft intent. Identity never implies context equivalence or approval.
Resolution v2 supports bounded proposals, trust and independent approval,
exact preview/build input reconstruction, and atomic vanilla output. Legacy
migration and protected-policy CI closure remain deferred. Versions 0.1-0.4
are unchanged.

## Accepted 0.4 async and capability design

[RFC 0003](rfcs/0003-async-effects-and-typed-capabilities.md) defines the
accepted language version 0.4 contract for typed capabilities, deny-by-default
permissions, explicit effect outcomes, and structured task ownership. Each
await splits an action into separately atomic phases; the pre-await phase
commits before an adapter starts, and a terminal outcome resumes from a queue
against current committed state. The current toolchain recognizes the 0.4
contracts and static language model for parsing, formatting, source mapping,
trusted adapter binding, deny-by-default permission checking, canonical
capability manifests, and authority-aware review/tooling. The vanilla runtime
commits and renders a pre-await phase before dispatch, queues typed
adapter outcomes, and resumes success, failure, or cancellation in a fresh
atomic phase that reads current committed state. Deterministic mock adapters
use logical turns, and public task/trace records are metadata-only.

Myelin 0.4 is Current. Slice 4 implements deterministic `latest` supersession and stale suppression,
typed keyed `all` holders, owned slot cancellation, teardown revocation,
whole-sequence timeout, bounded idempotent retry with fresh adapter attempts,
and FIFO one-winner race arbitration. Slice 5 adds trusted vanilla adapters
for typed forms, navigation, storage, and network. Slice 6 adds consented typed
analytics, trusted-provider authentication, confirmed payments, user-mediated
files, and registered custom class enforcement. Slice 7 completes
authority-expansion review, deterministic mock preview controls, project-aware
capability intelligence, resolver authority restrictions, effective-authority
and CSP reports, safe all-class examples, and final packaging/conformance.

## Current 0.6 product vocabulary

[RFC 0005](rfcs/0005-product-vocabulary.md) layers 1-7 are Current in explicit
language version 0.6. Product information and closed statuses lower to existing
state/derived semantics. Exact integration declarations lower through trusted
authority profiles and pinned declaration digests to nominal 0.4 capability
contracts.

Bounded product calls use the closed domain verbs and require explicit
`keep only newest` or keyed `keep each by` ownership, one typed success branch,
every declared failure exactly once, and one cancellation branch. Optional
retry is bounded and limited to declared retryable failures on operations
declared safe to retry. `stop after` uses the 0.4 whole-sequence timeout while
authored source observes only unified cancellation. Waiting, terminal outcomes,
teardown, nested calls, stale suppression, atomic phase commits, render order,
manifests, source maps, semantic review, formatter, and language-server support
all reuse or preserve the existing 0.4 semantic foundation.

Layer 7 adds three executable product applications with deterministic trusted
mocks and checked-in review/migration/build expectations, plus a 20-task
authoring conformance suite. Its fixture result is deterministic toolchain
evidence, not a live-agent or model-quality claim.

Product `rules` accept only synchronous `after`, explicit named-phase `after`,
`while`, and `cannot ... unless`. They lower to existing after/always
invariants and authoritative action-header guards, preserving rollback and
phase boundaries. `element is disabled` is accepted only when it expands to
one boolean `disabled` binding in the same scope. Whole-task async
postconditions, temporal prose, inferred phases, and hidden observers are
rejected.

Layer-6 tooling adds product-specific before/after comparison, separate
deterministic base/proposed previews with unavailable/stale/fail-closed states,
exact trace-equivalence checks across imported modules and generated source
maps, and project-aware editor navigation/rename. `myelin migrate` is an
explicit analysis-first workflow: it writes a reviewable report or JSON,
preserves 0.4 source, and refuses `--apply` when a rewrite would infer product
intent, integrations, authority profiles, outcomes, or phase targets.

## Precedence

Resolved values are materialized in this order:

1. Backend defaults.
2. Agent resolution decisions in lock order.
3. Strict `design` tokens.

Later layers override earlier layers. The precedence is deterministic and visible in generated CSS variables.
