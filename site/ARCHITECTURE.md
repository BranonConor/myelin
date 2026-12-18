# Marketing site architecture and compilation oracle

The deployed site at `/myelin/` is currently hand-authored. It is the
visual/behavioral/structural oracle for the next product milestone, not evidence
that Myelin can already generate this experience.

- `src/index.html`, `src/styles.css`, and `src/main.js` are the handcrafted
  production implementation.
- `app.myl` is a semantic companion. It expresses a bounded subset of the
  page's product structure, state, interactions, invariants, accessibility
  requirements, responsive intent, and design tokens. Every production build
  compiles it into `dist/myelin-reference/`, including the manifest and source
  map. That route is not the live site.
- The current vanilla target supports the first closed semantic-document,
  code, tab, editorial-presentation, clipboard, and reveal slice used by the
  generated candidate. It emits complete build-time semantic HTML and validates
  compiler-owned DOM/source identity before behavior attaches. Motion
  override/lifecycle behavior and the typed GPU attachment are implemented;
  the full automated visual matrix now passes its fixed thresholds. The broader
  product acceptance requirements below still apply.
- `src/main.js` is a small host integration for progressive enhancement: semantic-review tabs, clipboard affordance, reveal choreography, lifecycle management, and renderer selection.
- `src/render/webgpu.js` and `src/render/webgl.js` are typed-by-contract specialized host layers. Shader internals are not authored in Myelin. They are bounded to one decorative canvas, receive only pointer/time/viewport data, allocate no resources per frame, and expose `resize`, `render`, and `destroy`.
- CSS is the meaningful fallback. The page remains complete, readable, keyboard accessible, and visually intentional when JavaScript, WebGPU, WebGL, or animation is unavailable.

All visible code surfaces share the same editorial code-card system: identical
Myelin token vocabulary, monochrome palette, mono typography, spacing, border,
chrome, and line rhythm. Semantic review keeps green/red diff meaning, and
generated output remains visibly derived, but neither surface invents a second
IDE theme. The semantic companion showcase uses only current implemented
syntax.

The compiled reference emits ordinary portable HTML, CSS, and JavaScript with a
small generated runtime where behavior needs it. It has no React/framework
runtime dependency. Generated JavaScript is compiler-owned output, not a claim
of hand-written-looking or one-to-one translation.

## Myelin Compiles Myelin

The first `/myelin-compiled/` candidate now ships beside the handcrafted
`/myelin/` oracle. Its build worker, TypeScript compiler, and candidate compiler
run under Node filesystem permissions that allow only their declared inputs and
outputs, never `site/src`. Adversarial tests mutate every handcrafted production
artifact and inject their bytes through environment variables while requiring
identical candidate output. The candidate does not copy, transform, template,
or package `src/index.html`, `src/styles.css`, or `src/main.js`.

Myelin must own all meaningful content, semantic structure, links, code blocks,
tabs, reusable editorial components, layout, responsive variants,
accessibility, state, interaction, clipboard behavior, presentation, ordinary
animation, and lifecycle behavior. The generated candidate now owns the
oracle-aligned viewport reveal policy, interaction transitions, reduced-motion
ambient override, visibility pause/resume, bounded fallback timer, and complete
`pagehide`/destroy cleanup. Work proceeds from measured parity gaps, not from an
arbitrary escape hatch.

The contour renderer is now one bounded typed presentation attachment. Myelin
owns its canvas, typed snapshots, lifecycle, fallback, budgets, cleanup,
manifest/review evidence, and worker protocol. Trusted configuration binds the
contract to exact implementation and toolchain bytes. The implementation runs
in a dedicated worker with `OffscreenCanvas` and owns only drawing; the same
canonical module also backs the handcrafted oracle wrappers.

Current evidence and remaining gaps are recorded in
`site/parity/inventory.json`. The versioned visual profile, explicit
oracle-only baseline, and read-only candidate report live beside it; candidate
validation cannot update its own expected evidence. The first slices cover all nine editorial themes,
semantic landmarks, reusable editorial components, links, code/diff surfaces,
ARIA tabs, typed clipboard behavior, generated editorial roles, responsive
mobile rules, reduced-motion reveals, deterministic output, Pages paths, and
source independence, complete no-JavaScript content, fail-closed hydration,
repeatable viewport reveals, interaction transitions, motion override, and
single-owner lifecycle cleanup, and WebGPU → WebGL → CSS attachment parity.
The final pinned Chrome 159.0.8154.59 detached-package matrix passes all 288
region cases and 12 focus cases. Existing semantic composition places the brand
image before its text; closed editorial roles preserve mobile header bottom
padding, subtle eyebrow contrast, and bounded secondary-action backdrop blur.
No new syntax, raw styling authority, oracle input, or threshold adjustment is
needed. Pixel mismatch beyond 12/255 is zero, normalized MAE peaks at
0.00103427, and minimum luma similarity is 0.99992096; this is threshold
conformance, not byte-identical images.

The visual report's `replacementReady` records automated full-matrix success.
The inventory covers broader product parity and remains false: the clipboard
action still lacks the oracle's transient success label. Closing hero paint
does not close that interaction gap or grant deployment permission.

Acceptance requires desktop/mobile visual parity, semantic DOM and interaction
parity, keyboard/focus/clipboard scenarios, accessibility evidence,
reduced-motion and renderer-fallback coverage, deterministic clean builds,
exact `/myelin-compiled/` Pages-path smoke tests, and an automated no-read/no-copy
check for the handcrafted source. Only after an independent full-matrix reproduction passes may a separate,
explicit deployment PR propose replacing `/myelin/` with the compiled route.
This convergence work does not swap routes.

## Performance and lifecycle budget

- One fixed decorative canvas; no canvas content is required to understand or navigate the site.
- WebGPU first, WebGL second, CSS/static last.
- Device pixel ratio capped at `1.8` desktop and `1.35` mobile/coarse-pointer devices.
- Rendering capped at 30 fps on mobile and 60 fps elsewhere.
- Rendering pauses when the hero is offscreen or the document is hidden.
- Reduced motion, data-saver, and low-battery states select the static renderer.
- GPU buffers, programs, contexts, animation frames, and observers are released on `pagehide`.

## Deployment

`site/dist/` is a self-contained static artifact. The GitHub Pages workflow
checks the site and full Myelin suite, builds, verifies every production file
through a simulated `/myelin/` mount, uploads `site/dist`, and deploys only
from `main`. Relative asset and module URLs keep the artifact valid at both a
local root and <https://branonconor.github.io/myelin/>. GitHub Pages must use
**GitHub Actions** as its source.

## Commands

```bash
npm run site:dev      # build and serve http://localhost:4175
npm run site:test     # focused renderer, a11y, lifecycle, determinism tests
npm run site:build    # production output in site/dist
node site/scripts/smoke.mjs # HTTP-check production output under /myelin/
npm run site:preview  # serve an existing production build
```
