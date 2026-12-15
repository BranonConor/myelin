# Policy settings: review a proposed change

A local administrative settings simulation. The base lets a manager save; the
proposal also requires a completed verification step and disables the Save
button until then. The intended reason is to add a confirmation step before a
change. That reason is supplied here by the author, not inferred by the tool.

```bash
npm install
npm run policy:check
npm run policy:build
npm run policy:review
```

Open <http://127.0.0.1:4174> for the real semantic review and its interactive
previews. Compare the `cannot save` rule and the Save button's disabled binding.
In the proposed preview, invoke `save` before `verify`: the action is skipped;
then invoke `verify` and `save`: `saved` becomes true. In the base, save works
without verification. You can also serve the built proposal:

```bash
node scripts/serve-static.mjs examples/policy-settings/dist 4173
```

This is a local state demonstration: the verification button simulates a step,
the manager flag is hard-coded, and nothing is persisted or sent to a service.
Neither the disabled button nor the runtime guard is server authorization. The
review UI reports changes and source locations, not approval, a proof of policy,
or a generated explanation of why the change was requested. No soft intent or
resolution lock is needed for this particular example.
