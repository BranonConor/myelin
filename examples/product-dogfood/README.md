# Myelin 0.6 product dogfood

These applications exercise the RFC 0005 product vocabulary without generated
file edits, real credentials, or network access:

- **Approval desk** uses remembered density, keyed request rows, typed events,
  network and storage integrations, exhaustive decision outcomes, retry,
  timeout cancellation, synchronous rules, and named async-phase rules.
- **Support directory** uses keep-newest search, keyed-each detail loading,
  component-local temporary/derived information, offline and unauthorized
  states, and deterministic directory mocks.
- **Workshop booking** uses keyed workshop components, guarded checkout,
  trusted payment authority, loading/declined/cancelled/paid states, and
  receipt invariants.

Run them from the repository root:

```bash
npm run example:product:check
npm run example:product:build
node --import tsx --test test/product-dogfood.test.ts
```

Each app has a `myelin.config.ts` trusted binding and a `mocks.json` script.
The mocks are accepted only through the checker-approved generated manifest;
they never grant authority or contain credentials. Generated `dist/` folders
are intentionally ignored. `artifacts/expected.json` checks stable hashes for
the vanilla output, manifests, authority/CSP reports, source maps, semantic
review categories, and analysis-only 0.4 migration report.

The test covers loading, success, typed failure, cancellation, remembered
preference, payment receipt, layer-6 before/after review, migration analysis,
and source/lowering/generated trace equivalence. Browser adapters remain mocks;
these examples do not claim production service interoperability or complete
WCAG conformance.
