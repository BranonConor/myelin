# Local semantic review

`myelin review` is the primary adoption surface for reviewing a Myelin change
without treating generated JavaScript as the primary artifact. It consumes the
exported parser, checker, resolution-lock schema, deterministic vanilla backend,
manifest, and source map. It does not define alternate language semantics.

## Start with a policy change

Run `npm run policy:review` after installation to compare the local
[policy settings example](../examples/policy-settings/README.md). It shows a
real guard and disabled-binding change; the review does not infer a rationale
or record acceptance.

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
  effective permission values without public options, raw payloads, or secrets.
  Added or widened authority is highlighted as a review risk.
- In language version 0.6, product rules appear as authored rule entities with
  their exact lowering class: action-header guard, always implication, or
  synchronous/named-phase after invariant. Product-operation success/failure
  bindings and source spans remain visible without exposing adapter,
  credential, provider, transport, or authority details.
- Strict declarations, authored soft intent, and resolution-artifact decisions
  have distinct labels.
- Lock cards show source binding, resolver provenance, and the current v0.1
  prototype approval rule. Missing 1.0 approval metadata is called out rather
  than inferred.
- Deterministic base and proposed vanilla outputs run side by side in iframes
  with `sandbox="allow-scripts"`, external generated scripts, and a restrictive
  Content Security Policy. The loopback server rejects non-loopback host
  authority and places the UI, API, preview HTML, bridge, and generated scripts
  under one unguessable per-server capability path. Opaque-origin preview
  scripts receive only `Access-Control-Allow-Origin: null`; there is no wildcard
  CORS endpoint. Generated JavaScript is never rewritten into an inline script.
  Missing, stale, invalid, or trace-mismatched sides are clearly withheld rather
  than rendered.
- Supported actions can be invoked from the review toolbar. Reviewers can
  install deterministic per-capability mock scripts, advance logical turns,
  and cancel application-owned tasks. The runtime reports current Myelin state,
  redacted task records, and metadata-only traces.
- The state/behavior view relates triggering elements to actions and action
  operations to state declarations.
- The conformance view reads the generated manifest and reports strict checker
  diagnostics, recorded accessibility declarations, enforced 0.2-0.4
  invariants/guards, browser capability support, and effective authority.
- Selecting a semantic structure change uses generated source-map spans to
  highlight the corresponding `.myl` lines and preview element.
- Language version 0.6 source-map schema 7 records the prerender ownership
  profile and exact DOM source/instance attributes. Preview startup validates
  those identities and initial state before behavior attaches; divergence is
  shown as a hydration failure rather than silently rebuilding a different DOM.
- Language version 0.7 source-map schema 8 additionally records every typed
  presentation attachment contract. Review shows the source request, trusted
  profile and binding, exact contract and implementation integrity, toolchain
  build identity, typed inputs, lifecycle, limits, fallback, resources,
  accessibility, and effective worker authority without exposing private
  implementation paths.
- Review runs the same project-root, profile, contract, toolchain, source-byte,
  source-policy, limit, and resource preflight as a build. If those exact bytes
  are unavailable or invalid, the preview is invalid rather than silently
  omitting the attachment.

For language version 0.6, review compares product information/status,
integrations and exact authority, operations/outcomes/concurrency/retry/timeout,
rules/guards/phase assertions, imported components/modules, and strict lowering
where useful. Imported component structure, state, guards, behavior, invariants,
accessibility, and related declarations are namespaced and mapped back to their
owning source modules. Generated previews are available only after exact
source/lowering/generated trace equivalence succeeds. Review remains review; it
does not claim cryptographic approval.

## Normative staged-resolution terminology

The reviewer follows the normative staged model:

1. Authored `feel` and `prefer` declarations are **soft intent**.
2. Explicit resolver work is **elaboration** and may be probabilistic.
3. Concrete typed decisions plus provenance form the current **resolution
   artifact**, represented by lock schema v1.
4. **Approval** accepts a specific artifact for specific source. In v0.1, a
   current lock's presence verifies no independent approval.
5. Check/build are deterministic and consume the accepted source plus artifact.

The UI does not present resolver output as strict compiler semantics and does not
claim that resolver identity is reviewer approval.

[RFC 0004](rfcs/0004-resolution-artifact-v2.md#11-cli-review-ide-and-ci-workflows)
specifies the successor: frozen proposal/input/output/preview identities,
separate producer and independent approval signatures, repository-verifiable
trust/revocation/quorum, and strict capability-sensitive review. Slice 3 review
shows producer verification, trusted approval principals, quorum
classification, revocation/expiry/scope diagnostics and missing actions.
Trust authorization remains distinct from exact stage acceptance. Preview,
materialization and build reconstruct and validate the same exact target input
and output identity before reporting those states.

## Dogfooding boundary

The seeded review subject is a meaningful Myelin-authored application and the
reviewer compiles it through the real vanilla backend. The reviewer host remains
TypeScript/browser JavaScript because Myelin does not currently express dynamic
artifact loading, semantic change collections, source navigation, iframe
sandboxing, relationship diagrams, or developer-server behavior. The project
does not claim full self-hosting.

## Current limitations

V2/0.5 review exposes artifact version, authored IDs, proposal digest,
context/dependency bindings, retention lineage, observed provenance, detached
producer verification, approval roles/principals, quorum and trust diagnostics.
The shared layer-8b engine can produce exact approved preview identity and
output inventory evidence. The existing browser review UI remains a supporting
semantic review surface and does not replace those receipts.

- Lock v1 contains resolver identity and version but no reviewer identity,
  signature, approval timestamp, approval scope, schema binding, compiler
  compatibility range, or detailed staleness reasons.
- Soft-intent IDs are source-order IDs. Structure, state, and action mappings
  are stable by authored identifier, but inserting earlier soft declarations
  can renumber resolution decision keys.
- Accessibility requirements are recorded and checked only where current
  checker rules exist; the UI does not claim complete WCAG conformance.
- Preview controls support actions, deterministic mock capability outcomes,
  logical-turn advancement, cancellation, and state/task/trace observation.
  Arbitrary state editing, time travel, keyboard trace capture,
  responsive viewport presets, and external asset bundling are not implemented.
- The reviewer compares two entry source/config surfaces and reports source,
  capability, forwarding, adapter, grant, operation, outcome, and policy
  changes. A full graph-shaped visual diff remains roadmap work.
