# RFC 0010: Neutral typed presentation

**Status:** Accepted for bounded development implementation; not a release.
**Language:** explicit `0.8`
**Development identities:** compiler `0.2.0-next.1`, vanilla semantic backend 2.

## Intent and compatibility

Myelin describes product structure, behavior and authored presentation, not a
marketing template. Deterministic defaults can still impose unintended design.
The previous backend did exactly that: it emitted root contours, dark scheme
and marketing compositions without corresponding source intent.

0.8 is an intentional presentation break, not a compatible extension of 0.7.
Omitted language version still means 0.1. Versions 0.1-0.7 retain their
presentation behavior. Exact historical output requires the exact old compiler
revision/distribution, dependency lock, source, configuration, assets and
accepted inputs; new compiler identity fields are not byte-compatible.
There is no release, route-swap or publication authorization in this RFC.
Resolution-v2, its catalogs/approvals and PR #65 are unchanged.

## Neutral baseline

Normal document flow, system sans text at 1rem/1.5, white background and
`#1d2433` foreground, semantic headings, native controls, explicit input labels,
visible focus, and constrained media constitute the baseline. Sections have no
automatic card styling. Screens have no viewport minimum height or page padding.
There is no decorative pseudo-element, gradient, dark scheme, smooth scrolling,
hidden navigation, reveal or animation without a source request. Hydration
failure remains visibly reported independently of decoration.

## Typed properties

Properties use the existing `name literal` element syntax and are static.
Bindings to presentation properties are rejected. Duplicate properties are
errors. Unknown properties in 0.8 are errors, not ignored author intent.

**Containers:** screen, section, group, header, nav, article, aside, footer,
form, list, ordered-list, list-item, description-list and panel.
Only containers accept layout, columns, density, measure and surface.

| Property | Values and semantics |
|---|---|
| layout | `stack`: vertical flex; `row`: wrapping horizontal flex; `grid`: equal, shrinkable tracks. All preserve source order. Absence preserves normal semantic flow. |
| columns | Integer 1-6, only on `layout "grid"`; default 1. |
| density | `compact`, `comfortable`, `spacious`: rhythm of 1, 2, 3 times `space.unit`. Inherits through descendants; an explicit nested density overrides it. Layout gaps and subtle-surface padding use rhythm; controls in a density region have half-rhythm block padding, rhythm inline padding and minimum block size 2rem. No hiding, reordering or typography changes. |
| measure | `reading`, `content`, `full`: centered inline size bounded by the corresponding token and available width, or full available width. No block-size implication. |
| surface | `plain`: transparent, no padding/border; `subtle`: surface-token background, rhythm padding and control-radius rounding. No shadow, blur or decorative content. |

Without density, explicit layout/surface rhythm is `space.unit`. Layout,
columns, surface and measure are not inherited.

Typography applies only to heading, text, link, button, input, code, codeblock,
term, description, label, bold, strong, italic and emphasis.
Transparent `phrase` cannot carry typography (use addressable `label` instead).
Existing category spelling is retained with new metrics:
display 3rem/1.15 and weight 600; heading 1.5rem/1.25 and weight 600;
lede 1.25rem/1.5; body 1rem/1.5; eyebrow and label .875rem/1.5;
mono and code 1rem/1.5 using mono; button 1rem/1.5.
Display/heading use heading font, others body except mono/code.
No forced uppercase, tracking, stroke or positional emphasis. Heading level
continues to describe semantic hierarchy, not presentation size.

## Tokens and precedence

Keep `design / token name = literal`. All consumed values are typed:

| Token | Domain | Default |
|---|---|---|
| color.background, color.surface, color.text, color.accent | Six-digit hex color, case-insensitive | `#ffffff`, `#f1f3f5`, `#1d2433`, `#3659c9` |
| color.scheme | `normal`, `light`, `dark` | `normal` (no scheme declaration) |
| font.body, font.heading, font.mono | `system-sans`, `system-serif`, `system-mono` | sans, sans, mono respectively |
| radius.control | Quoted finite decimal length, 0-24px | `4px` |
| space.unit | Quoted finite decimal length, .125-2rem | `0.5rem` |
| measure.reading | Quoted finite decimal length, 20-100ch | `65ch` |
| measure.content | Quoted finite decimal length, 20-120rem | `80rem` |

No CSS functions, variables, selectors or arbitrary declarations. Unknown
tokens and duplicate strict token names fail. Defaults are overridden by
accepted legacy resolution decisions in order, then strict source tokens.
Every effective 0.8 token is validated, including resolution values.
Wrong-type resolution values require a newly authored/accepted decision, not
silent coercion. No new resolver authority or model calls in check/build.
Fonts lower to fixed portable system stacks. Arbitrary palettes are not a
contrast-compliance proof.

## Responsive scope and ordering

The existing `responsive / breakpoint NAME max WIDTH / stack|hide|show ID`
syntax is accepted at app scope and, in 0.8, inside components. Width is finite,
greater than zero and at most 10000 CSS pixels. Breakpoint names are unique
within their owner. Different named breakpoints may overlap or share a width.
Matching declarations apply in source order; later rules win for the same
effect. Repeating the same operation/target within one breakpoint is an error;
distinct operations are ordered, not falsely diagnosed as duplicates.

Targets are addressable authored elements in the same app/component structure,
including local conditional/loop nodes but not imported component internals or
slot-fill nodes belonging to another scope. Stack requires a container.
Selectors use source identity, not raw DOM IDs; repeated instances receive the
same definition-local rule. Slot content retains caller source ownership.
`show` restores the authored base display (including explicit layout), not the
most recent responsive stack. Visibility rules override layout while hidden;
stack does not unhide content. Source order resolves hide/show.

## Motion and emission

0.8 emits presentation families only for reachable authored structure and
components, including potential conditional instances and caller-owned slots.
Unused component definitions do not request runtime effects.

Reveal `true`/`once`/`viewport` retains existing lifecycle ownership but uses
opacity only, 150ms ease. `transition "selection"` changes color/background
over 150ms; `"surface"` changes background without padding/layout movement;
`"lift"` explicitly moves up 2px on hover and 1px on activation over 150ms.
Reduced motion disables effects and reveals content. Coarse/no-hover input
disables lift. Native focus and product events remain independent of motion.

`user-pause` retains its source-authored control/status and safe lifecycle;
system reduction wins and native navigation/scrolling remain available.
No reveal means no reveal observer, timer or readiness class. No motion request
means no presentation-only media or visibility listener. Essential product
listeners and teardown are not removed. Static/hydration-failure content remains
readable; only validated hydration may enhance it.

## Unsupported legacy presentation and migration

0.8 diagnoses editorial `role`, `variant`, the `brand` glyph, `user-toggle`,
and decorative attachments/configuration rather than ignoring or reproducing
them. General arrows/symbols remain supported. Brand content uses authored
text or typed assets. Compositions use existing components, inputs and slots.

Marketing migration remains follow-on, requiring independently justified
general constructs for asymmetric layouts, decorative type and typed attachment
placement/compositing/fallback. Do not copy the frozen handcrafted oracle or
move its styling into an untyped escape. 0.7 candidates remain explicitly legacy.

## Diagnostics, artifacts and tooling

Use source-located MYL8001 (property/type/placement), MYL8002 (token),
MYL8003 (responsive), MYL8004 (legacy migration) diagnostics.
Earlier versions reject new properties/component responsive syntax.
New source-map schema 9 adds presentation provenance and component responsive
declarations. Manifest presentation profile is `myelin-neutral/1`; it records
effective tokens and default/resolution/source provenance plus requested effects.
Existing prerender handshake is retained; static/runtime attributes must agree.
Semantic review and editor services must expose new source decisions.

## Acceptance and limits

Test a plain app's absence of unwanted styling/work; contrasting reading,
operations and settings examples; causal computed geometry/type/color changes;
component/slot responsive scope; keyboard/focus/hydration and no-JS behavior;
explicit motion/reduction/teardown; product rules, async outcomes, typed
integrations; deterministic builds and legacy regressions.

Three examples do not prove arbitrary-interface expressiveness. Custom font
packages, arbitrary tracks/styles/animations, container queries and full
marketing/attachment migration are not this slice. No oracle baseline changes,
full-site suite in the persistent worktree, course edits, merge or deployment.
