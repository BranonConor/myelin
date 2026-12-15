# RFC 0006: Semantic documents and editorial presentation

**Status:** Implemented first slice  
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

## 3. Closed editorial roles

Any semantic element may declare one `role` property from the compiler-owned
editorial role catalog. Roles describe product presentation such as `hero`,
`section-grid`, `workflow`, `code-window`, `review-console`, `terminal`, and
`site-footer`. Unknown roles are checker errors.

Roles lower only to `data-role` plus deterministic target CSS. They are not CSS
selectors, class names, property bags, or arbitrary styling. Authors cannot
inject declarations, selectors, URLs, scripts, or target-specific code.

The catalog is intentionally small and general. New roles require a language
change, semantic-review visibility, deterministic lowering, and representative
product use.

## 4. Reveal semantics

`reveal true` declares ordinary entrance reveal intent. The vanilla runtime
uses one intersection observer, adds an `is-visible` state, stops observing
visible nodes, and disconnects it through `myelin.destroy()` or `pagehide`.
When intersection observation is unavailable, the page is hidden, or observer
delivery stalls, content becomes visible. Reduced-motion CSS removes movement
and transition.

Reveal never controls whether content exists or is accessible.

## 5. Clipboard action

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

## 6. Determinism and security

- Generated HTML, CSS, JavaScript, manifests, traces, and source maps remain
  compiler-owned deterministic output.
- Content is HTML-escaped. Links and images retain the existing safe URL
  policy.
- There is no raw HTML/CSS/JS escape hatch.
- Editorial roles cannot name selectors or declarations.
- Clipboard receives only the checked string expression.
- Reveal code observes generated nodes only and owns one bounded observer.

## 7. Review and tooling

The existing structure/source-map review path records the new semantic kinds,
properties, source spans, state, actions, responsive rules, strict tokens, and
generated preview. Language tooling derives completions and hover from the
shared construct catalog; VS Code grammar highlights the added closed words.

## 8. Deferred work

This slice deliberately defers typed presentation attachments, GPU contour
binding, richer inline text runs, ordered/description-list primitives, named
transition variants, and exact handcrafted visual parity. The compiled route
uses the static CSS contour treatment until a hostile-host attachment contract
can be designed and independently reviewed.
