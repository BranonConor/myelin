# Myelin RSVP Tour

This is the beginner example and the repository's first dogfood surface. It is a small RSVP card that also explains the Myelin trust boundary inside the generated interface.

The interface is genuinely authored in Myelin and compiled by the current vanilla backend. The compiler itself is still TypeScript; this is a **Myelin-built showcase**, not compiler self-hosting.

## Files

| File | Purpose |
|---|---|
| `app.myl` | Authored product source: soft intent plus strict UI, state, behavior, invariants, accessibility, responsive rules, and tokens |
| `myelin.config.ts` | Selects the deterministic vanilla target and output directory |
| `.myelin/app.lock.json` | Reviewed concrete decisions produced by the deterministic mock resolver |
| `dist/` | Generated HTML, CSS, JavaScript, and manifest; ignored by Git and rebuilt locally |

## Run from the repository root

```bash
npm install
npm run example:build
npm run example:test
npm run example:serve
```

Open [http://localhost:4173](http://localhost:4173).

Click **Confirm attendance**. The generated runtime updates typed state. To inspect it in the browser console:

```js
JSON.parse(document.documentElement.dataset.myelinState)
```

The result should contain:

```json
{
  "confirmed": true,
  "confirmationCount": 1
}
```

`npm run example:test` performs the same interaction against the generated JavaScript with a minimal deterministic DOM harness, so the example verifies behavior rather than only checking that files exist.

## Re-resolve versus rebuild

- Change `feel` or `prefer`: run `npm run example:resolve`, review `.myelin/app.lock.json`, then build.
- Change any source text: the source hash changes, so run resolution again while soft declarations exist.
- Change only target output options in `myelin.config.ts`: rebuild; no model decision is needed.
- Build again with unchanged source, accepted lock, config, and compiler: output is deterministic.
