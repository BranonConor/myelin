# RFC 0006: Semantic documents and editorial presentation

**Status:** Implemented through deterministic visual-conformance convergence
**Language version:** 0.6 additive, gated vocabulary  
**Target:** deterministic vanilla web

## 1. Purpose

Myelin applications need product-facing document structure and presentation
without raw HTML, CSS, JavaScript, framework components, or site-specific
compiler branches. This RFC adds the smallest closed vocabulary required to
author a substantial editorial product surface while preserving executable
product intent.

The first implementation is exercised by `/myelin-compiled/`. Its semantic
conformance profile compares visible content, accessibility-tree structure,
semantic DOM structure, and link behavior independently from geometry, style,
focus geometry, and pixels.

## 2. Semantic document elements

Language version 0.6 accepts these additional structure elements:

- `header`, `nav`, `article`, `aside`, and `footer`;
- `link`, `code`, `codeblock`, `ordered-list`, `list-item`,
  `description-list`, `term`, and `description`;
- transparent `phrase`, addressable `label`, `bold`, `strong`, `italic`,
  `emphasis`, and `break`; and
- decorative closed `symbol` and `cue`; and
- `tabs`, `tab`, and `panel`.

They lower to the corresponding semantic HTML or a closed tab pattern. `phrase`
is a transparent text run and therefore creates no wrapper; `label` is the
addressable inline text primitive. `bold` and `strong`, and `italic` and
`emphasis`, preserve their distinct native semantics. `symbol` and `cue` accept
only the compiler-owned glyph catalog and are hidden from the accessibility
tree without hiding adjacent authored text. `codeblock` may contain structured
inline children and always lowers to escaped `pre > code`. Earlier
language versions reject the new kinds during checking. Existing element kinds
and 0.1-0.6 programs keep their prior meaning.

`link` requires a statically safe `href`; protocol-relative, encoded,
backslash, control-character, and unsafe-scheme forms are rejected. `_blank`
is allowed only with `rel "noopener noreferrer"`, and visible link text cannot
be replaced by an `aria-label`. `nav` and `tabs` require non-empty, unique
accessible names.

`tab` requires `controls`, and its typed `selected` binding determines
`aria-selected`. Association is closed to `association "explicit"` (generated
`aria-controls`/`aria-labelledby`) or `"positional"` (source order without
invented references). Focus is closed to `focus "roving"` or `"sequential"`.
The generated runtime provides Left/Right/Home/End keyboard movement only for
roving tabs and invokes the declared action on activation. Unknown or
non-panel references, invalid static selection sets, and unsupported policies
are checker errors.

The vanilla target emits the complete initial 0.6 component tree into
`index.html`. Static/no-JavaScript output preserves all authored content and
semantic relationships. By default, panels whose interactive state is hidden
remain visible in the static projection and carry `data-myelin-hidden="true"`;
`staticHidden true` preserves an authored initially-hidden panel in both static
and interactive output. After successful runtime validation, the runtime
applies the authored state. Lists lower to exact `ul` or `ol` plus direct `li`
children; description lists require alternating direct `dt`/`dd` pairs.
Heading levels cannot skip forward. Every addressable authored node preserves
compiler source ownership; transparent phrases retain source-map ownership
without manufacturing DOM nodes.

The vanilla manifest keeps its existing string-valued `noJavaScript` field:
`complete-content-all-tab-panels-visible` describes the emitted initial tree
when no authored hidden content is retained; otherwise it emits
`authored-static-projection-with-hidden-content`. Additive `staticProjection`
metadata identifies `content: "initial-state"`, the actual emitted
`hiddenElements` DOM IDs, and `interactions: "require-javascript"`. This corrects
an overbroad descriptive guarantee without changing vanilla schema 2,
`myelin-prerender/1`, hydration digests, or `staticHidden` semantics. Consumers
must not interpret the former blanket description as a guarantee for every
interactive state, or assume a missing older `staticProjection` proves visibility.

## 3. Closed editorial roles

Any semantic element may declare one `role` property from the compiler-owned
editorial role catalog. Roles describe product presentation such as `hero`,
`section-grid`, `workflow`, `code-window`, `review-console`, `terminal`, and
`site-footer`. Unknown roles are checker errors.

The split and section families expose closed responsive variants rather than
raw column declarations: `editorial-split`, `balanced-split`,
`layered-split`, `workspace-split`, `section-grid`, `section-heading`, and
`section-links`. Each variant has compiler-owned desktop ratios, bounded
content widths, and mobile stacking behavior.

The `page-header` role reduces only its top padding on narrow screens, retaining
the bottom breathing room. `eyebrow` uses the subtle foreground token rather
than the darker section-index token. `button-secondary` includes a bounded
12 px backdrop blur behind its translucent surface; unsupported browsers keep
the readable translucent fallback. These are compiler-owned role treatments,
not author-supplied CSS. A brand with a leading image and trailing name uses
ordered `image` and `phrase` children; a link's own literal label still precedes
its children, preserving existing content-order semantics.

An element may also declare one `typography` role from the closed
`display`, `heading`, `body`, `lede`, `eyebrow`, `mono`, `code`, `label`, and
`button` scale. Typography roles select compiler-owned family, weight, size,
line-height, letter-spacing, transform, wrapping, and fallback behavior; they
cannot contain font names or CSS values. Project design tokens bind the trusted
body, heading, and mono font stacks used by those roles.

The 0.7-only `variant` property selects a closed presentation specialization
for an existing role. The initial catalog contains `source-workspace` and
`generated-verdict`; unknown values and use in earlier language versions fail
checking. Variants remain source-mapped declarations and never accept
selectors, properties, or values.

Roles lower only to `data-role` plus deterministic target CSS. They are not CSS
selectors, class names, property bags, or arbitrary styling. Authors cannot
inject declarations, selectors, URLs, scripts, or target-specific code.

The additive `inverse-band`, `scroll-cue`, and `text-link` roles define,
respectively, a full-width high-contrast editorial surface, a decorative
orientation cue, and an understated editorial action. Their colors,
separators, and geometry derive only from design tokens and closed target
rules. They exist because a bounded semantic document needs these recurring
product concepts without inheriting generic card presentation or opening a raw
CSS escape hatch.

The catalog is intentionally small and general. New roles require a language
change, semantic-review visibility, deterministic lowering, and representative
product use.

The document-flow convergence roles remain product-facing and closed:
`actions-start` and `actions-center` select action-group alignment;
`diff-context`, `diff-marker`, and `diff-content` define review rows;
`verdict-marker` and `verdict-status` define review outcomes;
`code-line-number` and the closed code-token roles expose readable source
presentation; `editorial-note`, `review-file`, and `footer-attribution` cover
recurring editorial treatments. They carry no selectors, declarations,
breakpoints, or arbitrary values. Presentation colors are bound through named
strict design tokens with compiler-owned fallbacks rather than authored CSS.

## 4. Reveal, transition, and motion semantics

The legacy policy below is unchanged. Explicit 0.7 also supports RFC0009's
independent `user-pause` document policy: stable native name, memory-only manual
pause, system reduction always winning, static disabled no-JS projection and
private gates shared with attachment scheduling. See the
[normative page-pause contract](../specification.md#document-page-pause-explicit-07).
Clipboard-status outcomes from RFC0009 remain proposed.
RFC0009's 2026-12-18 hub-approved revision narrows that new policy's visible
promise to "Pause animations": compiler decorative CSS, reveals/transitions and
worker scheduling. Native fragments, focus/history/user/host scrolling remain
exceptions, including host-smooth same-root fragments. Revised implementation
is under review; the old adopted-scroll cancellation failure is retained, not fixed.
The legacy policy and presentation rules below are not redefined.

`reveal true` remains the compatible one-time entrance declaration.
`reveal "once"` states that policy explicitly, while `reveal "viewport"`
declares repeatable viewport entry and exit. The vanilla runtime uses one
observer with a closed `8%` threshold and `-8%` bottom root margin, marks
elements initially visible when their top is within `105%` of the viewport,
and applies the generated `is-visible` state. A bounded three-second fallback
makes stalled reveals visible without removing repeatable viewport ownership.

`transition "lift"`, `transition "surface"`, and `transition "selection"` are
closed interaction policies for controls, hoverable rows, and selected
controls. They lower to deterministic generated CSS including hover, focus
within, active, coarse-pointer, and reduced-motion behavior. They are not CSS
property bags or animation primitives.

`motion "user-toggle"` on an owned document surface and `motionControl true`
on a generated button declare the optional reduced-motion ambient override.
The compiler owns the source-bound storage key, generated event handling,
failure event, visible authored enable/disable labels and reload. It does not invent an
`aria-label` or pressed state absent from the authored product. A document permits
one screen-level owner, and every control must be its descendant; reusable
components cannot own the policy or its controls. The override restores only
the declared decorative contour motion; reveal and interaction transitions
remain eliminated under `prefers-reduced-motion`.

Reveal never controls whether content exists or is accessible.

### 4.1 Oracle inventory used by the compiled candidate

- The header is immediately visible and is not reveal-managed. Hero eyebrow,
  title, lede, actions, and status participate in reveal; the decorative scroll
  cue does not.
- Reveal starts from `opacity: 0` and `translateY(28px)` only after JavaScript
  readiness. Entry/exit uses threshold `.08`, bottom root margin `-8%`, and an
  initial `105%` viewport-top allowance. Opacity lasts `750ms ease`; transform
  lasts `750ms cubic-bezier(.2,.8,.2,1)`. The oracle defines no per-item delay
  or stagger.
- Primary and secondary actions transition transform/background/color for
  `250ms`; hover lifts `3px`. Workflow rows transition padding/background for
  `250ms` and add `1.4rem` inline padding. Coarse/no-hover input suppresses both
  movements. Focus remains the shared `2px` visible outline with `5px` offset.
- Review tabs change selection, panel visibility, and the file label in the
  same activation transaction. Keyboard focus/roving selection remains owned by
  the generated ARIA tab implementation; no animation completion gates state.
- The CSS contour fallback drifts for `4.8s ease-in-out infinite`. Reduced
  motion disables smooth scrolling, reveal movement, interaction transitions,
  and contour animation. The explicit local override restores only decorative
  contour motion and keeps reveal content immediately visible.
- Document hiding pauses owned scheduled work; becoming visible resumes it.
  `pagehide` and explicit destruction release observers, listeners, media
  subscriptions, and bounded timers. No-JavaScript and hydration-failure paths
  never receive the readiness class, so all content remains visible.

Observer, timer, media-query, document, and global listeners have one generated
runtime owner. Reconciliation reuses that owner, visibility pauses and resumes
observation, replaced nodes are rejected before mutation, and `pagehide` or
`myelin.destroy()` disconnects observers, clears the bounded timer, and removes
all listeners. Enhancement attaches only after prerender validation. Missing
JavaScript, a hydration mismatch, missing observer support, and reduced motion
all leave meaningful content visible.

## 5. Prerender ownership and hydration

Language version 0.6 vanilla output uses the versioned
`myelin-prerender/1` contract. Every authored DOM node carries exactly one
source entity in `data-myelin-source` and one runtime owner in
`data-myelin-instance`. Component use sites and keyed lists derive opaque,
deterministic identities from source identity, parent identity, and typed
canonical keys; authored key strings never become DOM IDs.

The root records the contract profile and digest. Startup renders the initial
runtime model independently, validates the root digest, static DOM structure,
attributes, text, and initial state, and only then reconciles the static
projection to interactive state. Matching nodes are retained rather than
wholesale replaced. A digest, DOM, state, or compiler/runtime mismatch emits
`myelin:hydration-mismatch`, marks the root visibly failed, leaves the existing
content intact, disables generated actions, and does not rebuild from the
serialized model.

Non-document hosts that intentionally mount only the generated runtime model
must opt in with `data-myelin-unprerendered`; absence or removal of the normal
profile attribute is otherwise a visible `profile` mismatch, not a fallback.

## 6. Clipboard action

An action may contain:

```myl
copy commandText
```

The expression must be a string. It is evaluated inside the atomic action, but
the browser clipboard write occurs only after the state transaction and
invariants commit and only for a trusted generated-control activation.
Programmatic invocation dispatches `myelin:clipboard-failure` with
`user-activation-required`; browser rejection dispatches the same event with
`rejected`. Neither is silently reported as success. The operation grants no
DOM, navigation, network, storage, or arbitrary script authority.

### Transient success feedback (0.7)

This policy remains unchanged. The additive persistent
[`clipboard-status` policy](../specification.md#persistent-clipboard-status-explicit-07)
uses five different required properties and a separate locally owned
polite/atomic status target. It preserves direct-copy trust and atomic action
semantics while keeping the native button name stable and rendering persistent
literal pending/outcome/recovery. The policies cannot be mixed. RFC0009
defines lifecycle, static safety and pending human-acceptance obligations.

A regular button may opt into the closed clipboard outcome policy using
existing structural properties:

```myl
button copy-reference "Copy reference" action "copyReference" feedback "clipboard-success" feedbackLabel "Reference copied" feedbackDuration 800
```

All three properties are required together. `feedbackLabel` is non-empty
literal text; `feedbackDuration` is an integer literal from 1 to 2147483647
milliseconds. The parameterless local action must contain exactly one direct
`copy` and no `await` or `cancel`. Submit and motion-control buttons cannot use
this policy. Synchronous state changes and emitted events retain their existing
transaction semantics; feedback describes the direct copy, not aggregate action
success or the outcome of an emitted handler.

The label changes only after `writeText` fulfills. Missing clipboard support
reports `unavailable`; getter/call exceptions and promise rejection report
`rejected`. Ordinary programmatic invocation cannot claim trusted activation.
Guard skips and rollbacks start neither I/O nor feedback. Existing unannotated
copy actions gain no transient presentation.

Each generated control owns its latest activation and at most one reset timer.
A newly committed trusted activation clears prior feedback; only its own
still-live fulfillment starts the duration. Stale results cannot change the
label or shorten a newer success. Component generations, conditional removal,
owner cancellation, runtime replacement, `pagehide`, and `destroy` revoke
ownership and clear timers. Browser writes already in flight cannot be undone.
Revoked results are consumed without reviving presentation or emitting from a
destroyed runtime.

Root detachment also revokes feedback permanently for that activation, even if
the same root is reinserted before the write settles. One lazily installed,
runtime-owned `MutationObserver` watches child-list changes along the root's
ancestor chain, not every descendant mutation. Removal of the root or a
tracked ancestor clears overlays/timers and invalidates pending generations.
Unrelated sibling mutations and normal root-contained reconciliation do not
revoke feedback. The observer disconnects on shutdown; legacy applications
without feedback install none.

The observation boundary is native mutation delivery, not a synchronous DOM
removal hook. Before reconciliation, new activation, settlement, or reset, the
runtime also drains queued removal records, including same-batch
remove/reinsert and promise-before-observer races. Reconnected roots remain
usable for new trusted activations; old success cannot revive. Detached
reconciliation finds controls only inside the owned root and retains the latest
authored content. If `MutationObserver` is unavailable, transient feedback
fails closed and emits `myelin:feedback-failure` with code `MYLR6003` and reason
`mutation-observer-unavailable`; ordinary clipboard I/O remains available with
its existing success/failure semantics.

Feedback overlays visible text without mutating state, replacing the button,
changing its explicit accessible label, or moving focus. Reconciliation retains
the overlay until its elapsed deadline and reset restores the latest authored
content, including changed bindings, not a captured DOM string. Static HTML and
initial hydration always contain normal content. Visibility does not extend the
duration, although browser scheduling can delay a reset callback. This is not a
general timer API, an arbitrary DOM target, or an authored continuation.

## 7. Determinism and security

- Generated HTML, CSS, JavaScript, manifests, traces, and source maps remain
  compiler-owned deterministic output.
- Content is HTML-escaped. Links and images retain the existing safe URL
  policy.
- Duplicate authored IDs are rejected; generated component/key identities are
  opaque and cannot clobber named browser properties.
- The runtime is external JavaScript and authored strings cannot break into
  executable script or style content. The CSP remains compatible with
  `script-src 'self'` and external CSS without `unsafe-inline`.
- There is no raw HTML/CSS/JS escape hatch.
- Editorial roles cannot name selectors or declarations.
- Reveal, transition, and motion values are closed enums checked before output.
- Motion controls cannot select storage keys, listeners, selectors, or scripts.
- Clipboard receives only the checked string expression.
- Reveal code observes generated nodes only and owns one bounded observer and
  timer regardless of reconciliation count.

## 8. Review and tooling

The existing structure/source-map review path records the new policies as
ordinary checked element properties with source spans and generated entity
identity. The manifest exposes the closed experience and ownership contract.
Runtime traces record hydration, motion-policy selection, reveal ownership,
visibility pause/resume, and teardown. Language tooling derives completion and
hover from the shared construct catalog; VS Code grammar highlights the added
closed words. Source-map schema 7 continues to bind the
`myelin-prerender/1` DOM ownership attributes so review and runtime traces use
the same generated entity IDs without duplicate or missing ownership.

## 9. Conformance boundary

The versioned comparator records exact visible-content, normalized
accessibility-tree, semantic-structure, and link projections for every required
viewport and mode. Accessibility normalization removes browser-only text/layout
segmentation while preserving meaningful roles, names, descriptions, states,
hierarchy, headings, lists, code, tabs, links, images, and controls. Link
comparison resolves authored destinations against the mounted repository
subpath and compares label, resolved destination, target, rel, and keyboard
order. Ordinary rendered prose normalizes layout whitespace, while `pre` and
`code` preserve exact line breaks and indentation so formatting differences
cannot pass as content parity. These semantic gates do not imply geometry,
typography, focus geometry, color, or pixel parity.

Typed presentation attachments and deterministic visual conformance are
specified separately; GPU raster bytes are not cross-driver evidence.
