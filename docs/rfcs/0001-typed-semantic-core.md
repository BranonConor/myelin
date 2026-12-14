# RFC 0001: Typed semantic core

**Status:** Implemented

**Target:** Myelin language version 0.2, roadmap M1

**Issue:** [#7](https://github.com/BranonConor/myelin/issues/7)

## Summary

Myelin 0.2 adds a deterministic typed expression language, derived values,
state-to-view bindings, structural conditions, and enforceable invariants.
Expressions are pure, evaluation is left-to-right, action updates are atomic,
and invariant failures roll back the action before any render is observed.

This RFC is the accepted design when its pull request is merged. Acceptance does
not make these semantics Current: the reference implementation, conformance
fixtures, formatter, language server, and packaging work must land before the
specification can mark them Current or make 0.2 the default language version.

## Motivation

The current 0.1 language can store scalar state and assign scalar literals, but
it cannot compute values, bind state into structure, conditionally render
structure, or enforce the invariants it records. Components and capabilities
also need a shared value and expression model rather than defining incompatible
local rules.

The M1 design must therefore:

- be deterministic across the checker, vanilla runtime, and future adapters;
- remain small enough to audit and implement without a general-purpose escape
  hatch;
- make optional and failure-prone access explicit;
- preserve atomic state transitions and one render observation per action;
- make hidden content absent from the accessibility tree and tab order;
- distinguish build-time facts, persistent state constraints, and action
  postconditions; and
- preserve all 0.1 behavior until a project explicitly selects 0.2.

## Language version and compatibility

Projects opt into these semantics with `languageVersion: "0.2"` in Myelin
configuration. Omitted `languageVersion` continues to mean `"0.1"` until a
separate stabilization change changes the default under the governance policy.
The selected version is a canonical build input and MUST appear in the build
manifest and target-configuration identity.

The 0.2 parser accepts all 0.1 constructs except the legacy unclassified
invariant form:

```myelin
invariant "Saving records an entry" assert action.save implies count >= 1
```

In 0.1 that assertion remains preserved metadata. In 0.2 it produces
`MYL3016` and MUST be rewritten with an explicit `static`, `always`, or `after`
class. The compiler MUST NOT silently assign enforcement semantics to legacy
text.

Literal structural content and literal property syntax remain valid. An
expression-valued property uses `=` and is therefore unambiguous:

```myelin
text greeting "Welcome"
text personalized content = "Welcome, ${displayName}"
```

No automatic migration may select an invariant class, change a condition into
CSS visibility, or insert an optional fallback.

## Value and type model

### M1 source types

The 0.2 source type grammar is:

```text
Type        ::= PrimaryType "?"?
PrimaryType ::= "boolean"
              | "number"
              | "string"
              | "list" "<" Type ">"
              | "record" "{" FieldType ("," FieldType)* ","? "}"
FieldType   ::= Identifier ":" Type
```

`T?` is an optional value containing either `none` or a value of `T`. Nested
optionals normalize to one layer, so `T??` is invalid rather than a distinct
type.

Lists are immutable, ordered, and homogeneous. Records are immutable,
structurally typed, and preserve declared field names; field order does not
affect type identity. A record with additional fields is not implicitly
assignable to a narrower record because silent field loss makes future
capability and component contracts harder to audit.

The M1 source language does not yet expose user-defined named types, closed
enums, tagged variants, element/action/event references as values, or
capability-defined opaque values. Later RFCs may add those forms on top of the
same checker representation. They MUST NOT be simulated with strings.

### Numbers

Source numbers use this grammar:

```text
Number ::= "0" | [1-9] [0-9]*
         | ("0" | [1-9] [0-9]*) "." [0-9]+
```

Negative values use unary `-`; a sign is not part of the token. Leading zeroes,
trailing decimal points, exponent notation, `NaN`, and infinities are invalid.
The semantic value is an IEEE-754 binary64 finite number. A literal that cannot
be represented as a finite binary64 value is a checker error.

M1 arithmetic includes `+`, `-`, and `*`. Division and remainder are deferred
because neither unchecked binary64 results nor a partial operator satisfy the
pure-and-total expression contract. A later RFC may add explicit total
operations returning optionals.

### Strings

Strings retain the 0.1 escapes and add interpolation:

```myelin
"Hello, ${displayName}"
```

Interpolation bodies use the expression grammar. Each interpolated expression
MUST have type `string`; Myelin performs no implicit numeric, boolean, record,
list, or optional conversion. `\${` emits a literal `${`.

### Lists and records

List and record literals are:

```myelin
["draft", "published"]
{ name: "Ada", active: true }
```

An empty list requires an expected `list<T>` type because its element type
cannot be inferred. `none` likewise requires an expected optional type. Record
field names MUST be unique.

Non-empty list elements require one common type, using only the permitted
`T`-to-`T?` widening. In a conditional, a `none` branch may infer its optional
type from the opposite `T` or `T?` branch.

## Expression grammar

The normative grammar below is ordered from lowest to highest precedence:

```text
Expression      ::= Conditional
Conditional     ::= "if" Expression "then" Expression "else" Expression
                  | Implication
Implication     ::= CoalesceExpression ("implies" Implication)?
CoalesceExpression
                ::= OrExpression ("??" CoalesceExpression)?
OrExpression    ::= AndExpression ("or" AndExpression)*
AndExpression   ::= EqualityExpression ("and" EqualityExpression)*
EqualityExpression
                ::= ComparisonExpression
                    (("==" | "!=") ComparisonExpression
                    | "is" "none"
                    | "is" "not" "none")?
ComparisonExpression
                ::= AdditiveExpression
                    (("<" | "<=" | ">" | ">=") AdditiveExpression)?
AdditiveExpression
                ::= MultiplicativeExpression (("+" | "-") MultiplicativeExpression)*
MultiplicativeExpression
                ::= UnaryExpression ("*" UnaryExpression)*
UnaryExpression ::= ("not" | "-") UnaryExpression | PostfixExpression
PostfixExpression
                ::= PrimaryExpression PostfixPart*
PostfixPart     ::= "." Identifier
                  | "?." Identifier
                  | "[" Expression "]"
                  | "(" Arguments? ")"
PrimaryExpression
                ::= Number | String | "true" | "false" | "none"
                  | Identifier
                  | ListLiteral | RecordLiteral
                  | "(" Expression ")"
ListLiteral     ::= "[" Arguments? "]"
RecordLiteral   ::= "{" RecordField ("," RecordField)* ","? "}"
RecordField     ::= Identifier ":" Expression
Arguments       ::= Expression ("," Expression)* ","?
```

`if`, `implies`, `??`, and unary operators are right-associative. Other binary
operators are left-associative. Chained comparisons such as `a < b < c` are
invalid; authors write `a < b and b < c`.

Calls are permitted only for standard functions declared by the selected
language version. 0.2 defines:

| Function | Result |
|---|---|
| `length(string)` | `number` |
| `length(list<T>)` | `number` |
| `contains(string, string)` | `boolean` |
| `contains(list<T>, T)` | `boolean` |
| `startsWith(string, string)` | `boolean` |
| `endsWith(string, string)` | `boolean` |
| `trim(string)` | `string` |
| `abs(number)` | `number` |
| `min(number, number)` | `number` |
| `max(number, number)` | `number` |
| `round(number)` | `number`, ties toward positive infinity |

The manifest records the language version, which identifies this function set
and its semantics. Targets MUST NOT add ambient functions.

String `length` counts Unicode scalar values rather than UTF-16 code units.
String search operates on Unicode scalar-value sequences. `trim` removes only
ASCII whitespace U+0009 through U+000D and U+0020. These definitions avoid
runtime- or locale-dependent Unicode tables.

## Typing and evaluation

Expression evaluation is pure, deterministic, and left-to-right. The checker
rejects unknown names, effectful operations, ambiguous overloads, and operands
that do not match an operator. Evaluation returns either a typed value or the
single defined numeric evaluation failure described below; it does not throw a
target-language exception or continue with a coerced value.

- `not`, `and`, `or`, and `implies` require booleans. `and` and `or`
  short-circuit; `implies` is equivalent to `not left or right` and does not
  evaluate `right` when `left` is false.
- `+`, `-`, and `*` require numbers. Arithmetic that produces a non-finite
  binary64 result is a runtime expression failure and aborts the containing
  action transaction before commit. Constant non-finite results are checker
  errors.
- `==` and `!=` require identical types and compare values structurally. Lists
  compare in order; records compare by field name and value; numeric `-0` and
  `0` compare equal.
- `<`, `<=`, `>`, and `>=` require numbers.
- `if` requires a boolean condition and compatible branch types. `T` and `T?`
  branches join as `T?`; no other implicit union is created.
- A value of `T` widens implicitly to `T?`. No optional narrows implicitly.
- `optional ?? fallback` requires `T?` on the left and `T` on the right, and
  returns `T`.
- `value is none` and `value is not none` require an optional. They narrow a
  simple referenced name in the proven branch of `if`, and in the right operand
  of `and` or `implies` when logically valid.
- `record.field` requires a non-optional record containing `field`.
  `optionalRecord?.field` returns the field type as optional.
- `list[index]` requires a number index and returns `T?`. Negative,
  fractional, non-finite, and out-of-range indices return `none`.

Names resolve lexically. M1 expression scopes contain state, derived values,
and the special invariant snapshots described below. Forward references among
derived values are allowed, but dependency cycles are errors.

## State and derived values

State initializers and `set` operations accept expressions:

```myelin
state
  firstName: string = ""
  lastName: string = ""
  attempts: number = 0

derived
  displayName: string = trim("${firstName} ${lastName}")
  canRetry: boolean = attempts < 3

behavior
  action retry when canRetry
    set attempts = attempts + 1
```

Derived declarations are pure, read-only, and MUST declare their result type.
They may reference state and other derived values. The checker constructs a
dependency graph and rejects cycles. A derived value is evaluated from the
current transaction working state when referenced; targets may memoize it only
when doing so is unobservable.

State initializers may reference only literals and pure standard functions over
compile-time values. They cannot reference state or derived names, so
initialization has no source-order dependency. The checker evaluates initial
state before checking the first `always` invariant.

An action guard follows the action name as `when <expression>` or
`unless <expression>`. It MUST be boolean and is evaluated against the
pre-action state. A false guard performs no operations, opens no transaction,
checks no `after` invariant, and causes no render.

Each `set` right-hand side is evaluated against the transaction working state,
so later operations observe earlier writes. `toggle` remains equivalent to
setting a boolean state value to its negation.

## View bindings and conditions

An element property followed by `=` is an expression binding:

```myelin
text welcome content = "Welcome, ${displayName}"
button retry "Retry" disabled = not canRetry action retry
```

The element schema determines the expected property type. Unknown properties
remain non-portable in 0.1, but 0.2 expression bindings to unknown properties
are errors because the checker cannot establish a portable target type.
M1 defines these portable bindings:

| Element | Property | Type | Vanilla observation |
|---|---|---|---|
| `heading`, `text`, `button` | `content` | `string` | Replaces text content |
| `button`, `input` | `disabled` | `boolean` | Native disabled state |
| `input` | `label` | `string` | Associated visible label text |
| `image` | `alt` | `string` | Native alternative text |

Dynamic input values, image sources, action references, heading levels, and raw
ARIA attributes are not M1 bindings. They require form, URL-security, behavior,
structural, or accessibility contracts that cannot be inferred from a scalar
property assignment.

Conditions are structural declarations inside `structure` or another structural
element:

```myelin
when canRetry
  button retry "Retry" action retry
unless canRetry
  text exhausted "No retries remain"
```

The condition MUST be boolean. A false `when`, or true `unless`, contributes no
descendant semantic nodes. The vanilla target MUST remove those descendants
from the DOM rather than using visual hiding. They therefore have no DOM
identity, focusability, accessibility-tree presence, form participation, or
browser-local state while absent.

When a condition changes from absent to present, descendants are newly mounted.
Myelin state declarations are not destroyed by a structural condition because
M1 state is application-scoped. Future component-local state follows the
component identity rules in the component RFC and cannot weaken this DOM
absence contract.

If the focused node is removed by a condition, the vanilla target moves focus
after commit to the nearest still-present ancestor that is focusable, otherwise
to the application root. The root MUST be programmatically focusable without
entering the sequential tab order. This prevents focus from remaining on a
detached node.

## Action transactions and render ordering

Every unguarded synchronous action invocation uses one transaction:

1. Capture the immutable `before` state snapshot.
2. Create a private working state initialized from `before`.
3. Execute operations in source order. Expression operands and function
   arguments evaluate left-to-right. Each operation reads the current working
   state.
4. Evaluate affected derived values, view bindings, structural conditions, and
   applicable `always` and `after` invariants against the completed working
   state.
5. If any evaluation or invariant fails, discard the working state. The
   previously committed state and DOM remain observable.
6. Otherwise commit all changed state simultaneously.
7. Apply the already evaluated binding and condition results in one DOM update,
   repair focus if required, and update the runtime observation surface.
8. Return from the event listener.

No authored code observes the working state between operations. Browser
mutation observers may observe target implementation details during step 7,
but adapter conformance is judged on the final state, DOM, focus, and emitted
Myelin runtime events before the listener returns.

An event listener MUST NOT begin a second Myelin action reentrantly while an
action transaction is active. Such invocations are queued FIFO and begin after
the current action completes or rolls back. The later component/event RFC will
define synchronous parent-child delivery without changing this atomic commit
boundary.

A guard evaluation failure leaves state and DOM unchanged, emits the defined
evaluation-failure event, and does not open a transaction. An initialization
evaluation failure creates the application root for reporting but prevents the
first interactive render.

## Invariant classes

0.2 defines exactly three invariant classes.

### Static invariants

```myelin
invariant "Retry limit is positive" static assert 3 > 0
```

A `static` invariant may reference only literals and pure standard functions
over them. It MUST evaluate to `true` during checking. A non-constant
expression is `MYL3012`; a false result is `MYL3013`. Static invariants
generate no runtime code.

### Always invariants

```myelin
invariant "Attempts stay non-negative" always assert attempts >= 0
```

An `always` invariant may reference state and derived values. It is checked
after initialization before the first render and against the working state at
the end of every unguarded action transaction. It is not checked after each
individual operation because intermediate states are not observable authored
states.

### Action postconditions

```myelin
invariant "Retry records one attempt" after retry assert
  after.attempts == before.attempts + 1
```

The expression may continue on the indented line shown above or remain on the
header line. An `after` invariant names one declared action and runs only when
that action executes past its guard. Its scope contains:

- `before.<state>`: the immutable pre-action value;
- `after.<state>`: the completed working value;
- `before.<derived>` and `after.<derived>` evaluated from their snapshots; and
- `changed(name)`, which returns whether the named state value differs
  structurally between the snapshots.

Ordinary unqualified state and derived names are not available in an `after`
invariant; authors must select a snapshot explicitly.

`changed(name)` is a special invariant form rather than a general function.
Its argument MUST be one unqualified state name and is resolved without reading
that state's value as a function argument.

All invariant expressions MUST have type `boolean`. M1 has no quantifiers,
temporal operators, event-history assertions, effect-aware assertions, or
user-defined invariant severity. Those are deferred rather than approximated.

### Runtime violation behavior

An `always` or `after` failure rolls back the transaction and prevents a render.
The vanilla runtime dispatches one bubbling `myelin:invariant-violation`
`CustomEvent` from the application root before the event listener returns. Its
detail contains only:

```text
{
  code: "MYLR3001" | "MYLR3002",
  invariant: <stable source-derived invariant ID>,
  action: <action name>
}
```

`MYLR3001` identifies an `always` violation and `MYLR3002` an `after`
violation. Runtime values and assertion text MUST NOT be included because they
may contain sensitive data. Initial `always` failure prevents the first
interactive render and reports `action: "initialize"`.

Invariant IDs are `invariant-<n>`, where `n` is the declaration's one-based
source order after parsing. The source map binds that ID to the complete
declaration and assertion-expression spans.

An expression failure such as non-finite arithmetic also rolls back the
transaction and dispatches `myelin:evaluation-failure` with only
`{ code: "MYLR3003", action: <action name> }`.

Targets may additionally log developer diagnostics, but logging is not a
substitute for rollback or the runtime event.

## Diagnostics

The implementation reserves these stable M1 codes:

| Code | Meaning |
|---|---|
| `MYL3001` | Unknown expression name |
| `MYL3002` | Duplicate expression binding or record field |
| `MYL3003` | Expression type mismatch |
| `MYL3004` | Non-boolean condition or guard |
| `MYL3005` | Operator is not defined for operand types |
| `MYL3006` | Optional value used without narrowing, safe access, or fallback |
| `MYL3007` | Effectful or unavailable call in a pure expression |
| `MYL3008` | Derived-value dependency cycle |
| `MYL3009` | Invalid list index type |
| `MYL3010` | Conditional branches have incompatible types |
| `MYL3011` | Missing or unknown invariant class |
| `MYL3012` | Static invariant is not compile-time evaluable |
| `MYL3013` | Static invariant evaluates to false |
| `MYL3014` | Invariant expression is not boolean |
| `MYL3015` | `after` invariant names an unknown action |
| `MYL3016` | Legacy unclassified invariant is invalid in 0.2 |
| `MYL3017` | Interpolation expression is not a string |
| `MYL3018` | Type is not available in the selected language version |
| `MYL3019` | Invalid or unsupported language-version selection |
| `MYL3020` | Expression produced a non-finite number |
| `MYL3021` | Expression binding targets an unknown or non-bindable property |

Every diagnostic MUST span the smallest expression, operator, name, type, or
clause that establishes the error. A secondary hint MAY identify the
declaration that supplied an expected type or introduced a conflicting name.
Formatter, language server, and CLI diagnostics use the same codes and spans.

Runtime codes are stable target-observable values but are not checker
diagnostics.

## Canonical formatting

The formatter uses spaces around binary operators and `=`, no spaces around
field access or safe field access, one space after commas, and preserves
parentheses that affect or clarify precedence. It emits:

```myelin
if ready and value is not none then value ?? "" else ""
```

Long invariant expressions may use the indented continuation form. The
formatter MUST be idempotent and MUST preserve the parsed expression tree.
It MUST NOT rewrite a 0.1 invariant into an enforceable 0.2 class.

## Security, accessibility, and determinism

- Expressions cannot invoke JavaScript, access globals, read time or
  randomness, inspect the DOM, perform I/O, or obtain capabilities.
- Standard functions are versioned and deterministic. Locale-sensitive
  comparison, case conversion, and formatting are excluded from M1.
- Structural conditions remove inaccessible and focusable descendants rather
  than merely hiding them visually. Focus repair is part of the reference
  semantics.
- Invariant runtime events exclude state values and assertion source.
- Record fields and unknown properties cannot become target-language property
  access or code injection surfaces; targets compile from typed AST nodes.
- Evaluation order, action ordering, derived dependencies, structural equality,
  and build inputs are fully specified. Equal canonical inputs produce equal
  diagnostics, manifests, and generated bytes.
- Resolution providers cannot introduce expressions, bindings, conditions,
  state, actions, or invariants. These remain strict source.

## Conformance requirements

Implementation is incomplete until the shared conformance suite covers:

- every literal, operator, precedence level, narrowing form, standard function,
  list/record access, and interpolation rule with positive and negative cases;
- unknown names, type mismatches, non-finite arithmetic, derived cycles, and
  exact diagnostic codes and spans;
- guarded and unguarded action ordering, working-state visibility, rollback,
  FIFO non-reentrancy, and one final render observation;
- binding updates and structural condition mount/unmount behavior;
- accessibility-tree absence and focus repair after conditional removal;
- static, always, and after invariant success and failure;
- invariant event payloads with no state-value leakage;
- non-finite evaluation rollback and redacted evaluation-failure events;
- formatter parse preservation and idempotence;
- LSP diagnostic ranges, completions, and hover for types, operators, names,
  conditions, and invariant classes;
- source mappings for expressions, bindings, conditions, and invariants;
- manifest language-version and semantic-support metadata;
- byte-identical clean builds; and
- the dogfood example and packaged VS Code extension under both 0.1 and 0.2
  project configurations where applicable.

The vanilla backend is the normative runtime oracle. An adapter that cannot
preserve atomic rollback, structural DOM absence, focus repair, or runtime
invariant events MUST fail capability checking rather than approximate them.

## Alternatives considered

### Use JavaScript expressions

Rejected. JavaScript imports coercion, ambient globals, effects, exceptions,
prototype behavior, and target-specific evaluation into strict source.

### Use arbitrary-precision decimal numbers

Rejected for M1. Exact unbounded arithmetic complicates browser interop,
serialization, resource limits, and adapter equivalence. Versioned binary64
semantics match the reference target, while trapping non-finite results keeps
invalid numbers out of state and generated observations.

### Treat `null` and `undefined` as separate values

Rejected. One `none` value and one optional type avoid target leakage and make
all absence checks portable.

### Add force unwrap

Rejected for M1. A force unwrap would make pure expressions partial. Narrowing,
safe access, indexing optionals, and `??` cover the required cases.

### Keep false conditions mounted with CSS

Rejected. CSS hiding retains DOM identity, form values, focus hazards, and
target-dependent accessibility behavior. Structural absence is explicit and
testable.

### Check invariants after every operation

Rejected. Intermediate working state is not an authored observation point and
would prevent valid multi-step transitions. Invariants guard initialization and
the atomic commit boundary.

### Continue treating invariants as one unclassified assertion language

Rejected. Static facts, persistent state constraints, action postconditions,
and temporal traces have different scopes and enforcement evidence. Explicit
classes prevent false guarantees.

### Throw on runtime invariant failure

Rejected as the portable semantic contract. Exception propagation differs by
event source and target. Rollback plus a typed runtime event is deterministic;
targets may add development logging.

### Make 0.2 immediately replace 0.1

Rejected. The current formatter, examples, locks, and declarative-only
invariants need a deterministic migration path. Explicit version selection
allows implementation and conformance work without changing accepted 0.1
programs.

## Deferred questions

This RFC intentionally leaves these matters to later milestones:

- named records, enums, tagged variants, and pattern matching;
- integer and numeric-unit refinements;
- total division and remainder operations;
- component-local state identity and keyed list identity;
- typed element, action, event, and capability reference values;
- effect outcomes and invariants across asynchronous suspension;
- temporal/trace invariants and quantifiers;
- locale-aware text comparison, case conversion, and formatting; and
- changing the default language version from 0.1 to 0.2.

These are not implementation choices within M1. Implementations MUST diagnose
or reject them until a later RFC defines portable semantics.
