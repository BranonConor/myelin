# Visual conformance

Myelin target adapters use the versioned
`myelin-web-visual-conformance/1` profile to compare an oracle with a generated
candidate. The profile is route-agnostic: a checked-in configuration identifies
routes, semantic regions, interaction setup, focus cases, viewports, renderer
modes, and thresholds. Product generation never reads the oracle or any
conformance artifact.

## Proof-of-concept scope and known limitations

PR83 demonstrates separate legacy and local-only enhanced artifacts, existing
authored accessibility controls, and trustworthy evidence boundaries. The POC
prioritizes growing Myelin's intent-driven, deterministic language capabilities,
not exhaustive parity certification. Reusable authored components are a
subsequent language-capability demonstration, not part of this change.

Native integration at `083a554` remains unresolved. The wrong-artifact
native-only control completed 26/27 cases: the controlled clipboard rejection
timed out waiting for failure guidance. Its one authorized observation-only
repeat reproduced that failure, also 26/27. The valid-child comparison control
separately completed 26/27 with a normal-motion pause pressed-state assertion
failure; it was not repeated. No-index, retained-index and valid-outer controls
each passed 27/27. Admission/supersession checks succeeded separately, including
eight invalid-evidence configurations rejected before browser work.

The user accepts these unresolved interactions as nonblocking **POC
limitations**, not as fixed, passed, flaky or proven unrelated to the change.
Historical failed receipts remain intact. Later independent diagnostic prefixes
were incomplete, had an observer-timing limitation, and establish neither cause
nor acceptance. No assertions, input gestures, waits, CI checks or frozen
comparison rules are disabled or relaxed for this closeout.

The full legacy and enhanced matrices remain attributed to their original
runs, including the later `2ee31c0` evidence; they are not new-head raster
certifications. All 54 enhanced raw mismatches remain unwaived. Broad
`replacementReady: false`, `independentAcceptance: pending` and
`routeReplacementApproved: false` remain unchanged, as do the two reuse gaps
and manual AT, designer and security obligations. This POC disposition grants
no production route swap, new public enhanced route or package release.

## Deterministic capture contract

- Google Chrome 159 in `--headless=new`, with sRGB output, SwiftShader ANGLE,
  `en-US`, UTC, disabled background networking, and a fresh temporary profile.
- Viewports are 320×740, 375×812, 390×844, 768×1024, 1024×768, and
  1440×1000. Mobile widths use device scale factor 3; others use 2.
- The adapter serves oracle and candidate files from separate ephemeral
  loopback origins and captures them in separate Chrome processes with separate
  profiles, history, storage, and CDP targets. Both origins reject framing and
  being framed, external connections, forms, objects, oversized files, and path
  traversal. The oracle server does not expose candidate files.
- Capture waits for `document.fonts.ready`, successful image decode, validated
  compiled hydration, attachment readiness plus an acknowledged stable frame
  or truthful fallback, and three consecutive rendered-frame checks that every
  configured region selector is present. No arbitrary initialization sleep is
  part of the capture contract. Every CDP
  operation has a 180 second timeout so resource-starved CI fails explicitly
  rather than hanging. Web fonts are forbidden; the effective
  font family and metrics are recorded.
- Transitions, caret rendering, and nondeterministic animation are disabled
  only for capture through a CDP inspector stylesheet, so stabilization does
  not require weakening either route's CSP. Reduced-motion is separately
  emulated.
- Every mode starts from a new document in a fresh browser profile. Capture
  resets pointer-independent animation, caret, transition, and smooth-scroll
  state before each region; region setup may activate only checked-in typed
  interactions. Focus cases programmatically exercise the same focus-visible
  presentation and require a visible outline.
- CSS, reduced-motion CSS, no-JavaScript static fallback, and a forced WebGL
  contract mode are covered. Pixels gate only deterministic CSS/static modes.
  WebGL certifies attachment placement, CSS and pixel dimensions, bounded DPR,
  fallback selection, lifecycle, canvas geometry, accessibility hiding, and a
  renderer-acknowledged stable frame. The protected harness installs a
  per-run conformance handshake before product code and requests a fixed
  pointer/time frame; the generated worker returns a SHA-256 digest of a bounded
  256×256 decoded-pixel readback before readiness can pass. Production behavior
  is unchanged when that handshake is absent. Attachment-reported renderer
  identity is not treated as independent proof that pixels exist.

## Evidence and thresholds

Each region compares normalized visible text, a bounded Chrome accessibility
subtree, link and ARIA semantics, element geometry, computed typography,
colors, backgrounds, borders, radii, shadows, every visible image asset,
attachment state, and
viewport overflow. Pixel comparison uses per-channel tolerance plus normalized
mean absolute error and a luma structural-similarity measure. The checked-in
thresholds are intentionally strict:

Reported floating-point metrics are normalized to eight decimal places to
remove sub-nanometric browser-process jitter; this precision is orders of
magnitude tighter than every configured acceptance threshold.

| Category | Acceptance |
|---|---|
| Text/content | Exact after whitespace normalization |
| Accessibility | Exact landmark, heading, link, button, tab, and image projection |
| Geometry/spacing | ≤2 px worst property and ≤0.75 px mean |
| Typography | ≤0.5 px size/line-height/letter-spacing; family/weight exact |
| Color/border/radius/shadow | ≤2 channel values; non-color values exact or ≤2 px |
| Assets | Exact SHA-256 bytes/media type; decoded intrinsic dimensions and rendered placement ≤2 px; ratio, fitting, and authored dimensions exact |
| Breakpoints/overflow | Exact visibility and no horizontal overflow |
| Focus | Visible outline and ≤2 px geometry drift |
| Pixels | ≤1.5% pixels beyond 12/255, ≤0.6% normalized MAE, luma similarity ≥0.995 |

The geometry and semantic gates prevent anti-aliasing from hiding structural
drift; the pixel gates catch paint regressions that computed style cannot.
Threshold changes require review of this document, the configuration, and the
oracle evidence together. They must not be loosened merely to accept a
candidate.

## Baseline integrity

`npm run site:visual:check` refuses dirty or partial runs. It creates a detached
checkout of the exact commit, installs the lockfile with `npm ci`, packs the
`myelin` package, installs that exact tarball into an isolated compiler
workspace, rebuilds both routes, and verifies the full live matrix. The report
records the commit, lockfile digest, package name and version, tarball
integrity, tarball SHA-256, oracle build digest, and candidate build digest.

Verification checks the live oracle against the checked-in oracle baseline,
including the configuration digest, browser identity, complete viewport/mode/
region inventory, and oracle evidence hashes. A stale, incomplete, or modified
oracle fails before candidate approval. The failure report records per-case
metrics while retaining no screenshot bytes or volatile encoded-image digests.

Only `npm run site:visual:baseline` can replace the baseline, and only with the
explicit `MYELIN_APPROVE_VISUAL_BASELINE=1` environment gate. The command writes
structured JSON, not screenshots. It rejects paths outside `site/dist`, caps
evidence size, and records the oracle build digest. Baseline changes therefore
remain small, source-reviewable, and tied to an intentional oracle/source
change. Candidate bytes are never baseline inputs.

The historical pinned Chrome 159.0.8154.59 legacy detached-package certification passes
288/288 region cases and 12/12 focus cases with the profile and oracle baseline
unchanged. All 18 former hero pixel failures pass, including 1440×1000 in CSS,
reduced-motion, and static modes. Maximum geometry/mean drift is
0.8125/0.203125 px; measured typography, border geometry, and color drift are
zero. Pixel mismatch beyond 12/255 is zero, maximum normalized MAE is
0.00103427, and minimum luma similarity is 0.99992096. Nonzero MAE means the
images are not byte-identical.

That legacy `visual-report.json` derives `summary.replacementReady` only from the complete
automated matrix and reports true. It does not certify every product
interaction or authorize deployment. The broader inventory remains false
pending two candidate component-reuse gaps and independent acceptance. The clipboard implementation gap is closed by
the checked 0.7 `clipboard-success` policy, verified through native clipboard
write/read, pointer/Enter/Space activation, deferred success/reset, explicit
failure, repeat/stale outcomes and teardown. Deterministic conformance adds
instance isolation, keyed/conditional removal, restoration and hydration.
The inventory records that contract separately from independent acceptance
and route permission. The 300 region/focus cases include 144 actual raster
comparisons under the unchanged exclusions, not arbitrary-browser acceptance.
Independent
final visual/product/security review and separate explicit user route-swap
approval are still required. Hero capture covers the visible header as well
as the section; permanent browser regressions additionally check brand paint
order, responsive header padding, eyebrow contrast, and secondary-action blur.

The browser matrix also runs native product probes before capture-specific
focus fixtures, without an inspector stylesheet or reveal/animation suppression.
Hero actions now declare the existing viewport reveal policy. Normal and
reduced-motion traversal settles on a visible primary action, Enter reaches
the review fragment, and native wheel input exercises normal-motion reentry.
At 1440x900 the normal-motion scroll observations remain 664 px on the oracle
and 636 px on the candidate; reduced-motion observations are 636 px on both.
This residual unsuppressed scroll difference is not an exact native-scroll
parity claim or a change to the frozen focus capture thresholds.

Native Control change activation preserves the settled CSS/reduced renderer
label with no repeated text mutation. An alternate dispatch-board product
additionally checks CSS, reduced-motion, actual WebGL worker readiness, and a
deliberately failing worker, unrelated actions, ordinary content updates,
external duplicate IDs, and teardown. Controlled DOM/runtime tests cover stale
worker messages and replacement/reconnect ownership; they are not native GPU
or assistive-technology evidence. Normal-preference pause controls, dedicated
visible/live clipboard outcomes, manual accessibility, and independent security
acceptance remain pending separately.

## Named artifact evidence

`site/scripts/artifacts.mjs` selects only `legacy-parity` (default) or
`enhanced-local`. Selection controls the source/config, output served and
digested, installed-package build, mounted native probes and report directory,
not merely the report name. Enhanced output is local-only at
`site/local/dist/enhanced`, never under the Pages upload tree. Legacy report
paths remain compatible; enhanced reports live under
`site/parity/enhanced-local`.

Verification preserves this profile's capture rules, selectors, setup,
baseline checks, algorithms, thresholds and exclusions for both artifacts.
The enhanced result intentionally does not pass frozen parity. Status/control
text, order, no-JavaScript state, clipboard outcomes and resulting geometry
are recorded as raw mismatches, not exemptions. Missing selectors, setup or
capture errors are evidence failures, never completed comparisons.

The corrected `myelin-case-ledger/2` records every planned region/focus ID.
Attempted means at least one actual oracle/candidate capture invocation;
completed means a comparison returned, independently of its outcome or a later
lifecycle error. Separate per-side capture and screenshot starts/completions
and actual pixel-comparison starts/completions have explicit planned
denominators. A raster attempt requires an actual `Page.captureScreenshot`
call; raster completion requires `comparePixels` to return. Shared preparation
and lifecycle operations retain their errors and affected-case links without
inventing individual attempts. Thus errored and not-attempted can overlap;
`unresolved` separately counts cases without a recorded outcome. Passing cases retain comparison metrics; full mismatch/error
records are referenced by path and SHA-256. Individual files retain the
existing size cap; oversized raw diagnostics remain explicitly failed rather
than truncated. The full matrix is 288 regions plus 12 focus cases, with 144
actual rasters; semantic gates overlap those same regions. A failed global
setup cannot manufacture 300 completed cases.

The layout, semantic and visual matrices are final full-matrix snapshots, not
unmarked intermediate region-only counts. Frozen capture/comparison functions,
selectors, thresholds and exclusions remain unchanged.

**Superseded diagnostics:** original c65/00b receipts retain their original
`/1` accounting and attribution. Independent review at `00b9660` demonstrated
49 shared preparation calls and zero region captures incorrectly reported as
300 attempts/144 raster attempts. The author's earlier one-sided missing-selector
probe did execute oracle captures; it did not prove zero attempts. Neither
historical failure nor its original receipt is rewritten by the `/2` correction.

Each new comparator/certifier invocation first supersedes fixed report aliases
through `current-run.json` (`myelin-evidence-run/1`). The index identifies the
run, publication state, success, report hashes, errors and exact recovery
locations. Consumers must require `publication: "complete"` and
`reportsCurrent: true` before using the aliases as a coherent current set;
`success` separately preserves raw comparison failure. Prior bytes remain in
`runs/<id>/previous`; new raw evidence remains in `runs/<id>/raw`.
A null report hash means that component was not produced by that run; only
non-null hashes bind current reports. The final certifier binds both comparison
and separate acceptance receipts, not the comparison run's acceptance placeholder.
An existing comparison alias requires an authoritative index with the expected
profile, artifact, run identity, complete/current state and exact report hash.
Missing, malformed or unreadable indices are failures, not implicit historical
references. A complete raw-mismatch comparison remains usable for separate
positive acceptance: publication completeness does not require parity success.
Native-only acceptance is available only when the comparison alias is absent;
it records `legacyComparison.status: "not-run"` and supersedes prior certificate
and acceptance claims even if no index previously existed. Superseded alias bytes
are preserved. Admission failures are durable before any native/browser work.

After closed artifact selection, forbidden report paths, narrowed matrices,
executor errors and dirty-checkout rejection also supersede prior current
success. Certification snapshots source commit/tree and git cleanliness before
writing any evidence, and decides the cleanliness gate from that snapshot.
Unknown artifact selectors still fail without selecting or mutating a report
destination. The original c65/00b and ae5d36f evidence remains historical;
this closes the missing-index and early-preflight omissions in ae5d36f.

Current comparison admission supports exactly two index relationships.
A `comparison` index must have the same run identity as the actual visual
report. A `certification` index instead binds its certificate by hash and run
identity; that certificate must agree with the report's build provenance and
bind the hash of its fixed run-local child index. The child must be a current
comparison index for that report, with a distinct run identity from its parent.
Unsupported kinds, unrelated IDs, inconsistent references and changed child
bytes fail before browser work. No equality is imposed between a genuine
outer certification ID and its child report ID.

Before native acceptance supersedes a valid outer certificate, its validated
child comparison becomes the current comparison context. The previous index
and certificate are archived, and new receipts distinguish the index consumed
at admission from the actual comparison run and the resulting context.
This preserves repeatable child admission without retaining an incomplete
outer certification claim.

When the comparison alias is absent, native-only supersession always creates
a fresh selected-artifact run, clears all comparison-current hashes and moves
old comparison context and certificate/acceptance aliases to history.
Readable retained JSON objects are history only, including wrong-artifact or
unsupported-kind metadata; none of their run/artifact/current claims is reused.
Malformed JSON, non-object indices and unreadable indices fail explicitly.
The original index is archived without parsing before failure publication,
so the diagnostic does not erase the invalid input. Index absence alone is
allowed only together with comparison absence. These rules supersede the
retained-index and unrelated-child-ID omissions in the 2ee31c0 consumer.
Preflight errors publish an explicitly incomplete visual report and ledger.
Copy/publication failures invalidate aliases and leave a failed index rather
than a stale certificate. Cleanup is finalized separately; a failed raw copy
retains the temporary checkout, and a cleanup failure records its location.
Non-ENOENT I/O errors remain failures. These retained histories are local
evidence, not Pages output or a new acceptance baseline.

Restricted builder admission checks the exact real Node argument/grant list
before source inspection or output mutation and rejects inherited Node options.
Directory-only permission probes are defense in depth, not proof against an
extra descendant-file grant. The reviewed admission defect was not evidence
of oracle consumption by the already-narrow compiler child.

Versioned artifact provenance supplements, rather than redefines, existing
receipt fields. It binds descriptor and input bytes, source graph, source
commit/tree and clean-at-start scope, lockfile, exact tarball and installed
compiler, assets/attachment/output, harness/contract/config/baseline hashes,
and explicit executor attribution. Browser identity includes live CDP product
and the actual executable SHA-256, not merely a launcher version. Report and
case hashes are recorded outside the files they hash. Historical receipts
retain their original revision/executor; a later evidence commit does not
retroactively certify its own final head.

The separate checked-in `myelin-accessible-enhancement-acceptance/1` contract
defines positive enhanced behavior and pending human obligations. Its native
runner checks the actual enhanced source and local dependency mounts; controlled
faults are explicitly labeled. It is not a new frozen baseline. Certification
retains separate `legacyComparison` and `enhancementAcceptance` outcomes and
propagates the comparator's nonzero status even when positive enhanced checks
pass. The latter cannot borrow legacy readiness. Manual AT, designer, security,
independent acceptance and explicit route authorization remain separate gates.

The checked-in two-artifact receipts describe author execution at
`c65c927baefb244ece645df4614cc5dedfbd8045`, not a later evidence commit.
Legacy completed and passed 300/300 cases and 144 rasters. Enhanced completed
the same 300 cases and 144 rasters, with 246 passes and 54 raw mismatches and
nonzero exit: 48 hero/try region cases and six review/copy focus-order cases.
Twelve region cases additionally flag try-logo placement (roughly 21-56 px
vertical displacement); their actual image bytes/dimensions/fitting match.
These consequences remain reviewable layout differences, not automatically
approved design. There were no per-case setup/capture errors in that run.
The separate positive inventory executed 27/27 cases; that count is not the
full RFC, product, manual AT, designer or security acceptance inventory.
