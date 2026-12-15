# RFC 0005: Product vocabulary surface

**Status:** Accepted design; implementation layers 1-7 are current

**Target:** Language version 0.6 (0.5 is already allocated to RFC 0004
authored intent identities)

**Depends on:** RFC 0001 typed semantics, RFC 0002 composition, and RFC 0003
async effects and typed capabilities

## 1. Summary

This RFC defines the canonical product-facing surface for Myelin. It does not
change the deterministic runtime model or weaken the capability boundary. It
adds bounded, typed product vocabulary that lowers exactly to current strict
state, expression, action-guard, invariant, task, outcome, and capability
primitives. Product-only names and closed status cases are checker metadata;
they do not introduce a second runtime value model.

The product surface is for ordinary application source and is intended to be
the default shown in tutorials, examples, semantic review, and agent-authoring
guidance after implementation. Current 0.4 syntax remains valid during a
migration period, language versions 0.1-0.5 retain their selected semantics,
and 0.4 capability syntax remains available as explicit advanced syntax in
0.6. The information/status, integration-definition, and product-operation forms
identified in the implementation-status paragraph below are current.

**Implementation status.** Explicit language version 0.6 currently implements
roadmap layers 1-7: the `information` block, its four closed value categories,
closed `status` metadata, exact `integration` declarations, explicit effect
classes and authority-profile names, and deterministic lowering of valid
integrations to nominal 0.4 capability contracts and canonical manifests. It
also implements the bounded product-call grammar, explicit latest/keyed
ownership, waiting phases, exhaustive typed success/failure/cancellation,
bounded retry, unified timeout-to-cancelled behavior, deterministic lowering
to existing 0.4 task primitives, executable product rules, exact action-header
guards, and product-operation outcome bindings.
Parser, formatter, AST/JSON, spans, diagnostics, graph/import handling, source
maps, trusted configuration, syntax highlighting, project-aware diagnostics,
completion, product-first hover, definition/references/rename, manifest,
semantic before/after review, dual deterministic previews, generated-output,
and deterministic mock-runtime surfaces are current for those forms. Layer 6
also provides an explicit analysis-first 0.4 migration report and deterministic
source/lowering/generated trace-equivalence validation. Migration never rewrites
ambiguous constructs or infers product intent, integrations, authority profiles,
or phase targets; the current analyzer therefore reports candidates and refuses
automatic apply when no safe edit exists.
Layer 7 provides three substantial executable product applications with
deterministic trusted mocks and checked-in build/review/migration expectations,
plus 20 bounded agent-authoring tasks with separated ground truth, stable
machine-readable results, and a read-only external candidate adapter. The
checked-in result proves deterministic fixture evaluation only; it is not a
claim about any model's quality.

The design has three layers:

1. **Product source** says what people see, what the interface knows or
   remembers, what happens, visible outcomes, and product rules.
2. **Integration definitions** give external abilities small names and closed
   typed inputs, results, and failures.
3. **Trusted project setup** binds those names to real services, providers,
   credentials, and exact permissions outside ordinary product diffs.

## 2. Design requirements

The surface must be:

- product-native without becoming vague natural-language prompting;
- statically typed, indentation-delimited, formatter-owned, and toolable;
- deterministic after parsing, with one normative lowering for every form;
- explicit about every reachable external outcome and concurrency choice;
- unable to create or broaden authority;
- compatible with 0.4 task ownership, atomic phases, cancellation, timeout,
  retry, stale-result suppression, and manifests; and
- readable in a semantic diff without requiring generated-code inspection.

The compiler must never infer a bridge, permission, failure, retry, timeout,
concurrency policy, route, provider, amount, analytics event, or credential.

## 3. Product value categories

The canonical block is `information`. It replaces generic engineering-facing
`state`/`derived` terminology in ordinary product source while preserving the
same typed storage and dependency semantics.

```myelin
information
  query: temporary string = ""
  people: information list<Person> = []
  view: status DirectoryView = ready | loading | loaded | offline | unavailable
  preferredDensity: remembered string = "comfortable"
  selectedPerson: temporary Person? = none
  visiblePeople: derived list<Person> = people where person.name includes query
```

Categories are closed keywords:

| Category | Meaning | Normative lowering |
|---|---|---|
| `information` | Application information kept for the current app lifetime | Mutable 0.4 application/component state |
| `status` | A closed named set of product-visible phases | String state plus checker-owned case metadata and exhaustive checks |
| `remembered` | Information intended to survive through a named integration | Mutable state plus explicit `remember`/`forget`; never ambient persistence |
| `temporary` | Interaction information that may be discarded on teardown/navigation | Owner-local state with existing lifecycle semantics |
| `derived` | Read-only information calculated from other values | Current pure derived expression |

`remembered` describes product intent, not automatic storage. A remembered
declaration must name or be used with an integration before it can persist.
The compiler may not silently select browser storage.

An application-level `information` block lowers to application state. A
component-level block lowers to private component-local state. It is invalid at
module top level outside an application or component. `temporary` changes
review and lifecycle intent, not the existing owner teardown contract.

A `status` declaration lowers to a string-typed state declaration plus a closed
checker-owned case table. Product source uses case identifiers; lowering emits
their canonical string values. The checker rejects any assignment outside the
declared cases and requires exhaustive projection where a status crosses an
integration or component boundary. Status cases are therefore nominal in
product source without claiming that 0.4 has general user-defined variants.

The grammar is bounded:

```text
InformationBlock
  ::= "information" NEWLINE INDENT InformationDeclaration+ DEDENT

InformationDeclaration
  ::= Identifier ":" ValueCategory Type "=" Expression NEWLINE
    | Identifier ":" "status" Identifier "=" StatusCases NEWLINE

ValueCategory
  ::= "information" | "remembered" | "temporary" | "derived"

StatusCases
  ::= Identifier ("|" Identifier)+
```

Status values are nominal within product source and must be handled
exhaustively when used as an external outcome projection. Their 0.4 runtime
representation is the canonical string for the selected case.

## 4. Integration definitions

An integration definition may be authored in Myelin, generated from an API
schema, or supplied by a package. Provider code remains host-language code.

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

The name `teamDirectory` is nominal. `load people` is one operation; `people`
is not an arbitrary natural-language slot.

```text
IntegrationDefinition
  ::= "integration" Identifier NEWLINE INDENT
      "class" EffectClass NEWLINE
      "requires authority" Identifier NEWLINE
      IntegrationOperation+
      DEDENT

IntegrationOperation
  ::= DomainVerb Identifier NEWLINE INDENT
      "accepts" Type NEWLINE
      "returns" Type NEWLINE
      IntegrationFailure+
      ("safe to retry" NEWLINE)?
      DEDENT

IntegrationFailure
  ::= "may be" Identifier (Type)? ("retryable")? NEWLINE
```

Capitalized schema names in the examples, such as `Person` and `Receipt`, refer
to imported, closed integration-schema aliases. Before 0.4 lowering, each alias
must expand to one existing structural type. Aliases cannot be recursive,
runtime-reflective, or used to hide authority-bearing values.

Each definition lowers to one nominal 0.4 capability contract. The compiler
uses the explicitly declared standard effect class; it never infers an effect
class from a verb. The named authority profile is trusted project setup that
expands to the exact current class-specific permission request during checking
and lowering. The expanded permissions must appear in semantic review and the
capability manifest. A missing profile, a class mismatch, or an expansion
broader than project policy is an error.

Trusted project setup must still bind the nominal contract to an exact adapter,
implementation identity, target, authority profile, resource constraints,
credential source, and grant. Candidate source and resolver output cannot
create or modify this setup.

## 5. Domain verbs

Reserved canonical verbs are:

```text
load | save | remember | forget | go to | sign in | sign out
choose a file | choose a document | pay | submit | record analytics
```

Each verb has a closed typed shape and lowers to one declared integration
operation:

```myelin
load people from teamDirectory using { query }
remember preferredDensity in preferences
forget preferredDensity from preferences
go to personDetails using { personId: person.id }
sign in with companyIdentity
choose a document from attachments
pay order.total with checkout
submit profileForm through profileSubmission
record analytics searchCompleted using { resultCount: people.length }
```

The reserved phrases are lexer-level tokens in this grammar, not arbitrary
identifier sequences:

```text
DomainVerb
  ::= "load" | "save" | "remember" | "forget" | "go to"
    | "sign in" | "sign out" | "choose a file"
    | "choose a document" | "pay" | "submit" | "record analytics"
```

The prepositions (`from`, `in`, `with`, `through`, `using`) are grammar, not
free prose. The checker resolves the final identifier to a declared integration
and verifies the operation, input, result, failures, permissions, and
redaction contract.

`save` is the general write verb. `remember` and `forget` are preferred when
the product meaning is user preference or durable recall. They lower to normal
typed effect operations; they do not grant ambient storage.

## 6. Waiting, outcomes, and concurrency

Product source must name every reachable terminal experience:

```myelin
action search
  load people from teamDirectory using { query }
    keep only newest
    while waiting
      set view = loading
    when loaded peopleFound
      set people = peopleFound
      set view = loaded
    when offline
      set view = offline
    when unauthorized
      set view = unavailable
    when unavailable
      retry up to 2 times waiting 300ms
      set view = unavailable
    stop after 4s
    when cancelled
      set view = unavailable
```

The common operation suffix is bounded:

```text
ProductOperation
  ::= ProductCall NEWLINE INDENT
      ConcurrencyChoice
      WaitingBlock?
      SuccessBlock
      FailureBlock+
      TimeoutChoice?
      CancelledBlock
      DEDENT

ConcurrencyChoice
  ::= "keep only newest" NEWLINE
    | "keep each by" Expression NEWLINE

WaitingBlock
  ::= "while waiting" NEWLINE INDENT ActionStep+ DEDENT

SuccessBlock
  ::= "when" SuccessWord Identifier? NEWLINE INDENT ActionStep+ DEDENT

FailureBlock
  ::= "when" Identifier Identifier? NEWLINE INDENT
      RetryChoice? ActionStep+ DEDENT

RetryChoice
  ::= "retry up to" Integer "times waiting" Duration NEWLINE

TimeoutChoice
  ::= "stop after" Duration NEWLINE

CancelledBlock
  ::= "when cancelled" NEWLINE INDENT ActionStep+ DEDENT
```

`ProductCall` and `SuccessWord` are closed per reserved verb and integration
operation. The accepted grammar must enumerate those shapes rather than use a
free-form prose slot. The checker requires exactly one success block, every
declared failure exactly once, and exactly one cancelled block.

Normative lowering:

1. The action prefix before `load` is the current pre-await atomic phase.
2. `keep only newest` lowers to `policy latest`.
3. `while waiting` executes in the pre-await phase before dispatch.
4. `when loaded` lowers to the success continuation.
5. Each named failure lowers to the matching declared failure case.
6. `when cancelled` lowers to the cancellation continuation.
7. `stop after 4s` lowers to a whole-sequence timeout of `4s`. Current 0.4
   authored semantics expose timeout, owner teardown, supersession, explicit
   cancellation, adapter cancellation, and target shutdown through the same
   `cancelled` continuation, so product source may not distinguish timeout from
   other cancellation reasons.
8. `retry up to 2 times waiting 300ms` lowers to `retry max 2 backoff 300ms`
   on that named failure and is legal only for a declared retryable failure on
   an idempotent operation. Although written beside the failure for readability,
   it is an await policy: the failure continuation runs only after retries are
   exhausted.
9. Every continuation is a fresh queued atomic phase reading current committed
   information. No value is captured implicitly across suspension.
10. Existing task ownership, teardown cancellation, one-winner arbitration,
    and stale-result suppression are unchanged.

For intentional parallel work:

```myelin
load details from teamDirectory using { personId }
  keep each by personId
```

This lowers to `policy all key personId`. Omitting both concurrency forms is a
checker error for an external operation; the compiler never guesses.

## 7. Product rules as executable acceptance criteria

Rules are strict executable declarations, not documentation strings:

```myelin
rules
  after chooseCompact
    preferredDensity = "compact"

  while checkoutStatus = paying
    payButton is disabled

  cannot submitOrder unless cart.total >= minimumOrder
```

Bounded grammar:

```text
RulesBlock
  ::= "rules" NEWLINE INDENT ProductRule+ DEDENT

ProductRule
  ::= "after" ActionName NEWLINE INDENT Assertion+ DEDENT
    | "after" ActionName "phase" AwaitSite "." PhaseOutcome
      NEWLINE INDENT Assertion+ DEDENT
    | "while" Expression NEWLINE INDENT Assertion+ DEDENT
    | "cannot" ActionName "unless" Expression NEWLINE

PhaseOutcome
  ::= "start" | "success" | "failure" | "cancelled" | "next"
```

Normative lowering:

- `after A` lowers to the current `after A` invariant using explicit
  `before`/`after` snapshots. It is valid only when `A` is synchronous. Current
  0.4 deliberately has no whole-task postcondition for an action containing an
  await; async rules must instead use `while`, an entry guard, or an explicit
  rule attached to a named start/success/failure/cancelled phase.
- `while E` lowers to an `always` invariant `not E or assertions`. It is checked
  after initialization and every action/effect continuation commit.
- `cannot A unless E` lowers to the current action-header `when E` guard. If
  false, no transaction, phase, integration call, or state mutation starts. The
  UI may bind the same predicate to disabled presentation, but the behavioral
  guard is authoritative.

Assertions use the accepted pure expression grammar plus a small closed set of
compile-time aliases. For example, `payButton is disabled` is legal only when
that element has one boolean `disabled` binding and expands to that binding
expression. A proposed predicate with no exact expansion to a current typed
expression or binding fact cannot enter this RFC.

Async phase rules use the existing 0.4 phase identities:

```myelin
rules
  after search phase request.success
    view = results
```

The grammar and lowering must preserve the await-site identity used by current
`after <action> phase <site>.<outcome>` invariants.

## 8. Realistic examples

### Directory search

```myelin
information
  query: temporary string = ""
  people: information list<Person> = []
  view: status SearchView = ready | loading | results | offline | unavailable

action search
  load people from teamDirectory using { query }
    keep only newest
    while waiting
      set view = loading
    when loaded matches
      set people = matches
      set view = results
    when offline
      set view = offline
    when unauthorized
      set view = unavailable
    when unavailable
      retry up to 2 times waiting 300ms
      set view = unavailable
    when cancelled
      set view = ready
```

Conceptual 0.4 lowering:

```myelin
action search
  set view = "loading"
  await request = teamDirectory.load({ query: query })
    policy latest
    retry max 2 backoff 300ms on [unavailable]
    outcome
      success matches
        set people = matches
        set view = "results"
      failure
        case offline
          set view = "offline"
        case unauthorized
          set view = "unavailable"
        case unavailable
          set view = "unavailable"
      cancelled
        set view = "ready"
```

### Preferences

```myelin
information
  preferredDensity: remembered string = "comfortable"
  saveStatus: status SaveStatus = unchanged | saving | saved | unavailable

action chooseCompact
  set preferredDensity = "compact"
  remember preferredDensity in preferences
    keep only newest
    while waiting
      set saveStatus = saving
    when saved
      set saveStatus = saved
    when unavailable
      set saveStatus = unavailable
    when cancelled
      set saveStatus = unchanged

rules
  while saveStatus = saved
    preferredDensity = "compact"
```

This lowers to mutable typed state, a storage capability `write` await with
`policy latest`, exhaustive outcomes, and an `always` invariant over the saved
state. The declaration alone does not write storage.

### Form submission

```myelin
information
  submission: status Submission = editing | submitting | accepted | invalid | unavailable

action submitProfile
  submit profileForm through profileSubmission
    keep only newest
    while waiting
      set submission = submitting
    when submitted profile
      set submission = accepted
    when invalid problems
      set submission = invalid
    when unavailable
      set submission = unavailable
    when cancelled
      set submission = editing

rules
  cannot submitProfile unless profileForm is valid
  while submission = submitting
    submitButton is disabled
```

This lowers to the 0.4 form capability, native validation/focus semantics,
`policy latest`, typed invalid payload handling, an entry guard, and an
`always` disabled-state rule.

### Checkout

```myelin
information
  checkoutStatus: status CheckoutStatus = ready | paying | paid | declined | unavailable
  receipt: information Receipt? = none

action submitOrder
  pay order.total with checkout
    keep only newest
    while waiting
      set checkoutStatus = paying
    when paid confirmation
      set receipt = confirmation.receipt
      set checkoutStatus = paid
    when declined
      set checkoutStatus = declined
    when unauthorized
      set checkoutStatus = unavailable
    when unavailable
      set checkoutStatus = unavailable
    when cancelled
      set checkoutStatus = ready

rules
  cannot submitOrder unless cart.total >= minimumOrder
  while checkoutStatus = paying
    payButton is disabled
  while checkoutStatus = paid
    receipt != none
```

The payment currency/provider constraints and amount bounds must already exist
in the integration definition's authority profile and trusted setup. Product
source may supply a typed amount expression only within those bounds; it cannot
compute a new provider, currency, origin, or permission.

## 9. Separation and trust

Product source may import and use integration names, but it cannot:

- define provider modules, URLs, credentials, headers, SDK options, database
  connections, auth tokens, or host promises;
- install adapters or packages;
- add permission origins, routes, scopes, events, amounts, currencies, storage
  namespaces, file types, or custom classes; or
- turn an undeclared host exception into a product failure.

Candidate source remains untrusted relative to trusted setup and project policy
in the RFC 0003 sense. A missing binding, undeclared operation, unhandled
outcome, broader grant, incompatible adapter, or unsupported target is a
check/build error.

## 10. Escape hatch and advanced syntax

Current 0.1-0.4 source remains valid under its selected language version.
Current 0.4 capability/`await` syntax remains the advanced surface in 0.6 for:

- authoring integration definitions that cannot use a standard domain verb;
- custom registered capability classes;
- low-level capability operations with no accepted product verb;
- low-level conformance fixtures; and
- migration of existing applications.

Advanced syntax must be opt-in per module or block, visually labeled by tools,
and absent from canonical product tutorials when an equivalent product form
exists. Mixing product and advanced calls to the same task in one action is
invalid unless a future RFC specifies a single unambiguous lowering.

There is no arbitrary JavaScript escape hatch in product source. Host-language
implementation belongs behind a trusted integration binding.

## 11. Compatibility and migration from 0.4

Migration is semantic, not textual guesswork:

1. The tool identifies 0.4 state/derived declarations that have an exact
   product-category mapping.
2. Capability aliases and effect operations map to product verbs only when a
   declared integration definition records the verb and all input/result/
   failure mappings.
3. `policy latest`, `policy all key`, timeout, retry, success, failure, and
   cancellation blocks map mechanically to product wording.
4. Current invariants and action guards map only when their expressions fit the
   bounded product-rule grammar.
5. Any ambiguous mapping remains advanced 0.4 syntax and produces an explicit
   migration note; the tool never invents product meaning.
6. Before accepting a rewrite, conformance runs both forms against identical
   logical-turn adapters and compares state, render, task, cancellation,
   authority, and output traces.

The formatter must never silently rewrite 0.4 syntax into product syntax.
Migration is an explicit reviewed command and may be applied incrementally by
module.

Language versions 0.1 through 0.5 retain their selected parser, formatter, and
semantics. A 0.6 module must opt into either the product surface or an explicitly
marked advanced block for each lowered capability call; selecting 0.6 never
reinterprets an older module's source text.

## 12. Acceptance plan

This RFC may move from Proposed to Accepted only with:

- a complete parser grammar and typed AST;
- normative lowering snapshots and behavior/authority trace tests for every
  form, including status-string representation, action guards, async phase
  invariants, cancellation, timeout, and retry exhaustion;
- source-map preservation from product form through lowered primitives;
- semantic before/after review fixtures;
- substantial directory, preferences, form, and checkout dogfood apps;
- agent-authoring conformance fixtures that reject vague prose and technical
  leakage; and
- usability evidence that product/design reviewers can explain behavioral
  diffs without reading generated JavaScript or capability mechanics.

Layers 1-6 are implemented separately from acceptance of this RFC. The layer-6
migration surface is deliberately analysis-first: it emits a reviewable report,
preserves the original 0.4 source, and refuses automatic apply when a rewrite
would infer product intent or authority. It does not claim that every 0.4
construct can be converted automatically.
