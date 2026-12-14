# Semantic review example

This scenario reviews a travel-readiness UI across authored structure, state,
actions, invariants, accessibility obligations, responsive behavior, strict
tokens, and soft intent. The proposal adds a reset path, follow-up state, a
meaningful image requirement, a wider compact breakpoint, and changed
elaboration choices.

The reviewed product is authored in Myelin. The semantic reviewer itself uses
TypeScript and browser JavaScript because Myelin v0.1 cannot yet express dynamic
artifact loading, semantic change collections, source navigation, iframe
sandboxing, or relationship diagrams. This is meaningful dogfooding, not a
claim that the review tool is self-hosted.

From the repository root:

```bash
npm install
npm run review:example
```

Open <http://127.0.0.1:4174>. The primary view is the semantic classification;
the complete source is available in the **Source diff** tab.
