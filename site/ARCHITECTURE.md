# Marketing site architecture

The site deliberately separates semantic product authorship from specialized rendering.

- `app.myl` is the dogfooded semantic reference. It expresses the page's product structure, state, review interactions, invariants, accessibility requirements, responsive intent, and design tokens in Myelin. Every production build compiles it with the repository's deterministic vanilla target into `dist/myelin-reference/`, including the manifest and source map.
- `src/index.html` is the editorial presentation layer. The current vanilla target does not yet support links, rich code samples, tab semantics, or arbitrary document composition well enough to produce this launch surface without misrepresenting language support. The hand-authored shell mirrors the Myelin model and is tested for critical semantic parity.
- `src/main.js` is a small host integration for progressive enhancement: semantic-review tabs, clipboard affordance, reveal choreography, lifecycle management, and renderer selection.
- `src/render/webgpu.js` and `src/render/webgl.js` are typed-by-contract specialized host layers. Shader internals are not authored in Myelin. They are bounded to one decorative canvas, receive only pointer/time/viewport data, allocate no resources per frame, and expose `resize`, `render`, and `destroy`.
- CSS is the meaningful fallback. The page remains complete, readable, keyboard accessible, and visually intentional when JavaScript, WebGPU, WebGL, or animation is unavailable.

All visible code surfaces share the same editorial code-card system: identical
Myelin token vocabulary, monochrome palette, mono typography, spacing, border,
chrome, and line rhythm. Semantic review keeps green/red diff meaning, and
generated output remains visibly derived, but neither surface invents a second
IDE theme. The dogfood showcase uses only current implemented syntax; proposed
product vocabulary lives in RFC 0005 and is labeled as such.

The compiled reference emits ordinary portable HTML, CSS, and JavaScript with a
small generated runtime where behavior needs it. It has no React/framework
runtime dependency. Generated JavaScript is compiler-owned output, not a claim
of hand-written-looking or one-to-one translation.

This boundary pressures the language in useful ways: richer semantic document elements, links, code blocks, tabs, content projection, host-capability declarations, and presentation attachment are concrete future language/backend requirements rather than features the site pretends already exist.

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
