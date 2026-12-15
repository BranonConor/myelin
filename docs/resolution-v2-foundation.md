# Resolution artifact v2: current contract

RFC 0004 is accepted; its schema/identity/canonical foundation and bounded
context/decision slice plus cryptographic provenance and independent trust
authorization and exact preview/materialization/build binding are implemented.
Language 0.5 can generate deterministic v2 proposals, verify detached producer
attestations and independent approval quorum, reconstruct exact per-target
BuildInput, emit complete output inventories and deterministic stage receipts,
and atomically publish approved vanilla output. Existing
0.1-0.4 syntax, v1 resolution and generated packages remain supported. A v1
lock records choices, **not independent approval**.

## Authored identity

```myelin
app "Journal"
  feel "calm and editorial" id journal-palette
  prefer typography "readable serif" id journal-type
```

IDs match `[A-Za-z][A-Za-z0-9_-]{0,63}`, case-sensitively. Leading underscores,
path separators, punctuation and non-ASCII identifiers are not accepted.
`soft-1` is legal only when explicitly authored; no legacy ordinal is ever
implicitly promoted. Identity is the structured `{ projectId, authoredId }`
pair. It is not a component/template ID, keyed instance ID, path or prompt hash.
Soft intent is **entry-application-only**; importing modules and components
does not authorize new intent.

The project index reads **every configured entry**, including entries not
currently being built. Duplicate, missing, retired and unregistered IDs fail.
Registry entries are sorted by UTF-8 authored ID, with explicit `active` or
`retired` status and sorted predecessor IDs. Predecessors must name distinct
retired entries. Removed declarations must be retired; keep tombstones in
repository history and never reactivate them for another request. Registry and
project-UUID changes require ordinary strict repository review; this slice
does not authenticate registry history or bootstrap trust.

Choose IDs deliberately, add them to source, and commit this configuration:

```json
{
  "languageVersion": "0.5",
  "entries": ["app.myl"],
  "resolution": {
    "artifactVersion": 2,
    "projectId": "01234567-89ab-cdef-0123-456789abcdef",
    "identityRegistry": {
      "profile": "myelin-intent-registry/1",
      "projectId": "01234567-89ab-cdef-0123-456789abcdef",
      "entries": [
        { "authoredId": "journal-palette", "status": "active", "predecessors": [] },
        { "authoredId": "journal-type", "status": "active", "predecessors": [] }
      ]
    },
    "provider": { "adapter": "mock" },
    "harness": { "mode": "cli" }
  }
}
```

Provision your own project UUID; the one above is a public test fixture.
`myelin resolution migrate` provides an explicit analysis-first migration
plan. Preserve old sources and v1 locks separately. Every ordinal-to-authored-ID
mapping and predecessor relationship is caller-authored; duplicate prompts,
moves, copies, splits and merges are never inferred. Exact catalog values may
be shown as untrusted migrated candidates, but they remain unapproved and need
fresh producer provenance and exact-input approval.

Formatting, reordering and entry moves preserve authored identity and the
declaration digest when the decoded declaration is unchanged. Prompt, schema,
kind, authorization or ID changes change that digest. The exact source graph
still changes on whitespace, path, alias or reachable-source changes. No
context-equivalence, retention or approval inference follows identity.

## Closed wire contract

`src/resolution/contracts.ts` is the single typed schema definition.
`schemas/resolution/` publishes JSON Schema 2020-12 documents for proposals,
intent/decision records, source graphs, context nodes, provenance, toolchains,
identity registries, presentation values, attestations and their producer/
approval payloads, trust policies, BuildInput, previews, output inventories,
verification contexts and receipts. All object fields are closed and required;
documented absent data is `null` or an empty array, never arbitrary metadata.
Discriminants and profile/schema IDs are explicit. JSON Schema identifiers
are identifiers, not resources fetched during validation.

The initial catalog owns only palette and typography values. It cannot
describe code, raw CSS, external fonts, URLs, capability changes, accessibility
exceptions or arbitrary token owners. Slice 2 validates and materializes this catalog through a pure inspection API.
Strict design tokens override proposed values and review/status expose both
proposed and effective values. Exact stage acceptance consumes only this closed
typed materialization.

`x-myelin-sort` in the published schemas describes additional canonical-array
constraints enforced by the runtime. An empty field list sorts by UTF-8 bytes
of each element's JCS representation. Nonempty lists compare those fields in
order by UTF-8 bytes. Duplicated identities and noncanonical ordering fail;
readers do not repair input by sorting it.

RFC 0004 describes some nested records in prose rather than spelling every
wire key. The published versioned schemas pin those spellings for this slice:
generation settings have an explicit `myelin-generation-settings/1` profile
and bounded nullable sampling fields, observations are ordered typed inputs,
toolchain dependencies have exact integrity fields, trust keys/principals/
quorums are closed arrays/objects, and previews and receipts have independent
versioned shapes. These are data contracts, not implementations of the later
trust or build protocols. Unsupported future fields require a new profile.

`parseResolutionArtifact` distinguishes only `lockVersion: 1` from
`kind: "myelin-resolution-proposal", artifactVersion: 2`. Mixed discriminants,
unknown versions and bare `lockVersion: 2` fail. `parseWireArtifact` additionally
reads detached attestations and receipts as closed wire records. Cryptographic
and authorization verification is performed only by the explicit trust API
with a pinned policy and verification context.
`serializeWireArtifact` returns canonical bytes without a newline. Source and
declaration bindings, catalog/schema digests, token/decision coverage, source
graph reachability/cycles and embedded output-decision references are checked.
`checkProposalSource` compares the complete graph, declarations and locators
with a freshly loaded source snapshot. It does not validate context, signatures
or approval. Hash comparison against an independently supplied object identity
uses `assertArtifactDigest`; the proposal cannot contain its own digest.

## Canonical bytes and hashes

All new structured hashes use RFC 8785 JCS and the exact RFC 0004
`myelin-resolution-v2/<domain>\n` prefix. There is no locale-based comparison,
Unicode normalization, ad hoc object stringification or reinterpretation of
legacy hashes. Keys use UTF-16 code-unit ordering; unordered arrays/path lists
use their documented UTF-8 ordering. Raw sources hash exact UTF-8 bytes and
use the `sha256:` prefix in v2 graphs.

The strict reader rejects duplicate keys at every depth, malformed UTF-8,
BOMs, lone surrogates, negative zero, nonfinite numbers, excessive nesting and
oversized envelopes. Integer fields are safe integers. Envelope size is
limited to 16 MiB, depth to 64, decisions to 10,000, context nodes to 100,000
and graph edges to 1,000,000. Diagnostic messages never echo raw artifact
values. Source locators use UTF-8 byte offsets; AST/LSP spans retain UTF-16
offsets. Source maps include both, without host paths in wire graphs.

`intentDigest` hashes identity, language version, decoded kind/subject/prompt,
catalog `{ id, digest }`, schema ID/digest and authorized tokens; it excludes
location and context lists. Decision identity excludes rationale and lineage,
but the proposal and decision-set hashes include them. All RFC digest domains
are available as utilities; having a hash utility does not implement its
associated verification protocol.

## Context, dependencies, generation, and retention

The trusted `whole-source/1` extractor hashes the exact entry bytes, exact
bytes for every reachable import, explicit canonical import-edge nodes, the
authorized schema, resolution/context/capability/redaction/accessibility/target
policy, pinned external inputs, the actual package lock and capability adapter
identities, and the complete entry/import authority projection. This
intentionally invalidates every intent for any reachable source-byte change.
A narrower strict-AST profile remains unavailable until a complete versioned
projection schema and conformance fixtures cover every decision-affecting AST
field. Capability, permission, adapter, route, retry/outcome, accessibility,
security-policy and target changes are global invalidation roots.

Resolver module identity, pre-redacted public provider options, and the public
harness command are context-bound. Secret-shaped keys and inline credentials
are rejected before hashing; raw provider secrets and arbitrary private
options never enter artifacts. Per-intent external snapshot descriptors are
bound only to their owning intent, permitting selective retention when that
intent's exact direct/transitive context is unchanged.

Compiler, checker, context-extractor, materializer, vanilla runtime, and
backend identities are canonical manifests of exact implementation source
artifact digests plus exact checked-in package-lock, package/build
configuration, language-server/bundler entry inputs, and pinned
TypeScript/esbuild/vsce/tsx/yauzl versions and integrities. The checked-in
manifest is embedded in source, npm, and VSIX builds; conformance tests
recompute every listed digest so an implementation or build-input change
cannot retain an old identity. VSIX packaging extracts and executes the
packaged `server.cjs` identity probe and requires source, npm, and VSIX
reconstruction to agree.
Node is separately bound by its complete release/build version inventory.
Generation, status, and review reconstruct these identities through the same
workspace snapshot, so implementation or runtime build changes invalidate an
earlier proposal without build-format-dependent false staleness.

`resolution.dependencies` is a closed map from authored intent IDs to authored
intent IDs. Unknown IDs, duplicates and cycles fail before resolver invocation.
Each dependency node binds the predecessor's typed decision digest and
transitive context digest. Direct and transitive digests are computed from
sorted `{ key, nodeDigest }` bindings; context roots and full closures are
embedded and recomputed. Diagnostics use `MYL2211` for unknown dependencies
and `MYL2212` for cycles.

`MockResolverV2` is deterministic and emits only palette/radius/system-font
categories. A real adapter implements the bounded `ResolutionResolverV2`
request/response contract and must pin its implementation and immutable model
provenance; arbitrary metadata and resolver-chosen schemas are rejected.
Generated proposal bytes are canonical and stable across roots/locales for
the same inputs.

Selective retention requires an explicitly verified prior producer origin.
It matches authored ID, intent/schema binding, and exact direct/transitive
context digests, then adds `retained` lineage and a retained-origin reference.
Changed decisions receive `superseded` lineage. Reverse dependencies invalidate
to a fixed point because their decision context nodes change. Retention never
copies, creates, or implies approval; changed source graphs always require a
fresh exact-input approval in later slices.

## Interfaces and exact stage acceptance

```sh
myelin parse app.myl --json
myelin format app.myl --check
myelin resolve app.myl --artifact-version 2 --json
myelin resolution status app.myl --proposal proposal.json --json
myelin check app.myl --artifact-version 2 --proposal proposal.json --json
myelin resolution preview app.myl --proposal proposal.json --json
myelin resolution materialize app.myl --proposal proposal.json --json
myelin build app.myl --artifact-version 2 --proposal proposal.json --json
```

`resolve` is the only v2 command that invokes a resolver. It writes canonical
proposal data under `.myelin/resolutions/<entry-key>/proposal.json` (or an
explicit `--output`). Status/check/review disclose artifact version, authored
keys, context/dependency digests, decisions, effective strict overrides,
retention lineage, observed provenance, producer verification, approvals,
quorum and trust diagnostics. `schemaValid`, `contextValid`, exact approval, buildability, preview,
materialization and built state remain distinct.
`MYL2211` reports unknown dependencies and `MYL2212` cycles in addition to the
slice-1 diagnostic codes.

V2 `resolution attest`, `resolution approve`, and `resolution verify` implement
detached producer signing, independently reconstructed BuildInput approval, and
offline trust authorization. Approval reconstructs source/import, declaration,
catalog, schema, policy, toolchain, target, capability-manifest and authority
identities from the configured project root; caller-supplied digest payloads
are rejected. Preview, materialization and build use the same acceptance engine. It
reconstructs each target's BuildInput, filters approvals to that exact input,
rechecks current trust/revocation/quorum, generates in memory, binds
`myelin.manifest.json` and `myelin.resolution.json`, inventories every output
path/media type/mode/raw digest, and emits deterministic
`myelin-stage-receipt` records. Build stages every target before publication,
rechecks source/context/config/toolchain identity, rejects target aliasing,
source/config/evidence overwrite and symlink/hardlink traversal, and rolls back
the whole multi-target transaction on publication failure.
`--allow-unresolved`, a v1 file, an inline approval boolean, a
syntactically valid signature, and strict-only source cannot bypass the gate.
The same boundary applies to exported build, resolver, materializer and vanilla
generation APIs. Review shows version/IDs and the unverified state, with **no
v2 preview files**. V1 `check --lock <file>` can explicitly load a selected
legacy artifact; absence of that flag preserves source-only legacy checking.

The language server and VS Code support explicit 0.5 selection, ID completions,
hover, definition ranges, diagnostics, formatting and resolution code lenses
showing schema, dependencies, producer verification, quorum/risk and exact
current/buildable status. The configured entry index includes unsaved buffers as
candidate snapshots. Editor-local state cannot sign, approve, alter trust
policy or publish anything.

## Conformance and remaining slices

`test/fixtures/resolution-v2/` contains complete canonical proposal, producer,
approval, trust-policy, preview and receipt fixtures, plus pinned bytes,
schema/domain digests and signature bytes. `test/conformance/resolution-v2`
tests RFC 8785 vectors and an independent `canonicalize` implementation;
Ajv checks the published JSON Schema shapes. The fixture signatures use the
**public RFC 8032 TEST 1 key**, never a real credential. They deliberately do
not form an authorized trust/quorum chain or prove generated-output acceptance.
The synthetic output inventory is not an approved deployment.

Tests reject nested missing/unknown fields, malicious catalog values, changed
bindings, ambiguous JSON and versions, duplicate IDs and invalid graphs.
Refactor/source-range, CLI/API/editor gates, repeated serialization and
different-root/locale artifact-byte checks complement the existing clean-build
conformance suite. Golden regeneration is an explicit maintainer operation:
`node --import tsx scripts/resolution-v2-vectors.ts`; tests never update goldens.

## Slice 3 trust and independent approval

The mandatory signature profile is detached Ed25519 over
`UTF8("myelin-attestation-v1\n") || UTF8(JCS(payload))`. Public keys are raw
32-byte keys encoded as unpadded base64url; `keyId` is the SHA-256 digest of
those raw bytes. Verification uses Node's audited platform crypto and checks
the RFC 8032 TEST 1 vector. Signatures never carry public keys or self-asserted
authorization.

Protected `myelin-trust-policy/1` snapshots bind repository/project
identity, epoch and parent policy, allowed algorithms and attestation versions,
key validity, principal roles and repository/project/entry/enforcement scopes,
producer harness/resolver allowlists, immutable model allowlists, quorum,
approval lifetime, and effective-time revocations. Trust transitions require
the prior policy's in-scope independent human administrator quorum while both
the predecessor and successor are current at the protected evaluation time,
and cannot remove or postpone a revocation. A protected verification context
pins trusted evaluation time, trust digest, minimum epoch, repository ID,
baseline receipt and enforcement profile. Candidate configuration may locate proposal, producer,
approval and retained-origin evidence, but cannot select repository identity,
the trust root, minimum epoch, evaluation context or baseline. The CLI requires
separate out-of-band policy/context digest pins. A bare snapshot is
bootstrap-only under that explicit pin; later transitions are verified
sequentially from the pinned predecessor under prior administrator quorum.

Producer attestations bind the exact proposal digest, complete invocation ID
set, producer principal, initiating actor and resolution-policy digest.
Verification additionally matches every redacted observed provenance record to
the current producer harness/resolver and model allowlists. Approval
attestations remain separate and bind the proposal, complete decision set,
approval policy, trust epoch, protected baseline, reviewed authority, exact
BuildInput digest, approver principal, role and lifetime. Layer 8a creates and
verifies this approval only after independent project-root reconstruction.
Layer 8b adds output/preview identity, receipts and final acceptance.

Quorum counts independent delegation-root identities, not signatures, keys or
principal aliases. Normal exact-baseline review requires the configured
independent human design quorum. Bootstrap, capability-sensitive,
missing-baseline and changed-authority paths require the design quorum plus
distinct security and release human identities, with at least two distinct
sensitive reviewers. Producers, initiating actors, harness or resolver
services, and delegated identities cannot approve their own proposal. Revoked
keys, principals or approval digests stop counting immediately at the protected
evaluation time.

```sh
export MYELIN_PROTECTED_TRUST_POLICY=/protected/trust.json
export MYELIN_PROTECTED_TRUST_DIGEST=sha256:<digest>
export MYELIN_PROTECTED_VERIFICATION_CONTEXT=/protected/context.json
export MYELIN_PROTECTED_VERIFICATION_CONTEXT_DIGEST=sha256:<digest>
export MYELIN_PROTECTED_REPOSITORY_ID=repo-7f38c9
export MYELIN_PROTECTED_MINIMUM_EPOCH=7
export MYELIN_PROTECTED_BASELINE_RECEIPT=/protected/baseline-receipt.json

myelin resolution attest app.myl --proposal proposal.json \
  --principal producer-service --actor alice --created-at 2026-01-01T00:00:00Z \
  --confirm-actor producer-service --key-file /secure/producer.pk8

myelin resolution verify app.myl --proposal proposal.json --json

myelin resolution approve app.myl --proposal .myelin/resolution/app.proposal.json \
  --principal reviewer-alice --role design-reviewer \
  --created-at 2026-01-01T00:01:00Z --expires-at 2026-01-02T00:01:00Z \
  --confirm-actor reviewer-alice --key-file /secure/reviewer-alice.pk8
```

Producer signing accepts exactly one external key source: a
permission-restricted PKCS#8
file, PKCS#8 bytes on standard input, or a no-shell external signer process
that receives only the domain-separated bytes and returns a base64url
signature. Private key material is never logged or written. Approval comments
and reasons remain unsigned `myelin-approval-note/1` sidecars bound to an
externally produced approval digest; changing notes cannot change signed
content. Deterministic private keys exist only in tests.

Status, semantic review, CLI, LSP code lenses and VS Code expose producer
verification, approval principals/roles, quorum classification, trust and
revocation diagnostics, capability-sensitive risk and missing actions.
Deterministic stage receipts are audit records, not authority: repository
receipt-file presence alone never sets persistent previewed, materialized or
built status. Those outcomes are reported by the accepting command; a later
status operation reports current/approved/buildable state unless a protected
runner independently pins authenticated stage evidence.
Authorization diagnostics distinguish malformed/unknown/untrusted/revoked/
expired keys, wrong repository/project/scope/role/policy/epoch, tampering,
replay, producer self-approval and insufficient quorum. Results are canonical
and byte-identical for the same proposal, trust snapshot, attestations and
verification context.

Any proposal content change, including rationale, lineage, retained decisions
or context/toolchain/policy identity, changes the proposal or decision-set
digest and requires fresh signatures and approvals. Selective retention never
retains approval. Legacy locks have no approval to migrate.

Exact BuildInput reconstruction, independent approval, preview/output
verification, closed materialization, atomic build publication and deterministic
stage receipts are implemented. The exact project-relative output directory is
approval-bound; v2 publication is restricted to direct project-root children,
refuses unrelated existing files, reloads source and configuration before
publication, and does not trust candidate receipt presence. Layer 8c adds protected-base CI, migration and conformance closure. **M4 is
Current**, subject to each adopting repository configuring the external
branch-protection and signer/reviewer settings below.

## Legacy migration safety

The mapping document supplies `projectId`, `outputEntry`, one explicit
`{ entry, legacyId, authoredId, predecessors }` record for every legacy intent,
and explicit retired registry entries. The analyzer accepts only a current
`lockVersion: 1` source snapshot with exact decision coverage. V1 imported
context cannot be proven, so multi-module legacy value migration fails closed.
Only lowercase six-digit colors, integer `0px` through `24px`, and the two exact
system font stacks convert. Reports retain the historical resolver ID/version
only as unverified history.

`--apply-dir` must name a new project-confined directory. Application stages
all files and atomically renames the directory; it refuses existing paths,
collisions, traversal and symlink ancestors. Originals are never changed.

## Protected CI and repository settings

`.github/workflows/resolution-v2-protected.yml` uses
`pull_request_target` only to execute the workflow and policy from the trusted
base revision. Candidate tests and packaging run in separate unprivileged jobs
without persisted credentials. The final `verify` job starts on a fresh runner,
downloads the two independently produced npm and VSIX archives, and executes
only base-owned verification code; candidate code never runs in that job.
The verifier rejects links, special files, traversal, duplicate normalized
paths, install lifecycle scripts, inventory additions/removals, byte or mode
differences between reproductions, and archives outside the exact protected
inventory in `.github/resolution-v2-package-inventory.json`. All third-party
actions are pinned to immutable commits.

The workflow classifies
protected changes using the base-owned
`.github/resolution-v2-protected.json`, requires distinct administrator and
security approvals, verifies signed prior-policy transitions, runs the full
suite, packages VSIX/npm artifacts, audits production dependencies and compares
two independent clean builds. Ordinary CI has public trust data only and never
receives signing keys, repository secrets or an environment.

Repository maintainers must separately configure these exact GitHub controls:

1. create a ruleset targeting the exact `main` branch, enabled as `Active`;
2. block branch deletion and non-fast-forward updates, require a pull request,
   require two approvals, dismiss stale approvals, require approval after the
   latest push, require conversation resolution, and require CODEOWNER review;
3. require the exact status check
   `Resolution v2 protected verification / verify`, require the branch to be
   up to date before merging, and do not accept a check from another commit;
4. give the ruleset no ordinary bypass actor. If an emergency bypass is
   unavoidable, restrict it to a separately audited break-glass team and require
   repository audit-log review after every use;
5. add repository variables (not secrets)
   `MYELIN_PROTECTED_ADMIN_REVIEWERS=<comma-separated-admin-logins>` and
   `MYELIN_PROTECTED_SECURITY_REVIEWERS=<comma-separated-security-logins>`.
   Both values must be non-empty, contain only accounts authorized to review
   this repository, be disjoint, and exclude the pull-request author; and
6. add `.github/CODEOWNERS` entries for `.github/workflows/`,
   `.github/resolution-v2-*`, `.myelin/trust/`, `schemas/resolution/`,
   `conformance/`, `scripts/resolution-v2-*`, `src/resolution/`,
   `package.json`, `package-lock.json`, and both package workspaces. Assign
   those paths to the independently administered teams represented by the two
   repository variables.

No GitHub environment or Actions secret is required for this workflow. Its
permissions are only `contents: read` and, in the two trusted review-reading
jobs, `pull-requests: read`. Production signing belongs in a separate protected
release environment backed by OIDC/HSM policy; do not add a long-lived signing
key to this workflow.

Fork pull requests are supported because candidate checkouts explicitly use
`github.event.pull_request.head.repo.full_name` and the immutable head SHA.
Fork code receives no token or secret. The trusted jobs fetch the exact base SHA
from the base repository, verify ancestry and event SHA binding, and never
execute fork code.

Verify the server-side setup with:

```sh
gh api repos/OWNER/REPO/actions/variables \
  --jq '.variables[] | [.name,.value] | @tsv'
gh api repos/OWNER/REPO/rulesets
gh api repos/OWNER/REPO/branches/main/protection
gh pr checks PR --repo OWNER/REPO
```

The variable output must show both disjoint reviewer lists, the ruleset and
branch-protection output must show every control above, and the PR checks must
show `Resolution v2 protected verification / verify` for the current head SHA.
Test the setup with a fork PR that changes a protected path: missing either
review class, a stale approval, a candidate workflow downgrade, or an archive
inventory addition must leave `verify` failed and merging blocked.

The workflow does not and cannot configure these GitHub settings. The PR that
first introduces the workflow needs equivalent independent manual review,
because GitHub does not run a newly added `pull_request_target` workflow from
candidate content. It must remain administratively blocked until the reviewer
accounts/teams, CODEOWNERS file, repository variables and active ruleset exist;
the first protected workflow run can only occur on a later PR after this
workflow is present on `main`.

## Signing agents and release provenance

`--signer <program>` is the production integration point for OIDC brokers,
HSMs or external signing agents. The process receives only domain-separated
bytes and must return a detached Ed25519 signature whose public identity is
already enrolled in protected policy. OIDC identity alone is not silently
treated as an RFC 0004 signature. `--key-file` and `--key-stdin` are for
permission-restricted local/test operation and never log or persist private
bytes.

`resolution policy-verify`, `receipt-sign`, and `receipt-verify` close policy
transition and release receipt flows. Npm and VSIX packaging verify actual
compiled executable bytes, package-lock/tool pins, implementation identities
and canonical required inventories. `conformance/resolution-v2.json` maps every
normative family to tests or an explicit fail-closed unsupported status.
