# Parcel reference desk

This explicit 0.7 source example uses persistent `clipboard-status` feedback
without changing the marketing site's legacy opt-ins. It includes a document
pair, two independent component instances, and a caller-owned pair projected
through one structural slot fill.

```sh
cd examples/clipboard-status
node ../../dist/cli.js check app.myl --config myelin.config.json
node ../../dist/cli.js build app.myl --config myelin.config.json --allow-unresolved
node ../../scripts/serve-static.mjs dist 4178
```

The native button caption and accessible name stay stable. A committed trusted
copy publishes the authored pending text and then the actual latest live
clipboard outcome. Failure includes manual-copy recovery. Status persists
until another accepted attempt or lifetime revocation, without a timer.
Without JavaScript/validated hydration/observation, controls stay disabled and
references remain selectable beside authored manual guidance.

The development-only `rename`, `hide`, and `show` ordinary actions exercise
current authored restoration and conditional lifetimes in the native and
controlled harnesses; they do not bypass trusted clipboard activation.
Run `scripts/clipboard-status-browser.mjs` with explicit `CHROME_BIN`,
`MYELIN_EVIDENCE_EXECUTOR`, `MYELIN_CLIPBOARD_REPORT` and optionally an isolated
`MYELIN_COMPILER_PACKAGE_ROOT` after building the compiler. The receipt keeps
native write/readback evidence separate from controlled failure/lifetime
branches. DOM mutations and AX names are not speech evidence; manual AT and
designer acceptance remain pending.
