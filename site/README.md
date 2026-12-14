# Myelin marketing site

A cinematic, static marketing site built around Myelin's official Black Diamond identity and layered-channel principle.

## Run

```bash
npm install
npm run site:dev
```

Open <http://localhost:4175>. Production output is written to `site/dist/`.

```bash
npm run site:test
npm run site:build
npm run site:preview
```

The renderer selects WebGPU, then WebGL, then a meaningful CSS contour fallback. Reduced motion, data saver, low battery, coarse pointers, visibility, offscreen state, resize, and capped device pixel ratio are handled explicitly.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the dogfooding boundary, lifecycle budget, and static deployment recommendation.

## Visual regression references

- [Desktop static fallback, 1440 × 1000](screenshots/desktop.png)
- [Mobile static fallback, 500 × 844](screenshots/mobile.png)

The browser-canvas QA pass additionally verifies the animated production path and semantic-review interaction at 1280 × 720.
