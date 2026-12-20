# Myelin language specification

## 0.8 neutral presentation (development)

Explicit `languageVersion: "0.8"` implements the bounded development contract
in [RFC 0010](rfcs/0010-neutral-typed-presentation.md): neutral defaults, typed
container layout/density/measure/surface, neutral typography and component-local
responsive rules. It deliberately does not inherit legacy editorial roles,
variants, brand content, ambient contours or decorative attachments. No
presentation request means no decorative motion or presentation-only observers.

This is a presentation-breaking prerelease, not a published stable language or
proof of arbitrary-interface completeness. The omitted version default and
0.1-0.7 behavior are unchanged. Exact historical output requires the exact old
compiler and inputs. The sections below describe legacy versions unless they
explicitly refer to 0.8; RFC 0010 governs its changed presentation semantics.

## 0.7 typed presentation attachments

Language version 0.7 is a strict compatible extension of 0.6. A top-level
`presentation` block contains one or more `attachment` contracts. The normative
grammar, ownership boundary, exact trusted binding, worker protocol, budgets,
fallback semantics, and limitations are defined by
[RFC 0007](./rfcs/0007-typed-presentation-attachments.md).

Product source cannot contain implementation paths, URLs, globals, selectors,
functions, shaders, provider names, permissions, or arbitrary lifecycle hooks.
The only 0.7 attachment kind is `decorative-canvas`; its accessibility value is
always `hidden`; its lifecycle is exactly initialize, resize, render, pause,
resume, and destroy; and its fallback must be a unique chain ending in `css`.

**Status:** Normative foundation for the current prototype and the Myelin 1.0 design.

This document is the authoritative language and semantic specification for Myelin.
The [syntax lexicon](lexicon.md) is a quick reference for implemented forms; the
[governance policy](governance.md) controls changes; and the [roadmap](roadmap.md)
orders work toward 1.0. If another document conflicts with this specification,
this specification wins.

## 1. Status vocabulary

Every semantic contract in this document has one of these statuses:

- **Current:** implemented by the reference toolchain and normative for the
  current language version.
- **Proposed:** designed as the intended 1.0 contract but not necessarily
  implemented. Proposed syntax is illustrative until accepted by an RFC.
  An accepted RFC can fully specify Proposed semantics without making them
  Current; release still requires implementation and conformance evidence.
- **Unresolved:** a decision is deliberately open. Implementations must not
  infer a portable contract from examples or experiments.

An implementation may expose experimental proposed features only behind an
explicit feature flag or prerelease language version. It must not report them as
stable Myelin semantics.

Normative terms **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT**, and **MAY**
are interpreted as requirements on conforming implementations.

## 2. Language domain

### 2.1 Myelin 1.0 goal

**Proposed 1.0 contract.** Myelin is an indentation-sensitive language for
executable UI product intent. Its ordinary source is written and reviewed in
terms of what a product shows, knows or remembers, does, and guarantees. A
complete 1.0 program can define:

- semantic UI structure and reusable components;
- typed local state, derived values, conditions, and lists;
- ordered synchronous behavior and bounded asynchronous effects;
- forms, navigation, storage, and network operations through typed capabilities;
- invariants and testable constraints;
- accessibility requirements and responsive behavior;
- strict design tokens and human-authored product constraints;
- soft intent that an agent may elaborate only into reviewable typed data; and
- deterministic vanilla HTML, CSS, and JavaScript output from accepted inputs.

For 1.0, **feature-complete** means a team can build and maintain a
production-quality stateful web interface without editing generated output.
Generated output remains inspectable and replaceable, but it is not an authored
source surface.

### 2.2 Explicit non-goals

Myelin 1.0 is not:

- a general-purpose programming language;
- a backend, database, job-processing, or infrastructure language;
- an unrestricted JavaScript escape hatch;
- a framework-specific component syntax;
- a model prompt that generates arbitrary application code;
- a guarantee of aesthetic quality or complete accessibility conformance;
- a replacement for target-platform security controls; or
- a mechanism for preserving manual edits to generated files.

Server APIs, authentication services, database schemas, and deployment systems
are external dependencies. Myelin may call declared capabilities exposed by
those systems, but does not define their implementations.

## 3. Core terminology

| Term | Definition |
|---|---|
| **Source** | Human-reviewable `.myl` text. |
| **Strict declaration** | A declaration with deterministic parsing, checking, and compilation semantics. |
| **Soft intent** | A bounded request for agent judgment that cannot directly affect a normal build until materialized and approved. |
| **Elaboration** | The probabilistic process that proposes typed decisions for soft intent. |
| **Resolution artifact** | Source-bound data containing concrete elaboration decisions and provenance. The current representation is called a resolution lock. |
| **Approval** | A human or authorized policy decision accepting a specific resolution artifact for a specific source input. |
| **Stale artifact** | A resolution artifact whose source binding, schema, compiler compatibility, or approval requirements no longer match the build inputs. |
| **Unresolved program** | Parsed source before all required soft intent has an accepted resolution. |
| **Resolved IR** | Checked strict source plus accepted resolution data, after precedence and capability checks. |
| **Reference target** | The normative vanilla HTML/CSS/JavaScript realization of Myelin semantics. |
| **Adapter** | A non-normative target implementation that must prove equivalence to the reference target. |
| **Capability** | A typed, explicitly granted interface for an external effect such as network access or storage. |
| **Deterministic build** | A build whose declared inputs fully determine diagnostics and output bytes. |

## 4. Source and parsing

### 4.1 Files and application root

**Current.** Myelin source uses the `.myl` extension. A source file contains one
application:

```myelin
app "Application name"
  structure
    screen home
```

The file MUST begin with `app` followed by a quoted name and an indented body.
Content after the application body is invalid.

**Current in explicit language versions 0.3, 0.4, and 0.6 under
[RFC 0002](rfcs/0002-components-composition-and-modules.md).** Modules preserve
one `app` entry point. Imported files begin with `module`, contain static
declarations, and cannot execute loading code. Imports are explicit relative
`.myl` paths; the complete graph is acyclic, deterministic, and source-bound.

### 4.2 Lines, comments, and indentation

**Current.**

- Declarations are line-oriented.
- `#` starts a comment through the end of the physical line, except inside a
  string.
- Blank and comment-only lines do not affect nesting.
- Each nesting level is exactly two ASCII spaces.
- Tabs are invalid anywhere in source.
- An indent MUST increase by exactly one level.
- A dedent MUST return to a previously established indentation level.
- Block headers end at the newline and do not use braces or a trailing colon.
- The lexer emits `NEWLINE`, `INDENT`, and `DEDENT`; indentation is syntax, not
  a formatting convention.

### 4.3 Identifiers

**Current.** Identifiers begin with an ASCII letter, `_`, or `-`, followed by
ASCII letters, digits, `_`, or `-`. Identifiers are case-sensitive.

**Proposed by
[RFC 0002](rfcs/0002-components-composition-and-modules.md).** Modules have
an explicit component namespace. Imports introduce only named components, with
optional aliases. Component inputs, local state, derived values, action
parameters, loop bindings, actions, events, slots, and structural IDs occupy
the lexical namespaces proposed by the RFC. There is no ambient component or
parent-state namespace.

### 4.4 Literals

**Current.** Literal forms are:

- strings delimited by `"`, with `\n`, `\r`, `\t`, `\"`, and `\\` escapes;
- non-negative numeric tokens containing digits and `.` characters, converted
  to JavaScript numbers by the reference parser;
- booleans `true` and `false`; and
- bare identifiers, represented as strings where a current declaration accepts
  a literal reference.

The current numeric lexer is intentionally prototype-level: malformed sequences
such as multiple dots are not yet specified as a stable numeric grammar.

**Current in language version 0.2, specified by
[RFC 0001](rfcs/0001-typed-semantic-core.md).** Language version 0.2 defines
finite decimal number literals, negative numbers through
unary `-`, checked name references, list and record literals, and `none`/optional
values. Bare identifiers are names resolved by the checker rather than a
generic substitute for string references. Integer refinements, named types,
enums, variants, and capability-defined opaque values remain deferred.

### 4.5 Canonical formatting and authoring services

**Current.** The shared formatter produces canonical two-space indentation and
spacing while preserving strings, comments, inline comments, and blank lines.
It validates normalized source and refuses malformed input rather than emitting
partial output. The CLI, language server, and development VS Code extension use
the same parser, checker, formatter, and construct metadata.

The current language server provides project-config-aware diagnostics,
whole-document formatting, product-aware completion and hover, and bounded
cross-module definition, references, and rename. These are authoring services
over the language; they do not add semantics. See the
[authoring tooling guide](authoring-tooling.md) for commands, packaging, and
current limitations.

## 5. Declarations and current program model

### 5.1 Top-level declarations

**Current.** The application body accepts `feel`, `prefer`, `structure`, `state`,
`behavior`, `invariant`, `accessibility`, `responsive`, and `design`. Language
version 0.2 additionally accepts `derived`.
Declarations are accumulated by category. Except where this specification says
order is meaningful, category order does not change semantics.

Unknown top-level declarations are errors.

### 5.2 Structure

**Current.** `structure` defines a tree:

```myelin
structure
  screen home
    section hero
      heading title "Welcome" level 1
      input email "Email" label "Email address"
      button submit "Continue" action submitForm
```

The general current form is:

```text
<kind> <id> ["content"] [<property> <literal> ...]
  [children]
```

Current kinds are `screen`, `section`, `group`, `heading`, `text`, `button`,
`input`, `image`, and `list`. Language version 0.6 additionally accepts
`header`, `nav`, `article`, `aside`, `footer`, `link`, `code`, `codeblock`,
`ordered-list`, `list-item`, `description-list`, `term`, `description`,
`phrase`, `label`, `bold`, `strong`, `italic`, `emphasis`, `break`, `symbol`,
`cue`, `tabs`, `tab`, and `panel` as defined by RFC 0006. Element IDs MUST be globally
unique in the file.
Current checked properties are:

- `heading level`: required number from 1 through 6;
- `action`: string naming a declared action;
- `input label`: required non-empty string;
- `image src` and `image alt`: consumed by the vanilla target.
- `link href`: required safe URL;
- `tab controls` and typed boolean `selected`: required panel relationship and state;
- `tab association "explicit" | "positional"`: closed accessible association;
- `tab focus "roving" | "sequential"`: closed keyboard focus policy;
- typed boolean `panel hidden`: interactive panel visibility;
- `panel staticHidden true`: preserve initial hiding without JavaScript;
- `target "_blank"` on links only with `rel "noopener noreferrer"`;
- `role`: one closed compiler-owned editorial role;
- `reveal true` / `reveal "once"`: one-time reduced-motion-aware reveal;
- `reveal "viewport"`: repeatable generated viewport entry/exit state;
- `transition "lift" | "surface" | "selection"`: one closed generated
  interaction-transition policy;
- `motion "user-toggle"`: compiler-owned reduced-motion ambient override policy;
  and
- `motionControl true`: a button owned by that motion policy.

These policies require language version 0.6. They MUST NOT accept selectors,
CSS declarations, timing primitives, storage keys, callbacks, host hooks, or
arbitrary target code. Generated reveal ownership MUST be singular and bounded,
MUST reject stale/replaced nodes before mutation, MUST pause/resume with
document visibility, and MUST release observers, timers, media listeners, and
document/global listeners on `pagehide` and explicit runtime destruction.
Motion and reveal enhancement MUST attach only after successful hydration
validation. No-JavaScript, mismatch, reduced-motion, and observer-failure paths
MUST keep authored content visible and meaningful.

A document MAY declare at most one `motion "user-toggle"` owner, and it MUST be
a `screen`. Every `motionControl true` button MUST be a descendant of that
screen. Motion owners and controls MUST NOT be declared inside reusable
components, where instance count or ownership would otherwise be ambiguous.

Image sources MUST use an allowed HTTP(S), root-relative, path-relative,
fragment, or colon-free relative URL form. Protocol-relative URLs, backslashes,
encoded character references, control characters, and unsupported schemes are
rejected.

### Document page pause (explicit 0.7)

**Revision status:** the hub approved the following compiler-animation scope
on 2026-12-18; exact docs `3a0ef3b` passed independent corrected-design review.
The revised implementation removes native-scroll intervention and is under
independent implementation review, not approved for merge. Original `d69ef23`
failed its owned current-position cancellation requirement. See
[RFC0009 section 1.1](rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md#11-approved-scope-revision-and-retained-failure)
for the explicit retirement decision and retained negative evidence.

`motion "user-pause"` is an independent opt-in, not a change to `user-toggle`.
It requires one screen owner and exactly one unconditional document-owned
regular button with `motionControl true`, `motionStatus "<identity>"`,
`motionFollowLabel`, `motionPausedLabel`, `motionReducedLabel`, and
`motionPausedReducedLabel`. The four messages and button caption (and any
explicit accessible label) MUST be nonempty stable literals. The button MUST
NOT declare `action`, `submit`, `feedback`, `enabledLabel`, `disabledLabel`,
or `disabled`. The compiler owns disabled/pressed state, not the name.
The revised default/example caption is the stable "Pause animations", with
guidance such as "Decorative animations paused. Navigation and scrolling remain
available." Caption and messages remain source-authored and configurable;
the compiler MUST NOT hardcode these strings. They describe compiler animation,
not universal page/viewport immobility. Property names and language versions
are unchanged by this wording/scope revision.

The status reference MUST resolve within that screen to one unconditional
leaf `text` or `label` with `live "polite"` and authored unavailable guidance.
An existing portable content binding is allowed; restoration uses its current
authored value. Control/target MUST be outside components, slots, loops and
structural conditions. Hidden targets, statically hidden ancestors and shared
motion/attachment presentation ownership are invalid. Dynamic disappearance,
node/root/ancestor removal (including same-batch reconnection), owner cancellation,
replacement, pagehide and destruction revoke the old controller.

Only trusted native activation may change the in-memory manual choice.
`aria-pressed` means manual pause, not renderer readiness. System reduction
always wins; clearing pause follows the current system preference. There is
no storage, migration, tab synchronization or reload. Normal/unpaused,
normal/paused, reduced/unpaused and reduced/paused select the four messages
in the order listed above. Attachment outcome text remains separately owned.

Static output and failed hydration MUST have no compiler animation, with a
disabled, unpressed control and authored guidance. Native navigation and
scrolling remain available, including without JavaScript. Valid initialization
installs one private effective-motion controller; visibility and resource gates cannot
override manual/system reduction. CSS contours, reveals, transitions and
worker submissions stop while gated. Already submitted work may finish but
cannot schedule new work. Exposed content MUST NOT re-hide on resume;
repeatable reveals may animate after a later genuine exit/entry.
The opt-in's generated stylesheet requests `scroll-behavior: auto` from startup
in every manual/system state. It MUST preserve native link/fragment navigation,
URL/hash/history/back-forward behavior, target focus and sequential-focus
starting points. Native fragments, focus-driven scrolling (including around
compiler-authored controls), history restoration, user scrolling and host
scrolling are explicit exceptions to animation pause. This includes nested
scroll containers and same-root fragments made smooth by host CSS. The emitted
auto default MUST NOT be described as overriding host smooth behavior.

The revised controller MUST NOT adopt, track, intercept or cancel native
scrolling. The implementation removes the original fragment
interception/adoption, owned-scroll state, scrollend listener and cancellation
write and the gated descendant `scroll-behavior: auto !important` override.
It MUST NOT pre-scroll, prevent link defaults, change `location.hash`,
synthesize navigation/focus events, or expand into a router for this policy.
Modified/non-primary activation, cancelled/default-prevented clicks, effective
targets, `_blank`, downloads and repeated/initial fragments remain native.
Existing route adapters and legacy policies are unchanged. No host-wide CSS
suppression, delayed-rAF cancellation, corrective scrolling or geometry hack
is permitted.

This expressly retires the original current-position guarantee; it does not
repair or retroactively reclassify the owned `d69ef23` failure. Its strict
negative fixture and provenance MUST remain historical failed evidence.
Revised navigation coverage is specified in
[RFC0009 section 8](rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md#revised-native-navigation-regression-matrix);
it MUST NOT silently convert those failures into passes or change frozen
baselines, thresholds or exclusions.

Initialization/application failures disable the control, restore safely owned
guidance and stop owned work. `myelin:motion-policy-failure` uses `MYLR6002`,
operation `initialize` or `apply`, and closed reasons
`motion-state-unavailable`, `ownership-unavailable`, or `pause-failed`.
Shape/lifetime diagnostics use `MYL2049`-`MYL2052`, existing ownership diagnostics
remain applicable, and earlier language versions reject this family with
`MYL3018`. The additive `semantics.accessibleControls` profile is
`myelin-accessible-controls/1`; the motion record resolves source/instance/
projection identities, messages, document lifetime and system-reduction priority.
Its `clipboard` list contains resolved persistent clipboard pairs when opted in,
including source and instance/projection templates, local action identity and
four literal messages. It is empty for motion-only programs.
Existing output schema versions and the prerender handshake are unchanged.

Unknown properties are preserved by the parser but are not portable semantics
and MAY be ignored by the current target. Authors MUST NOT rely on them.

The reference target maps current elements to semantic browser primitives:
`screen` to `main`, `section` to `section`, `group` to `div`, headings to their
declared heading level, `text` to `p`, `button` to a non-submitting button,
`input` to a labeled input, `image` to `img`, and `list` to `ul`.
The 0.6 document kinds map to their corresponding semantic HTML elements.
Lists require direct items, description lists alternate direct terms and
descriptions, and headings MUST NOT skip forward. `phrase` lowers to a
transparent text run; the other inline kinds preserve their native HTML
semantics. Decorative symbols/cues are selected from a closed glyph catalog
and hidden from the accessibility tree. `tabs`, `tab`, and `panel` lower using
their closed association and focus policies. `codeblock` lowers to escaped
`pre > code` and may preserve structured inline children. Editorial roles lower only
to `data-role` and compiler-owned CSS; they cannot inject selectors or
declarations. In 0.6 vanilla output, the complete initial component tree is
emitted into HTML under the versioned `myelin-prerender/1` contract. Static
output exposes content that would otherwise be hidden by interactive tab state
unless the panel declares `staticHidden true`; successful runtime validation
then applies the authored state. Every addressable authored node has one
deterministic source identity and runtime owner, while transparent text retains
source-map ownership without a manufactured wrapper. A mismatch fails
closed without replacing the existing document from a serialized model.

### 5.3 State

**Current.**

```myelin
state
  confirmed: boolean = false
  count: number = 0
  message: string = ""
```

Current types are `boolean`, `number`, and `string`. State names MUST be unique.
Initial values MUST match the declared type. State is initialized once when the
generated application starts.

The current runtime exposes state for inspection through
`document.documentElement.dataset.myelinState`. This is a prototype observation
surface, not the future binding API.

### 5.3.1 Product information

**Current in explicit language version 0.6, specified
by [RFC 0005](rfcs/0005-product-vocabulary.md).**

An application or component body may contain an `information` block:

```myelin
information
  query: temporary string = ""
  people: information list<string> = []
  preferredDensity: remembered string = "comfortable"
  visibleQuery: derived string = query
  view: status DirectoryView = ready | loading | loaded | offline
```

The accepted value categories are exactly `information`, `remembered`,
`temporary`, and `derived`. A status declaration records a product-facing
nominal type, an ordered set of at least two unique cases, the first case as its
initial case, and each case identifier as its canonical string representation.
These are dedicated product AST nodes, not aliases for arbitrary natural
language. Executable lowering is nevertheless exact: `information`,
`remembered`, and `temporary` lower to existing owner-scoped mutable state;
`derived` lowers to the existing pure derived-value model; and status cases
lower to their canonical strings. `remembered` MUST NOT select persistence,
credentials, storage, or an adapter without an explicit product call through a
trusted integration. Language versions 0.1 through 0.5 retain their selected
lexer, parser, formatter, checker, runtime, and build behavior.

### 5.3.2 Product integration declarations

**Current in explicit language version 0.6, specified by
[RFC 0005](rfcs/0005-product-vocabulary.md).**

```myelin
integration teamDirectory
  class network
  requires authority teamDirectoryRead
  load people
    accepts record { query: string }
    returns list<Person>
    may be offline
    may be unauthorized
    may be unavailable retryable
    safe to retry
```

The accepted domain verbs are exactly `load`, `save`, `remember`, `forget`,
`go to`, `sign in`, `sign out`, `choose a file`, `choose a document`, `pay`,
`submit`, and `record analytics`. Each integration MUST declare one explicit
0.4 effect class, one authority-profile name, and at least one operation with
explicit input, result, and closed failure shapes. `safe to retry` lowers only
to 0.4 idempotency; failure `retryable` lowers only to that failure's
retryability. Neither creates runtime retry, timeout, or concurrency behavior.

Trusted project configuration MUST expand the named profile to exact
class-specific permissions and MUST bind the nominal module/name/digest to a
pinned adapter, implementation identity, target set, credential-source
reference, and exact final grant. Source cannot define or broaden those values.
Named integration schema aliases MUST resolve through the trusted schema
registry to finite closed structural types before lowering. Missing, open,
unsupported, mismatched, stale, narrower, broader, ambient, or unenforceable
configuration fails closed.

Lowering creates exactly one nominal 0.4 capability contract per integration
and one effect per operation. The manifest records the authority-profile name,
expanded requested/effective permissions, contract digest, adapter and
implementation identities, credential-source reference, verb/operation
mapping, schema identities, idempotency, retryability, and sensitivity
metadata. Secrets and secret-shaped public options MUST NOT enter source maps,
manifests, review data, generated client configuration, or diagnostics.

### 5.3.3 Product integration operations

**Current in explicit language version 0.6, specified by
[RFC 0005](rfcs/0005-product-vocabulary.md).**

Product calls use only the closed domain-verb shapes from RFC 0005. They MUST
resolve through one visible integration declaration and its trusted pinned
declaration digest. Source MUST NOT provide or override an adapter, authority
profile expansion, origin, route, credential, permission, provider identity,
implementation module, or target detail.

Each call MUST declare exactly one concurrency policy:

- `keep only newest` lowers to 0.4 `policy latest`. The holder identity is the
  current owner generation, action, and lowered await site. A newer generation
  cancels the previous holder where possible and suppresses every stale result.
- `keep each by E` lowers to 0.4 `policy all key E`. The key MUST be a
  non-optional string or finite number. Holder identity additionally includes
  its canonical typed key.

Owner teardown, nested calls, cancellation races, and late completion use the
existing 0.4 task contract. No product call may outlive its application or
component owner.

`while waiting` lowers into the current pre-await atomic phase and therefore
MUST contain only synchronous action steps, not another operation call. That
phase commits and renders before adapter dispatch. Success, each declared
failure, and cancellation resume as fresh queued atomic phases reading current
committed state. A call MUST contain exactly one success branch, every declared
failure exactly once, and exactly one cancellation branch. Catch-all failures,
undeclared outcomes, duplicate outcomes, missing outcomes, and target exceptions
are invalid.

`retry up to N times waiting D` lowers to the existing bounded deterministic
retry policy for the containing named failure. `N` and `D` MUST be positive
literals, the failure MUST be declared retryable, and the operation MUST be
declared `safe to retry`. There is no implicit retry. Multiple retried failures
at one call MUST use the same bound and backoff because they lower to one 0.4
await policy.

`stop after D` lowers to the existing whole-sequence timeout. Product source
MUST observe timeout only through `when cancelled`; it cannot branch on,
inspect, or receive a timeout reason. Timeout, supersession, owner teardown,
explicit cancellation, adapter cancellation, and target shutdown remain one
authored cancellation outcome.

Source maps and semantic review MUST preserve the product call, verb,
integration and operation references, input, policy, waiting phase, success,
every failure and retry, timeout, bindings, cancellation branch, lowered task
identity, and start/success/failure/cancelled phase identities. Generated
runtime output remains ordinary self-contained JavaScript using the 0.4 task
runtime.

Product outcome bindings are branch-local and preserve their integration
operation's closed structural type. They MUST NOT shadow an input, information,
state, derived value, action parameter, or closed status case, and authority-
or implementation-bearing names and fields remain invalid. Continuations read
current committed state; a binding carries only the terminal payload for that
one branch.

Product rules are Current in explicit language version 0.6:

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

Only synchronous `after`, explicit named-phase `after`, `while`, and
`cannot ... unless` are accepted. A product operation name may identify a phase
site only when it resolves to exactly one call in the named action. Synchronous
`after` lowers to an existing after invariant over explicit snapshots.
Phase-qualified `after` lowers to the existing 0.4 phase invariant. `while E`
lowers to `always assert not E or assertions`. `cannot A unless E` lowers to
the action's authoritative `when E` header guard, and colliding authored guards
are errors. `element is disabled` expands only when the same scope contains
exactly one element of that ID with exactly one boolean `disabled` expression
binding.

Whole-task async postconditions, implicit eventual assertions, `whenever
changed`, temporal logic, hidden observers, target hooks, and inferred phase
boundaries remain Proposed and MUST fail closed rather than being approximated.

**Current conformance evidence.** The repository includes three executable 0.6
product applications with trusted deterministic mocks and checked-in
build/review/migration expectations. It also includes 20 bounded authoring
tasks scored across syntax, semantics, authority, outcomes, rules,
accessibility, and deterministic build/trace behavior. The fixture suite makes
no claim about an external agent or model unless a separately attributed run
with provenance is checked in.
Current layer-6 tooling compares product meaning before/after, withholds invalid
or stale previews, validates exact source/lowering/generated trace
correspondence, and analyzes 0.4 migration candidates. The analyzer does not
automatically rewrite constructs whose product intent or authority mapping is
ambiguous.

### 5.4 Behavior and action ordering

**Current.**

```myelin
behavior
  action confirm
    set confirmed = true
    set count = 1
    toggle expanded
```

Action names MUST be unique. Current operations are `set` and `toggle`.
Operations execute synchronously and sequentially in source order. Each `set`
MUST name existing state and provide a literal matching its type. Each `toggle`
MUST name existing boolean state.

Language version 0.6 also accepts `copy <string-expression>`. The expression is
evaluated within the atomic action. Clipboard I/O begins only after the state
transaction and invariants commit and only from a trusted generated-control
activation. Programmatic invocation dispatches `myelin:clipboard-failure` with
reason `user-activation-required`; browser rejection uses reason `rejected`.
The runtime MUST NOT report failed clipboard I/O as success or expose ambient
document authority.

In 0.7, a regular button MAY declare `feedback "clipboard-success"`,
`feedbackLabel "<non-empty text>"`, and `feedbackDuration <milliseconds>`.
These literal properties MUST occur together; duration MUST be an integer
from 1 through 2147483647. The local parameterless action MUST contain exactly
one direct copy and no await/cancel, and the button MUST NOT be a submit or
motion control. Only actual write fulfillment authorizes feedback. Unsupported
clipboard access MUST report `unavailable`; getter/call throws and rejected
writes MUST report `rejected` through the existing failure event.

The runtime MUST preserve synchronous transaction semantics, explicit
accessible labels, node identity and focus. Feedback MUST be owned by the
activating control and latest committed trusted activation, with at most one
reset timer per control. Reset MUST restore current authored content without
mutating state. Removal, owner cancellation and runtime shutdown MUST revoke
pending presentation and timers. Stale results MUST NOT restore removed
controls, overwrite a newer label, or dispatch from a destroyed runtime.
Prerender and initial hydration MUST contain the ordinary label.
Observed root/ancestor removal MUST permanently revoke existing feedback even
when the same root reconnects before settlement. The runtime MUST drain queued
removal records before activation, settlement, reset, or reconciliation, and
MUST scope canonical-content lookup to its owned root, including while detached.
Native mutation observation is asynchronous; no synchronous removal hook is
promised. Reconnection permits new trusted activations, not old success.
Observation MUST be lifecycle-owned and disconnected on shutdown. If mutation
observation is unavailable, feedback MUST fail closed with
`myelin:feedback-failure` (`MYLR6003`, `mutation-observer-unavailable`) rather
than silently dropping the ownership guarantee; ordinary copy is unaffected.
See RFC 0006 for the complete lifecycle and compatibility contract.

#### Persistent clipboard status (explicit 0.7)

A regular button MAY instead declare `feedback "clipboard-status"` and all
five literal nonempty properties: `feedbackTarget`, `feedbackPending`,
`feedbackSuccess`, `feedbackFailure`, `feedbackRecovery`. It MUST retain the
single direct-copy, parameterless local-action restriction above. It MUST NOT
mix legacy feedback properties, submit or motion-control properties. Caption
and any explicit accessible name MUST be nonempty literals and remain stable;
the same native button node and focus MUST survive ordinary reconciliation.

The target MUST be one leaf `text` or `label` with explicit `live "polite"` and
authored manual-copy guidance. The policy emits `aria-atomic="true"`.
Targets MUST NOT declare hidden/staticHidden, contain child content, have a
statically hidden ancestor, or share ownership with another clipboard pair,
motion status or an attachment. The control/action/target MUST share a lexical
document or component owner. Caller-projected pairs MUST share the same slot
fill and projection identity, using the caller's local action. Same-owner
conditions and keyed lifetimes remain supported; references MUST NOT cross
keyed bodies, component instances, slots or roots or fall back to global IDs.

A committed trusted activation MUST publish pending before native clipboard
access. Guard skips, rollback and programmatic calls MUST NOT start or clear an
outcome generation. Only the latest still-live native write settlement may
publish its terminal message: success after fulfillment, or failure plus recovery
joined by one space after unavailable/throw/reject. Existing clipboard failure
events remain; browser exception text MUST NOT be rendered. Outcomes persist
without timers until another accepted attempt or revocation. They describe the
direct copy, not emitted-handler or aggregate action success.

Queued removal records MUST be drained before activation, reconciliation and
settlement. Root/ancestor/control/target removal or replacement, hidden
presentation, component/key/conditional teardown, cancellation, pagehide and
runtime replacement/shutdown revoke old generations, including remove/reconnect
in one batch. Compiler-owned retained-key moves preserve identity. Reconnection
permits a fresh validated activation, not revival. Revocation restores the latest
authored bound target value on the safely identified original node, including a
detached original, never a foreign replacement. Ordinary reconciliation MUST
NOT rewrite identical outcomes or reset the region.

Both static and initial interactive projections MUST declare opt-in controls
disabled. Validated `myelin-prerender/1` hydration and mutation observation are
additional enabling gates, never overrides of authored disabled bindings or
guards. Missing/tampered handshake stays static and visibly diagnosed; missing
observation reports `MYLR6003` / `mutation-observer-unavailable`. Runtime target
absence, ambiguity or ownership loss report `myelin:feedback-failure` with
`target-missing`, `target-ambiguous` or `ownership-unavailable`. Clipboard I/O
retains its checked trust/commit semantics when presentation ownership fails,
but MUST NOT publish to an unowned target. Selectable source content and authored
manual-copy guidance remain the fallback.

`MYL2047` covers new-policy shape/name/messages, `MYL2048` action shape,
`MYL2049` target suitability, `MYL2050` presentation conflicts, `MYL2052`
ownership boundaries, and `MYL3018` the explicit version gate. Existing legacy
programs keep their contracts. The additive
`semantics.accessibleControls` profile remains `myelin-accessible-controls/1`;
vanilla/source-map/prerender schema versions remain unchanged. Static projection
metadata lists actual emitted disabled controls, including qualified instances.
See [RFC0009](rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md)
for the acceptance boundary. DOM/AX correctness is not proof of screen-reader
speech; fast/repeated outcome announcements and human design acceptance remain
manual gates.

An element with an `action` property invokes the named action for the reference
target's click activation. All operations complete before the current runtime's
single render observation update. No current operation can fail, suspend,
cancel, navigate, access storage, or perform network I/O.

### 5.5 Conditions and view bindings

**Current in language version 0.1.** There is no condition expression,
conditional rendering, computed value, state-to-content binding, or
state-to-attribute binding. State changes are observable but do not otherwise
update authored view structure.

**Current in language version 0.2, specified by
[RFC 0001](rfcs/0001-typed-semantic-core.md).** Conditions are typed boolean
expressions. `when` and `unless` are structural declarations; false branches
contribute no semantic nodes and are removed from the DOM, accessibility tree,
focus order, form participation, and browser-local state. Reappearing
descendants receive new DOM identity. Application state remains outside the
conditional subtree.

Expression-valued element properties use `property = expression`; `content` is
the portable string binding for textual elements. Actions may have a typed
`when` or `unless` guard. Component inputs, local state, and loop bindings join
the same lexical expression model in later milestones.

### 5.6 Invariants

**Current in language version 0.1.**

```myelin
invariant "Saving records an entry" assert action.save implies count >= 1
```

The parser records the description and remaining assertion tokens as text.
Current checking and runtime behavior do not parse or enforce the assertion.
An invariant is therefore specification metadata, not a current safety claim.

**Current in language version 0.2, specified by
[RFC 0001](rfcs/0001-typed-semantic-core.md).** Invariants use typed boolean
expressions and declare one class:

- `static` invariants are compile-time constants and fail checking when false;
- `always` invariants hold after initialization and at each synchronous action
  commit boundary; and
- `after <action>` invariants are postconditions over explicit `before` and
  `after` snapshots.

Runtime failures roll back the complete action before render and emit a
value-redacted invariant-violation event. Temporal assertions, quantifiers, and
effect-aware invariants are deferred rather than approximated.

### 5.7 Accessibility

**Current.**

```myelin
accessibility
  standard "WCAG 2.2 AA"
  require "keyboard-navigation"
```

`standard` and `require` values are recorded. The checker independently requires
non-empty input labels. The vanilla target uses native controls and emits visible
focus styling. These checks do not prove conformance with the named standard.

**Proposed.** The checker will enforce a versioned catalog of structural
requirements covering names, roles, landmarks, heading order, keyboard
operation, focus movement, error association, live regions, and contrast inputs
that are statically knowable. Requirements that need human or runtime testing
will produce explicit evidence obligations rather than false success.

### 5.8 Responsive rules

**Current.**

```myelin
responsive
  breakpoint compact max 640
    stack actions
    hide supportingText
    show compactNav
```

Breakpoint widths MUST be positive numbers. Rules MUST reference existing
element IDs. Current operations are `stack`, `hide`, and `show`. The vanilla
target emits `@media (max-width: <width>px)` and maps the operations to column
flex layout, `display: none`, and `display: revert` respectively.

**Proposed.** Responsive conditions will use strict named tokens and a portable
environment-query model. Layout primitives will define semantics rather than
raw CSS declarations.

**Unresolved.** Ordering when breakpoints overlap, container-query support, and
whether responsive declarations remain a separate block or become scoped rules.

### 5.9 Strict design tokens

**Current.**

```myelin
design
  token color.background = "#f5f2ea"
  token radius.control = "12px"
```

Token names are dot-separated identifier segments. Current values are literals.
Strict tokens override resolver-produced values with the same name. The vanilla
target merges values in this order:

1. target defaults;
2. resolution decisions in artifact order, with later decisions winning; and
3. strict authored tokens in source order, with later duplicate names winning.

Generated CSS custom properties are sorted by token name for stable output.
Token names and values are validated before CSS generation. Values containing
declaration/block delimiters, comments, `url()`, `expression()`, `@import`, or
control characters are rejected. The same validation applies to token values
from a resolution lock.

**Proposed.** Token schemas will define type, units, inheritance, aliases, and
allowed resolver ownership. Duplicate strict tokens will become errors unless
an explicit override construct is accepted.

## 6. Typed values and expressions

### 6.1 Language version 0.1 contract

**Current.** Type checking is limited to declared scalar state, initial values,
literal `set` operations, boolean `toggle`, and selected structural properties.
There is no general expression AST in 0.1.

### 6.2 Language version 0.2 typed semantic core

The complete M1 grammar, precedence, typing, optional narrowing, standard
functions, conditions, transaction boundary, invariant classes, diagnostics,
formatting, compatibility, and conformance requirements are defined by
[RFC 0001](rfcs/0001-typed-semantic-core.md). The design targets explicit
language version 0.2 and is Current when explicitly selected in project
configuration. Omitted `languageVersion` remains 0.1.

**Current.** M1 source values include:

- `boolean`, `number`, and `string`;
- optional values;
- records with named fields;
- homogeneous lists.

Expressions are pure and deterministic. Evaluation either succeeds with a typed
value or produces the defined numeric evaluation failure for non-finite
binary64 arithmetic; targets cannot expose target-language exceptions or
coercions as semantics. Expressions support literals, references, field access,
list indexing with an optional result, boolean operators, comparisons,
compatible arithmetic, string interpolation, conditionals, and calls to a
small versioned set of pure standard functions.

The checker MUST reject implicit narrowing, ambiguous coercion, access to
undeclared names, and effects in pure expression positions. Evaluation order
is left-to-right and deterministic. `T?`, `none`, optional equality and
narrowing, safe field access, total optional list indexing, and `??` are the
only M1 optional forms; force unwrap is not available.

Named record/type declarations, enums, tagged variants, pattern matching,
numeric units, typed element/action/event/capability references, opaque
capability-defined values, and total division/remainder operations are deferred
to later RFCs.

## 7. Components, composition, and modules

**Current semantics and component runtime for language version 0.3.** The
complete accepted syntax, transaction ordering, identity, module graph,
diagnostics, tooling, and conformance contract is defined by
[RFC 0002](rfcs/0002-components-composition-and-modules.md). The parser,
deterministic project graph, static checker, formatter, language-service
diagnostics, source maps, and semantic-review classification implement the
statically decidable 0.3 contract. The vanilla runtime executes
component composition, private local state, input/default evaluation, named
slot projection, conditional lifecycle, invariants, and typed FIFO events with
separate atomic handler transactions, plus dynamic keyed-list evaluation and
identity-preserving reconciliation.

### 7.1 Components and inputs

**Current for static composition.** A component is a reusable semantic UI declaration with:

- typed required or defaulted inputs;
- private local state;
- named slots;
- declared outbound events;
- structure, behavior, conditions, invariants, and accessibility requirements;
- no ambient access to parent state or capabilities.

Component instances MUST pass type checking without inspecting target-specific
implementation details. Inputs flow into a component; events flow out. Mutation
of parent state occurs only through parent behavior responding to events.
Each instance is identified by its application and enclosing component
identities, component use site, and enclosing keyed-list keys. Input updates
preserve local state; conditional or keyed removal tears the instance down.
Components have one authored semantic root and no lifecycle hooks.

### 7.2 Slots

**Current for static composition.** Slots are named `structure` insertion points
with `one`, `optional`, or `many` cardinality. Projected nodes retain the
caller's lexical ownership, actions, identity, and source mapping. The receiver
controls placement but cannot inspect or mutate projected content. Unfilled
optional and many slots have no output; missing required slots are checker
errors.

### 7.3 Events

**Current for static composition.** Events have names and optional typed payloads.
An emitting action buffers events until its RFC 0001 transaction commits and
renders. Buffered events are then delivered synchronously FIFO to explicitly
wired actions in the direct lexical parent. Each parent handler is a separate
atomic transaction and render boundary. Emitter rollback discards its events;
handler rollback does not roll back the committed emitter.

Events do not bubble, cannot be cancelled, and have no return value. A parent
component forwards an event only by explicitly handling and re-emitting a
declared event.

### 7.4 Lists

**Current.** List rendering uses `for <item> in <list> key
<expression>` and exactly one structural root. Keys are mandatory,
non-optional strings or finite numbers, and unique among siblings for a
render. Semantic identity, component local state, DOM nodes, focus, and
browser-owned control state follow the key rather than position. Reorder moves
retained nodes; removal tears them down.

Runtime duplicate keys fail closed with `MYLR4001`. During an action they roll
back the complete action and preserve the previously committed state and DOM.
During initialization they prevent the first interactive render and dispatch
the redacted evaluation-failure event with `action: "initialize"`.
Empty states use ordinary conditions. Multi-root keyed fragments remain
deferred.

Runtime identity is derived from the canonical loop source identity, enclosing
component/key identity, and the typed scalar key. Public DOM, trace, manifest,
and source-map surfaces expose only source-derived IDs and opaque key/instance
segments; raw keys and private component state are not copied into them.
Retained keys reuse and move the existing DOM objects. New keys initialize,
removed keys tear down, and a later reappearance initializes a new identity.
The same contract composes recursively for nested keyed lists and component
uses. Wrapper-free and multi-root keyed fragments remain fail-closed checker
errors until a later RFC.

### 7.5 Modules

**Current.** Modules provide explicit named imports and
exports for components. Imports are static relative `.myl` paths and form an
acyclic graph rooted at one application entry. Module loading executes no code.
Canonical path resolution, project-boundary enforcement, deterministic
topological checking, graph hashing, graph-aware source maps, and transitive
resolution-lock binding are required.

Version 0.3 intentionally does not export named types, tokens, or capability
contracts and does not resolve bare packages. Package acquisition, versions,
integrity, dependency locking, type-only imports, token packages, and
capability contracts remain later RFC work. A future package model MUST
preserve dependency direction: imported packages cannot reach into consumers,
and imports never grant state, tokens, resolver authority, or capabilities.

## 8. Async effects and capabilities

### 8.1 Effect boundary

**Current through language version 0.3.** Myelin has no effects.

**Current for explicit language version 0.4 under
[RFC 0003](rfcs/0003-async-effects-and-typed-capabilities.md).** Effects are
typed operations available only through nominal capability contracts declared
in the source graph, requested by the application, explicitly forwarded to
components, bound to trusted implementations by project configuration, and
granted by project policy.

The 0.4 contracts, static source model, trusted binding configuration,
deny-by-default grants, canonical capability manifest, permission diagnostics,
and authority-aware review/tooling are implemented. Resolution-v2 producer
trust and independently reconstructed BuildInput approval are separate shipped
infrastructure; they are not part of the 0.4 effect model. The vanilla runtime
implements deterministic task records, queued pre-await and
terminal continuation phases, typed checker-approved adapter dispatch,
logical-turn mock adapters, per-phase rollback/invariants/rendering,
metadata-only traces, `latest` supersession, keyed `all`, cancellation,
timeout, retry/idempotency, and stale-result suppression. Slice 5 implements
trusted vanilla form, navigation, storage, and network adapters with exact
runtime grant enforcement, typed browser outcomes, CSP reporting, and
browser-observable conformance.

Slice 6 adds trusted vanilla analytics, authentication, payments, and files
adapters plus registered custom class enforcement. Analytics is consented and
schema-closed; authentication exposes only typed public session shapes;
payments require observable user confirmation and reject automatic retries;
files are user-mediated and return opaque handles; custom adapters require an
exact registered identity and target-enforcement policy.

Slice 7 completes product surfaces: semantic review highlights authority
expansion and effective grants, the sandboxed preview accepts deterministic
mock scripts and task controls, project tooling navigates capability contracts
across modules, resolution output is rejected when it attempts to create or
widen authority, and generated packages include source, capability, effective
authority, and CSP reports.

Capability references are not ordinary values. They cannot be stored, emitted,
placed in records, or passed through ordinary component inputs. Importing a
contract or component never grants authority. A resolver cannot add, broaden,
bind, or approve a capability.

### 8.2 Success, failure, and cancellation

**Current for checker-approved 0.4 adapters.** Every async effect has three explicit terminal
outcomes:

- **success** with a typed value;
- **failure** with one closed, typed, capability-defined safe error case; and
- **cancelled** with no success value.

Every reachable outcome and failure case is handled explicitly at the await
site. Target-language exceptions cannot cross the language boundary.

An `await` splits an action into atomic phases. The pre-await phase commits and
renders before the adapter starts. A terminal outcome resumes through the
global queue as a fresh atomic phase reading current committed state. There is
no implicit state capture or automatic optimistic rollback across suspension.

Each await site explicitly selects `latest` or keyed `all`. Tasks belong to
their application/component owner, are cancelled on teardown, and lose resume
authority immediately on cancellation or supersession. Late results are
suppressed even when physical abort fails. Parallel task groups and `race` are
deferred.

### 8.3 Forms

**Current in 0.4.** Forms are typed capabilities providing field schemas,
values, validation failures, touched/submitting state, native submit behavior,
accessible associated errors, and deterministic focus of invalid fields. A
form capability does not gain network, storage, analytics, authentication, or
payment authority. File fields require a separate files capability.

### 8.4 Navigation

**Current in 0.4.** Navigation capabilities enumerate internal route IDs
with typed parameters and exact permitted external HTTPS origins. The vanilla
reference defines history push/replace, `popstate` queueing, title update,
focus movement, teardown cancellation, and external-origin denial without
requiring a router library. Nested routers, loaders, and server rendering are
deferred.

### 8.5 Storage

**Current in 0.4.** Storage capabilities expose typed namespaces with
declared keys/prefixes, operations, persistence, sensitivity, and quota.
Source cannot select a browser or server storage mechanism. Reads, writes, and
deletes have explicit outcomes. Browser storage is not secure secret storage.
Cross-tab observation, multi-key transactions, and schema migration are
deferred.

### 8.6 Network

**Current in 0.4.** Network access exposes named service operations with
exact HTTPS origins, methods/path templates or operation IDs, credential mode,
typed requests/successes/closed failures, size bounds, cancellation, and
reviewable retry/idempotency. General `fetch`, arbitrary URLs/headers/decoders,
and provider exceptions are not portable semantics.

### 8.7 Permission model

**Current in 0.4.** Capabilities are denied by default and use least
authority. Standard classes cover network, storage, navigation, forms, files,
analytics, authentication, payments, and registered custom effects. Source
declares the maximum required authority; project policy may grant no more; the
runtime independently enforces the effective grant.

The canonical build manifest records requested/effective permissions, contract
and adapter identities/digests, reachable operations, retry/timeout policy,
redaction, and CSP implications without credentials or runtime values.

### 8.8 Runtime, review, and deferred target boundaries

**Current in 0.4.** Vanilla capability adapters implement a strict
one-terminal-outcome protocol and enter authored source only through runtime
queues. Deterministic mock adapters provide the conformance oracle for success,
every failure, cancellation, timeout, retry, races, teardown, late-result
suppression, and trace ordering.

Source maps, traces, semantic review, IDE tooling, and agent-resolution
boundaries represent capability and async semantics directly and redact
secrets, values, provider messages, and raw task keys by default.

0.4 defines client runtime semantics. Server-executed effects, SSR loaders,
pending-task hydration, service-worker/background-sync persistence, offline
mutation queues, streams, subscriptions, task groups, and `race` remain
explicitly deferred.

## 9. Soft intent and staged resolution

### 9.1 Current soft declarations

**Current.**

```myelin
feel "calm, trustworthy, and editorial"
prefer typography "serif-forward and readable"
```

The parser assigns source-order IDs (`soft-1`, `soft-2`, ...). A resolver returns
literal token maps for every intent. The deterministic mock resolver is an
example provider, not a semantic authority.

### 9.2 Normative staged model

Myelin separates probabilistic judgment from deterministic compilation:

1. **Elaboration:** an explicitly invoked agent receives only the declared soft
   intent, permitted context, schemas, and decision boundaries. It proposes
   typed data. This stage may be probabilistic.
2. **Approval:** a human reviews the source diff, proposed resolution, provenance,
   rationale, and deterministic preview. Approval binds a specific artifact to
   specific source and toolchain inputs.
3. **Check/build:** deterministic tooling validates source, artifact, approval,
   policy, and capabilities; materializes resolved IR; and emits target output.
   This stage MUST NOT invoke an agent.

### 9.3 Current resolution lock

**Current.** Lock version 1 records:

- lock version;
- source file and whole-source SHA-256 hash;
- resolver ID and version;
- one decision per soft-intent ID;
- copied kind and prompt;
- literal values; and
- optional rationale.

The checker rejects a mismatched source hash and missing decisions. A normal
check/build rejects unresolved soft intent. `--allow-unresolved` is an explicit
prototype escape hatch that permits deterministic target defaults and does not
represent approved design judgment.

Legacy builds consume valid locks but verify no independent approval. This is a prototype limitation,
not the 1.0 approval model.

**Proposed for language version 0.3 by
[RFC 0002](rfcs/0002-components-composition-and-modules.md).** A multi-file
program with soft intent requires lock version 2 to bind the canonical entry,
complete reachable path/source-hash list, and transitive source-graph hash.
Soft-intent IDs are qualified by canonical source path. This is the minimum
graph-binding extension, not the complete provenance and approval artifact
described below. The current graph loader and build metadata implement graph
identity, but the current resolution type/writer still use lock version 1;
the graph-only lock schema is not implemented. Legacy `check` loads a lock only
when explicitly selected with `--lock`; `build` loads the selected v1 lock. Neither command implements
repository-verifiable approval.

### 9.4 Proposed resolution artifact

**Accepted design in
[RFC 0004](rfcs/0004-resolution-artifact-v2.md); layers through 8b implemented,
legacy migration and protected-policy CI closure Proposed.** The source-bound
resolution artifact records:

- language, schema, checker, and target-contract versions;
- canonical transitive source digest and per-intent stable identity/digest;
- resolver provider, model, model version, configuration digest, and invocation
  timestamp;
- context and policy digests, including any external design-system inputs;
- typed decision category, schema version, exact value, and rationale;
- superseded decision lineage;
- approval identity, role, timestamp, scope, and signature or repository-backed
  attestation;
- preview/build input digest used during approval; and
- staleness reasons when any binding no longer matches.

RFC 0004 specifies stable authored identities, direct/transitive context
bindings, a closed presentation-token catalog, canonical serialization,
complete redacted provenance, detached producer and independent approval
attestations, repository-pinned trust/revocation/quorum policy, exact
preview/build identity, migration, and conformance requirements. Its envelope
uses `kind: "myelin-resolution-proposal"` and `artifactVersion: 2`; it is not
RFC 0002's graph-only `lockVersion: 2`. The proposed 0.5 intent-ID syntax is
not accepted in 0.1-0.4. Explicit 0.5 now supports authored-ID syntax, closed
schemas, canonical hashes, conservative context/dependency graphs, bounded
typed proposal generation and selective retention under the
[slice 1-4 contract](resolution-v2-foundation.md). Exact-input approval,
preview/materialization/build acceptance, inventories and stage receipts are
implemented for the certified vanilla target. RFC acceptance does not implement
legacy migration or protected-policy CI closure.

Approval MUST be distinguishable from proposal authorship. Regenerating a
proposal invalidates approval even if values happen to compare equal, unless a
policy explicitly reuses approval based on canonical equality.
RFC 0004 deliberately defines no such reuse: retained decision values never
carry old approval into a changed proposal or exact build snapshot.

### 9.5 Staleness

**Current for v1.** Any source-byte change invalidates the whole lock.

**Current for v2 decisions.** An artifact is stale when a bound source declaration, imported
dependency, decision schema, allowed context, capability policy, resolver policy,
compiler compatibility requirement, or approval requirement changes.
Unrelated source edits MAY preserve decisions through per-intent digests, but
the checker MUST explain why each decision is retained or stale.
RFC 0004 defines a conservative dependency closure and reverse invalidation
algorithm. Any capability-sensitive change invalidates all soft decisions in
the affected entry and requires strict authority review and an independent
multi-approver quorum. Retaining a value is distinct from approving its use.

### 9.6 Allowed decision boundaries

Resolvers MAY choose only values permitted by the soft declaration's typed
decision schema. Resolver-owned decisions may include bounded presentation
tokens, content variants explicitly delegated by source, asset selection from
an allowlist, and layout choices from a strict catalog.

Resolvers MUST NOT:

- emit executable target code or raw HTML/CSS/JavaScript;
- create or mutate strict state, behavior, invariants, permissions, capabilities,
  routes, network origins, storage sensitivity, or accessibility obligations;
- weaken checker diagnostics or target conformance requirements;
- introduce undeclared dependencies;
- alter approval metadata; or
- make decisions outside the source-authorized scope.

**Proposed by RFC 0004.** The initial catalog permits only bounded opaque color
and control-radius values for `feel`, and system-font enums for
`prefer typography`. Other subjects, content variants, asset selection and
layout decisions remain deferred and require individual RFCs. No category may
introduce capability-sensitive changes or accessibility exceptions.

## 10. Checking

### 10.1 Current checks

**Current.** The reference checker validates:

- lexical and indentation correctness;
- recognized declarations and element kinds;
- unique element, state, and action names;
- action references;
- heading levels and non-empty input labels;
- scalar state initializers;
- `set` and `toggle` state references and types;
- positive responsive widths, rule operations, and element references;
- safe image URL forms;
- safe CSS token names and inert token values from source and resolution;
- presence of resolution unless explicitly allowed;
- whole-source lock hash; and
- decision coverage for current soft-intent IDs.

Current resolution checking rejects duplicate/unknown decisions, mismatched
kind/prompt, unsafe CSS token values, and security-relevant authority keys.
The v2 reader additionally validates closed typed schemas, authored identity,
graph/declaration/schema bindings, complete context closures/digests and
embedded decision/provenance references. The trusted extractor recomputes
`whole-source/1` exact entry/import bytes and edges plus policy, public
configuration, toolchain, capability-adapter, and authority roots. It does not authenticate
producer provenance or approval.
The legacy checker does not validate unknown element properties, duplicate
design token names, legacy invariant expressions, accessibility requirement
names, or complete WCAG conformance.
Behavior guards are explicitly unsupported and rejected by the parser rather
than silently approximated.

### 10.2 Proposed check phases

**Proposed.** A 1.0 checker will run deterministic phases for parsing, name
resolution, type checking, purity/effect checking, capability and permission
checking, invariant/accessibility analysis, resolution schema and provenance,
target capability compatibility, and build reproducibility.

Diagnostics MUST have stable codes, source spans when applicable, severity, and
actionable explanation. A conforming build MUST fail on errors and MUST NOT
silently replace invalid semantics with target defaults.

## 11. Compilation and vanilla reference semantics

### 11.1 Current compilation

**Current.** Materialization overlays resolution values and strict tokens, then
the vanilla target emits:

- `index.html`;
- `app.js`;
- `styles.css` unless inline styling is configured; and
- `myelin.manifest.json`.

The target owns HTML escaping and compiler runtime code. Source literals cannot
inject arbitrary JavaScript. Target configuration chooses output topology,
styling placement, and script mode; it does not change authored product
semantics.

The current vanilla target emits source identity attributes for elements and a
`myelin.sources.json` mapping for elements, state, actions, operations, and
invariants. Its manifest records:

- compiler name and version;
- semantic backend name and version;
- portable source file name and source hash;
- full resolution-artifact hash when present;
- target ID and target-configuration hash; and
- explicit semantic support metadata, including declarative-only invariants,
  unsupported behavior guards, and recorded accessibility declarations.

Absolute build-machine paths MUST NOT appear in these artifacts.

### 11.2 Normative target

Vanilla HTML/CSS/JavaScript is the normative semantic reference target for
Myelin 1.x. Specification text defines the contract; the vanilla conformance
suite provides executable examples and browser-observable expectations.

**Current.** `test/conformance` contains typed fixtures for parse/check outcomes,
generated structure and styling, escaping and unsafe-input rejection,
accessibility metadata, runtime action traces, unsupported semantics, source
traceability, compiler identity, and byte-identical clean builds. This is the
executable baseline for the current prototype, not yet the complete 1.0 suite.

When specification prose and the current vanilla implementation disagree, a
released specification erratum or compatibility ruling determines the required
behavior. An accidental implementation behavior does not silently become
language semantics.

### 11.3 Future adapters

Framework, server-rendered, native, or other adapters are compatibility
implementations. They MUST prove semantic equivalence for every supported
language feature, including:

- initial and subsequent accessible tree;
- event and action ordering;
- state transitions and keyed identity;
- focus, navigation, form, failure, and cancellation behavior;
- capability permission enforcement;
- responsive behavior at defined observation points;
- diagnostics for unsupported target capabilities; and
- deterministic output or deterministic build artifacts under the adapter's
  declared model.

An adapter MUST NOT claim conformance by snapshotting markup alone. It must pass
the versioned target-adapter conformance suite and publish its unsupported
capability matrix. See [governance](governance.md#8-target-adapter-conformance).

## 12. Build determinism

### 12.1 Current guarantee

**Current.** For fixed compiler version, source byte sequence, accepted lock,
configuration, vanilla target version, and filesystem-independent options,
parsing, checking, materialization, and generated file contents are
deterministic. A model call is outside this guarantee.

The current manifest records compiler/backend identity, source hash, full
resolution hash, target ID, target-configuration hash, and explicit semantic
support metadata. `myelin.sources.json` records portable source traceability.
The conformance harness builds successful fixtures in independent temporary
directories and requires byte-identical files. Resolution v2 additionally
supports independently reconstructed exact BuildInput approval, deterministic
preview/output identity, complete vanilla inventories, atomic publication, and
stage receipts. Legacy v1 locks do not gain those guarantees. Protected-policy
CI enforcement and legacy migration remain outside current `main`.

### 12.2 Proposed 1.0 guarantee

**Proposed.** The build input identity will include:

- canonical source/module graph;
- language and compiler versions;
- accepted resolution artifact and approval;
- project configuration and capability grants;
- target adapter and contract versions;
- external asset digests; and
- declared environment inputs.

Given equal canonical inputs, a conforming deterministic target MUST produce
byte-identical declared outputs or a canonical artifact digest specified by the
target contract. Time, randomness, network state, ambient environment variables,
filesystem enumeration order, and resolver calls MUST NOT influence output
unless represented as explicit, hashed inputs.

Generated files MUST identify their input digest in a manifest. Build systems
SHOULD support clean-room rebuild comparison.

[RFC 0004](rfcs/0004-resolution-artifact-v2.md#9-exact-preview-and-build-identity)
specifies the exact BuildInput approval binding and the deferred output/preview
receipt binding. Approval signatures are detached from the input they sign; a
verification receipt binds those signatures, the trust snapshot, preview and
generated output without a circular digest.

## 13. Unresolved RFC questions

The following questions block parts of the proposed 1.0 contract:

1. Which whole-task temporal and effect-aware invariant classes, if any, belong
   after RFC 0003's phase invariants?
2. Which typed task-group, parallel join, stream, or `race` primitives, if any,
   belong after RFC 0003's single-active-effect action model?
3. Which soft categories beyond RFC 0004's proposed bounded presentation tokens
   are safe, and what schemas bound each one?
4. Which hosted/keyless and regulated signing profiles should extend
   RFC 0004's proposed repository-verifiable offline Ed25519 contract?
5. What browser-observable test oracle proves adapter equivalence for history,
   forms, accessibility, async cancellation, and non-vanilla targets beyond the
   keyed identity and focus oracle fixed by RFC 0002?
6. Which responsive and environment-query primitives are portable in 1.0?
7. What package acquisition, registry, version, integrity, and dependency-lock
   model extends RFC 0002's relative-module graph?
8. Which named-type, token-package, and capability-contract exports belong in
   the module system?

No implementation experiment answers these questions normatively without an
accepted RFC and specification update.
