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

The first implementation is exercised by `/myelin-compiled/`. It does not claim
complete parity with the handcrafted marketing site.

## 2. Semantic document elements

Language version 0.6 accepts these additional structure elements:

- `header`, `nav`, `article`, `aside`, and `footer`;
- `link`, `code`, and `codeblock`; and
- `tabs`, `tab`, and `panel`.

They lower to the corresponding semantic HTML or ARIA tab pattern. Earlier
language versions reject the new kinds during checking. Existing element kinds
and 0.1-0.6 programs keep their prior meaning.

`link` requires a statically safe `href`. `tab` requires `controls`, and its
typed `selected` binding determines `aria-selected` and roving `tabindex`.
`panel` accepts a typed `hidden` binding. The generated runtime provides
Left/Right/Home/End keyboard movement and invokes the tab's declared Myelin
action on activation. It also derives each panel's `aria-labelledby` from the
tab that controls it; unknown or non-panel `controls` references are checker
errors.

The vanilla target emits the complete initial 0.6 component tree into
`index.html`. Static/no-JavaScript output preserves all authored content and
semantic relationships. Panels whose interactive state is hidden remain
visible in that static projection and carry `data-myelin-hidden="true"`; after
successful runtime validation, the runtime applies the authored `hidden`
state. Lists lower to `ul > li` while preserving compiler ownership on the
authored child node.

## 3. Closed editorial roles

Any semantic element may declare one `role` property from the compiler-owned
editorial role catalog. Roles describe product presentation such as `hero`,
`section-grid`, `workflow`, `code-window`, `review-console`, `terminal`, and
`site-footer`. Unknown roles are checker errors.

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

## 4. Reveal, transition, and motion semantics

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
failure event, pressed state, accessible label, and reload. A document permits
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

## 9. Deferred work

Richer inline text runs and ordered/description-list primitives remain
deferred. Typed presentation attachments and deterministic visual conformance
are specified separately; GPU raster bytes are not cross-driver evidence.
