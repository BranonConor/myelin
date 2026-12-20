# Myelin marketing site

A cinematic, hand-authored static marketing site built around Myelin's official
Black Diamond identity and layered-channel principle.

## Run

```bash
npm install
npm run site:dev
```

Open <http://localhost:4175>. Production output is written to `site/dist/`.

For the local-only [interactive Myelin course](../course/README.md), use
`npm run course:dev` instead. It serves the unchanged marketing output alongside
<http://127.0.0.1:4176/myelin/learn/> and supports direct lesson URLs. It does not
add course files or navigation links to the production build.

The public site is expected at <https://branonconor.github.io/myelin/>. Its
deployment status is available in the
[GitHub Pages workflow](https://github.com/BranonConor/myelin/actions/workflows/pages.yml).

```bash
npm run site:test
npm run site:build
node site/scripts/smoke.mjs
npm run site:preview
```

The renderer selects WebGPU, then WebGL, then a meaningful CSS contour fallback. Reduced motion, data saver, low battery, coarse pointers, visibility, offscreen state, resize, and capped device pixel ratio are handled explicitly.

The deployed `/myelin/` page is authored under `site/src`. `site/app.myl`
compiles a separate semantic companion under `/myelin-reference/`; it does not
generate the production site. A substantial first candidate generated from
`site/compiled` now ships at `/myelin-compiled/`. See
[ARCHITECTURE.md](ARCHITECTURE.md) and the machine-readable
[parity inventory](parity/inventory.json) for the enforced source boundary,
achieved coverage, remaining gaps, lifecycle budget, and replacement criteria.
The candidate's initial semantic content is emitted at build time, provides a
static reading path with the authored generated panel still hidden, and is retained only when the generated
runtime validates its compiler-owned source/instance identities. It is not yet
replacement-ready. Its motion slice is generated from closed reveal,
interaction-transition, and motion lifecycle declarations. Its contour field
is a 0.7 typed presentation attachment with an exact trusted worker binding and
WebGPU → WebGL → CSS fallback. The versioned
`myelin-web-visual-conformance/1` harness now defines stable screenshot
thresholds and stores a reviewable oracle-only baseline. The final full matrix
passes all 288 region cases and all 12 focus cases, including all 18 former
hero pixel failures. The visual report's automated `replacementReady` is true;
the broader product inventory remains false. Bounded clipboard success feedback
is implemented and verified; candidate heading/action component reuse remains
two explicit gaps. The selected design in
[draft RFC 0009](../docs/rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md)
keeps this source as a named legacy parity fixture and defines a distinct
local-only enhanced candidate with animation pause and persistent clipboard outcomes.
The 0.7 controls are implemented. Separate `enhanced-local` source/build and
acceptance harnesses now integrate them locally; component reuse remains
unimplemented. No extra public preview route is authorized. Manual
assistive-technology evidence remains pending. Independent final visual/product/security
review and explicit user route-swap approval remain separate requirements.
`npm run site:visual:check` certifies only a clean detached checkout
built from an exact packed `myelin` package; baseline replacement requires the
separate explicit `npm run site:visual:baseline` command.

## Local enhancement artifact

The default `legacy-parity` descriptor retains `site/compiled`, target
`marketing-compiled-candidate`, and `site/dist/myelin-compiled`. Its source
semantics and frozen comparison remain unchanged. The explicit `enhanced-local`
descriptor builds `site/enhanced` to `site/local/dist/enhanced`, target
`marketing-enhanced-local`, outside the entire Pages upload tree.

```bash
node site/scripts/build-compiled.mjs --artifact enhanced-local
node site/scripts/smoke.mjs --artifact enhanced-local
# Set CHROME_BIN, MYELIN_EVIDENCE_EXECUTOR and MYELIN_EVIDENCE_ROLE explicitly:
node site/scripts/browser-matrix.mjs --artifact enhanced-local
node site/scripts/visual-certify.mjs --artifact enhanced-local
```

Build the ordinary site first for mounted local dependencies. The enhanced
harness alone mounts `/myelin/enhanced-local/`, alongside the existing legacy
and semantic companion routes. `site:build`, `site:preview`, Pages packaging
and the npm package do not publish enhanced output.

The enhanced source uses the existing animation-only pause and persistent
clipboard policies. Renderer and motion status are separate; native scrolling
remains available. Its components and contour module are deliberately copied
ordinary authored inputs, byte-checked against the legacy originals for this
integration slice. This is not component reuse, and the two reuse gaps remain.
Package-owned icon/favicon and typed attachment integrity checks are unchanged.

Reports under `site/parity/enhanced-local/` do not replace the legacy reports.
The unchanged frozen comparator is expected to return nonzero for enhanced
text, controls, focus order, clipboard state and layout differences. Full
case-error accounting and raw mismatches are retained; a separate
`myelin-accessible-enhancement-acceptance/1` contract checks positive behavior.
Automated evidence cannot establish screen-reader speech or designer approval.
Broad replacement readiness remains false and independent/manual acceptance
remains pending.

For newly generated evidence, consult `current-run.json` before fixed report
aliases: only a complete publication with `reportsCurrent: true` is a coherent
current set, and its separate `success` can still be false. Raw diagnostics and
superseded receipts remain under the indexed `runs/` directory. Publication or
cleanup failures explicitly identify recovery locations. Historical checked-in
c65 receipts are unchanged; their outcome-derived attempt counters are
superseded by operation-based `/2` accounting in new runs. See
[`docs/visual-conformance.md`](../docs/visual-conformance.md#named-artifact-evidence).

**Running the complete site suite:** one retained adversarial test temporarily
overwrites three oracle source files and restores them. Run the full suite only
in a dedicated disposable exact-revision copy with independent backups and
before/after hashes of all `site/src` files plus `ARCHITECTURE.md`, local
dependencies, and no concurrent browser/certification work. Preserve failures
and restoration checks. Do not run it in an author, reviewer or primary checkout.
Run canonical `npm run build` after site builds/tests before packing or checking
compiled executable identities.

`ARCHITECTURE.md` is also shipped as the oracle's `architecture.txt`, so its
historical status paragraphs remain byte-frozen with the approved baseline.
Use this README, the parity inventory, and `docs/visual-conformance.md` for
current convergence evidence; documentation updates must not silently change
the oracle artifact digest.

## Visual conformance

The normative methodology and thresholds are documented in
[`docs/visual-conformance.md`](../docs/visual-conformance.md). Configuration,
oracle baseline, current report, and the 33-item replacement inventory live in
`site/parity/`. Pixel gating covers deterministic CSS, reduced-motion CSS, and
static modes; WebGL is contract/geometry evidence because driver raster bytes
are not a stable cross-run oracle.

## Historical visual references

- [Desktop static fallback, 1440 × 1000](screenshots/desktop.png)
- [Mobile static fallback, 500 × 844](screenshots/mobile.png)

The browser-canvas QA pass additionally verifies the animated production path and semantic-review interaction at 1280 × 720.

## GitHub Pages

The `pages.yml` workflow validates the site and full Myelin test suite, builds
the production artifact, smoke-tests it under the repository prefix
`/myelin/`, and deploys only from `main`. In **Settings → Pages**, set
**Build and deployment → Source** to **GitHub Actions**. The site uses relative
asset and module URLs, so the same output works at both a local root URL and
the repository Pages URL.
