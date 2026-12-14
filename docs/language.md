# Myelin language overview (v0.1)

> **Informative overview.** The
> [normative language specification](specification.md) defines current, proposed,
> and unresolved semantics. If this overview conflicts with it, the specification
> wins.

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

Identifiers use letters, numbers, `_`, and `-`. Literal values are strings, numbers, and booleans. A colon remains part of typed state declarations because `name: type = value` improves readability.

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

Supported element kinds are `screen`, `section`, `group`, `heading`, `text`, `button`, `input`, `image`, and `list`.

Each element has an ID, optional string content, optional properties, and optional children. Properties use `name value` pairs. Currently meaningful properties include:

- `level <number>` on headings; required and constrained to 1–6.
- `action <identifier>` on interactive elements; validated against declared actions.
- `label <string>` on inputs; required and non-empty.
- `src <string>` and `alt <string>` on images.

Element IDs are globally unique within a file.

### State

```myelin
state
  submitted: boolean = false
  count: number = 0
  message: string = ""
```

The supported types are `boolean`, `number`, and `string`. Initial values are type-checked.

### Behavior

```myelin
behavior
  action submitForm
    set submitted = true
    set count = 1
    toggle expanded
```

Actions contain ordered operations. `set` is type-checked against the state declaration. `toggle` is valid only for boolean state. The vanilla backend binds elements with an `action` property to these handlers.

The behavior model is deliberately small: no arbitrary code, network requests, loops, or expressions can enter the generated runtime.

### Invariants

```myelin
invariant "Saving records an entry" assert action.save implies count >= 1
```

The parser preserves the description and assertion text in the AST. v0.1 does **not** evaluate invariant expressions. This is intentionally visible rather than simulated: invariants are reviewable specification metadata today and are planned to become a typed expression language.

The proposed 0.2 syntax and enforcement boundaries are specified by
[RFC 0001](rfcs/0001-typed-semantic-core.md). They are not Current until the
reference implementation and conformance suite land.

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

## Precedence

Resolved values are materialized in this order:

1. Backend defaults.
2. Agent resolution decisions in lock order.
3. Strict `design` tokens.

Later layers override earlier layers. The precedence is deterministic and visible in generated CSS variables.
