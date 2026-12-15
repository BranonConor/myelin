# Myelin marketing site

A cinematic, hand-authored static marketing site built around Myelin's official
Black Diamond identity and layered-channel principle.

## Run

```bash
npm install
npm run site:dev
```

Open <http://localhost:4175>. Production output is written to `site/dist/`.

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
The candidate's complete semantic content is emitted at build time, remains
readable with JavaScript disabled, and is retained only when the generated
runtime validates its compiler-owned source/instance identities. It is not yet
replacement-ready. Its motion slice is generated from closed reveal,
interaction-transition, and motion lifecycle declarations. Its contour field
is a 0.7 typed presentation attachment with an exact trusted worker binding and
WebGPU → WebGL → CSS fallback. Stable screenshot thresholds remain deferred.

## Visual regression references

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
