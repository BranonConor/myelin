# Resolution artifact v2: slices 1-2

RFC 0004 is accepted; its schema/identity/canonical foundation plus
**context hashing, typed proposal generation, and selective retention are
implemented**. Language 0.5 is an explicit authoring/checking opt-in, not a
deployable language release. Existing 0.1-0.4 syntax, v1 resolution and generated
packages remain supported. A v1 lock records choices, **not independent approval**.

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
No automatic migration is provided. Preserve old sources and v1 locks
separately. Do not copy ordinal IDs or infer mappings from duplicate prompts.
Copies/splits need new IDs; merges need a new ID with retired predecessors.
Full value conversion, provenance rebuilding and approval migration remain
deferred. Do not opt a deployable project into 0.5 expecting builds to work.

Formatting, reordering and entry moves preserve authored identity and the
declaration digest when the decoded declaration is unchanged. Prompt, schema,
kind, authorization or ID changes change that digest. The exact source graph
still changes on whitespace, path, alias or reachable-source changes. Slice 2
separately recomputes context equivalence; identity alone never implies it.

## Context, dependencies, and retention

`conservative/1` builds trusted per-intent context from the complete span-free
strict entry AST, exact reachable import bytes and edges, strict design tokens,
catalog/schema identities, resolution/context policy, pinned toolchain identity,
external snapshot descriptors, and an authority projection. Soft declarations
are isolated by authored ID, so editing one independent prompt can retain another
decision. Broad strict-source edits conservatively invalidate every intent.

Configured `resolution.context.dependencies` form a closed authored-ID DAG.
Decision nodes bind the predecessor decision digest and transitive context
digest. Unknown IDs and cycles fail with `MYL2205`; reverse invalidation reports
the dependency path. Capability, permission, route, accessibility, adapter,
redaction, and related authority changes use `MYL2212` and invalidate every
decision for the entry.

Retention compares intent, schema, direct-context, and transitive-context
digests, then propagates stale predecessors to a fixed point. Retained values
keep their original decision digest, add `retained` lineage, and are referenced
by non-cryptographic observed provenance. Retention constructs a new proposal
and **never transfers or implies approval**.

## Typed proposal generation

`myelin resolve app.myl --artifact-version 2 --proposal proposal.json` uses a
bounded resolver adapter and writes canonical proposal bytes without a trailing
newline. The deterministic mock maps only the closed palette/radius/system-font
catalog. Real adapters must expose a pinned implementation digest and return the
closed response shape; unknown fields, raw CSS, URLs, code, behavior, routes,
permissions, capabilities, or accessibility exceptions are rejected.

Proposal provenance records the adapter/model identity, exact context digests,
allowed reads, instruction digests, public settings, policy identities, runtime,
generated decision digests, and retained origins. This is observed
non-cryptographic provenance only.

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
exceptions or arbitrary token owners. Slice 2 exposes the pure catalog
materialization and strict-token override view for review, but normal v2
materialization/build remains unavailable.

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
reads detached attestations and receipts, **without authenticating them**.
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

## Interfaces and fail-closed boundary

```sh
myelin parse app.myl --json
myelin format app.myl --check
myelin resolution status app.myl --proposal proposal.json --json
myelin check app.myl --artifact-version 2 --proposal proposal.json --json
```

Status/check disclose artifact version, authored keys, declaration and proposal
digests, context graph, decisions, proposed/effective strict overrides,
retention/re-elaboration reasons, dependency paths, and provenance.
`schemaValid` reports wire/binding validation, **not approval**. A schema-valid proposal is
`unapproved`; v2 acceptance exits nonzero with `MYL2210` explaining the missing
later slices. `MYL2200` reports schema/JSON pointers, `MYL2201` identity errors,
`MYL2202` coverage, `MYL2203` forbidden authorization, `MYL2209` missing
producing references, `MYL2213` digest mismatch and `MYL2216` legacy input.
Slice 2 adds `MYL2204` intent changes, `MYL2205` context/dependency changes,
`MYL2207` toolchain changes, `MYL2208` policy changes, and `MYL2212` global
authority changes.

V2 `resolution approve`, migration/verification, normal materialization and
`build` remain unavailable. V2 `resolve` produces unapproved proposal data only;
it never invokes a signer or generator. `--allow-unresolved`, a v1 file, an inline approval boolean, a
syntactically valid signature, and strict-only source cannot bypass the gate.
The same boundary applies to exported build, resolver, materializer and vanilla
generation APIs. Review shows version/IDs and the unverified state, with **no
v2 preview files**. V1 `check --lock <file>` can explicitly load a selected
legacy artifact; absence of that flag preserves source-only legacy checking.

The language server and VS Code support explicit 0.5 selection, ID completions,
hover, definition ranges, diagnostics and formatting. The configured entry
index includes unsaved buffers as candidate snapshots. Editor-local state
cannot approve or publish anything. CLI JSON/nonzero exits provide the
foundation for CI inspection, not a production CI approval gate.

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

Producer authentication, protected trust roots, signature authorization,
independent approval/quorum/revocation, exact build
and preview acceptance, migration workflows and production CI remain later
slices. **M4 is not complete.**
