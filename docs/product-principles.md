# Product principles and current boundary

Myelin is an experimental language for executable product intent. Its initial
focus is stateful administrative interfaces, settings, forms, onboarding,
dashboards and configuration. People and agents can contribute source and
concrete choices; people review those inputs as version-controlled product
intent. The compiler derives implementation, rather than asking a model to
write it at build time.

- **Strict is enforceable, soft is discretionary.** Supported strict syntax
  specifies behavior or checks; `feel` and `prefer` leave visual decisions
  open for resolution. The current mock resolver produces concrete token values.
- **Review inputs before compilation.** Source, resolution decisions and
  configuration are inspectable. A current v1 lock is not evidence of independent
  approval. V2 supports signed approval, exact preview and atomic vanilla
  builds; protected-policy CI enforcement and legacy migration remain deferred.
- **Determinism has inputs.** Identical source, resolved choices, compiler
  version and build configuration produce the same output. Resolution may vary;
  check and build do not call a model.
- **Review product meaning, not invented intent.** Show changed rules,
  behavior, capabilities and source locations where available. A reason is not
  inferred from a diff; a reviewer must supply context and decide whether to
  accept a proposal. Review does not itself enforce acceptance.
- **Name the kind of evidence.** Static checks, runtime guards and invariants,
  recorded requirements, and aspirations are different. Accessibility
  declarations are not a WCAG proof. Browser-side guards are not server-side
  authorization. Example adapters can be simulated, not real services.

The local [policy settings example](../examples/policy-settings/README.md)
shows a supported guard change and its limits. Existing components, integrations
and tooling remain available; broader ecosystem and orchestration ambitions are
not prerequisites for the initial product experience. See the
[specification](specification.md) and [semantic review](semantic-review.md) for
exact support and limitations.

## Audit and next steps

The current compiler covers typed local state, actions, guards, runtime
invariants and a bounded 0.6 product vocabulary. The local reviewer compares
source entities, rules, capabilities and locks and can run sandboxed previews.
The marketing page is an editorial shell with a separate compiled Myelin
reference, not a fully generated site. The larger capability and integration
surface adds substantial setup; the dogfood service examples use mocks.

This iteration starts with the local policy comparison, accurate review and
clearer onboarding rather than replacing those features. Next priorities are
more accessible product-level summaries, durable human decision context and
review across complete project graphs. Current summaries do not infer intent
or record acceptance; source-order rule identities can shift when rules are
inserted. Protected-policy CI enforcement, production integrations and broader
ecosystem orchestration remain deferred, not implied by the demo.
