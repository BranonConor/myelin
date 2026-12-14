# Myelin limitations and roadmap

## Deliberate MVP limitations

- The grammar is line-oriented and supports one application per file.
- Soft decisions currently materialize as literal token values only.
- Invariant expressions are preserved but not parsed or evaluated.
- Accessibility declarations are metadata plus a few structural checks, not a conformance proof.
- Behavior supports only `set` and `toggle`; there are no effects, navigation, persistence, async operations, or computed expressions.
- The vanilla runtime exposes state through a document data attribute but has no declarative state-to-view bindings.
- Lists have no dedicated item syntax.
- Vanilla HTML/CSS/JavaScript is the sole supported target and semantic reference backend.
- TypeScript configuration is intended to be data-oriented.
- Resolution locks bind to the whole source hash and use source-order soft-intent IDs.
- There is no formatter, language server, source-map from generated code, or visual review UI.

## Near-term roadmap

1. Add explicit stable IDs for soft intents and hash individual intent inputs.
2. Define schemas for typed resolution categories beyond design tokens.
3. Implement a small invariant and condition expression grammar.
4. Add state-dependent visibility, text, attributes, and repeated data.
5. Expand accessibility validation with semantic heading and landmark checks.
6. Define a semantics-conformance suite for future framework compatibility adapters.
7. Add `myelin format` and a language server with diagnostics.
8. Define lock provenance, approval, and CI policy.
9. Add a visual resolved-IR inspector that shows source, decisions, and preview together.
10. Version the language and backend capability contracts independently.

The product sequence is intentionally IDE-first: language server, IDE extension, visual review and approval, embedded deterministic preview, then a bidirectional canvas over the same `.myl` source. Agent harness integrations can evolve in parallel but are not the primary product surface.

## Important open design questions

- Should soft intents receive mandatory authored IDs, or can structural hashes make generated IDs stable enough?
- Which decisions are safe as resolver-owned data, and which must always remain strict source?
- Should invariants constrain only generated structure, or also runtime traces and external effects?
- How should reusable components and multi-file composition work without exposing framework concepts?
- What is the smallest portable model for navigation, persistence, data loading, and failures?
- Should lock approval be embedded metadata, a signed artifact, or enforced entirely by repository workflow?
- How can a visual review tool prove that its preview corresponds exactly to the source, lock, compiler, and target versions under review?
