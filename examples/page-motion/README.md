# Observatory page motion

**Status: revised scope approved for design review; implementation pending.**
On 2026-12-18 the hub selected an animation-only promise with native navigation
preserved. The intended stable caption is "Pause animations", with authored
guidance such as "Decorative animations paused. Navigation and scrolling remain
available." Copy remains configurable source text, not a compiler-hardcoded
message or new syntax.

This docs-only revision deliberately leaves `app.myl`, the runtime and probes
unchanged: the executable example still has the earlier "Pause page motion"
copy, and its controller still adopts/intercepts fragments. Revised source
copy and removal of interception/adoption/tracking, scrollend handling and
cancellation require corrected-design clearance first. This product does not
yet demonstrate the revised native-navigation contract.

**Retained original failure:** the strict native current-position cancellation
check fails intermittently when a trusted pause interrupts an adopted same-root
fragment made smooth by controlled host CSS. It genuinely failed the original
owned path, not an unrelated host-only case. The hub retired that requirement;
it was not fixed. The harness retains its failing assertion and timestamped
offset traces; neither eventual stopping nor a cancellation request becomes an
exact-position pass. No corrective scroll writes are used.

An ordinary explicit-0.7, deterministic vanilla product, independent of the
marketing site's IDs and route. From this directory:

```sh
node ../../dist/cli.js build app.myl --config myelin.config.json
```

The visible native pause button retains its name, node and focus. System
reduced motion always wins; manual pause lasts only for this document.
Refreshing the schedule does not clear pause or rewrite the current motion
explanation. If ownership is revoked, the latest authored guidance returns.
No-JS and failed initialization remain static with a disabled control.
The generated stylesheet requests auto scrolling. Under the revised contract,
pause gates compiler decorative CSS, worker scheduling and reveal/transition
animation, but native fragments, focus/history/user/host scrolling remain
available, including nested scrollports and same-root host-smooth fragments.
The revised controller must leave links native rather than simulate URL,
history or focus behavior; it does not promise a frozen viewport.

`test/page-motion.test.ts` covers the shared compiler/static/lifecycle contract.
After `npm run build`, `CHROME_BIN=<approved Chrome> node
scripts/page-motion-browser.mjs` builds this source into temporary alternate
products with independent real WebGL and failing worker modules. Its receipt
separates native behavior from controlled failure/visibility/message tests.
No browser instrumentation is emitted in production output.
That original harness remains historical negative evidence, not a green
acceptance command for the revised scope. Pending replacement coverage is
specified in [RFC0009's native-navigation matrix](../../docs/rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md#revised-native-navigation-regression-matrix-implementation-pending):
hash/history/back-forward, skip-target focus and next Tab, repeated/initial
fragments, trusted pointer/keyboard/modifiers, cancelled clicks, targets and
downloads, nested containers and host-root isolation. No synthetic event
emulation can substitute for those native observations.

This is not the enhanced marketing-site integration. Clipboard status and
component reuse remain future slices. Legacy parity and public routes are
unchanged; manual AT, designer, security and independent acceptance remain
pending.
