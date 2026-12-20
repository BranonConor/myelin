# Exact compiler-bound expectations

`expected.json` is the unchanged historical artifact present at revision
`e923e435d2fccbdcfdd02631c7eb14df92b91597`, compiler `0.1.0`. Reproducing that
baseline requires that revision's compiler, dependency lock, inputs and tests.
It is not a claim that the development compiler emits the same complete bytes.

`expected-0.2.0-next.1.json` belongs to the development compiler and records its
exact implementation identities, not just its version label. The existing
product-dogfood test compares every emitted file against this expectation and
requires two independently staged clean builds to agree. Unknown compiler
versions fail rather than silently select or regenerate an expectation.
Runtime behavior, semantic review, migration and trace assertions remain
separate requirements: repeatable bytes alone do not establish compatibility.

The existing `UPDATE_DOGFOOD_ARTIFACTS=1` opt-in updates only the explicitly
selected current expectation. Run the test normally afterward. Never regenerate
the historical artifact with a different compiler or update site attachment
bindings/approvals as part of this fixture.
