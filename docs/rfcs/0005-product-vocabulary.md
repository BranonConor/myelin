# RFC 0005: Product vocabulary surface

**Status:** Proposal; not implemented

**Target:** A future language version after 0.4

**Depends on:** RFC 0001 typed semantics, RFC 0002 composition, and RFC 0003
async effects and typed capabilities

## 1. Summary

This RFC proposes a canonical product-facing surface for Myelin. It does not
change the deterministic runtime model or weaken the capability boundary. It
adds bounded, typed product vocabulary that lowers exactly to the current
strict state, expression, action, invariant, task, outcome, and capability
primitives.

The product surface is for ordinary application source and is intended to be
the default shown in tutorials, examples, semantic review, and agent-authoring
guidance after implementation. Current 0.4 syntax remains valid during a
migration period and remains available as explicit advanced syntax. This RFC
does not claim that any example below parses today.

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
  preferredDensity: remembered Density = comfortable
  selectedPerson: temporary Person? = none
  visiblePeople: derived list<Person> = people where person.name includes query
```

Categories are closed keywords:

| Category | Meaning | Normative lowering |
|---|---|---|
| `information` | Application information kept for the current app lifetime | Mutable 0.4 application/component state |
| `status` | A closed named set of product-visible phases | Nominal closed variant lowered to typed state plus exhaustive checks |
| `remembered` | Information intended to survive through a named integration | Mutable state plus explicit `remember`/`forget`; never ambient persistence |
| `temporary` | Interaction information that may be discarded on teardown/navigation | Owner-local state with existing lifecycle semantics |
| `derived` | Read-only information calculated from other values | Current pure derived expression |

`remembered` describes product intent, not automatic storage. A remembered
declaration must name or be used with an integration before it can persist.
The compiler may not silently select browser storage.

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

Status values are nominal within their declaration. They are not strings and
must be handled exhaustively when used as an external outcome projection.

## 4. Integration definitions

An integration definition may be authored in Myelin, generated from an API
schema, or supplied by a package. Provider code remains host-language code.

```myelin
integration teamDirectory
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
  ::= "integration" Identifier NEWLINE INDENT IntegrationOperation+ DEDENT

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

Each definition lowers to one nominal 0.4 capability contract. The compiler
selects the standard effect class from the verb (`load` to network-like read,
`remember` to storage-like write, and so on) only when the integration
definition or imported package declares that class. Product call sites never
infer it.

Trusted project setup must still bind the nominal contract to an exact adapter,
implementation identity, target, resource constraints, credential source, and
grant. Candidate source and resolver output cannot create or modify this setup.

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

The prepositions (`from`, `in`, `with`, `through`, `using`) are grammar, not
free prose. The checker resolves the final identifier to a declared integration
and verifies the operation, input, result, failures, permissions, and
redaction contract.

`save` is the general write verb. `remember` and `forget` are preferred when
the product meaning is user preference or durable recall. They lower to normal
typed effect operations; they do not grant ambient storage.

## 6. Waiting, outcomes, and concurrency

Product source must name every reachable experience:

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
    when taking too long after 4s
      set view = unavailable
    when cancelled
      set view = ready
```

Normative lowering:

1. The action prefix before `load` is the current pre-await atomic phase.
2. `keep only newest` lowers to `policy latest`.
3. `while waiting` executes in the pre-await phase before dispatch.
4. `when loaded` lowers to the success continuation.
5. Each named failure lowers to the matching declared failure case.
6. `when cancelled` lowers to the cancellation continuation.
7. `when taking too long after 4s` lowers to a whole-sequence timeout of `4s`
   and a distinguished timeout projection. It is not a host timer callback.
8. `retry up to 2 times waiting 300ms` lowers to `retry max 2 backoff 300ms`
   and is legal only for declared retryable failures on an idempotent operation.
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
  after savePreferences
    preferredDensity is remembered

  while checkoutStatus = paying
    payButton is disabled

  whenever selectedPerson changes
    details belong to selectedPerson.id

  cannot submitOrder unless cart.total >= minimumOrder
```

Bounded grammar:

```text
RulesBlock
  ::= "rules" NEWLINE INDENT ProductRule+ DEDENT

ProductRule
  ::= "after" ActionName NEWLINE INDENT Assertion+ DEDENT
    | "while" Expression NEWLINE INDENT Assertion+ DEDENT
    | "whenever" DependencySet "changes" NEWLINE INDENT Assertion+ DEDENT
    | "cannot" ActionName "unless" Expression NEWLINE
```

Normative lowering:

- `after A` lowers to the current `after A` invariant using explicit
  `before`/`after` snapshots. Failure rolls back the committing phase.
- `while E` lowers to an `always` invariant `not E or assertions`. It is checked
  after initialization and every action/effect continuation commit.
- `whenever X changes` lowers to an `always` invariant guarded by
  `changed(X)` over the commit boundary. The dependency set is statically
  closed and cannot observe wall-clock time or host events.
- `cannot A unless E` lowers to an action entry guard. If false, no phase,
  integration call, or state mutation starts. The UI may bind the same
  predicate to disabled presentation, but the behavioral guard is authoritative.

Assertions use the accepted pure expression grammar plus a small closed set of
semantic predicates such as `is remembered`, `is disabled`, and `belongs to`.
Each predicate must have a normative expansion to current typed state,
structure, or binding facts before acceptance.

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
    when unavailable
      retry up to 2 times waiting 300ms
      set view = unavailable
```

Conceptual 0.4 lowering:

```myelin
action search
  set view = loading
  await request = teamDirectory.load({ query: query })
    policy latest
    retry max 2 backoff 300ms on [unavailable]
    outcome
      success matches
        set people = matches
        set view = results
      failure
        case offline
          set view = offline
        case unavailable
          set view = unavailable
      cancelled
        set view = ready
```

### Preferences

```myelin
information
  preferredDensity: remembered Density = comfortable
  saveStatus: status SaveStatus = unchanged | saving | saved | unavailable

action chooseCompact
  set preferredDensity = compact
  remember preferredDensity in preferences
    keep only newest
    while waiting
      set saveStatus = saving
    when saved
      set saveStatus = saved
    when unavailable
      set saveStatus = unavailable

rules
  after chooseCompact
    preferredDensity = compact
```

This lowers to mutable typed state, a storage capability `write` await with
`policy latest`, exhaustive outcomes, and an `after chooseCompact` invariant.
The declaration alone does not write storage.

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
      show problems on profileForm
      set submission = invalid
    when unavailable
      set submission = unavailable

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
      record analytics purchaseCompleted using { orderId: order.id }
    when declined
      set checkoutStatus = declined
    when unauthorized
      sign in with companyIdentity
    when unavailable
      set checkoutStatus = unavailable

rules
  cannot submitOrder unless cart.total >= minimumOrder
  while checkoutStatus = paying
    payButton is disabled
  after submitOrder
    checkoutStatus = paid implies receipt != none
```

The payment amount/currency/provider and analytics event/property authority
must already exist in integration definitions and trusted setup. Product source
cannot compute a new provider, event name, origin, or permission.

## 9. Separation and trust

Product source may import and use integration names, but it cannot:

- define provider modules, URLs, credentials, headers, SDK options, database
  connections, auth tokens, or host promises;
- install adapters or packages;
- add permission origins, routes, scopes, events, amounts, currencies, storage
  namespaces, file types, or custom classes; or
- turn an undeclared host exception into a product failure.

Trusted setup remains candidate-untrusted and fail-closed in the RFC 0003
sense: candidate source is untrusted relative to project policy. A missing
binding, undeclared operation, unhandled outcome, broader grant, incompatible
adapter, or unsupported target is a check/build error.

## 10. Escape hatch and advanced syntax

Current 0.4 capability/`await` syntax remains the advanced surface for:

- authoring integration definitions that cannot use a standard domain verb;
- custom registered capability classes;
- explicit race/arbitration forms not yet covered by product vocabulary;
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

## 12. Acceptance plan

This RFC may move from Proposed to Accepted only with:

- a complete parser grammar and typed AST;
- normative lowering tests for every form;
- source-map preservation from product form through lowered primitives;
- semantic before/after review fixtures;
- substantial directory, preferences, form, and checkout dogfood apps;
- agent-authoring conformance fixtures that reject vague prose and technical
  leakage; and
- usability evidence that product/design reviewers can explain behavioral
  diffs without reading generated JavaScript or capability mechanics.

Implementation must land separately. Until then, all examples in this RFC are
proposals and must not be copied into executable `app.myl` files or presented as
current syntax.
