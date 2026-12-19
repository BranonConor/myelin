# Observatory animation pause

**Status: revised implementation under review, not merge-ready.** An ordinary
explicit-0.7, deterministic vanilla product, independent of the marketing
site's IDs and route. From this directory:

```sh
node ../../dist/cli.js build app.myl --config myelin.config.json
```

The stable native button says "Pause animations". Its source-authored,
configurable explanation includes "Decorative animations paused. Navigation
and scrolling remain available." The compiler does not hardcode that copy.
System reduction wins; pressed state means manual pause in this document only.
Clearing pause follows the system without reload or lost control identity/focus.
Refresh preserves the current explanation without repeated live-region writes;
revoked ownership restores current authored guidance. No-JS and failed
initialization remain static with a disabled control.

Pause gates compiler decorative CSS, worker scheduling and reveal/transition
animation. The stylesheet requests auto scrolling as a default, but native
fragments, focus/history/user/host scrolling remain available, including nested
scrollports and same-root fragments made smooth by host CSS. The controller
does not intercept/adopt/cancel native scrolling or impose gated scroll styles.
It does not promise a frozen viewport.

`test/page-motion.test.ts` covers checking, deterministic static output,
review/source identities and controlled lifecycle behavior. After a canonical
`npm run build`, run the revised native probe:

```sh
CHROME_BIN=<approved-Chrome-wrapper> \
MYELIN_EVIDENCE_EXECUTOR=<actual-executor-identity> \
MYELIN_MOTION_RECEIPT=<receipt.json> \
node scripts/page-animation-browser.mjs
```

Run that command from the repository root. The probe records actual Chrome
159.0.8154.59 binary/CDP provenance, CSS and real WebGL scheduling, trusted
controls, live system changes, preserved status/focus and fail-closed cases.
Three asserted reveal scenarios distinguish initial static safety from completed
once content: normal offscreen first entrance before the three-second fallback
and no replay, reduced startup/resume, and manual pause/resume. Native observer
callbacks and intermediate opacity/transform values also verify synchronized
repeatable viewport exit/reentry. These are positive assertions, not merely
successful capture. Set `MYELIN_COMPILER_PACKAGE_ROOT` to an isolated installed
`myelin` package root to exercise that compiler; the receipt identifies its
resolved path and runtime hashes separately from the runner's source commit.
Native navigation is compared with the same generated HTML/CSS without the
runtime. Labeled CDP-injected host fixtures cover unsupported source surfaces;
their same-origin stylesheet obeys the existing CSP. Nothing is emitted as
test-only production DOM, and no synthetic native-event emulation is used.
See [RFC0009's matrix](../../docs/rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md#revised-native-navigation-regression-matrix).

**Historical failure remains failed.** Source `d69ef23` genuinely adopted
same-root smooth fragments and failed strict current-position cancellation.
The 2026-12-18 hub decision retired that requirement; this implementation did
not fix it or turn it into a host-only pass. The unchanged
`scripts/page-motion-browser.mjs` and its exact negative receipts remain
historical evidence. Run that probe only with its original `d69ef23` source
and compiler; the revised probe has a separate scope/profile and no cancellation
success assertion.

This is not enhanced marketing-site integration. Clipboard status and actual
component reuse remain future slices. Legacy parity and public routes are
unchanged; manual AT, designer, separate security and independent acceptance
remain pending. No release, route replacement or merge is authorized.
