# RFC 0003: Async effects and typed capability permissions

**Status:** Accepted and implemented

**Target:** Myelin language version 0.4, roadmap M3

**Issue:** [#6](https://github.com/BranonConor/myelin/issues/6)

**Implementation:** Current in Myelin 0.4. Slices 1-7 are implemented. Slice 4 adds deterministic
`latest` supersession, keyed `all` holders, explicit and lifecycle
cancellation, whole-sequence timeout, bounded idempotent retry, one-winner race
arbitration, and late-result suppression to slice 3's queued atomic phases,
checker-approved typed adapter dispatch, logical-turn mocks, and redacted task
records. Slice 5 adds trusted vanilla form, navigation, storage, and network
adapters. Slice 6 adds consented typed analytics, trusted-provider
authentication, confirmed payments, user-mediated files, and exact registered
custom class/adapter enforcement. Slice 7 closes semantic review, deterministic
preview scripting, project-aware capability intelligence, resolver authority
restrictions, complete safe examples, effective-authority/CSP reports,
packaging, and final cross-surface conformance.

## Summary

Myelin 0.4 adds typed capability contracts, deny-by-default permission
requirements, asynchronous effect invocation, explicit success/failure/
cancellation handling, and structured task ownership. It extends the
synchronous component and transaction semantics of
[RFC 0002](0002-components-composition-and-modules.md) without adding ambient
authority, arbitrary promises, target-language exceptions, lifecycle hooks, or
backend-framework APIs.

The central contracts are:

- source declares nominal capability contracts and the least authority it
  requires, while trusted project configuration binds implementations and
  grants permissions;
- importing, resolving, or composing source never grants a capability;
- each effect operation has typed input, success, failure, cancellation, and
  permission requirements;
- every reachable terminal outcome is handled explicitly;
- an `await` ends the current atomic phase, commits and renders it, starts the
  effect only after that commit, and resumes through a fresh atomic phase;
- state is never captured implicitly across suspension, so continuation
  expressions read current committed state;
- tasks belong to the component/application action invocation that created
  them and are cancelled on owner teardown;
- every await site explicitly selects `latest` or `all`; `latest` suppresses
  late results even when an adapter cannot physically abort the operation;
- capability implementations cannot throw untyped exceptions across the
  language boundary;
- permissions, implementation identities, contract digests, and redaction
  policy appear in reviewable build artifacts without secrets; and
- the vanilla runtime plus deterministic mock adapters form the conformance
  oracle.

This RFC becomes the accepted language design when its pull request is merged.
Acceptance does not make 0.4 Current. Parser, checker, runtime, configuration,
manifest, source-map, review, tooling, examples, and conformance work MUST land
in separate implementation pull requests before the specification may mark
0.4 Current or accept `languageVersion: "0.4"`.

## Motivation

Language version 0.3 can model deterministic synchronous UI behavior and
component events, but production applications also submit forms, navigate,
persist data, call services, authenticate, record consented analytics, and
initiate payments. Treating those operations as generated JavaScript would
erase Myelin's review and permission boundary. Treating them as ordinary
functions would import exceptions, promises, ambient browser authority, and
framework lifecycle timing into authored semantics.

M3 therefore needs a bounded effect model that:

- preserves the accepted atomic action and FIFO event contracts;
- makes external authority visible before build and deployment;
- prevents source, dependencies, and resolvers from broadening project grants;
- makes failure, cancellation, retries, and timeouts portable;
- prevents late or stale continuations from mutating removed components;
- remains independent of HTTP libraries, routers, storage engines,
  authentication SDKs, payment providers, and backend frameworks;
- gives semantic review and agents enough typed information to explain risk;
  and
- can be tested deterministically without real network, storage, identity, or
  payment systems.

## Language version and compatibility

Projects opt into this design with `languageVersion: "0.4"` after an
implementation release adds support. Omitted `languageVersion` continues to
mean `"0.1"` until a separate governance decision changes the default.

Version 0.4 is a strict extension of 0.3. Existing 0.1 through 0.3 programs keep
their selected semantics and do not gain capabilities, tasks, new permission
requirements, or async scheduling.

The compiler MUST NOT:

- infer a capability from a URL, form, imported component, target, or resolver
  decision;
- convert an ordinary action into an async action because an adapter returns a
  promise;
- infer an outcome branch, retry, timeout, concurrency policy, or permission;
- treat target exceptions as authored failure values;
- keep a task alive after its owning component identity is torn down;
- select `latest` or `all` heuristically;
- grant a broader origin, storage namespace, route, file scope, analytics
  event, authentication operation, or payment operation than source requests;
  or
- make 0.4 available under an earlier language version.

There is no automatic source migration for asynchronous behavior. Moving a
synchronous operation across an `await` changes an observable transaction
boundary and requires author review.

## Terminology

| Term | Definition |
|---|---|
| **Capability contract** | A nominal, typed declaration of permitted effect operations and their required authority. |
| **Capability requirement** | A component- or application-scoped reference to a capability contract. |
| **Grant** | Trusted project policy authorizing a requirement with a compatible implementation and a permission set no broader than requested. |
| **Adapter** | Trusted host code implementing one capability contract outside `.myl` product semantics. |
| **Effect operation** | One typed capability method that may terminate with success, failure, or cancellation. |
| **Task** | One runtime invocation of an async action, owned by an application or component instance. |
| **Await site** | A source-identified effect invocation and suspension point inside an action. |
| **Phase** | One atomic synchronous segment before an await or after a terminal outcome. |
| **Late result** | A terminal adapter notification for a task that is no longer entitled to resume. |

Capability contracts are nominal. An ordinary record with matching fields is
not a capability, cannot carry authority, and cannot satisfy a requirement.

## Capability contracts

### Declaration and export

A module may declare and export a capability contract:

```myelin
module
  export capability Orders: network
    permissions
      origin "https://api.example.test"
      method "GET"
      method "POST"

    effect list(
      input: record { cursor: string? }
    )
      success record {
        items: list<record { id: string, title: string }>,
        nextCursor: string?,
      }
      failure offline
      failure unauthorized
      failure unavailable retryable

    effect create(
      input: record { title: string }
    )
      success record { id: string, title: string }
      failure invalid record { field: string, message: string }
      failure unauthorized
      failure unavailable retryable
```

The grammar is:

```text
CapabilityDeclaration
  ::= ("export")? "capability" Identifier ":" EffectClass NEWLINE INDENT
      PermissionsBlock EffectDeclaration+ DEDENT

EffectClass
  ::= "network" | "storage" | "navigation" | "form" | "files"
    | "analytics" | "authentication" | "payments" | "custom"

EffectDeclaration
  ::= "effect" Identifier "(" "input" ":" Type ")" NEWLINE INDENT
      "success" Type NEWLINE
      FailureDeclaration+
      EffectAttribute*
      DEDENT

FailureDeclaration
  ::= "failure" Identifier (Type)? ("retryable")? NEWLINE

EffectAttribute
  ::= "idempotent" NEWLINE
    | "sensitive" ("input" | "success" | "failure") NEWLINE
```

An effect with no logical input uses `record {}`. An effect with no success
payload uses `record {}`. This keeps every operation signature explicit and
avoids target-language `void`, `undefined`, or overloaded call shapes.

Contract and effect names occupy their module namespaces. Export and import use
RFC 0002's explicit relative module graph. Importing a capability contract
imports only its type and permission requirement; it does not bind or grant an
implementation.

Contract declarations are strict source. A resolver cannot create, modify,
delete, or choose them.

### Failure types

Each effect declaration creates a closed nominal failure type. A failure case
has a stable case name and either no payload or one structural payload type.
The type is available only through the effect's failure branch and tooling
display; 0.4 does not add general user-defined variants or pattern matching.

Failure case names are application-domain errors such as `invalid`,
`unauthorized`, `not-found`, or `unavailable`. Adapter implementation errors,
stack traces, provider messages, HTTP response bodies, SQL details, filesystem
paths, tokens, and SDK exceptions are not failure cases unless the contract
deliberately defines a safe typed representation.

An implementation MUST translate every host completion into one declared
success, failure, or cancellation outcome. If it cannot, the runtime reports a
redacted capability-protocol violation and does not resume authored source.
Untyped exceptions MUST NOT cross into a Myelin branch.

### Requirements and explicit forwarding

The application root requests granted capabilities:

```myelin
app "Orders"
  import { Orders } from "./orders-capability.myl"

  capabilities
    use orders: Orders
```

A component declares only the capabilities it needs:

```myelin
component OrderComposer
  capabilities
    require orders: Orders
```

The caller forwards authority explicitly:

```myelin
use OrderComposer composer
  capability orders = orders
```

The grammar is:

```text
ApplicationCapabilities
  ::= "capabilities" NEWLINE INDENT
      ("use" Identifier ":" CapabilityName NEWLINE)+ DEDENT

ComponentCapabilities
  ::= "capabilities" NEWLINE INDENT
      ("require" Identifier ":" CapabilityName NEWLINE)+ DEDENT

CapabilitySupply
  ::= "capability" Identifier "=" CapabilityReference NEWLINE
```

Application aliases and component requirement names are lexical capability
references, not value expressions. They cannot be stored in state, placed in a
record/list, emitted as event payloads, passed through ordinary inputs,
compared, interpolated, or returned by an effect.

A use site MUST supply every required capability exactly once with the exact
nominal contract. A component cannot access an application capability that was
not forwarded. Forwarding does not duplicate or broaden the grant.

An imported component may require a capability, but importing or instantiating
it never creates the application-level `use` declaration or project grant.
This preserves RFC 0002's dependency direction and prevents capability
smuggling.

### Implementation binding

Capability implementation binding belongs to trusted project configuration,
not `.myl`:

```ts
export default {
  languageVersion: "0.4",
  capabilities: {
    orders: {
      contract: "./orders-capability.myl#Orders",
      adapter: "./capabilities/orders.mjs",
      permissions: {
        origins: ["https://api.example.test"],
        methods: ["GET", "POST"],
      },
    },
  },
} satisfies MyelinConfig;
```

This TypeScript shape is illustrative; the implementation slice may refine
property spelling while preserving the normative separation and checks.

The checker resolves application aliases to nominal contracts. The capability
checker then requires a configured binding whose contract identity and digest
match, whose adapter declares a compatible contract version, and whose grant
is a subset of the source request and project policy.

Source describes required product authority. Configuration chooses trusted
implementation code, credentials, deployment-specific endpoints where the
contract permits an enumerated environment binding, and the final grant.
Credentials and secrets MUST NOT appear in source, source maps, manifests,
resolution artifacts, semantic review payloads, traces, or generated client
configuration.

## Permission model

### Deny by default and least authority

Every effect class is denied unless all of the following are true:

1. strict source declares a capability contract and exact requirement;
2. the application requests an alias of that contract;
3. every component access is explicitly forwarded;
4. trusted project configuration binds a compatible adapter;
5. project policy grants every required permission;
6. the selected target can enforce the grant; and
7. the build manifest records the effective non-secret grant.

Missing grants are checker/build errors, not runtime prompts or permissive
fallbacks. A project MAY intentionally grant less than source requests only
when no reachable operation requires the omitted permission. It MUST NOT grant
more.

Contracts SHOULD split broad services into smaller capabilities. A read-only
catalog and an order-writing service SHOULD be separate when consumers do not
need both. Components SHOULD require the narrowest contract and receive only
that requirement.

### Standard permission classes

0.4 reserves these permission classes:

| Class | Minimum reviewable constraints |
|---|---|
| `network` | HTTPS origins, methods, operation-specific path templates or service operation IDs, credential mode, request/response size limits |
| `storage` | typed namespace, key set or prefix, read/write/delete operations, persistence class, sensitivity class, quota |
| `navigation` | internal route IDs and parameter schemas, external HTTPS origins, history mode, replacement permission |
| `form` | form identity, typed field schema, submission ownership, validation operation IDs; no network/storage authority |
| `files` | user-mediated open/save operation, accepted media/types, count and size limits; never ambient filesystem paths |
| `analytics` | enumerated event names and typed property schemas, consent purpose, no arbitrary payloads |
| `authentication` | enumerated sign-in/sign-out/session operations, provider identity, redirect origins, requested scopes |
| `payments` | enumerated intent/confirmation operations, currency/amount constraints, provider identity, user-confirmation requirement |
| `custom` | registered class ID, typed operations, explicit resource constraints, redaction policy, and target enforcement declaration |

Network origins MUST be exact HTTPS origins unless project policy explicitly
allows loopback development origins. Wildcards, protocol-relative URLs,
embedded credentials, arbitrary runtime origins, and source-computed origins
are invalid.

Browser storage is not secret storage. A storage contract marked `secret` is
invalid for the vanilla browser target. Authentication and payment adapters
MUST keep provider secrets outside generated client artifacts.

File access is user-mediated. A vanilla adapter cannot receive an arbitrary
filesystem path or scan a directory without a separately standardized and
granted permission that does not exist in 0.4.

Analytics properties are typed and enumerated. State snapshots, free-form
records, error objects, form contents, authentication tokens, and capability
results cannot be attached implicitly.

### Reviewable permission manifest

`myelin.manifest.json` for 0.4 records, in canonical order:

- each requested application capability alias;
- nominal contract module/name and contract digest;
- effect class and reachable operation IDs;
- requested and effective granted permissions;
- adapter ID, version, integrity/digest identity, and target compatibility;
- timeout/retry policies reachable from source;
- sensitivity and redaction classifications;
- CSP/connectivity requirements; and
- whether a capability is required, optional under unreachable source, or
  denied.

The manifest MUST NOT contain credentials, authorization headers, cookies,
tokens, raw storage values, file names selected by users, payment details,
authentication assertions, or secret adapter options.

The build fails if manifest generation cannot explain the effective authority.

## Invoking effects

### Await syntax

An action invokes an effect with an explicit await site, concurrency policy,
optional timeout, optional retry policy, and exhaustive outcome block:

```myelin
behavior
  action refresh
    set loading = true
    await request = orders.list({ cursor: nextCursor })
      policy latest
      timeout 10s
      retry max 2 backoff 250ms on [unavailable]
      outcome
        success value
          set items = value.items
          set nextCursor = value.nextCursor
          set loading = false
        failure
          case offline
            set message = "You appear to be offline."
          case unauthorized
            set message = "Sign in to continue."
          case unavailable
            set message = "The service is unavailable."
          finally
            set loading = false
        cancelled
          set loading = false
```

The grammar is:

```text
AwaitOperation
  ::= "await" Identifier "=" CapabilityReference "." Identifier
      "(" Expression ")" NEWLINE INDENT
      ConcurrencyPolicy
      TimeoutPolicy?
      RetryPolicy?
      OutcomeBlock
      DEDENT

ConcurrencyPolicy
  ::= "policy" "latest" NEWLINE
    | "policy" "all" "key" Expression NEWLINE

TimeoutPolicy
  ::= "timeout" Duration NEWLINE

RetryPolicy
  ::= "retry" "none" NEWLINE
    | "retry" "max" Integer "backoff" Duration
      "on" "[" Identifier ("," Identifier)* "]" NEWLINE

OutcomeBlock
  ::= "outcome" NEWLINE INDENT
      SuccessBranch FailureBranch CancelledBranch
      DEDENT

SuccessBranch
  ::= "success" Identifier NEWLINE INDENT ActionStep+ DEDENT

FailureBranch
  ::= "failure" NEWLINE INDENT
      (FailureCase+ | FailureFallback)
      FailureFinally?
      DEDENT

FailureCase
  ::= "case" Identifier (Identifier)? NEWLINE INDENT ActionStep+ DEDENT

FailureFallback
  ::= "otherwise" NEWLINE INDENT ActionStep+ DEDENT

FailureFinally
  ::= "finally" NEWLINE INDENT ActionStep+ DEDENT

CancelledBranch
  ::= "cancelled" NEWLINE INDENT ActionStep+ DEDENT
```

Each `case` names one declared failure. A payload-bearing failure requires one
immutable binding; a payloadless failure rejects a binding. `otherwise` handles
all otherwise unlisted declared cases without exposing provider data.
`finally`, when present, runs after the selected case/fallback within the same
atomic continuation phase. The checker requires every declared failure case
reachable from the selected adapter contract to be covered exactly once.

The await-site identifier is unique within its action and contributes to task,
trace, source-map, and cancellation identity. It is not a runtime value.

Effects are valid only as `await` operations inside actions. They are invalid
in expressions, derived values, initializers, guards, invariants, input
defaults, rendering, module loading, component initialization, teardown,
formatting, checking, resolution, or semantic review.

### Complete outcomes

Every await MUST include exactly one success, failure, and cancelled branch.
Every declared failure case MUST be handled by a narrowing branch or an
explicit final failure fallback that does not inspect undeclared adapter data.

Cancellation is not failure. Timeout produces cancellation reason `timeout`
for runtime diagnostics, but authored 0.4 source observes only `cancelled`.
Owner teardown, explicit cancellation, `latest` supersession, target shutdown,
and adapter-requested cancellation are also cancellation.

Success and failure-case bindings are immutable and scoped to their branch.
They cannot escape into later phases except by serving as typed input to a
nested await reached from that branch, or by explicit state updates or emitted
events.

### Retry and timeout

Timeout starts when the adapter receives the operation after the pre-await
phase commits. It includes all attempts and backoff delay. A terminal outcome
or cancellation stops the timer.

Retries are permitted only when:

- the failure case is declared `retryable`;
- the effect is declared `idempotent`, or the adapter contract defines a
  stable idempotency key derived from the typed request;
- the retry count and deterministic backoff are source-visible;
- project policy permits retry for that effect class; and
- the timeout bounds the complete retry sequence.

Jitter is not portable 0.4 semantics because ambient randomness would make the
observable schedule nondeterministic. An adapter may use transport-internal
jitter only when it cannot change authored outcomes, attempt limits, timeout,
trace order, billing/user-visible behavior, or conformance observations.

Authentication and payment operations are non-retryable unless their contract
explicitly declares safe idempotency. User-confirmation operations MUST NOT be
silently repeated.

`retry none` is the default when the clause is omitted. Timeout has no implicit
default: the effect contract or project policy MUST provide a finite maximum,
and semantic review MUST show which source applies.

## Structured concurrency

### Ownership

Each async action invocation creates one task owned by the application instance
or component instance whose action was invoked. Child events that start parent
async actions create parent-owned tasks; ownership does not follow the event
back into the child.

A task may have at most one active effect at a time in 0.4. Parallel child
tasks can exist because separate action invocations may run concurrently, but
one action has no fork/spawn primitive.

Component teardown synchronously revokes every task owned by that component
identity before the identity is removed. Application teardown revokes all
tasks. Revocation requests adapter cancellation and immediately removes the
task's right to resume. A later adapter result is a redacted trace event only.

Successful navigation that replaces the current application screen cancels
tasks owned solely by the removed identities before the new screen becomes
interactive. Application-owned tasks survive only if the navigation contract
declares the application instance retained.

There are no authored mount, unmount, destructor, or finally hooks. The
cancelled branch is the only authored cancellation response and runs only while
its owner still exists. Teardown cancellation cannot execute source in a
destroyed owner.

### `latest`

`policy latest` defines a task slot by:

1. owning application/component identity;
2. action declaration source identity; and
3. await-site source identity.

Starting a new invocation that reaches the same slot cancels the previous
holder before starting the new adapter operation. The old holder loses resume
authority immediately. If physical cancellation fails or races, its terminal
notification is suppressed.

`latest` is appropriate for searches, reloads, validation, and submissions
where only the newest invocation may continue. It is explicit rather than the
default.

### `all`

`policy all key <expression>` permits concurrent holders distinguished by a
non-optional string or finite number key. The key is evaluated in the
pre-await phase and is never exposed in public traces or HTML. Duplicate active
keys for the same owner/action/await site are runtime failures that roll back
the pre-await phase and start no effect.

Each holder may resume exactly once. Continuations execute in terminal
notification order through the global external-action queue. When multiple
notifications become observable in the same adapter turn, the runtime orders
them by launch sequence. Deterministic mock adapters MUST model both turn and
launch sequence.

`all` is appropriate for independent row operations. It does not imply
parallel mutation of working state: each continuation is an ordinary queued
atomic phase.

### Explicit cancellation

An owner may cancel its own active await slot:

```myelin
action stopRefresh
  cancel refresh.request
```

`cancel <action>.<await-site>` cancels every active holder for `latest` and
every active keyed holder for `all`. 0.4 does not expose task handles as values
or permit one component to cancel another component's tasks.

### Stale-write prevention

Myelin does not capture state or derived values for use after suspension.
Expressions in an outcome branch resolve against the committed state that
exists when that continuation phase begins. Immutable action parameters and
enclosing outcome bindings remain typed task-local inputs; they do not carry a
state snapshot. The terminal success/failure payload is supplied by the
adapter.

Consequently, source such as `set count = count + 1` after an await increments
the then-current committed count. It does not write `beforeAwaitCount + 1`.
Adapters and targets MUST NOT compile an async action into a closure that
silently captures a stale state object.

`latest`, owner generation, await-site generation, and keyed-holder identity
are checked before a continuation enters the queue and again before commit.
Loss of ownership cancels or suppresses the continuation. A continuation
cannot recreate a torn-down component or write into a replacement instance
with the same source location.

## Atomic phases, events, invariants, and rendering

### Pre-await phase

When an action reaches an await:

1. RFC 0001/RFC 0002 action execution begins with a private working state.
2. Synchronous operations and emits before the await execute in source order.
3. The capability reference, typed input, `all` key, timeout, and retry policy
   are evaluated against that working state.
4. Derived values, structure, keys, and applicable invariants are evaluated.
5. On failure, the working state and buffered events are discarded and no
   effect starts.
6. On success, the phase commits and renders once.
7. Buffered component events are appended to the existing FIFO event queue and
   drained under RFC 0002.
8. Only after the commit is irrevocable does the runtime register the task and
   call the capability adapter.
9. The originating browser listener may return while the task is suspended.

An adapter can therefore never observe a request from a state transition that
later rolls back.

### Continuation phase

When a terminal outcome becomes eligible:

1. The runtime validates owner, generation, slot/key identity, and one-shot
   completion.
2. It appends the continuation to the global external-action queue.
3. The continuation starts only after the active synchronous transaction and
   committed component-event queue drain.
4. It captures a fresh `before` snapshot from current committed state.
5. It executes exactly one matching outcome branch in a private working state.
6. It applies ordinary invariant, rollback, event-buffering, commit, render,
   focus-repair, and FIFO event-delivery rules.
7. If the branch reaches another await, the same phase split repeats.
8. If it reaches the end, the task completes.

No phase is reentrant. Capability callbacks, promise reactions, DOM events,
history notifications, storage notifications, and test-adapter completions all
enter through queues rather than executing authored source on the host stack.

### Invariants

`always` invariants apply to every committed phase.

RFC 0001 `after <action>` invariants are invalid when they name an action that
contains `await`, because there is no single atomic before/after state. Async
actions use phase postconditions:

```myelin
invariant "Refresh starts visibly" after refresh phase request.start assert
  after.loading

invariant "Refresh success clears loading" after refresh phase request.success assert
  not after.loading
```

The phase names are:

- `<await-site>.start` for the phase that commits immediately before starting
  the effect;
- `<await-site>.success`;
- `<await-site>.failure`;
- `<await-site>.cancelled`; and
- `<await-site>.next` when a branch reaches a later await site.

A phase invariant sees only that phase's `before` and `after` snapshots. 0.4
does not add whole-task temporal invariants.

### Optimistic updates and rollback

State updates before an await are committed product state, not speculative
working state. They remain observable while the effect is pending and are not
automatically rolled back on failure or cancellation.

Authors may implement an optimistic UI by recording an explicit correlation
identifier and applying a compensating state transition in the failure or
cancelled branch. That compensation reads current committed state and SHOULD
verify that the optimistic item still has the same correlation identifier.

0.4 deliberately has no automatic checkpoint/restore operation. Restoring a
pre-await snapshot could overwrite intervening user or task changes and would
violate stale-write prevention. A future reversible-transaction RFC would need
typed conflict semantics rather than hidden snapshot assignment.

### Queued browser events

Browser events arriving while a phase is active are queued under the existing
non-reentrancy rule. Browser events arriving while an action is suspended may
run normally because no transaction is active. Their commits are visible to
the later continuation.

One successful phase produces one render. An async action with a start phase
and one terminal phase normally produces two renders, plus any separately
committed component-event handlers. Targets MUST NOT merge those observation
boundaries.

## Standard capability classes

### Forms

Forms are typed browser capabilities, not implicit network requests:

```myelin
capability ProfileForm: form
  permissions
    form "profile"

  effect submit(
    input: record {
      displayName: string,
      email: string,
    }
  )
    success record {
      displayName: string,
      email: string,
    }
    failure invalid record {
      fields: list<record { field: string, message: string }>,
    }
```

The vanilla form adapter owns native value collection, submit activation,
disabled/submitting state, touched state, focus of the first invalid field, and
association of visible errors through native semantics and ARIA where needed.
The contract's success value is typed form data, not a server response.

Submitting a form does not gain network, storage, analytics, authentication, or
payment authority. An outcome branch may invoke a separately granted
capability in a later await.

File fields require a separately granted `files` capability and yield opaque
file references usable only by contracts that explicitly accept them. Source
cannot read arbitrary file bytes as strings in 0.4.

### Navigation

Navigation contracts enumerate internal route IDs and typed parameters or
external HTTPS origins. The vanilla adapter owns History API integration,
title update, focus movement, scroll policy, and `popstate` queueing.

A successful internal navigation commit:

1. validates the route and typed parameters;
2. commits the navigation outcome phase;
3. updates history according to the granted `push`/`replace` operation;
4. reconciles the new semantic screen;
5. cancels tasks owned by removed identities;
6. moves focus to the declared route heading or application root; and
7. announces the title change through the configured accessible mechanism.

Source cannot construct arbitrary internal route strings or call
`history.pushState` directly. External navigation requires an exact granted
origin and explicit user-trigger policy.

Router libraries and backend route handlers are adapter implementation details,
not Myelin semantics.

### Storage

Storage contracts declare a typed namespace, permitted keys or prefixes,
operations, persistence class, quota, and sensitivity. Reads, writes, and
deletes are effects and can fail or cancel.

Serialization is canonical for the declared structural type. An adapter cannot
return an untyped JSON value. Schema mismatch is a declared safe failure or a
capability-protocol violation, never target-language coercion.

The source does not select `localStorage`, IndexedDB, cookies, filesystem
storage, cloud databases, or a framework cache. Cross-tab observation,
transactions across multiple keys, and schema migration are deferred.

### Network

Network contracts expose service operations, not general `fetch`. Each
operation fixes:

- exact allowed origin or environment-bound origin set;
- method and path template/operation ID;
- typed request and success shape;
- closed safe failures;
- credential mode;
- request/response size limits;
- cancellation support;
- idempotency and retry eligibility; and
- redaction classification.

Source cannot create an arbitrary URL, header, method, body encoding, response
decoder, redirect policy, or credential mode. HTTP status, GraphQL errors, RPC
codes, and SDK exceptions are adapter details translated into declared cases.

The contract does not define a backend framework, transport library, API
gateway, schema language, or server implementation.

### Analytics, authentication, payments, files, and custom effects

These classes use the same outcome, ownership, and permission model.

- Analytics operations are normally fire-and-observe effects only when source
  handles failure/cancellation; there is no hidden best-effort side channel.
- Authentication operations return safe session state or declared failures.
  Tokens and provider assertions are opaque adapter state and never source
  values.
- Payment operations require explicit typed amount/currency or server-issued
  opaque intent references, user confirmation, and non-retry defaults. Card or
  bank secrets never enter Myelin state.
- File operations return opaque references and metadata bounded by the grant.
- Custom classes require a registered project policy and cannot claim standard
  conformance without declaring their security and redaction behavior.

Ambient time, randomness, clipboard, notifications, geolocation, camera,
microphone, Bluetooth, and similar effects are denied in 0.4 unless a later RFC
standardizes them or project policy registers a `custom` class. Their absence
is not permission to access browser globals.

## Runtime adapter protocol

A capability adapter receives:

- stable contract and operation identity;
- cloned typed input;
- an opaque invocation ID;
- an abort signal or equivalent cancellation token;
- effective non-secret grant data;
- deterministic timeout/retry instructions; and
- a completion sink that accepts exactly one declared terminal outcome.

It MUST NOT receive component private state, unrelated application state,
resolver prompts, source text, or grants for another capability.

The adapter MUST:

- validate the operation and input before external work;
- enforce the effective grant even if source/checking was compromised;
- settle at most once;
- honor cancellation when the platform supports it;
- tolerate cancellation racing with settlement;
- translate host errors into declared safe failures;
- redact diagnostics according to the contract;
- avoid invoking authored code synchronously; and
- expose a stable adapter ID/version/integrity identity.

The runtime treats duplicate settlement, undeclared failure cases, invalid
payloads, throws, and grant violations as `MYLR5001` capability-protocol
violations. It cancels the task, dispatches a redacted runtime event, and does
not execute an authored outcome branch.

## Observable ordering and traces

The conformance trace extends RFC 0002 with:

- task create/complete/cancel/suppress;
- owner source identity and opaque runtime instance identity;
- action and await-site names;
- phase begin/commit/rollback;
- adapter start/cancel/terminal outcome kind;
- retry attempt number and deterministic delay;
- queue insertion and dequeue sequence; and
- permission decision IDs.

By default the trace excludes:

- effect input and output values;
- failure payloads and provider messages;
- raw `all` keys;
- storage keys/values unless the contract marks a key name public;
- URLs beyond manifest-approved origin and operation ID;
- form values, file names, analytics properties, authentication data, payment
  data, and secrets; and
- authored invariant text.

Conformance fixtures may opt into synthetic non-sensitive payload display only
inside the test process. Production traces remain redacted.

For equal source, configuration, grant manifest, deterministic adapter script,
and external event schedule, observable state, render, event, task, and trace
order MUST be equal. Real external systems are not deterministic build inputs;
their runtime outcomes are modeled as explicit input events.

## Source maps, manifests, semantic review, and agents

### Source maps

`myelin.sources.json` advances to record:

- capability declarations and permission clauses;
- application uses, component requirements, and forwarding sites;
- effect declarations, success/failure types, sensitivity, and retryability;
- await sites, input expressions, policy/key, timeout, retry, and every outcome
  branch;
- cancellation operations and async phase invariants; and
- generated adapter registration and task/phase entity IDs where applicable.

Runtime mappings use source-derived IDs and opaque invocation/instance
segments. They MUST NOT contain effect values, raw keys, credentials, or
provider diagnostics.

### Semantic review UI

Semantic review adds first-class categories for:

- capability contract and permission changes;
- application grants and implementation binding changes;
- component requirement/forwarding changes;
- effect signature, failure, sensitivity, timeout, retry, and policy changes;
- async transaction-boundary changes;
- form/navigation/storage/network contract changes; and
- manifest/CSP impact.

Review MUST distinguish source request from effective project grant. It MUST
highlight authority increases, origin or scope broadening, new write/delete/
payment/authentication operations, retry changes, redaction changes, and
adapter identity changes as security-sensitive strict changes.

Preview uses deterministic mock adapters by default. It MUST NOT contact real
services, use developer credentials, write persistent production storage,
perform real authentication/payment, or navigate outside its sandbox.

### Agent resolution boundary

Agents and resolvers may explain a required capability, propose strict source
edits for human review, or choose among a future explicitly approved bounded
decision schema. In 0.4 they cannot:

- add or broaden a capability or permission;
- choose an adapter or grant;
- insert credentials;
- suppress an outcome branch;
- change `latest` to `all`, retry, timeout, sensitivity, or redaction;
- mark a protocol violation as success;
- call real capabilities during deterministic check/build; or
- approve their own permission proposal.

Resolution artifacts bind to capability-contract and grant-manifest digests so
an authority change makes affected approval stale.

## Security and threat analysis

### Threats addressed

**Ambient authority.** Explicit nominal requirements and forwarding prevent a
component from discovering global network, storage, navigation, identity,
payment, analytics, file, DOM, or browser APIs.

**Dependency capability smuggling.** Imports carry declarations only. The
application root and project policy must independently request, forward, bind,
and grant authority.

**Resolver escalation.** Capability declarations and grants are strict inputs
outside resolver authority.

**Origin and scope escalation.** Exact permission schemas, subset checking,
runtime enforcement, and manifest review reject broader origins, namespaces,
routes, files, events, scopes, and operations.

**Stale async writes.** Fresh-state continuation phases, explicit concurrency
policy, owner generations, teardown cancellation, and late-result suppression
prevent stale closures and removed-instance mutation.

**Exception/data leakage.** Closed safe failures, protocol-violation handling,
and default-redacted traces prevent target stacks, provider bodies, tokens, and
state values from becoming language outcomes.

**Retry abuse and duplicate side effects.** Retryability, idempotency, bounded
attempts, finite timeout, and payment/authentication restrictions prevent
silent repeated writes.

**Confused deputy adapters.** Each adapter receives only one contract's
effective grant and must enforce it independently.

**Preview/build exfiltration.** Check/build never invoke capabilities, and
review uses mock adapters under sandbox and CSP.

### Residual risks

- A malicious trusted adapter can misuse credentials or lie about enforcement.
  Projects must review adapter code/integrity and isolate it operationally.
- A granted service can return malicious but schema-valid text. Targets must
  retain ordinary escaping and safe URL/CSS rules.
- Traffic metadata may remain visible to the browser/network environment even
  when payloads are redacted.
- Browser storage is accessible to code in the same origin and is not a secret
  vault.
- CSP is defense in depth, not the capability authority model itself.
- External services can be nondeterministic, unavailable, or adversarial; the
  language guarantees handling and ordering, not service correctness.

### CSP and browser platform

The vanilla target SHOULD emit or document the narrowest CSP compatible with
the effective manifest:

- `connect-src` from granted network/authentication/payment origins;
- no `unsafe-eval`;
- no generated inline script unless target configuration deliberately hashes or
  nonces it;
- frame, form-action, image, and navigation directives derived from relevant
  grants; and
- sandbox restrictions for semantic review.

CSP MUST NOT broaden a capability grant, and a grant MUST NOT be inferred from
CSP. If deployment CSP is narrower, the operation produces a declared failure
or cancellation; if it is broader, Myelin runtime enforcement still denies
undeclared access.

## SSR, offline, and service workers

0.4 defines client runtime semantics only.

- SSR adapters may pre-render pure structure and committed initial state, but
  MUST NOT execute effects during check/build or server render unless a later
  RFC defines server capability ownership and secret handling.
- Hydration MUST preserve task absence: no suspended client task exists until a
  client action starts it.
- Offline detection is an adapter input translated into declared failures; the
  language does not standardize connectivity heuristics.
- Storage-backed offline queues, background sync, service-worker ownership,
  replay after restart, and cross-tab task transfer are deferred.
- A service worker may implement a network adapter only if runtime behavior is
  indistinguishable and the manifest names that adapter; service-worker
  lifecycle is not authored semantics.

These boundaries are explicit so implementations do not accidentally create
portable promises from one target experiment.

## Vanilla reference semantics and deterministic mocks

The vanilla runtime is the normative execution oracle. It uses browser APIs
only through compiler-owned adapters registered from trusted configuration.
Generated source contains no arbitrary adapter code string and no credentials.

The conformance harness provides a deterministic mock adapter with a scripted
sequence:

```text
expect operation orders.list
  input { cursor: none }
complete turn 3 success {
  items: [{ id: "1", title: "First" }],
  nextCursor: none,
}
```

Scripts can:

- assert typed input and effective permission identity;
- schedule success, each failure case, or cancellation;
- race cancellation against a terminal outcome;
- ignore physical cancellation to test suppression;
- schedule equal-turn completions to test launch ordering;
- trigger protocol violations;
- model retries and timeout; and
- assert the redacted trace.

Mock scripts are test inputs, not `.myl` product source or resolver decisions.
For fixed script and browser event schedule, the oracle is deterministic.

## Diagnostics

The implementation reserves these M3 checker/build codes:

| Code | Meaning |
|---|---|
| `MYL5001` | Duplicate, unknown, or invalid capability contract |
| `MYL5002` | Invalid effect class, operation signature, failure, or attribute |
| `MYL5003` | Missing, duplicate, unknown, or mismatched capability requirement/supply |
| `MYL5004` | Capability used as an ordinary value or outside an effect position |
| `MYL5005` | Missing or incompatible implementation binding |
| `MYL5006` | Permission is missing, invalid, unenforceable, or broader than source/policy |
| `MYL5007` | Unknown effect operation or wrong input type |
| `MYL5008` | Await site is malformed, duplicated, or used in an invalid context |
| `MYL5009` | Success, failure, or cancellation handling is missing or unreachable |
| `MYL5010` | Failure case handling is incomplete or names an undeclared case |
| `MYL5011` | Invalid `latest`/`all` policy or `all` key type |
| `MYL5012` | Invalid timeout, retry, retryable case, idempotency, or attempt bound |
| `MYL5013` | Async action uses an incompatible synchronous `after` invariant |
| `MYL5014` | Unknown async phase invariant target |
| `MYL5015` | Cancellation targets an unknown or foreign task slot |
| `MYL5016` | Capability reference crosses a privacy, module, or component boundary |
| `MYL5017` | Sensitive value would enter a manifest, trace, source map, event, or unsupported state position |
| `MYL5018` | Target cannot enforce the requested capability or permission |
| `MYL5019` | Capability/grant digest, adapter identity, or approval is stale |
| `MYL5020` | Effect class requires a separately granted capability |

Runtime codes are:

| Code | Meaning |
|---|---|
| `MYLR5001` | Adapter protocol violation; redacted and no source continuation |
| `MYLR5002` | Duplicate active `all` key; pre-await phase rolls back |
| `MYLR5003` | Permission enforcement denied an invocation after build |
| `MYLR5004` | Invalid terminal payload detected at runtime |
| `MYLR5005` | Structured-concurrency behavior required by the transition is not implemented by the current runtime slice |

Runtime events contain only code, capability/operation source IDs, action,
await-site, and redacted reason classification. They MUST NOT include values,
provider messages, URLs beyond safe operation identity, or credentials.

Diagnostics use the smallest establishing span and related information for the
contract, requirement, grant, adapter, or conflicting await site. CLI, checker,
formatter, language server, review UI, and build use the same stable codes.

## Normative examples

### Typed form followed by network submission

```myelin
app "Profile"
  import { ProfileForm, Profiles } from "./capabilities.myl"

  capabilities
    use profileForm: ProfileForm
    use profiles: Profiles

  state
    saving: boolean = false
    message: string = ""

  behavior
    action save
      set saving = true
      await formData = profileForm.submit({
        displayName: displayName,
        email: email,
      })
        policy latest
        outcome
          success value
            await request = profiles.update(value)
              policy latest
              timeout 10s
              retry none
              outcome
                success saved
                  set message = "Saved."
                  set saving = false
                failure
                  otherwise
                    set message = "Unable to save."
                    set saving = false
                cancelled
                  set saving = false
          failure
            case invalid details
              set message = "Correct the highlighted fields."
            finally
              set saving = false
          cancelled
            set saving = false
```

The form capability validates and returns typed values. It cannot perform the
network update. The network operation starts only after the form-success phase
commits.

### Component capability forwarding

```myelin
module
  import { Catalog } from "./catalog-capability.myl"

  export component ProductSearch
    capabilities
      require catalog: Catalog

    state
      query: string = ""
      results: list<record { id: string, name: string }> = []

    behavior
      action search
        await request = catalog.search({ query: query })
          policy latest
          timeout 5s
          retry max 1 backoff 200ms on [unavailable]
          outcome
            success value
              set results = value.items
            failure
              otherwise
                set results = []
            cancelled
              set results = []
```

```myelin
use ProductSearch search
  capability catalog = catalog
```

### Independent row saves

```myelin
action saveRow(payload: record { id: string, title: string })
  await request = tasks.save(payload)
    policy all key payload.id
    timeout 10s
    retry none
    outcome
      success saved
        set message = "Saved."
      failure
        otherwise
          set message = "One item could not be saved."
      cancelled
        set message = "Save cancelled."
```

Completions are queued and committed one at a time. Removing the owning row
component cancels its task and suppresses a late result.

### Explicit optimistic compensation

```myelin
action archive(payload: record { id: string })
  set pendingArchiveId = payload.id
  await request = tasks.archive(payload)
    policy all key payload.id
    timeout 10s
    retry none
    outcome
      success value
        set pendingArchiveId = none
      failure
        otherwise
          set pendingArchiveId =
            if pendingArchiveId == payload.id then none else pendingArchiveId
      cancelled
        set pendingArchiveId =
          if pendingArchiveId == payload.id then none else pendingArchiveId
```

The compensation checks current state rather than restoring an old snapshot.

## Invalid examples

### Ambient undeclared network

```myelin
action load
  await request = fetch("https://api.example.test/orders")
```

Invalid with `MYL5004`: effects require a declared nominal capability and
operation.

### Imported component without explicit forwarding

```myelin
use ProductSearch search
```

Invalid with `MYL5003` when `ProductSearch` requires `catalog`.

### Capability smuggled through an input

```myelin
use ProductSearch search
  input catalog = catalog
```

Invalid with `MYL5004`: capability references are not values.

### Missing cancellation

```myelin
await request = orders.list({ cursor: none })
  policy latest
  outcome
    success value
      set items = value.items
    failure
      otherwise
        set message = "Failed."
```

Invalid with `MYL5009`.

### Incomplete failure cases

```myelin
failure
  case offline
    set message = "Offline."
```

Invalid with `MYL5010` when `unauthorized` or `unavailable` is reachable.

### Implicit concurrency policy

```myelin
await request = orders.list({ cursor: none })
  outcome
    # ...
```

Invalid with `MYL5011`.

### Unsafe retry

```myelin
await payment = payments.confirm({ intent: intent })
  policy latest
  retry max 3 backoff 100ms on [provider-error]
```

Invalid with `MYL5012` unless the contract declares the operation idempotent and
the failure retryable under payment policy.

### Broad runtime origin

```myelin
effect request(input: record { url: string })
```

Invalid for `network` when `url` selects the origin or operation. The contract
must enumerate the service operation and exact origin.

### Async action with synchronous postcondition

```myelin
invariant "Save completes" after save assert after.saved
```

Invalid with `MYL5013` when `save` contains an await. Use phase invariants.

### Storing capability or task identity

```myelin
state
  service: Orders = orders
  pending: task = request
```

Invalid with `MYL5004`. Capabilities and tasks are not value types.

### Secret in analytics

```myelin
await tracked = analytics.record({
  event: "signed-in",
  token: sessionToken,
})
```

Invalid with `MYL5007` or `MYL5017`; analytics payloads are closed typed
schemas and cannot receive authentication secrets.

## Conformance requirements

Implementation is incomplete until the shared suite covers:

### Parsing, typing, formatting, and permissions

- every contract, effect class, permission, requirement, forwarding, await,
  outcome, policy, timeout, retry, cancellation, and phase-invariant form;
- exact input, success, failure, and cancellation typing;
- exhaustive failure cases and unreachable/duplicate branch diagnostics;
- capability/value namespace separation and component privacy;
- application-root grants and explicit forwarding through nested components;
- deny-by-default behavior for every standard effect class;
- origin, storage scope, route, form, file, analytics, authentication, payment,
  and custom permission subset checks;
- adapter contract/digest compatibility and stale grant detection;
- formatter idempotence and parse preservation;
- stable diagnostic codes, primary spans, and related cross-file/configuration
  locations; and
- unchanged 0.1, 0.2, and 0.3 fixtures.

### Transactions and ordering

- pre-await rollback starts no effect and emits no buffered component event;
- pre-await commit/render/event drain occurs before adapter start;
- browser and component events may commit while a task is suspended;
- success, every failure case, and cancellation resume as fresh atomic phases;
- one render per successful phase and no partial render on rollback;
- FIFO interaction with RFC 0002 component events and external action requests;
- no synchronous callback reentrancy from adapters;
- fresh committed-state reads after suspension;
- async phase invariant success/failure and invalid legacy postconditions; and
- nested sequential awaits with the documented phase order.

### Structured concurrency

- `latest` cancellation and late-result suppression, including an adapter that
  ignores abort;
- `all` independent keys, duplicate active key rollback, equal-turn launch
  ordering, and completion ordering;
- explicit cancellation;
- component/key/condition/navigation teardown cancellation;
- replacement instance isolation when source locations and keys reappear;
- exactly-once terminal continuation;
- races between timeout, cancellation, and success/failure; and
- task and adapter protocol violations with redacted runtime events.

### Standard capabilities

- forms: native submit/keyboard behavior, typed values, touched/submitting
  state, accessible associated errors, first-invalid focus, and no implicit
  network;
- navigation: typed routes/parameters, push/replace history, `popstate`
  queueing, title, focus, cancellation, and external-origin denial;
- storage: typed serialization, namespace/key/operation/quota enforcement,
  read/write/delete failure, and no secret-browser-storage claim;
- network: exact origin/operation/method enforcement, typed decoding, size
  limits, cancellation, closed failures, and retry/idempotency;
- analytics: enumerated events/properties and consent-purpose enforcement;
- authentication: opaque secrets, redirect/scope enforcement, and safe session
  values;
- payments: amount/currency/intent constraints, confirmation, no unsafe retry,
  and secret exclusion;
- files: user mediation, type/count/size bounds, opaque references, and no path
  access; and
- custom: registration, manifest classification, redaction, and fail-closed
  target support.

### Artifacts, review, tooling, and security

- canonical permission manifests with no secrets or absolute paths;
- graph/capability/grant/adapter digests in build identity;
- source maps for contracts, permissions, forwarding, awaits, branches,
  cancellation, and phase invariants;
- default-redacted traces and explicit synthetic test-only payload visibility;
- semantic review of authority increases and transaction-boundary changes;
- sandboxed previews using only deterministic mock adapters;
- CSP requirements consistent with but independent from grants;
- LSP completion, hover, definition, references, rename, and code actions for
  capability/effect symbols and exhaustive outcomes;
- agent/resolver rejection for grant or outcome manipulation;
- byte-identical clean builds for equal static inputs; and
- browser-observable vanilla tests for state, DOM, focus, history, form, task,
  event, and trace order.

An adapter that cannot enforce a permission, cancellation, late-result
suppression, atomic phase boundary, redaction rule, or browser-observable
standard-capability behavior MUST fail capability checking rather than
approximate it.

## Implementation acceptance criteria

A separate implementation series is complete only when:

1. `languageVersion: "0.4"` is explicit and earlier versions are unchanged.
2. The AST and project graph represent nominal contracts, requirements,
   forwarding, permissions, effects, outcomes, policies, and spans directly.
3. The checker enforces exhaustive outcomes, capability privacy, least
   authority, adapter compatibility, retry/timeout constraints, and target
   enforceability before generation.
4. Trusted configuration binds adapters and grants outside authored product
   semantics, with no credential leakage.
5. The vanilla runtime implements queued atomic phases, structured ownership,
   `latest`, keyed `all`, teardown cancellation, timeout/retry, and suppression.
6. Forms, navigation, storage, and network pass their complete typed reference
   semantics without backend-framework coupling.
7. Analytics, authentication, payments, files, and custom classes fail closed
   until their required policy and adapter contracts are present.
8. Manifest, source map, trace, CSP metadata, semantic review, and agent
   boundaries satisfy the security/redaction contract.
9. Deterministic mock adapters and the browser oracle cover success, every
   failure, cancellation, races, retries, timeout, protocol violations, and
   observable ordering.
10. Formatter, CLI, project-aware language server, VS Code extension, review
    UI, and examples support the accepted syntax and diagnostics.
11. Documentation marks 0.4 Current only after all required implementation and
    conformance slices land.
12. No implementation PR claims SSR effects, service-worker task persistence,
    background sync, arbitrary fetch/storage/router APIs, or other deferrals.

## Recommended implementation order

The work SHOULD land in reviewable slices without inventing temporary
semantics:

1. **Contracts and static model:** AST/parser/formatter for capability
   declarations, imports, requirements, forwarding, effect signatures,
   outcomes, policies, phase invariants, and source maps.
2. **Permission and binding checker:** trusted configuration schema, nominal
   contract digests, deny-by-default grants, subset/enforceability checks,
   stable diagnostics, and canonical manifest.
3. **Async phase runtime:** task records, queues, pre-await/continuation atomic
   phases, fresh-state reads, event interaction, redacted trace, and mock
   adapter protocol.
4. **Structured concurrency:** `latest`, keyed `all`, explicit/teardown/
   navigation cancellation, timeout, retry/idempotency, races, and suppression.
5. **Core browser capabilities:** form, navigation, storage, and network
   adapters with browser-observable conformance fixtures.
6. **High-risk and extensible classes:** analytics, authentication, payments,
   files, and registered custom policy enforcement.
7. **Product surfaces:** semantic review, preview scripts, LSP/VS Code
   intelligence, agent-resolution restrictions, examples, CSP reporting, and
   complete clean-build/browser conformance closure.

Slices 1 and 2 may merge before runtime support only if 0.4 build fails closed,
configuration rejects enabling the version, and documentation continues to
mark the semantics Proposed rather than Current.

## Alternatives considered

### JavaScript promises and `try`/`catch`

Rejected. They expose target exceptions, stack timing, arbitrary callbacks,
ambient globals, and incomplete cancellation. Closed outcomes and runtime
queues are portable and reviewable.

### Implicit global capabilities

Rejected. Global `fetch`, storage, router, analytics, authentication, and
payment objects create ambient authority and let dependencies gain effects
without application review.

### Put adapter implementation in `.myl`

Rejected. Product source should declare portable semantics and authority, not
HTTP clients, SDK initialization, credentials, database libraries, or router
implementation.

### Let project configuration define contracts

Rejected. Authors and component reviewers need stable nominal types and
operation/failure semantics in the source graph. Configuration binds and
grants; it does not redefine the authored contract.

### Treat capabilities as structural records

Rejected. Structural compatibility would allow authority smuggling through
ordinary inputs and make permission identity invisible.

### One transaction across an await

Rejected. Keeping working state open while unrelated events run would require
isolation levels, conflict detection, hidden locks, or stale snapshots. It
would also postpone rendering and externalize requests before commit.

### Automatically roll back optimistic updates

Rejected. Snapshot restoration can overwrite intervening commits. Explicit
compensation against current state is safer and reviewable.

### Resume directly in a promise callback

Rejected. It permits reentrancy and target-dependent ordering. All terminal
notifications enter the global queue.

### Default every await to `latest`

Rejected. It would silently cancel valid independent operations.

### Default every await to `all`

Rejected. It would permit duplicate submissions and stale completion races.

### Support `race` in 0.4

Rejected for the initial contract. A useful race requires multiple child
effects, winner typing, loser cancellation, permission accounting, and
deterministic equal-turn semantics. One action has one active effect, while
separate actions cover current product needs. A later RFC may add typed task
groups.

### Allow general parallel `spawn`

Rejected for 0.4. Detached or joinable child tasks require ownership trees,
resource bounds, join errors, cancellation propagation, and review UI beyond
the required M3 surface.

### Store task handles in state

Rejected. Handles would cross component identity and serialization boundaries,
enable foreign cancellation, and expose runtime scheduling as product data.

### Model cancellation as a failure case

Rejected. Cancellation is an ownership/scheduling outcome, not a service error,
and often must not show failure UI or trigger retry.

### Infer failure cases from HTTP status or SDK errors

Rejected. Transport/provider details are unstable, potentially sensitive, and
backend-specific. Contracts expose safe application-domain failures.

### General `fetch` with an origin allowlist

Rejected. Origin alone does not bound method, path, headers, body, decoder,
credentials, redirects, size, retry, or safe failure mapping.

### Backend-framework-specific forms, routing, or storage

Rejected. Myelin defines typed product behavior and observable browser
semantics. React hooks, server actions, router loaders, ORM clients, and SDK
stores are adapter choices.

### Use CSP as the permission system

Rejected. CSP is coarse, deployment-controlled, and cannot express typed
operations, storage namespaces, form semantics, analytics schemas, retries, or
component forwarding. It remains defense in depth.

## Explicit deferrals

0.4 does not define:

- parallel task groups, `race`, joins, detached tasks, background tasks, or
  streams/subscriptions;
- automatic optimistic rollback, distributed transactions, or saga syntax;
- whole-task temporal invariants or event-history queries;
- general named variants, pattern matching, opaque user-defined values, or
  capability values in ordinary data;
- package registry acquisition, remote capability packages, or package-level
  permission grants beyond RFC 0002's relative graph;
- server-executed effects, server components/actions, SSR data loaders,
  hydration of pending tasks, or backend secret injection;
- service-worker/background-sync persistence, offline mutation queues,
  cross-tab task transfer, or replay after restart;
- cross-tab storage observation, multi-key storage transactions, or schema
  migration;
- arbitrary HTTP, WebSocket, SSE, GraphQL, RPC, filesystem, clipboard,
  notifications, geolocation, media-device, Bluetooth, or DOM APIs;
- arbitrary external navigation, popup/window control, or untyped route
  strings;
- secure browser secret storage;
- provider-specific authentication/payment semantics;
- unattended payment confirmation or hidden analytics;
- locale-sensitive error formatting or automatic user-message generation;
- changing the default language version; or
- marking any M3 feature Current in this RFC pull request.

These are not implementation choices left to adapters. They remain invalid or
unsupported until a later accepted RFC defines portable semantics.
