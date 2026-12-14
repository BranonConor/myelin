# Local semantic review

`myelin review` is the first local product surface for reviewing a Myelin change
without treating generated JavaScript as the primary artifact. It consumes the
exported parser, checker, resolution-lock schema, deterministic vanilla backend,
manifest, and source map. It does not define alternate language semantics.

## Run the seeded scenario

Requires Node.js 20 or newer.

```bash
npm install
npm run review:example
```

Open <http://127.0.0.1:4174>. The example compares:

- `examples/semantic-review/base.myl`
- `examples/semantic-review/proposed.myl`
- their source-bound resolution locks in `examples/semantic-review/.myelin/`
- the shared `examples/semantic-review/myelin.config.ts`

The scenario is intentionally broad enough to exercise structure, state,
actions, invariants, accessibility obligations, responsive rules, strict tokens,
soft intent, elaboration output, provenance, source mapping, and preview state.

## Review arbitrary files

During development:

```bash
npm run cli -- review path/to/base.myl path/to/proposed.myl \
  --base-lock path/to/base.lock.json \
  --proposed-lock path/to/proposed.lock.json \
  --base-config path/to/base.myelin.config.ts \
  --proposed-config path/to/proposed.myelin.config.ts \
  --port 4174
```

After `npm run build`, the same command is available as:

```bash
node dist/cli.js review path/to/base.myl path/to/proposed.myl [options]
```

Lock and config arguments are optional. When a lock is absent, the reviewer
shows the source as unresolved rather than silently inventing elaboration data.
When a lock hash does not match the parsed source, it is labeled stale.

## UX capabilities

- Semantic changes are grouped into structure, state, behavior/actions/guards,
  invariants, accessibility, responsive rules, strict tokens, capabilities,
  project grants/bindings, and soft/resolved intent. Capability review shows
  contract digests, pinned adapter identities, reachable operations, and
  permission-name authority summaries without option values or secrets.
- Strict declarations, authored soft intent, and resolution-artifact decisions
  have distinct labels.
- Lock cards show source binding, resolver provenance, and the current v0.1
  prototype approval rule. Missing 1.0 approval metadata is called out rather
  than inferred.
- The proposed vanilla output runs in an iframe with `sandbox="allow-scripts"`
  and a restrictive Content Security Policy. It has no hosted backend.
- Supported actions can be invoked from the review toolbar. The runtime reports
  current Myelin state after interactions.
- The state/behavior view relates triggering elements to actions and action
  operations to state declarations.
- The conformance view reads the generated manifest and reports strict checker
  diagnostics, recorded accessibility declarations, declarative-only
  invariants, and unsupported behavior guards.
- Selecting a semantic structure change uses generated source-map spans to
  highlight the corresponding `.myl` lines and preview element.

## Normative staged-resolution terminology

The reviewer follows the normative staged model:

1. Authored `feel` and `prefer` declarations are **soft intent**.
2. Explicit resolver work is **elaboration** and may be probabilistic.
3. Concrete typed decisions plus provenance form the current **resolution
   artifact**, represented by lock schema v1.
4. **Approval** accepts a specific artifact for specific source. In v0.1, a
   current lock's presence is only a prototype approval signal.
5. Check/build are deterministic and consume the accepted source plus artifact.

The UI does not present resolver output as strict compiler semantics and does not
claim that resolver identity is reviewer approval.

## Dogfooding boundary

The seeded review subject is a meaningful Myelin-authored application and the
reviewer compiles it through the real vanilla backend. The reviewer host remains
TypeScript/browser JavaScript because Myelin v0.1 cannot express dynamic
artifact loading, semantic change collections, source navigation, iframe
sandboxing, relationship diagrams, or developer-server behavior. The project
does not claim full self-hosting.

## Current limitations

- Lock v1 contains resolver identity and version but no reviewer identity,
  signature, approval timestamp, approval scope, schema binding, compiler
  compatibility range, or detailed staleness reasons.
- Soft-intent IDs are source-order IDs. Structure, state, and action mappings
  are stable by authored identifier, but inserting earlier soft declarations
  can renumber resolution decision keys.
- Invariants are specification metadata and are not runtime-enforced.
- Behavior guards are unsupported by the current language and parser.
- Accessibility requirements are recorded and checked only where current
  checker rules exist; the UI does not claim complete WCAG conformance.
- Preview controls support current click-triggered actions and state
  observation. Arbitrary state editing, time travel, keyboard trace capture,
  responsive viewport presets, and external asset bundling are not implemented.
- The reviewer compares two individual source files. Imports, package graphs,
  capability manifests, and multi-file semantic review are roadmap work.
