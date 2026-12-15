# Publishing policy: review a product rule

This executable local settings application is the shortest path to Myelin's
core product story. It describes what the interface shows and knows, the
actions a reviewer can take, and the rule that determines whether a policy can
be saved.

The base version lets an assigned owner save immediately. The proposal requires
the change to be marked reviewed first. That intent is author-supplied; the
semantic reviewer reports the exact rule and control changes but does not infer
or approve a rationale.

```bash
npm install
npm run policy:check
npm run policy:build
npm run policy:review
```

Open <http://127.0.0.1:4174>. The review shows:

- the `cannot savePolicy` rule changing from owner-only to owner-and-reviewed;
- the Save control using the same product predicate;
- separate deterministic base and proposed previews; and
- the rule's exact source mapping and strict lowering.

In the base preview, invoke `savePolicy` immediately and `saveStatus` becomes
`saved`. In the proposal, the same action is skipped until `reviewChange` sets
`reviewStatus` to `reviewed`. `resetReview` returns the application to its
initial state. To serve the compiled proposal directly:

```bash
node scripts/serve-static.mjs examples/policy-settings/dist 4173
```

The example is intentionally honest about its boundary. It uses local state,
not persistence or a production service. `ownerAssigned` is fixture data.
The disabled button and runtime guard are product behavior, not server-side
authorization. Accessibility declarations are requirements plus the checks the
current compiler implements, not a complete conformance proof. No soft intent
or resolution lock is required.
