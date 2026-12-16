# Visual conformance

Myelin target adapters use the versioned
`myelin-web-visual-conformance/1` profile to compare an oracle with a generated
candidate. The profile is route-agnostic: a checked-in configuration identifies
routes, semantic regions, interaction setup, focus cases, viewports, renderer
modes, and thresholds. Product generation never reads the oracle or any
conformance artifact.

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
- Capture waits for `document.fonts.ready`, all images, a 500 ms JavaScript
  initialization window (200 ms without JavaScript), and three consecutive
  50 ms checks that every configured region selector is present. Every CDP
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
  WebGL certifies attachment placement, fallback selection, lifecycle, canvas
  geometry, accessibility hiding, and stable surrounding layout. Attachment
  status is not treated as independent proof that a shader executed.

## Evidence and thresholds

Each region compares normalized visible text, a bounded Chrome accessibility
subtree, link and ARIA semantics, element geometry, computed typography,
colors, backgrounds, borders, radii, shadows, assets, attachment state, and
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
| Assets | Intrinsic and rendered dimensions ≤2 px; source basename exact |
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

The current candidate is not replacement-ready. The responsive geometry and
typography slice passes 36/288 region cases and 0/12 focus cases while keeping
the fixed profile unchanged. Computed typography and border geometry have zero
numeric drift across the full matrix, and manifesto/workflow geometry passes
all viewport/mode cases. Remaining layout, color/style, focus, and pixel work
must close without changing this profile's acceptance thresholds.
