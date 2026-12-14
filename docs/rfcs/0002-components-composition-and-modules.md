# RFC 0002: Components, composition, keyed lists, and modules

**Status:** Accepted

**Target:** Myelin language version 0.3, roadmap M2

**Issue:** [#8](https://github.com/BranonConor/myelin/issues/8)

## Summary

Myelin 0.3 adds reusable components, typed inputs and events, private local
state, named structural slots, mandatory keyed list rendering, and a static
multi-file module graph. The design extends the pure expression and atomic
action model from [RFC 0001](0001-typed-semantic-core.md) without importing a
framework lifecycle, virtual-DOM API, ambient context, or arbitrary code.

The central contracts are:

- data enters a component only through declared typed inputs;
- projected structure enters only through declared named slots;
- component-local state is private and belongs to a stable component instance;
- data leaves a component only through declared typed events;
- an emitting action and each parent event handler are separate atomic
  transactions;
- events are buffered until the emitter commits, then delivered synchronously
  in deterministic FIFO order to the direct lexical parent;
- repeated structure always declares a stable string or number key;
- local state, DOM nodes, focus, and browser-owned control state follow keyed
  identity across reorder;
- component and module dependencies are explicit, static, acyclic, and bound
  into the project source-graph identity; and
- imported design-system components gain no parent state, resolver authority,
  capability, or package privilege.

This RFC becomes the accepted language contract when its pull request is
merged. Acceptance does not make the features Current. The parser, checker,
compiler, vanilla runtime, review model, formatter, language server, examples,
and conformance suite must land in a separate implementation change before the
specification may mark 0.3 Current.

## Motivation

Language version 0.2 can express one application-level semantic tree, pure
derived values, structural conditions, and atomic synchronous actions. It
cannot define a reusable semantic unit, preserve per-item local state through a
reorder, project caller-owned content, or compile a transitive source graph.

M2 must add those abilities while preserving Myelin's existing boundaries:

- authored semantics remain independent of React, Vue, Svelte, Web Components,
  or any other framework;
- component reuse cannot create ambient access to parent state;
- target reconciliation details cannot become observable language semantics;
- action rollback and invariant boundaries remain precise;
- repeated stateful UI cannot silently use array position as identity;
- generated output remains deterministic and source-mapped;
- review continues to operate on Myelin semantics rather than generated code;
  and
- async effects and capability grants remain deferred to the capability RFC
  tracked by issue #6.

## Language version and compatibility

Projects opt into this RFC with `languageVersion: "0.3"` in Myelin
configuration. Omitted `languageVersion` continues to mean `"0.1"` until a
separate governance decision changes the default.

Version 0.3 is a strict superset of accepted 0.2 source except where a 0.3
module contains `module` rather than `app`. Existing 0.1 and 0.2 applications
remain single-file programs and retain their existing semantics.

The compiler MUST NOT:

- infer a component from an ordinary `group`;
- convert repeated authored elements into an unkeyed loop;
- infer an event from a child action or DOM event;
- treat an imported name as ambient or globally visible;
- preserve local state by source position when a key changes; or
- select 0.3 automatically because an import or component-like identifier is
  present.

There is no source-compatible automatic rewrite from duplicated structure to a
component because input ownership, event boundaries, slots, and keys require
author intent.

## Source forms

### Application entry file

An application entry keeps the existing `app` root:

```myelin
app "Tasks"
  import { TaskList } from "./task-list.myl"

  structure
    screen home
      use TaskList tasks
        input items = tasks
        on select action selectTask

  state
    tasks: list<record { id: string, title: string }> = [
      { id: "a", title: "Write RFC" },
      { id: "b", title: "Review semantics" },
    ]
    selectedId: string? = none

  behavior
    action selectTask(payload: record { id: string })
      set selectedId = payload.id
```

An entry file MAY declare private components in addition to application
declarations. It MUST NOT export names.

### Module file

A non-entry source file begins with `module` and contains imports and component
declarations:

```myelin
module
  import { TaskRow } from "./task-row.myl"

  export component TaskList
    inputs
      items: list<record { id: string, title: string }>

    events
      select: record { id: string }

    structure
      list rows
        for task in items key task.id
          use TaskRow row
            input task = task
            on select action forwardSelection

    behavior
      action forwardSelection(payload: record { id: string })
        emit select = payload
```

`module` has no runtime initialization behavior. Loading a module parses,
resolves, and checks declarations only.

### Import grammar

The proposed import grammar is:

```text
ImportDeclaration ::= "import" "{" ImportItem ("," ImportItem)* ","? "}"
                      "from" String
ImportItem        ::= Identifier ("as" Identifier)?
```

Imports MUST appear before non-import declarations in their root. Imports are
explicit and named; wildcard, side-effect-only, dynamic, conditional, and
computed imports are invalid.

Version 0.3 accepts only relative specifiers beginning with `./` or `../` and
ending in `.myl`. Absolute paths, URLs, bare package names, directory probing,
extension inference, and filesystem search paths are invalid. This deliberately
defines deterministic local module resolution without pretending to define a
registry or package manager.

An import resolves relative to the importing file after lexical path
normalization. Resolution MUST:

- use `/` as the canonical manifest and graph separator;
- reject a path that escapes the configured project root;
- reject symlink traversal outside the project root;
- require the exact authored file name and case;
- reject two canonical module identities that differ only by filesystem case;
  and
- avoid `index.myl`, extension, or directory fallback probing.

### Exports

Version 0.3 exports components by placing `export` before `component`:

```myelin
export component PrimaryButton
  # ...
```

Only top-level module components may be exported. Application declarations,
state, actions, derived values, individual tokens, and component internals
cannot be exported in 0.3. Named type aliases, token packages, capability
contracts, re-exports, and package entry manifests require later RFCs.

This narrow export surface is intentional: it supplies the composition model
needed by M2 without inventing incomplete type, token, or capability package
systems.

## Components

### Declaration grammar

The component declaration grammar is:

```text
ComponentDeclaration ::= ("export")? "component" Identifier NEWLINE INDENT
                         ComponentMember* DEDENT
ComponentMember      ::= InputsBlock
                       | SlotsBlock
                       | EventsBlock
                       | StateBlock
                       | DerivedBlock
                       | StructureBlock
                       | BehaviorBlock
                       | InvariantDeclaration
                       | AccessibilityBlock
```

Each component MUST contain exactly one `structure` block. `inputs`, `slots`,
`events`, and `accessibility` are optional. Existing state, derived, structure,
behavior, and invariant blocks retain their 0.2 meaning except that their names
and runtime state are scoped to one component instance.

`feel` and `prefer` remain application-level soft intent in 0.3. A reusable
component cannot carry unresolved soft intent into every consumer or grant a
resolver authority over consumer composition.

`responsive` and `design` remain application-level in 0.3. Application
responsive rules cannot reach component-private structural IDs, and a
component cannot inject or override consumer tokens. Component-scoped
environment queries and token contracts require later RFCs.

### Inputs

Inputs use the 0.2 type and expression grammar:

```myelin
component Notice
  inputs
    message: string
    tone: string = "neutral"
    dismissible: boolean = false
```

An input without a default is required. An input with a default is optional at
the use site. Defaults MUST be compile-time evaluable under the RFC 0001 rules:
they may use literals and pure standard functions over literals, but cannot
reference another input, state, derived value, environment input, or
capability.

Inputs are immutable inside the component. They are in lexical scope for local
state initialization, derived values, bindings, conditions, loop expressions,
action expressions, invariants, and emitted payloads.

The parent evaluates each supplied input expression in the parent's lexical
scope. Evaluation is left-to-right in source order. A failure prevents creation
or update of that component instance under the same rollback rules as any
other view-expression failure.

Input values are structural immutable values. Passing a list or record does not
give the child a mutable reference to parent state.

### Local state and derived values

Component `state` is private to one component instance:

```myelin
component Disclosure
  inputs
    initiallyOpen: boolean = false

  state
    open: boolean = initiallyOpen

  derived
    label: string = if open then "Collapse" else "Expand"
```

Unlike application state initialization in 0.2, a component state initializer
MAY reference resolved component inputs. It MUST NOT reference another state
name or derived value. All initializers are evaluated from the complete input
set before the instance becomes observable.

An input update does not rerun local state initialization. Derived values and
view expressions observe the new input and current local state on the next
render evaluation.

Parent source cannot name child state, derived values, actions, element IDs, or
invariants. Child source cannot name parent state, derived values, actions, or
element IDs. An undeclared cross-boundary reference is an ordinary lexical name
resolution error, not a dynamic lookup.

### Structure root

A component structure MUST contain exactly one top-level authored element.
That root may contain conditions, loops, component uses, and slot outlets.
Requiring one semantic root gives every instance a stable accessibility,
focus-repair, source-mapping, and DOM reconciliation boundary without adding a
target-specific fragment concept.

The root itself cannot be a condition, loop, component use, or slot outlet.
Wrapper-free components and keyed fragments are deferred.

Element IDs are unique within their lexical template, not across all runtime
instances. The generated target MUST scope target IDs by component instance.
An authored component element ID is never emitted as a globally reusable HTML
`id` without deterministic instance qualification.

### Component accessibility contract

A component MAY contain one `accessibility` block. In 0.3 that block accepts
`require` declarations but MUST NOT contain `standard`; the application owns
the single target accessibility standard.

Component requirements are reusable obligations. The checker evaluates every
component instance after inputs and slot projection, using the same versioned
rule catalog as application structure. Requirements proven by the component's
own structure are recorded once at the declaration and linked to every use.
Requirements that depend on projected content are checked against each fill.
If the current catalog cannot prove an obligation, the manifest and semantic
review MUST report an explicit evidence obligation rather than success.

Application and reachable component requirement names are combined as a sorted,
deduplicated set in the manifest, while source mappings retain every declaring
component and use site. A component cannot weaken or remove an application
requirement.

### Component use

Components are instantiated with `use`:

```myelin
use Notice saveNotice
  input message = statusMessage
  input dismissible = true
  on dismiss action clearNotice
  slot actions
    button retry "Retry" action retrySave
```

The grammar is:

```text
ComponentUse ::= "use" Identifier Identifier NEWLINE
                 INDENT UseMember* DEDENT
UseMember    ::= "input" Identifier "=" Expression
               | "on" Identifier "action" Identifier
               | SlotFill
SlotFill     ::= "slot" Identifier NEWLINE INDENT StructuralNode+ DEDENT
```

The first identifier is a locally declared or explicitly imported component.
The second is a lexical use-site ID. Use-site IDs are unique among element,
component-use, condition-owned, and loop-owned structural IDs in the containing
template.

All required inputs MUST be supplied exactly once. Optional inputs may be
omitted and then use their declaration default. Unknown, duplicate, or
ill-typed inputs are errors.

An imported and a locally declared component cannot share the same local name.
Aliases resolve the conflict explicitly.

### Component instance identity

A runtime component instance identity is the tuple:

1. the containing application instance;
2. each enclosing component instance identity;
3. the component use-site's source identity; and
4. each enclosing loop key in lexical order.

Source identity includes canonical module path and source span identity, not a
generated DOM position.

For a use site outside a loop, the identity remains stable while all enclosing
conditions remain present. For a use site inside loops, the identity follows
the complete enclosing key tuple across reorder.

Changing an input does not change instance identity. Changing a key, removing a
conditional branch, removing an item, or tearing down an ancestor destroys the
instance. If the same key or condition later reappears, it creates a new
instance with freshly evaluated local state.

### Initialization and teardown

Initialization occurs exactly once for a newly present identity:

1. evaluate and type-check supplied inputs or defaults;
2. evaluate local state initializers in declaration order from inputs only;
3. evaluate derived values, structure, slot placement, and invariants;
4. check component `always` invariants;
5. create the semantic and target nodes; and
6. make the instance observable in the committed render.

There are no authored mount, update, unmount, destructor, or after-render hooks.
Initialization cannot emit events or perform effects.

Teardown synchronously discards local state and target-owned identity when the
instance leaves the committed semantic tree. Teardown runs no authored code and
emits no event. Future capabilities MUST define their own cancellation behavior
rather than relying on a hidden lifecycle hook.

Nested component initialization proceeds parent before child for input
evaluation, then depth-first in structural source order for child creation.
Teardown proceeds depth-first child before parent. These orders exist for
deterministic diagnostics, source tracing, and future resource integration;
authored 0.3 code cannot observe lifecycle execution.

### Composition cycles

The checker constructs a component-use graph after import resolution. Direct or
indirect recursive component composition is invalid, even when recursion is
under a condition or loop. Myelin 0.3 has no recursion bound or lazy component
contract, so accepting recursive declarations would make finite compilation
and initialization target-dependent.

## Slots and content projection

### Slot declarations

Slots are named structural insertion points:

```myelin
component Panel
  slots
    heading: structure one
    body: structure many
    actions: structure optional

  structure
    section panel
      slot heading
      slot body
      group actions
        slot actions
```

The grammar is:

```text
SlotDeclaration ::= Identifier ":" "structure"
                    ("one" | "optional" | "many")
SlotOutlet      ::= "slot" Identifier
```

Version 0.3 defines one slot content type, `structure`. It is distinct from
source value types and accepts structural nodes rather than runtime values.
Target-specific DOM nodes, HTML strings, text callbacks, and arbitrary render
functions are not slot values.

Cardinality applies to the number of top-level projected structural nodes:

- `one` requires exactly one;
- `optional` accepts zero or one; and
- `many` accepts zero or more.

Every declared slot MUST have exactly one outlet in the component structure.
Every fill MUST name a declared slot. A use site may contain at most one fill
block per slot; the block's top-level node count is checked against cardinality.
An omitted `one` slot is an error. An omitted `optional` or `many` slot
contributes no nodes.

Slot outlet fallback content is not part of 0.3. Authors express fallback by
using an optional input and a component-owned condition, or by requiring the
caller to supply content. This avoids two simultaneous ownership scopes inside
one outlet.

### Lexical ownership

Projected nodes retain the caller's lexical scope, action resolution, component
ownership, and source mapping. The receiving component chooses placement but
cannot inspect, rename, duplicate, conditionally evaluate, or mutate the slot
content.

The slot receiver's local state and inputs are not visible to projected source.
Projected source cannot access the receiver's private names. To influence slot
content, the receiver emits an event and the caller updates ordinary parent
state or inputs.

Projected nodes receive identity from their caller-owned source identity plus
the component instance and enclosing loop keys at the use site. Moving a slot
outlet in a later source revision changes generated structure but does not
grant the component a new state ownership boundary.

### Accessibility obligations

A component's accessibility contract is checked over its own structure plus the
declared slot shape. Requirements that depend on projected content MUST be
expressed as statically checkable slot obligations when the accessibility
catalog gains that feature, or as explicit evidence obligations.

Version 0.3 MUST NOT claim that arbitrary `structure` slot content satisfies a
heading, label, landmark, accessible-name, or keyboard requirement. The checker
continues to enforce all rules it can prove after projection and reports
unproven requirements rather than assuming success.

## Events

### Event declarations and emission

Components declare outbound events:

```myelin
component TaskRow
  inputs
    task: record { id: string, title: string }

  events
    select: record { id: string }
    dismiss

  behavior
    action choose
      emit select = { id: task.id }

    action close
      emit dismiss
```

The grammar is:

```text
EventDeclaration ::= Identifier (":" Type)?
EmitOperation     ::= "emit" Identifier ("=" Expression)?
```

An event without a declared payload type carries no payload. A typed event
requires exactly one expression assignable to its declared type. A payloadless
event rejects an expression.

`emit` is valid only inside a component action. The event name must be declared
by that component. Payload evaluation occurs at the operation's source-order
position against the action's current working local state and current inputs.

### Parent handlers

A parent handles an event by wiring it to an action at the component use site:

```myelin
use TaskRow row
  input task = task
  on select action selectTask
  on dismiss action removeTask

state
  removed: boolean = false

behavior
  action selectTask(payload: record { id: string })
    set selectedId = payload.id

  action removeTask
    set removed = true
```

An action accepts either no parameter or one typed event parameter:

```text
ActionDeclaration ::= "action" Identifier
                      ("(" Identifier ":" Type ")")?
                      Guard? NEWLINE INDENT Operation+ DEDENT
```

The parameter is immutable and is in scope for the guard, operations, derived
evaluation triggered by the action, and applicable `after` invariants through
the ordinary `before` and `after` snapshots. It is not stored automatically.

A payloadless event requires a parameterless handler. A typed event requires
one parameter of exactly the event payload type. Version 0.3 does not use
variance or structural width subtyping for event handlers.

Handlers are optional. An unwired event is still a valid declared output and is
discarded after it is recorded by the conformance trace. A use site may wire an
event at most once.

### Transaction and delivery ordering

RFC 0001's atomic action transaction remains the unit of rollback and render.
Event delivery does not merge child and parent state into one transaction.

For an emitting action:

1. Capture the emitter's `before` snapshot and create its working local state.
2. Execute operations in source order.
3. When an `emit` operation is reached, evaluate its payload immediately and
   append the event to the action's private event buffer. Do not invoke the
   parent yet.
4. Evaluate derived values, structure, inputs passed to children, keys, and
   applicable emitter invariants against the completed working state.
5. On evaluation or invariant failure, discard the working state and the entire
   event buffer. No parent handler runs.
6. On success, commit emitter state and apply its one final render observation,
   including focus repair.
7. Append the committed buffered events in emit source order to the one global
   event-delivery queue for the originating browser-listener turn.
8. Dequeue events FIFO. For each event, start the wired direct-parent handler as
   a new ordinary action transaction. That handler commits or rolls back
   independently and performs its own final render.
9. Events emitted by a handler are appended to that same global FIFO queue
   after events already waiting. The queue is shared across the complete
   component tree, not allocated per component instance.
10. Drain the queue before returning from the originating browser listener.
11. Only then begin external reentrant action invocations queued under RFC
    0001's FIFO rule.

Consequences:

- the parent handler always observes the child event only after the child has
  committed;
- a parent handler failure does not roll back the already committed child;
- an emitter failure delivers no event;
- multiple emits preserve source order;
- each successful action has exactly one final render, so an event cascade may
  have multiple deterministic action/render boundaries;
- there is no authored observation of another action's working state; and
- runtime invariant and evaluation-failure events retain their RFC 0001 order
  at the transaction that failed.

Component events travel only to the explicitly wired direct lexical parent.
They do not bubble through component ancestors, target DOM ancestors, or slot
receivers. A parent component may explicitly re-emit an event, which creates a
new declared event and preserves auditability.

Events cannot be cancelled, prevented, stopped, awaited, or handled
asynchronously in 0.3. There is no return value from a handler to the emitter.

### Event direction prevents synchronous cycles

Authored component events move only from a child instance to its direct parent,
and actions cannot imperatively invoke child actions. Explicit re-emission
continues only toward ancestors. A finite component tree therefore has a finite
synchronous event path without an arbitrary runtime delivery limit.

Async capability results, downward commands, subscriptions, and external event
streams remain outside this RFC.

## Conditions and keyed lists

### Conditions

RFC 0001 `when` and `unless` blocks are valid in component structure. Their DOM
absence and focus-repair rules are unchanged.

If a condition removes a component use, that component instance is torn down.
If the branch later reappears, local state is reinitialized even when all input
values are equal to the prior instance.

### List grammar

Repeated structure uses:

```myelin
for task in tasks key task.id
  use TaskRow row
    input task = task
    on select action selectTask
```

The grammar is:

```text
ForDeclaration ::= "for" Identifier "in" Expression
                   "key" Expression NEWLINE
                   INDENT StructuralNode DEDENT
```

The source expression MUST have type `list<T>`. The item binding has type `T`
and is in scope only for the key expression and loop body. Version 0.3 exposes
no index binding.

The loop body MUST contain exactly one top-level structural node. This node may
be an element or component use. Conditions, nested loops, and slot fills may
appear beneath that root. Multi-root keyed fragments and dedicated empty-state
syntax are deferred.

Authors express an empty state with an ordinary condition:

```myelin
when length(tasks) == 0
  text empty "No tasks"
```

### Key contract

Every loop has an explicit key. The key expression:

- MUST have non-optional type `string` or `number`;
- MUST be pure;
- MAY reference the item binding, enclosing inputs, state, derived values, and
  outer loop bindings;
- MUST NOT reference target state, time, randomness, capabilities, or an index;
  and
- MUST evaluate to a finite number when numeric.

Keys are compared by type and value under RFC 0001 structural scalar equality.
The string key `"1"` and number key `1` are distinct.

Keys MUST be unique among siblings produced by one loop instance in one render.
A compile-time duplicate in a constant list is a checker error. A duplicate discovered during initialization prevents the first interactive
render and dispatches `myelin:evaluation-failure` with
`{ code: "MYLR4001", action: "initialize" }`. A duplicate discovered while
evaluating an action's final view is a view-evaluation failure: the complete
action rolls back, the previous DOM and state remain observable, buffered
events are discarded, and `myelin:evaluation-failure` is dispatched with
`{ code: "MYLR4001", action: <action name> }`.

The runtime MUST NOT silently keep the first item, keep the last item, append an
occurrence counter, or fall back to index identity.

### Identity-preserving reconciliation

For one loop instance, the item key determines the identity of the loop body
root and all nested component instances. On a committed render:

- a retained key reuses its semantic item identity;
- a moved key moves existing target nodes rather than recreating them;
- a removed key tears down its component instances and removes its nodes;
- a new key initializes new component instances and creates new nodes; and
- a changed key is exactly one removal plus one insertion.

The vanilla target MUST preserve the actual DOM node objects for retained keyed
nodes wherever the semantic node remains the same. Replacing markup with
equivalent new nodes is non-conforming because browser identity is observable.

For retained keyed nodes, reconciliation preserves:

- component local state;
- DOM node identity;
- current focus on the same node;
- text selection and editing selection where the browser exposes them;
- browser-owned input value, checkedness, validity, autofill, and form-control
  state not controlled by a Myelin binding;
- native disclosure or media state not explicitly controlled by Myelin; and
- accessibility object continuity to the extent exposed by the browser.

The semantic and accessibility-tree order after reconciliation MUST match the
new list order. Focused retained nodes stay focused after a move. If the
focused keyed node is removed, RFC 0001 focus repair applies after commit:
focus moves to the nearest still-present focusable ancestor, otherwise the
programmatically focusable application root.

Myelin 0.3 does not add form value bindings or submission semantics. The
identity rule protects browser-owned form state now and becomes a required
foundation for the later form RFC; it is not a claim that forms are otherwise
implemented.

## Name resolution and privacy

### Namespaces

Version 0.3 has these static namespaces:

- module component names;
- component value names: inputs, local state, derived values, action
  parameters, and loop item bindings;
- component actions;
- component events;
- component slots; and
- structural IDs within one application or component template.

An import introduces a component name into the importing module component
namespace. A local component and import cannot introduce the same local name.
Two imports with the same exported name require explicit aliases.

Inputs, local state, and derived values share one component value namespace and
must be unique. An action parameter or loop item binding MUST NOT shadow any
visible input, state, derived, action parameter, or outer loop binding.
Disallowing shadowing keeps review and source mapping unambiguous.

Actions, events, slots, and structural IDs each have separate namespaces, but
the checker MUST still produce an actionable diagnostic when the same spelling
is likely to confuse wiring.

### Resolution order

At a component use, a component name resolves:

1. to a component declared in the same file; otherwise
2. to one explicitly imported local name; otherwise
3. it is unknown.

There is no prelude of components, implicit global design system, filesystem
search, or target-provided component namespace.

Expression names resolve from innermost loop binding or action parameter to the
component's input/state/derived namespace. Projected slot source resolves in
the caller's scope, not the receiver's.

### Private boundaries

No syntax exists for:

- `parent`, `children`, `owner`, or ancestor state lookup;
- accessing a component instance by structural ID;
- calling another component's action;
- reading another component's local state or derived values;
- reflecting over inputs, slots, events, or child instances; or
- selecting target DOM nodes.

Targets MUST NOT expose one of these operations as an adapter extension while
claiming 0.3 conformance.

## Module and project graph

### Graph construction

Compilation begins from each configured application entry. The compiler parses
imports recursively and constructs one directed graph whose nodes are canonical
project-relative `.myl` paths and whose edges point from importer to imported
module.

An application entry cannot be imported. A module cannot contain `app`.
Every reachable file is parsed and checked exactly once per project
compilation, even when imported by multiple modules.

The graph MUST be acyclic in 0.3. There are no type-only imports, lazy imports,
or safe cycle exemptions. A cycle diagnostic reports the complete canonical
cycle path, beginning with the lexicographically smallest path in the cycle for
deterministic presentation.

Unreachable `.myl` files do not affect that entry's build identity. A project
tool MAY check all configured roots, but it MUST distinguish unreachable-file
diagnostics from an entry build.

### Deterministic compilation order

After graph validation, modules are checked in dependency-first topological
order. When multiple modules are ready, canonical path byte order breaks ties.
Declarations within a module retain source order.

Diagnostics are emitted in deterministic order by canonical file path, start
offset, severity, code, and message. Filesystem enumeration order cannot affect
the graph, diagnostics, manifests, or generated bytes.

The compiler MUST reject:

- a missing module;
- an import of a non-exported or unknown component;
- duplicate local import names;
- duplicate exports;
- import cycles;
- an import that resolves outside the project root;
- canonical path or case collisions;
- multiple reachable `app` roots; and
- a module graph that changes during one compilation.

A compiler SHOULD read each source once or verify its digest before generation
to detect concurrent changes rather than producing a mixed graph.

### Source graph identity

The canonical source graph record contains:

```text
{
  entry: <canonical entry path>,
  modules: [
    {
      path: <canonical project-relative path>,
      sourceHash: <hash of exact source bytes>,
      imports: [
        {
          specifier: <authored string>,
          resolvedPath: <canonical project-relative path>,
          names: [{ exported: <name>, local: <name> }]
        }
      ]
    }
  ]
}
```

`modules` are sorted by canonical path. Each module's imports retain source
order. The graph hash is the compiler-standard hash of the canonical
serialization of this record.

The exact source bytes, not formatter-normalized text, remain the source hash
input. Canonical formatting is recommended but is not a hidden build rewrite.

The build manifest MUST record the entry path, graph hash, and sorted
path/source-hash list. The target configuration hash and compiler/backend
identity remain separate inputs.

### Resolution artifact binding

The current lock schema v1 binds to one source file and cannot safely approve a
transitive component graph. A 0.3 program with soft intent therefore requires
lock schema v2 with at least:

```text
{
  lockVersion: 2,
  entryFile: <canonical entry path>,
  sourceGraphHash: <graph hash>,
  sources: [{ path: <canonical path>, sourceHash: <hash> }],
  resolver: { id: <string>, version: <string> },
  decisions: [...]
}
```

Soft intent remains entry-application-only in 0.3, but imported strict source
is part of the resolver context and approval boundary. Any reachable source
change makes the lock stale. Decision IDs are qualified by canonical source
path, for example `app.myl#soft-1`.

This is the minimum M2 graph binding. Reviewer identity, signatures, selective
staleness, policy attestations, and richer provenance remain M4 work. The
implementation MUST NOT present lock v2 as solving those approval questions.

Applications with no soft intent require no lock, but their manifest still
records the complete graph identity.

### Package-boundary direction

Version 0.3 does not fetch packages or resolve bare package specifiers. It does,
however, fix the composition direction that a later package resolver MUST
preserve:

- an application or higher-level component imports a dependency;
- an imported dependency cannot import through the consumer's project root or
  refer back to consumer modules;
- a package-relative import cannot escape its package root;
- dependencies do not receive consumer tokens, soft intent, state,
  capabilities, or configuration implicitly; and
- package acquisition, versions, integrity, and dependency locks are explicit
  build inputs before bare package imports can become portable.

A local `vendor/` tree may be used in 0.3 only through ordinary relative
imports, remains part of the project source graph, and receives no special
package semantics.

Registry selection, package publication, semver selection, remote fetching,
and a package lock format remain deferred. The proposed direction prevents a
future design-system package from reaching upward into an application even
before those mechanisms exist.

## Design systems and capability boundaries

A 0.3 design system is a set of ordinary exported components composed through
typed inputs, structural slots, and typed events. It may:

- own private synchronous local state;
- enforce component-local invariants;
- provide semantic structure and reusable accessibility obligations;
- project caller-owned structure through declared slots; and
- expose interaction as typed events.

It may not:

- read or mutate application state;
- import application modules;
- inject global state, actions, tokens, soft intent, or resolver decisions;
- declare component-local design tokens or target application-responsive rules;
- request network, storage, navigation, time, randomness, or DOM access;
- receive an undeclared capability through an ordinary record or string input;
  or
- hide an effect behind initialization, teardown, input evaluation, or a
  target adapter.

Capabilities remain nominal, permissioned interfaces for a later RFC. They are
not ordinary structural records and cannot be simulated by component inputs.
When capability composition is added, grants MUST originate at the application
composition root and flow explicitly down a checked boundary. Importing a
component or package MUST never grant a capability.

This RFC therefore enables synchronous reusable design-system composition
without pulling issue #6's async outcomes, cancellation, permissions, forms,
navigation, storage, or network semantics into M2 implementation scope.

## Vanilla reference semantics

### Runtime representation

The vanilla target is the normative oracle. It MUST compile components into
browser primitives without requiring Custom Elements, Shadow DOM, a framework
runtime, or authored JavaScript.

The target MAY choose generated functions, templates, or internal records, but
the following are semantic:

- input evaluation and local-state privacy;
- component instance identity;
- initialization and teardown conditions;
- separate atomic transactions for emitters and handlers;
- FIFO event delivery;
- structural slot placement;
- keyed DOM node reuse and order;
- focus and browser-owned control identity preservation;
- accessibility-tree results; and
- deterministic source and manifest identity.

Whether the implementation uses a virtual DOM is not observable and cannot be
required by an adapter.

### Reconciliation

The vanilla runtime maintains an internal identity map for component instances
and keyed structural roots. It reconciles from the previous committed semantic
tree to the next evaluated tree.

It MUST update existing nodes in place when their semantic identity is retained.
It MUST NOT use `innerHTML` replacement for a retained keyed subtree when that
would replace DOM objects or browser-owned state. It MAY replace a node when
the semantic node kind itself changes through a future accepted feature; 0.3
source has no runtime component-type switch.

### Runtime observation and errors

The existing application state dataset remains a prototype observation surface.
For 0.3 it MUST NOT expose private component local state or event payloads.

Conformance tooling MAY enable a compiler-owned test trace containing:

- stable source-derived component declaration and use-site IDs;
- opaque runtime instance IDs derived from source identity and keys;
- action and event names;
- transaction begin/commit/rollback boundaries; and
- keyed create/move/retain/remove operations.

The trace MUST redact input values, state values, event payloads, and authored
invariant text by default. It is an oracle surface, not an application API.

Runtime duplicate keys use `MYLR4001` as defined above. Other expression and
invariant failures reuse RFC 0001 runtime contracts. A target-language
exception, partial render, silent remount, or console message alone is not a
conforming failure behavior.

### Source mapping

`myelin.sources.json` advances to a graph-aware version and records:

- every reachable canonical source path and source hash;
- component declarations, inputs, slots, events, state, derived values,
  actions, invariants, and structure spans;
- component use sites and their input/event/slot wiring spans;
- loops and key-expression spans;
- imports, exports, and resolved module edges; and
- generated artifact ranges or stable generated entity IDs where applicable.

Runtime instance paths are represented as templates containing source use-site
IDs and opaque key segments. Raw user key values SHOULD NOT be copied into
public HTML attributes or logs because keys may contain sensitive data. The
runtime may use an internal canonical key encoding.

Generated HTML attributes used for preview selection MUST identify source
entities and opaque instance identities, not expose private state or event
payloads.

## Semantic review and preview

The semantic review model advances to represent the project graph rather than
two isolated files.

Review categories MUST include:

- module/import/export changes;
- component declaration and contract changes;
- component use and input wiring changes;
- slot declaration, outlet, and fill changes;
- event declaration, emission, and handler wiring changes;
- local state, derived, action, and invariant changes scoped by component;
- loop source and key changes; and
- application-level structure, state, behavior, accessibility, responsive,
  token, and soft-intent changes.

A component contract change is not summarized as an arbitrary structure diff.
Review must distinguish:

- adding or removing a required input;
- changing an input default or type;
- changing slot cardinality;
- adding, removing, or changing an event payload;
- changing a key expression; and
- changing local-state initialization.

The relationship view adds nodes for modules, components, component instances
or use sites, inputs, events, slots, actions, and state. Edges include imports,
uses, supplies input, fills slot, handles event, emits event, reads, and writes.

Preview selection maps an instantiated node back to both:

- the component declaration source; and
- the caller use site, slot fill, and loop/key source that produced the
  instance.

The preview MAY show opaque key/instance IDs and transaction order. It MUST NOT
show private component state or event payload values by default. Review of two
projects with different graph hashes must identify added, removed, and changed
modules before presenting lower-level semantic changes.

## Formatter and language-server requirements

### Canonical formatting

The formatter uses:

- one space within import braces only between syntax tokens, producing
  `import { A, B as C } from "./module.myl"`;
- one import item per source-authored sequence, preserving import declaration
  order and attached comments rather than sorting code;
- one space around `=`, after commas, and around `in` and `key`;
- existing canonical type and expression formatting;
- two-space indentation for component blocks, use members, slot fills, and loop
  bodies; and
- no trailing colon on any block header.

The formatter MUST be idempotent and preserve the parsed module graph,
component contracts, event order, slot node order, and expression trees. It
MUST NOT reorder imports, inputs, events, slots, operations, emitted events, or
projected nodes.

### Project-aware language service

The language server must become project-aware for 0.3 and use the same module
resolver and checker as the CLI. Required authoring behavior includes:

- diagnostics for missing modules/exports, cycles, boundary escapes, and case
  collisions;
- completion for imported and local components;
- context-aware completion for required/optional inputs, slots, and events;
- completion and hover for loop item types and key requirements;
- go-to-definition for imports, component uses, event declarations/handlers,
  slot declarations/outlets/fills, and action wiring;
- find-references across the project graph;
- rename that updates explicit imports and uses without changing unrelated
  lexical names;
- signature help or equivalent hover for component contracts and event
  payloads;
- source ranges and stable codes identical to CLI diagnostics; and
- invalidation of dependents when a module contract changes.

An editor MAY open a single file outside a configured project, but unresolved
imports and project-only checks must be reported as unavailable rather than
silently treated as valid.

## Diagnostics

The implementation reserves these stable M2 checker codes:

| Code | Meaning |
|---|---|
| `MYL4001` | Duplicate component declaration or export |
| `MYL4002` | Unknown component name |
| `MYL4003` | Missing required component input |
| `MYL4004` | Unknown or duplicate component input |
| `MYL4005` | Component input expression has the wrong type |
| `MYL4006` | Component input default is not compile-time evaluable or has the wrong type |
| `MYL4007` | Slot is missing, unknown, duplicated, or violates cardinality |
| `MYL4008` | Slot declaration has no unique outlet or uses an unsupported content type |
| `MYL4009` | Event handler is unknown, duplicated, or wired to an undeclared event |
| `MYL4010` | Event payload and handler parameter signatures do not match |
| `MYL4011` | `emit` names an undeclared event or supplies an invalid payload |
| `MYL4012` | Action parameter is invalid outside typed event handling |
| `MYL4013` | Component structure does not have exactly one authored element root |
| `MYL4014` | Component composition cycle |
| `MYL4015` | Loop source is not a list |
| `MYL4016` | Loop is missing a key or key type is not non-optional string/number |
| `MYL4017` | Loop body does not contain exactly one structural root |
| `MYL4018` | Duplicate key is provable at check time |
| `MYL4019` | Duplicate structural or use-site ID in one template |
| `MYL4020` | Invalid import syntax or non-portable module specifier |
| `MYL4021` | Imported module is missing or has the wrong root kind |
| `MYL4022` | Imported name is not exported |
| `MYL4023` | Duplicate or conflicting local import name |
| `MYL4024` | Module import cycle |
| `MYL4025` | Import escapes the project boundary or traverses an invalid symlink |
| `MYL4026` | Canonical module path or filesystem case collision |
| `MYL4027` | Entry/module graph contains an invalid application root |
| `MYL4028` | Name shadows or crosses a component privacy boundary |
| `MYL4029` | Component attempts to use an undeclared or unavailable capability |
| `MYL4030` | Resolution lock is not graph-bound or is stale for the source graph |

Existing RFC 0001 codes continue to apply to expression, type, optional,
derived-cycle, invariant, and view-binding failures within components.

Every diagnostic MUST span the smallest token or clause establishing the error.
Cross-file diagnostics SHOULD include related information pointing to the
declaration, export, import, opposing duplicate, or cycle edge.

Runtime code `MYLR4001` identifies duplicate sibling keys. It is reported
through the existing redacted `myelin:evaluation-failure` event contract.

## Normative examples

### Reusable disclosure with an optional slot

```myelin
module
  export component Disclosure
    inputs
      label: string
      initiallyOpen: boolean = false

    slots
      body: structure many
      actions: structure optional

    events
      changed: record { open: boolean }

    state
      open: boolean = initiallyOpen

    structure
      section disclosure
        button toggle content = label action toggleOpen
        when open
          group body
            slot body
          group actions
            slot actions

    behavior
      action toggleOpen
        toggle open
        emit changed = { open: open }

    invariant "Closed disclosure is a valid state" always assert
      open == true or open == false
```

The `emit` payload observes the toggled working state. It is delivered only
after `toggleOpen` commits and renders.

### Keyed task rows preserving local state

```myelin
module
  export component TaskRow
    inputs
      task: record { id: string, title: string }

    events
      select: record { id: string }

    state
      expanded: boolean = false

    structure
      group row
        button expand content = if expanded then "Collapse" else "Expand" action toggleExpanded
        text title content = task.title
        button select "Select" action choose

    behavior
      action toggleExpanded
        toggle expanded
      action choose
        emit select = { id: task.id }
```

```myelin
app "Task board"
  import { TaskRow } from "./task-row.myl"

  structure
    screen board
      list tasks
        for task in tasks key task.id
          use TaskRow row
            input task = task
            on select action selectTask

  state
    tasks: list<record { id: string, title: string }> = [
      { id: "a", title: "First" },
      { id: "b", title: "Second" },
    ]
    selected: string? = none

  behavior
    action selectTask(payload: record { id: string })
      set selected = payload.id
```

If the list order changes from `[a, b]` to `[b, a]`, each `TaskRow` keeps its
own `expanded` state and existing DOM nodes because identity follows `task.id`.

### Explicit event forwarding

```myelin
component Dialog
  events
    close

  structure
    section dialog
      use IconButton closeButton
        input label = "Close"
        on press action handlePress

  behavior
    action handlePress
      emit close
```

`press` does not bubble automatically. `Dialog` explicitly handles and
re-emits it as its own `close` contract.

### Caller-owned projected content

```myelin
use Panel accountPanel
  slot heading
    heading title "Account" level 2
  slot body
    text summary content = accountSummary
    use StatusBadge badge
      input status = accountStatus
  slot actions
    button save "Save" action saveAccount
```

`accountSummary`, `accountStatus`, and `saveAccount` resolve in the caller.
`Panel` cannot read or invoke them.

## Invalid examples and expected diagnostics

### Missing required input

```myelin
use TaskRow row
  on select action selectTask
```

Expected: `MYL4003` on the use declaration, with related information pointing
to the required `task` input.

### Private-state access

```myelin
use Disclosure details
  input label = details.open
```

Expected: `MYL4028` for crossing the component privacy boundary. Component
instances are not expression values.

### Event signature mismatch

```myelin
component Parent
  structure
    section root
      use TaskRow row
        input task = task
        on select action handleSelect

  behavior
    action handleSelect(payload: string)
      set message = payload
```

Expected: `MYL4010` because `TaskRow.select` carries
`record { id: string }`, not `string`.

### Emission before a failing invariant

```myelin
action invalid
  emit changed = { value: count }
  set count = -1
```

If an `always` invariant rejects negative `count`, the action rolls back and the
buffered `changed` event is discarded. This is valid source with runtime
`MYLR3001`; delivering the event would be a conformance failure.

### Unkeyed loop

```myelin
for task in tasks
  use TaskRow row
    input task = task
```

Expected: `MYL4016`. The compiler cannot infer index or value identity.

### Optional key

```myelin
for task in tasks key task.externalId
  use TaskRow row
    input task = task
```

When `externalId` has type `string?`, expected: `MYL4016`. Authors must provide
a non-optional stable key in source; `none` is not a key.

### Duplicate runtime key

```myelin
state
  tasks: list<record { id: string }> = [
    { id: "same" },
    { id: "same" },
  ]

structure
  screen root
    for task in tasks key task.id
      text row content = task.id
```

Expected: `MYL4018` when the constant duplicate is provable. If duplicates
arise only after runtime state changes, the action rolls back with
`MYLR4001`.

### Slot cardinality mismatch

```myelin
use Panel panel
  slot heading
    heading first "First" level 2
    heading second "Second" level 3
```

When `heading` is declared `structure one`, expected: `MYL4007`.

### Implicit event bubbling

```myelin
use Dialog dialog
  on press action closeDialog
```

Expected: `MYL4009` when `Dialog` declares `close` but not `press`. Events of
nested components do not become events of their ancestors.

### Module cycle

```myelin
# a.myl
module
  import { B } from "./b.myl"
  export component A
    # ...
```

```myelin
# b.myl
module
  import { A } from "./a.myl"
  export component B
    # ...
```

Expected: `MYL4024` with related information for both import edges.

### Boundary escape

```myelin
import { PrivateWidget } from "../../outside/private-widget.myl"
```

When the normalized path leaves the configured project root, expected:
`MYL4025`.

### Recursive component composition

```myelin
component Node
  structure
    group node
      use Node child
```

Expected: `MYL4014`.

### Capability smuggling

```myelin
inputs
  network: record { endpoint: string }
```

This record is ordinary inert data and cannot perform network access. Any
implementation that treats it as an executable capability is non-conforming.
Using a future reserved capability type before its RFC is accepted produces
`MYL4029`.

## Conformance requirements

Implementation is incomplete until the shared conformance suite covers:

### Parsing, checking, and formatting

- every component, input, event, slot, use, handler, loop, import, and export
  grammar form;
- required/defaulted/unknown/duplicate input cases and exact types;
- slot type, outlet uniqueness, fill presence, and all cardinalities;
- event declaration, payload, emission, handler signature, and unwired events;
- component root, use-site ID, privacy, shadowing, and composition-cycle rules;
- list source and key types, missing keys, constant duplicate keys, and
  single-root loop bodies;
- missing modules/exports, aliases, duplicate names, cycles, boundary escapes,
  path case collisions, and entry/module root rules;
- exact stable diagnostic codes, primary spans, and cross-file related spans;
- formatter idempotence and parse preservation for all new syntax; and
- compatibility fixtures proving unchanged 0.1 and 0.2 results.

### Runtime actions and events

- local state isolation between two instances with equal inputs;
- initialization once per retained identity and reinitialization after teardown;
- input updates preserving local state;
- emitter payload evaluation against working state;
- event buffering and discard on emitter rollback;
- child commit/render before parent handler;
- separate parent rollback without child rollback;
- multiple emits, nested explicit re-emits, and global FIFO ordering;
- unwired-event behavior;
- guarded actions emitting no event when the guard is false; and
- RFC 0001 invariant/evaluation events at the correct transaction boundary.

### Keyed identity and browser behavior

- append, prepend, remove, replace-key, reverse, and arbitrary reorder;
- retained component local state following the key;
- retained DOM object identity, verified by object reference rather than markup;
- focused-node preservation across reorder;
- text selection and browser-owned input state preservation across reorder;
- focus repair after keyed removal;
- semantic and accessibility-tree order after reorder;
- duplicate runtime key rollback during an action;
- duplicate keys during initialization preventing interactive render and
  dispatching `{ code: "MYLR4001", action: "initialize" }`; and
- nested loops using the complete lexical key tuple.

### Modules, determinism, and traceability

- shared dependency parsed/checked once without source duplication;
- deterministic topological ordering independent of filesystem enumeration;
- graph hash changes for source, edge, alias, or resolved-path changes;
- unrelated unreachable files not changing one entry's graph hash;
- lock v2 staleness on any reachable graph change;
- sorted source graph records with no absolute build-machine paths;
- graph-aware source maps for declaration and use-site spans;
- byte-identical clean builds in different directories; and
- stable diagnostics when the same graph is reached through multiple imports.

### Review and authoring tooling

- semantic review of component contracts, wiring, keys, and modules;
- preview selection mapping declaration plus use-site/slot/loop sources;
- relationship graph edges for imports, uses, inputs, slots, events, actions,
  and state;
- LSP cross-file diagnostics, completion, hover, definitions, references, and
  rename;
- dependent invalidation after exported contract changes; and
- packaged VS Code extension validation for a multi-file 0.3 example.

The vanilla browser harness is the identity and ordering oracle. A target that
recreates retained keyed nodes, uses index identity, merges event transactions,
exposes private local state, or resolves imports differently MUST fail
conformance rather than document the difference as an adapter preference.

## Implementation acceptance criteria

A separate implementation PR is acceptable only when all of the following are
true:

1. `languageVersion: "0.3"` is explicit; 0.1 and 0.2 defaults and fixtures are
   unchanged.
2. The parser and AST represent components, contracts, uses, slots, events,
   loops, imports, exports, and source spans without lowering them to generic
   elements or strings.
3. Project loading constructs the exact deterministic acyclic graph defined
   here and rejects boundary/path ambiguity.
4. Name resolution and type checking enforce input, event, slot, privacy,
   action-parameter, root, and key rules before generation.
5. The vanilla runtime implements separate atomic action transactions,
   committed-event buffering, FIFO delivery, teardown, and keyed in-place DOM
   reconciliation.
6. Focus, accessibility order, DOM identity, local state, and browser-owned
   form-control identity pass browser-observable tests.
7. Manifest, lock binding, resolution staleness, and source mapping use the
   complete transitive graph with no absolute paths or duplicate module
   records.
8. Semantic review and preview represent module/component contracts and map
   instances to declarations and use sites.
9. The formatter and project-aware language server support all accepted syntax
   and stable diagnostics.
10. A normative multi-file example exercises defaults, slots, events, nested
    composition, conditions, and keyed reorder.
11. The conformance suite covers every requirement above and clean builds are
    byte-identical.
12. Documentation marks 0.3 Current only after implementation and conformance
    land; no capability, form, package-registry, or async claim is added.

## Recommended implementation slices

The contract may be implemented in reviewable slices, but no slice may invent
different temporary semantics:

1. **Project graph and AST:** module roots, imports/exports, component contract
   AST, graph identity, graph diagnostics, and source mapping.
2. **Static component checker:** lexical namespaces, inputs/defaults, local
   state, component uses, root rules, privacy, and composition-cycle checks.
3. **Slots and events:** slot cardinality/outlets/fills, typed action
   parameters, emit operations, handler wiring, and transaction/event
   conformance fixtures.
4. **Keyed lists and runtime identity:** loop typing, duplicate-key failure,
   component instance store, keyed DOM reconciliation, focus/form identity, and
   browser tests.
5. **Product surfaces:** graph-aware review/preview, formatter, project-aware
   LSP, VS Code packaging, multi-file example, manifests, lock v2, and complete
   conformance closure.

The graph/AST slice may merge before runtime support only if 0.3 build fails
closed for unimplemented semantics and the specification continues to mark the
feature Proposed rather than Current.

## Alternatives considered

### Framework-style component tags

Rejected. Syntax such as `<TaskRow />` or framework-specific template
directives would import a target parser and suggest DOM semantics where Myelin
needs semantic composition. Explicit `use`, `input`, `on`, and `slot` clauses
are indentation-native and reviewable.

### Treat component names as new element kinds

Rejected. It would make imports, input expressions, slots, and event wiring
ambiguous with the current property-pair element syntax. `use` gives the parser
and reviewer an explicit composition boundary.

### One implicit `children` slot

Rejected. Named slots make placement and cardinality auditable and avoid
conventions such as first child, header child, or render callback.

### Let slot content execute in the receiver scope

Rejected. That creates hidden access to component internals and makes source
ownership, action lookup, and review mapping target-dependent. Projected source
belongs to the caller.

### Two-way input binding

Rejected. It violates private state ownership and obscures which action mutates
which state. Inputs flow in; typed events flow out.

### DOM-style event bubbling and cancellation

Rejected. Bubbling exposes tree shape as API, interacts poorly with slots, and
lets ancestors handle undeclared events. Cancellation would couple child commit
semantics to ancestor behavior. Explicit direct handling and re-emission keep
contracts local.

### One atomic transaction for the complete event cascade

Rejected. A global parent-child transaction would require cross-component
working-state visibility, multi-owner rollback, and a new invariant snapshot
model. Separate transactions preserve RFC 0001 ownership and make failure
boundaries explicit.

### Deliver events before emitter commit

Rejected. The parent could act on a transition that later rolls back, and child
working state would leak across the ownership boundary.

### Render only after the entire event cascade

Rejected. It would merge RFC 0001 observation boundaries and make each action's
postconditions diverge from its committed view. Each action commits and renders
before the next handler action begins.

### Optional or inferred list keys

Rejected. Index and heuristic value identity lose local state and browser
identity on insertion or reorder. Stable identity is a semantic requirement,
not an optimization hint.

### Expose a loop index

Rejected for 0.3. It encourages index keys and makes derived identity/order
logic easy to confuse. A later RFC may add a read-only display position that is
explicitly forbidden in keys.

### Allow duplicate keys with occurrence counters

Rejected. The result changes identity when earlier duplicates are inserted or
removed and hides a data-model error.

### Preserve local state when a conditional component reappears

Rejected. Structural absence destroys DOM, accessibility, form, focus, and
component identity. Hidden caching would contradict RFC 0001 condition
semantics.

### Lifecycle hooks

Rejected. Mount/update/unmount hooks import framework timing and become an
effect escape hatch. Initialization and teardown are compiler semantics with
no authored code in 0.3.

### Recursive components

Rejected for 0.3. Without recursive data types, lazy expansion, or a static
bound, recursion threatens finite compilation and deterministic initialization.

### Allow safe module cycles

Rejected for 0.3. Components are runtime structural declarations, and the
language has no type-only import form. One acyclic rule is deterministic and
easy to explain. Type-only cycles may be reconsidered with named types.

### Bare package imports immediately

Rejected. A portable bare import requires package identity, versions,
integrity, dependency locking, offline behavior, and registry policy. Relative
modules solve M2 composition without making those unresolved choices.

### Export tokens or structural record aliases now

Rejected. Named types and token packages need their own compatibility and
override contracts. Structural input types and application-owned tokens are
sufficient for the first component implementation.

### Use Custom Elements and Shadow DOM as semantics

Rejected. They are possible vanilla implementation techniques only if all
observable semantics match. Requiring them would constrain adapters and change
slot, focus, styling, and accessibility behavior.

## Compatibility and non-goals

This RFC does not:

- change 0.1 or 0.2 semantics or the default language version;
- implement or specify async actions, effects, cancellation, forms,
  navigation, storage, or network access;
- introduce capability grants or permit capabilities as structural records;
- define named type aliases, enums, variants, pattern matching, or generic
  components;
- define wrapper-free components, fragments, multiple component roots, dynamic
  component types, or recursive components;
- add lifecycle hooks, refs, DOM access, portals, transitions, animations,
  suspense, hydration, or server rendering;
- define fallback slot content or semantic slot subtypes beyond `structure`;
- expose loop indexes or permit unkeyed repeated structure;
- define global event buses, event bubbling, event cancellation, downward
  commands, or async event handlers;
- define package registries, package publication, version selection, integrity
  lock format, or remote fetching;
- let imported components inject global design tokens or soft intent;
- prove complete accessibility conformance from component declarations; or
- require a particular internal rendering algorithm beyond observable vanilla
  semantics.

## Deferred questions

The following questions remain open after this RFC:

- named type aliases and whether type-only module cycles are useful;
- semantic slot subtypes and statically expressible accessibility obligations;
- wrapper-free component fragments and multi-root keyed fragments;
- read-only display indexes that cannot participate in identity;
- generic components and type parameters;
- recursive data/component patterns with explicit finite bounds;
- controlled form values and validation under the later form contract;
- async event handlers, structured concurrency, and capability result flow;
- explicit capability parameter syntax and application-root grants;
- token packages, themes, and consumer-controlled token override contracts;
- package manifests, registry/fetch policy, versions, integrity, and dependency
  locking;
- SSR/hydration identity and cross-process event ordering;
- transition/animation semantics for keyed moves and teardown; and
- selective resolution-artifact staleness for graph changes.

Implementations MUST diagnose or reject these forms until a later accepted RFC
defines them.
