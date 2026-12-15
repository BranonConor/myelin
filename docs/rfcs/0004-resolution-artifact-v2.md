# RFC 0004: Resolution artifact v2, provenance, and approval

**Status:** Current; slices 1-6 implemented

**Target:** Roadmap M4; explicit language version 0.5 for authored intent IDs

**Implementation:** [Slice 1 contract and limitations](../resolution-v2-foundation.md).
Closed wire schemas, canonical hashes/vectors, source graph profile,
authored-ID authoring/indexing, context retention, trust, exact-input approval,
preview/materialization/build acceptance, output inventories, atomic
publication, stage and signed verification receipts, analysis-first legacy
migration, protected-base CI, clean-checkout reproduction, package provenance
and machine-readable conformance closure are implemented.

**Issue:** [#9](https://github.com/BranonConor/myelin/issues/9)

**Baseline:** `8a3aa3e` on `main` (Myelin 0.4 capability product surfaces)

## 1. Decision and status

This RFC specifies the trust contract required before implementing resolution
artifact v2. Merge records acceptance of this design under
[governance](../governance.md#5-rfc-process), not implementation or stabilization.
The complete six-slice contract is Current behind explicit language version
0.5 and resolution artifact version 2. Legacy behavior remains separate. No
CLI command acquires guarantees by documentation alone: verification still
requires exact current inputs and protected public trust data.

The [staged-resolution specification](../specification.md#9-soft-intent-and-staged-resolution)
remains authoritative: elaboration proposes bounded data, independent approval
accepts a frozen input, and check/build are deterministic and never call a model.
This RFC specializes that contract, the
[M2 graph contract](0002-components-composition-and-modules.md#source-graph-identity),
and the [M3 agent boundary](0003-async-effects-and-typed-capabilities.md#agent-resolution-boundary).

The principal decisions are:

- Stable authored intent IDs identify requests, not approval or runtime nodes.
- Only a closed presentation-token catalog is resolver-owned in v2.
- Decisions, complete redacted provenance, and context bindings form an
  immutable proposal; signatures and approvals are separate objects.
- Approvals require independently trusted repository policy, not lock presence,
  a Git author name, a reviewer string, or a resolver assertion.
- Exact build approval always changes with the source snapshot. Proven
  unaffected values may be retained, but old approval never follows them.
- Any capability-sensitive change invalidates every decision for that entry,
  requires explicit strict-source/config review, and raises the approval quorum.
- Canonical input and output identities permit offline verification and
  clean-room reproduction without reproducing a stochastic model invocation.

### 1.1 What exists today

The following inventory records the **pre-slice-1 baseline** (`8a3aa3e`), not
aspirational RFC text. For completed changes, see the slice-1 implementation
note above.

| Surface | Current main | Required v2 change |
|---|---|---|
| `src/types.ts`, `src/resolver.ts` | `ResolutionLock` is `lockVersion: 1`; ordinal `soft-N`; resolver ID/version; literal maps | Discriminated proposal schema, stable IDs, typed decisions, provenance |
| `src/project.ts` | Canonical reachable graph and exact source hashes; paths/edges/names sorted; graph identity attached to documents | Versioned portable encoding and context dependency graph |
| `src/hash.ts` | Recursive sorted JSON using `localeCompare` for keys | Locale-independent canonical profile with rejection rules |
| `src/cli.ts` | `resolve` reads one document and writes v1; `check` does not load a lock; `build` loads one v1 lock | Shared snapshot/verifier for check, review, approve, build, CI |
| `src/validate.ts` | Source hash, coverage, duplicate/unknown decisions, kind/prompt, CSS safety and authority-term checks | Structural schemas, all trust checks, exact context bindings |
| `src/resolved.ts` | Decision maps applied in array order; strict tokens override | Collision-free, catalog-authorized typed materialization |
| `src/build.ts`, vanilla target | Graph/capability preflight; source, resolution, target-config and compiler metadata | Single complete input identity and detached verification receipt |
| `src/review/*` | Semantic/authority diff, sandboxed scripted mocks; presence-based prototype approval labeled | Frozen proposal, signature policy, exact preview and approval |
| IDE | Shared checking and project-aware 0.4 navigation/diagnostics | Same resolution verifier and approval objects, no alternate trust path |
| CI | `npm run test:all`, clean-build conformance; no tracked GitHub Actions workflow or v2 approval gate | Required artifact verification/reproduction gate |

RFC 0002 describes a graph-only `lockVersion: 2`; the current TypeScript lock
type and writer do **not** implement it. That design is not this artifact.
Version dispatch MUST use the explicit `kind` and `artifactVersion` below,
never assume that a bare `lockVersion: 2` means approval is present.

## 2. Trust boundary and non-goals

The resolver is an untrusted proposal producer. A trusted snapshot/context
builder controls its read set; a schema validator checks its result; a trusted
signing interface obtains approval; a deterministic verifier gates generation.
Untrusted source, imported components, retrieved context, rationales, and model
output cannot configure any of these authorities.

A resolver MUST NOT emit executable code, expressions, raw HTML/CSS/JavaScript,
source patches, template fragments, arbitrary selectors, URLs, imports, or
dependency requests as decisions. It MUST NOT create, modify, suppress, select,
or approve:

- state, derived values, behavior, events, invariants, async phases, outcomes,
  cancellation, retry, timeout, concurrency, or error handling;
- routes, navigation targets, form validation, permissions, capability
  requirements/forwarding, operations, contracts, grants, adapters or credentials;
- network origins, storage scopes/sensitivity, files, authentication, payment,
  analytics consent/events, custom capability classes or CSP;
- accessibility obligations, labels/roles/focus/order, diagnostic exceptions,
  unsupported-semantics exceptions, or target conformance;
- trust policy, identities, provenance assertions, attestations, or approvals.

No human signature or project policy can legalize an out-of-catalog decision.
An agent may separately propose ordinary strict-source/config changes for
review; those are not resolution and cannot bypass M3 permission checks.
Rationale text is inert, escaped presentation data, never a command or tool
instruction. Regex denial of suspicious property names is defense in depth,
not the v2 authorization mechanism.

This RFC does not prove aesthetic quality, complete WCAG compliance, model
truthfulness, reviewer attentiveness, or platform/runtime security. It does
not add module-local soft intent, package acquisition, new capabilities, or
general-purpose resolver plugins to deterministic build.

## 3. Stable intent identity

### 3.1 Authored IDs and scope

The explicit 0.5 grammar adds a mandatory ID for v2-participating declarations:

```text
SoftIntent ::= "feel" String "id" Identifier NEWLINE
             | "prefer" Identifier String "id" Identifier NEWLINE
```

```myelin
app "Journal"
  feel "calm and editorial" id journal-palette
  prefer typography "readable serif" id journal-type
```

This is **not accepted syntax in 0.1-0.4**; slice 1 accepts it under explicit
0.5 selection. The language version and
artifact version are independent. Legacy syntax remains available only in
explicit legacy mode; it cannot masquerade as an approved v2 request.

Trusted project metadata assigns an immutable lowercase UUID `projectId`.
The intent key is the structured pair `{ projectId, authoredId }`, not a
concatenated path or array index. `authoredId` is case-sensitive ASCII matching
`[A-Za-z][A-Za-z0-9_-]{0,63}`. IDs MUST be unique across the configured entry
applications; the project index checks even entries not being built. Retired
IDs remain in a versioned identity registry and MUST NOT be reused for a
different request. Registry changes are strict repository changes.

Ordering, inserting another intent, formatting, renaming an entry file, moving
it to another directory, or changing import aliases preserves the authored ID.
Changing an ID creates a new intent. Splits/copies receive new IDs; merges
receive a new ID with explicit predecessor references. A refactoring tool may
record lineage but MUST NOT infer approval from text similarity or Git rename
detection. Identity continuity never asserts context equivalence.

Soft intent remains entry-application-only. Modules cannot inject global
tokens or acquire resolver authority through imports. Moving an entry file
preserves identity; moving its intent into a component/module is an unsupported
semantic change, not a way to retain approval. A later module-intent RFC must
specify lexical ownership and collision rules before enabling it. Component
template IDs, instance paths, keyed-list keys, slot ownership, and capability
nominal identities are not interchangeable with intent IDs.

### 3.2 Declaration binding

Each intent records `intentDigest` over its identity, language version, kind,
subject (`null` for `feel`), decoded prompt, catalog/schema references, and
authorized token set. Source location is a separate checked locator
`{ path, startOffset, endOffset }`, with UTF-8 byte offsets, included in the
proposal snapshot but excluded from `intentDigest`. Formatting outside the
prompt can preserve this digest. Prompt bytes after string decoding, kind,
subject, schema, or authorization changes cannot.

An intent inventory record has exactly `intentKey`, `kind`, `subject`,
`prompt`, `schema`, `schemaDigest`, `authorizedTokens`, `intentDigest`,
`locator`, `contextRoots`, and `contextClosure`. The last two are sorted
context-node keys as defined in section 5; neither participates in the
declaration's `intentDigest`. Intent ordering compares project UUID then
authored ID by UTF-8 bytes. The language version comes from the envelope.

There is no structural-ID fallback in approved v2. A migration tool may suggest
IDs once; source authors must commit them. Guessing identity would make
ambiguous moves and duplicated prompts indistinguishable.

## 4. Canonical serialization and digest domains

All v2 structured hashes and signatures use UTF-8
[RFC 8785 JSON Canonicalization Scheme](https://www.rfc-editor.org/rfc/rfc8785)
(JCS), without BOM or trailing newline. Human-facing files may use whitespace;
canonicalization happens after strict schema parsing. The parser MUST reject
duplicate object keys at every depth, invalid UTF-8, lone surrogates, unknown
fields, non-finite numbers, negative zero, and out-of-range schema values.
Numbers are finite binary64; integer fields are safe integers. Strings are
not Unicode-normalized: canonically equivalent Unicode spellings remain
distinct inputs. JCS key ordering is UTF-16 code-unit ordering, not locale
collation. Unordered sets are arrays sorted by UTF-8 bytes of each element's
JCS representation and reject duplicates; ordered arrays preserve order.
Path lists are sorted by UTF-8 path bytes. These rules are not interchangeable
with the current generic `hashValue` implementation.

For domain name `d` and JSON value `x`, `digest(d, x)` is lowercase
`sha256:<64 hex digits>` of these bytes:

```text
UTF8("myelin-resolution-v2/" + d + "\n") || UTF8(JCS(x))
```

Domain names used here are `intent`, `context-node`, `context-direct`,
`context-transitive`, `decision`, `decisions`, `proposal`, `provenance`,
`source-graph`, `config`, `toolchain`, `policy`, `authority`, `capability`,
`build-input`, `output`, `preview`, `approval`, `trust`, `receipt`, `entry`,
`schema`, `attestation`, and `verification-context`.
Exact file bytes use ordinary SHA-256, represented with the same `sha256:`
prefix and a schema field declaring `encoding: "raw"`. An object never includes
its own digest or signature in its digest input. No concatenation of unframed
user-controlled strings is a valid digest construction.

Repository paths are exact-case, project-relative POSIX paths resolved against
a fixed project root; reject absolute paths, `..` escape, backslashes, case
collisions, and symlinks escaping that root. In-root symlinks resolve to one
canonical target path. No absolute host paths enter artifacts.

### 4.1 Source graph profile

`sourceGraph` has exactly `profile`, `entry`, and `modules`, with profile
`myelin-source-graph/2`. Each module contains `path`, raw `sourceHash`, and
`imports`. Each edge contains `specifier`, `resolvedPath`, and `names`; each
name contains `imported` and `local`. Modules sort by path; edges sort by
resolved path then specifier; names sort by imported then local, using UTF-8
bytes. Identical edges/names are rejected. Cycles and graph errors fail before
resolution. The graph contains every reachable source, including unused
exports in a reachable module, and no unrelated unreachable file.

`digest("source-graph", sourceGraph)` binds exact source bytes and resolved
edges. This explicitly versions the sorted-edge behavior on current main;
it supersedes RFC 0002's source-order edge wording **for this v2 profile only**.
Legacy graph hashes are never reinterpreted as this digest. Source-byte hashes
include comments, line endings and whitespace; canonical formatting is not a
hidden rewrite. Single-file programs use the same one-module graph.

## 5. Per-intent context and transitive invalidation

The trusted context builder, not the resolver, computes a directed acyclic
context graph. A node has exactly `key`, `kind`, `payloadDigest`, and
`dependencies` (sorted keys). Its digest binds all four fields. A dependency
means the node's interpretation used that dependency. Missing references and
cycles fail; no lazy retrieval or ambient context is permitted.

Allowed node kinds are `strict-source`, `imported-source`, `external-context`,
`decision`, `schema`, `policy`, `toolchain`, and `authority`. Keys are scoped
opaque strings, not executable paths. The snapshot contains the node records
and content-addressed, access-controlled payload inventory required to verify
them. The manifest is verified against the trusted extractor's recomputation;
it is never accepted just because a proposer listed fewer dependencies.

For each intent:

- `directContextDigest` hashes the sorted pairs `{ key, nodeDigest }` of its
  immediate read roots using `context-direct`.
- `transitiveContextDigest` hashes the sorted pairs for the full reachable
  closure, including roots, using `context-transitive`.
- Both root list and closure are present for deterministic diagnostics; the
  verifier recomputes them. `intentDigest` is an additional independent binding.

The initial `contextProfile: "conservative/1"` has a deliberately bounded
extractor. Every intent reads the entire checked strict AST of its entry
(excluding soft declarations, comments, spans, source/graph hashes, resolution
metadata and host paths, preserving every strict value and ordered operation),
all reachable imported source bytes and
edges, target/toolchain/catalog identities, resolution/context policy, and
the entry's authority digest. A versioned schema defines the strict-AST
projection; until fixtures specify every AST field, implementations MUST use
exact entry bytes instead and report `contextProfile: "whole-source/1"`.
Changing profile invalidates context. Omitting a newly added AST field is an
error, not an optimization.

Context payloads exclude proposal/approval/output metadata and the request
wrapper's own digest fields, avoiding self-referential hashes. The wrapper is
fixed by the harness profile and recorded in provenance, not resolver-editable.
All semantic instructions and supplied content remain context inputs.

Approved policy may additionally declare per-intent external context and
dependencies on other intent decision digests. Source prompts cannot request
extra reads. External inputs bind exact bytes, media type, immutable retrieval
identity, safe origin identifier, extractor version, and redaction profile.
Mutable URLs are descriptive only; check/build use pinned local snapshots,
never fetch. Screenshots, design-system exports, prompt templates, tool
responses, and repository guidance actually supplied to the model are inputs.

A decision dependency binds the predecessor's typed decision and transitive
context digests. If A depends on B and B becomes stale, A becomes stale even
if B's old or newly proposed value is textually equal. Retaining B with proven
equal bindings does not stale A merely because its proposal was repackaged.
Changing the dependency set itself is a context change.

Resolver sessions MUST be isolated per declared context envelope. If a batch
shares conversation or cross-intent data, each member's read set includes the
whole shared context; no selective retention claim may hide that exposure.
Tools run through a recorder with allowlisted reads; undeclared reads reject
the proposal. Providers unable to attest an isolated envelope are untrusted
under the v2 production profile.

Selective retention is an optimization with a proof obligation, not a promise
to retain decisions after every harmless-looking refactor. The conservative
profile can retain unrelated intent edits and per-intent external-context
changes, but broad strict-source edits may invalidate all intents.

## 6. Versioned decision schemas and materialization

The initial catalog ID is `myelin.presentation/1`. It authorizes exactly:

| Source authorization | Decision schema | Keys and values |
|---|---|---|
| `feel ... id X` | `presentation.palette/1` | Required `color.background`, `color.surface`, `color.text`, `color.accent`: opaque sRGB `#[0-9a-f]{6}` strings; required `radius.control`: `{ "unit": "px", "value": N }`, integer 0 through 24 |
| `prefer typography ... id X` | `presentation.typography/1` | Required `font.body` and `font.heading`: enum `system-sans` or `system-serif` |

No additional key is permitted. Palette/font choices do not carry expressions,
custom properties, external fonts, alpha, URLs, CSS functions, or selectors.
Only one live intent may own a key for an entry; two palettes or two typography
intents fail before elaboration. Other `prefer` subjects have no v2 schema and
fail explicitly. Adding a category or expanding a value range needs a governed
catalog/schema version, compatibility decision, materializer, and conformance
fixtures. Content variants, assets, and layout choices remain deferred, not
silently enabled by the specification's illustrative possibilities.

Each decision has exactly `intentKey`, `intentDigest`, `directContextDigest`,
`transitiveContextDigest`, `schema`, `schemaDigest`, `values`, `rationale`, and
`lineage`. `schema` is the full versioned ID above. `rationale` is a UTF-8 string
of at most 4,096 bytes, possibly empty. `lineage` is a sorted array of
`{ proposalDigest, decisionDigest, reason }`, where reason is `retained` or
`superseded`, or `{ legacyArtifactDigest, legacyDecisionId, reason: "migrated" }`
for a raw-hashed legacy file. Absent lineage is `[]`. Legacy references confer
no provenance or approval. References never substitute
for embedded values or verified provenance. `decisionDigest` uses `decision`
over the record **excluding `rationale` and `lineage`**; all bindings and values
remain covered. This permits dependencies on retained values without a
repackaging-induced cascade. The complete record, including rationale and
lineage, remains covered by the proposal and decision-set digests and approval.
Proposal decisions sort by intent key and cannot duplicate, omit, or add an
intent. Catalog and schema digests use `schema` over their complete versioned
schema documents.

Materialization is a pure catalog function: colors emit their canonical hex;
radius emits the base-10 integer followed by `px`; `system-sans` emits
`system-ui, sans-serif`; `system-serif` emits `Georgia, serif`. Strict design
tokens still override the corresponding resolved tokens. Review MUST display
both the proposed and effective value, marking overridden choices. A change
to strict tokens is strict context invalidation even if it hides an unchanged
decision. There is no last-decision-wins precedence.

The checker applies every ordinary type, capability, target and accessibility
requirement after materialization. Palette choices are not accessibility
exceptions: failed declared contrast requirements block approval/build;
unproven runtime/manual obligations remain visible evidence obligations.
An unknown token or inert-looking string cannot broaden authority.

## 7. Proposal and provenance wire contract

New artifacts use `.myelin/resolutions/<entry-key>/`, where `entry-key` is the
hex part of the digest of `{ projectId, entry }` under `entry`.
This avoids today's basename lock collisions. Path names are discovery hints;
content and signatures, not directory names, identify objects.

```text
proposal.json                     immutable proposal envelope
proposal-attestations/<digest>.json  producer attestations
approvals/<digest>.json             independent approval attestations
snapshot/                          pinned non-secret input inventory
receipts/<digest>.json              verification/build evidence
```

The envelope is a closed object with these required fields:

| Field | Contract |
|---|---|
| `kind`, `artifactVersion` | Exactly `"myelin-resolution-proposal"`, `2`; no `lockVersion` |
| `projectId`, `entry` | Pinned project UUID and canonical entry path |
| `languageVersion`, `contextProfile` | Explicit language selection and versioned context extractor |
| `sourceGraph` | Complete section 4 graph, not just its asserted hash |
| `catalog` | `{ id, digest }` of the complete closed catalog |
| `intents` | Sorted identity/declaration/locator records from section 3 |
| `context` | `{ nodes, inputs }`; nodes as section 5, inputs are sorted `{ key, encoding, digest, mediaType, storageId }` payload inventory |
| `decisions` | Sorted complete section 6 records |
| `provenance` | Sorted per-invocation records described below |
| `policyDigests` | Resolution, context, approval, capability, redaction, accessibility and target-policy digests |
| `toolchain` | Section 9 pinned toolchain descriptor |
| `supersedes` | Sorted predecessor proposal digests, or `[]` |

`encoding` is `raw` for exact bytes or `jcs` for a versioned structured payload.
Structured payload inventory digests use the domain specified by the node's
schema; the schema defines that domain, never the producer. `storageId` is
an opaque local snapshot locator, not a fetchable URL or host path.
Provenance records sort by invocation UUID; an ordered request/response
inventory inside a record retains observation order.

`proposalDigest = digest("proposal", envelope)`. The schema package MUST reject
unknown versions and fields, including any inline `approved: true`. Optional
data is represented only by documented nullable fields, not arbitrary
extensions. Before implementation slice 1 is complete, the JSON Schema
documents must define every nested type described here and positive/negative
vectors; no producer-defined metadata bag is permitted.

### 7.1 Complete observed provenance

Each invocation record includes:

| Group | Required fields/meaning |
|---|---|
| Producer | Invocation UUID, initiating actor principal, harness identity/version/content digest, resolver adapter identity/version/content digest, producer principal |
| Model | Provider, model ID, immutable model revision, API contract version, or explicit `not-applicable` for a deterministic resolver |
| Parameters | Canonical non-secret generation settings, seed or `null` when unsupported, sampling parameters, public configuration digest |
| Instructions | Digests of the exact system/developer/user prompt envelopes, templates and ordered messages supplied by the harness; model-private internals are not claimed as observed |
| Context | Affected intent keys, direct/transitive digests, ordered request/response inventory and exact allowed tool read set |
| Policy/tools | Policy digests, tool IDs/versions/content digests, sandbox profile, redaction profile, allowed destinations, execution environment descriptor |
| Timing/result | UTC RFC 3339 start/end timestamps, output decision digests, attempt number, safe terminal status, retained-origin references |

Every decision is covered by one producing invocation or an authenticated
retained origin. Resolver metadata copied from model output is not evidence;
the trusted harness creates it. A model revision alias such as `latest`
without an immutable revision is `unverifiable-provenance` and cannot pass
production approval. A deterministic mock uses an implementation digest, not
fabricated model provenance. Provenance cannot prove provider internals; it
attests what the harness observed.

Timestamps describe the fixed proposal, not live build time. They affect its
digest; check/build never regenerate them. Retained origins must be available
locally as content-addressed proposal/provenance objects, with valid producer
attestations under current policy. An edited lineage reference cannot launder
an untrusted original producer.

### 7.2 Redaction without hidden dependencies

Secrets, credentials, private runtime values, raw capability payloads, and
provider exception text MUST NOT enter resolver context, committed provenance,
diagnostics, rationale, screenshots, manifests, or signatures. Secret hashes
are not safe redaction: low-entropy values can be guessed. Store a non-secret
credential-reference identifier and scope when needed for transport auditing;
never hash the credential. Credentials may authenticate a request but may not
select build semantics or change the allowed context envelope.

Redact or reject sensitive input **before** hashing and dispatch. Hash the
exact sanitized bytes actually sent. If sanitization changes those bytes, it
changes context and provenance. A collector detecting a secret in a model
response rejects the response and requires a new invocation; it must not
silently publish a different "exact response." No private chain-of-thought
collection is required or permitted by this contract.

Non-secret confidential design context may reside in a repository-controlled
restricted object store instead of Git. The committed inventory contains
opaque IDs and digests, not sensitive titles or snippets. Verification
requires the exact bytes in a preloaded offline snapshot; unavailable content
is `context-unavailable`, never accepted on a bare hash assertion. Access
control is independent of integrity. A public-only sanitized export is a new
context input, not a substitute for missing original bytes.

## 8. Attestations, trust, and approval

### 8.1 Signature profile

The mandatory offline signature profile is Ed25519. An attestation envelope
has exactly `kind: "myelin-attestation"`, `attestationVersion: 1`, `payload`,
and `signatures`. Each signature has exactly `keyId`, `algorithm: "ed25519"`,
and `signature` (unpadded base64url of 64 signature bytes). `keyId` is
`sha256:` of the raw 32-byte public key. Signatures are sorted by key ID and
duplicates fail. Public keys come only from the verified trust policy.

Signed bytes are:

```text
UTF8("myelin-attestation-v1\n") || UTF8(JCS(payload))
```

Payloads are closed, versioned by their `type`; the signature covers type and
all bindings. No generic "signature valid" result implies authorization.

`proposal/1` payload fields are `type`, `projectId`, `repositoryId`,
`proposalDigest`, `producerPrincipal`, `initiatingActor`, `invocationIds`,
`policyDigest`, and `createdAt`. It attests proposal origin, not acceptability.
Every producing invocation must have a valid authorized producer attestation.
Repository ID is a pinned stable hosting ID or a provisioned opaque UUID for
local repositories, not a mutable remote URL.

`approval/1` payload fields are `type`, `projectId`, `repositoryId`,
`proposalDigest`, `decisionSetDigest`, `inputDigest`, `policyDigest`,
`trustEpoch`, `baselineReceiptDigest`,
`reviewedAuthorityDigest`, `approverPrincipal`, `role`, `createdAt`, and
`expiresAt`. No field is a wildcard. Nullable expiration is permitted only
when trust policy explicitly allows non-expiring approval. A signed payload's
role must match current trusted membership, not self-asserted membership.
`digest("approval", payload)` identifies the approval; signature envelopes are
separately bound by verification receipts using `digest("attestation", envelope)`.
`policyDigest` in an approval identifies the exact approval-policy document;
in a producer attestation it identifies the exact producer/resolution policy.
Trust-policy snapshots use `trust`; other policy documents use `policy`.
Every public key verifying one payload must map to its declared principal;
an unrelated additional signature never changes that principal.

The same envelope signs `trust/1` payloads containing `type` and `policy`
(the complete trust-policy document), and `receipt/1` payloads containing
`type` and `receipt` (the complete section 9 receipt). Trust transitions are
authorized by prior-policy administrators, receipts by current CI/release
principals. Bootstrap trust is pinned out of band, not validated by its own
self-signature. Unknown payload types fail closed.

### 8.2 Trust root, policy updates, and revocation

A repository-verifiable approval means another verifier can validate the
entire chain from an independently provisioned trust-root digest, using
repository/snapshot content without trusting the proposed branch or a service
response. CI obtains the pinned root and minimum epoch from protected runner
configuration or the already protected base revision, never from candidate
source/config, resolver output, or a PR-modifiable workflow.

The trust policy records repository/project IDs, epoch, parent policy digest,
trusted keys and principal mappings, distinct principal roles, producer and
model allowlists, quorum rules, key validity intervals, approval lifetime,
revoked keys/principals/approval digests, and signed snapshot validity bounds.
Policy changes require the previous policy's administrator quorum. A candidate
cannot add its own key, weaken separation, or roll back revocations and then
validate itself. Bootstrap enrollment is an explicit out-of-band administrator
operation; it never comes from legacy lock metadata. Transition signers must be
human administrators scoped to the protected repository, project and
enforcement profile. Delegated principal aliases count as one administrator,
and both predecessor and successor snapshots must be valid at the protected
evaluation time.

The verifier takes an explicit `verificationContext` containing a trusted
evaluation time, current signed trust snapshot, minimum epoch, repository ID,
protected baseline receipt, and enforcement profile. Given those inputs its
result is deterministic. Candidate data cannot set evaluation time. Expired
or unavailable trust snapshots fail closed; offline users must refresh them
through a trusted path before verification. A fresh verifier needs a
provisioned epoch floor; a repository alone cannot prove it has the latest
revocation state.

Revocation immediately disqualifies the key/principal/approval for new builds,
including signatures predating revocation. Key rotation preserves a principal
only by an authorized policy transition; re-signing with a new key does not
add another independent approver. Audit may report "valid under epoch N" but
cannot promote a revoked approval to current. Backdated timestamps cannot
override revocation. Artifact deletion is not the revocation mechanism.

An approval issued at an older epoch may count only if its policy digest,
principal role, key validity, scope, expiry and quorum still satisfy the current
trusted snapshot. Both signing time and evaluation time must lie within the
key's validity interval; future signing times and expiration before creation
are rejected. Raising the epoch alone does not rewrite generated files.
Changing an input policy changes BuildInput and requires reapproval, whereas
revocation alone can reject otherwise byte-identical inputs.

### 8.3 Separation of duties and multi-approver policy

The production minimum is one independent human `design-reviewer` per exact
entry/target input. Producer, resolver service, harness service, initiating
actor, and retained-origin proposal authors cannot approve their own proposal.
Policy principal mappings include delegated identities to prevent using service
or human aliases to conceal self-approval or multiply quorum. Every connected
delegation chain counts as one independent identity for reviewer and
administrator thresholds. Human confirmation and signing keys must remain
outside the resolver sandbox.

Capability-sensitive input requires **two distinct independent human
principals**, one `security-reviewer` and one `release-reviewer`, in addition
to satisfying the design-review requirement. Either of those two may also
hold the design role; one principal cannot fill both distinct-person seats.
Policies may demand more approvals, never weaken these floors. A set of
separately signed role payloads counts by independent delegation-root identity,
not number of keys, aliases or signatures. Revocation of one required signer
drops quorum immediately.

The protected baseline receipt supplies the previously accepted authority
digest. A changed authority digest, missing baseline, or unverified baseline
is capability-sensitive. A new project with no capabilities still requires
bootstrap review under this rule. This avoids comparing only against an
attacker-chosen "base" file. Permission reduction, not just widening, requires
review because it can change failure paths and product behavior.

The signed `baselineReceiptDigest` is `null` only for bootstrap; otherwise it
must identify the protected predecessor chosen by CI, not a local candidate.
Rebuilds of an already accepted exact input recheck the original protected
predecessor chain and original quorum; advancing the branch baseline cannot
turn a previously sensitive change into a one-reviewer approval. The chain
must remain available offline; history checkpoint/compaction profiles are
deferred rather than allowed to lower that input's required quorum.

Proposal authorship is not strict-source approval. Required branch protection,
source/config review, and permission-policy authorization remain independent
gates. Resolution approval cannot grant permission. Git commits, PR reviews,
CODEOWNERS and hosted identity assertions may provide UI/audit context, but
are not standalone v2 approval attestations. Hosted signing integration must
produce this repository-verifiable profile; keyless federation is deferred.

## 9. Exact preview and build identity

The trusted snapshot builder recomputes, rather than accepts, this record:

```text
BuildInput {
  profile: "myelin-build-input/2",
  projectId, repositoryId, entry, languageVersion,
  sourceGraphDigest,
  proposalDigest, decisionSetDigest,
  configDigest, toolchainDigest,
  target: { id, type, contractVersion, implementationDigest, optionsDigest },
  policyDigests,
  capabilityManifestDigest, authorityDigest,
  assets, environment
}
```

Every field is required. With no soft intent, `proposalDigest` is `null` and
`decisionSetDigest` hashes the empty array; source/capability policy still
applies. Such entries need no producer attestation but still use exact-input
approval payloads with `proposalDigest: null`, including the authority quorum
when sensitive; the role named `design-reviewer` accepts the strict preview.
`decisionSetDigest` uses the `decisions` domain over sorted complete
decision records. `inputDigest = digest("build-input", BuildInput)`. It binds
the proposed values that will become approved; approval signatures are
deliberately excluded to avoid a circular signature/input digest.

The `configDigest` binds a canonical effective declarative config snapshot
with all defaults expanded, configured entries/identity registry, target
options, resolution policy and bindings, plus source-config files and their
transitive dependency content digests. Executable TypeScript config is not
evaluated with CI/signing credentials. V2 production verification consumes a
pinned declarative export made by a trusted, isolated config evaluator.
Undeclared environment reads, dynamic imports, network, time, or randomness
during evaluation fail; an opaque config cannot be called reproducible.
CI must reproduce that export from the pinned config/dependency bytes inside
the restricted evaluator and compare it with the declarative snapshot. If it
cannot enforce the evaluator's isolation, executable config is unsupported
in v2 production mode; use directly authored declarative JSON instead.
Output-directory host paths are transport-only and omitted; options changing
generated names or bytes are included.

The toolchain descriptor pins compiler/checker identity, content digest and
language support, schema/catalog and materializer versions/digests, context
extractor, target runtime/backend, capability adapters, package-lock digest,
resolved dependency integrity inventory, Node/runtime version, and the
versioned conformance profile. Version labels or compatibility ranges alone
are insufficient. Any toolchain digest change requires a new input approval.

`assets` is a sorted `{ path, encoding: "raw", digest }` inventory of every
bundled external input. `environment` is a closed sorted array of non-secret
name/value inputs explicitly permitted by policy, including any output-affecting
platform/locale setting. Undeclared environment observations are errors.
Runtime remote content is not a reproducible build asset; review must identify
it as an external observation, never claim pixel-identical future rendering.

The full canonical capability manifest binds nominal contracts, requirements,
forwarding, operation/outcome signatures, requested/effective permissions,
adapter identities/integrities/options, sensitivity/redaction, retries/timeouts,
concurrency/cancellation, custom-class registration and CSP. If some fields
are not in today's generated manifest, the v2 checker-owned manifest must
add them rather than ignore them. Hash it under `capability`.

The `authority` projection contains those same security/behavior-sensitive
fields but excludes graph hashes, spans and descriptive source locations.
Nominal module/name identity remains included; a capability move/rename can
change authority. This permits detecting source-only changes separately from
authority changes. The projection is schema-versioned and recomputed from
strict checked source/config; all intents depend on its digest. No-capability
entries use an explicit empty authority object with the policy digest.
Form validation/submission, routes, confirmation/consent controls, effect
arguments, reachable action/outcome bodies and their guards must also be
represented: a change in how existing authority is exercised is sensitive,
not only a grant expansion. Initially the projection conservatively includes
the complete checked strict semantic graph for capability-using entries.
A future narrower extraction requires a versioned proof and conformance
profile; it cannot silently drop a new field. If that semantic projection is
unavailable, exact reachable source bytes are the safe fallback and may cause
extra invalidation/quorum requirements.

### 9.1 Avoiding approval cycles and preview substitution

First freeze the proposal and BuildInput. Deterministic **candidate generation**
may emit isolated review-only files before approval, but normal build must
refuse deployment output until approvals verify. Candidates are conspicuously
unapproved in the review host, never in the deployment file bytes. There is
no implicit network/model call or promotion to normal build.

`outputDigest` hashes, under `output`, the sorted inventory of every generated
relative path, executable bit and raw content hash, including source maps,
manifests, authority and CSP reports. The manifest contains `inputDigest`;
it does not contain its own output digest or approval signatures. A detached
receipt carries output digest and approval evidence, eliminating recursion.
Unexpected/missing output files fail inventory comparison.

The review host runs an isolated instance of the same candidate using
deterministic mock capability interception; it never grants real service,
payment, identity, persistent production storage or external navigation
access. A versioned preview profile binds the harness digest, target artifact
output digest, mock script, viewport, accessibility/conformance reports and
declared browser version. `previewDigest` hashes that record under `preview`.
If preview needs different generated code, its inventory is recorded separately
and equivalence to the approved target must be tested by the target profile;
it cannot be mislabeled the exact deployment package.

Review MUST show proposal/input/output digests, mock-versus-production adapter
identities and residual manual accessibility obligations. A screenshot is
supporting evidence, not the build identity. Approval signs these frozen
digests; any edit after preview makes signing fail. Before signing, the signer
revalidates the frozen snapshot and current working-input hashes. It never
recomputes digests from mutable files after asking for confirmation.

Normal build re-verifies against the same snapshot, generates into a clean
staging directory without credentials/network, compares output digest with
approval, then atomically publishes. Inputs changing during read/check/generate
abort; caches are keyed by complete input identity and rechecked for integrity.
No partially generated normal output may survive a failed gate.

A detached receipt has `kind: "myelin-verification-receipt"`, `version: 1`,
repository/project identity, input/proposal/output/preview digests,
approval-envelope digests, trust snapshot/epoch, verification-context digest,
verifier identity, explicit verification time, authority digest and result.
It also records the protected predecessor receipt digest and the quorum
classification for this input. The receipt digest uses `receipt`; the
verification-context digest uses `verification-context`.
Only a successful receipt signed by a trusted CI/release principal can serve
as a protected baseline. Receipt time/signatures are audit bytes outside
deterministic generated output, not hidden build inputs.

## 10. Staleness, retention, and invalidation

Three states are distinct: a **decision** may still fit its context; a
**proposal** may match or differ from the current snapshot; **approval** may
or may not authorize the exact input under current trust. "Retained" never
means "approved." Invalid schema, tampering, or untrusted origin is not merely
staleness and MUST NOT enter the retention cache.

| Change | Decision disposition | Approval/build disposition |
|---|---|---|
| Whitespace/comments outside semantic context | Retain only if the selected context profile proves equal digests | Exact graph/input changed: fresh proposal binding, preview and approval |
| Another independent soft prompt | Retain unaffected intents; invalidate edited intent and reverse dependencies | Fresh exact-input approval |
| Prompt, kind, ID, subject, schema or authorized keys | Invalidate that intent and reverse dependencies | Fresh approval; ID change is new intent |
| Reachable strict source/import/alias or external context | Invalidate every intent whose closure changes; explain dependency chain | Graph/context/config binding changes require approval |
| Unreachable, unread file | No change, unless configured identity/policy index changes | Input unchanged; approval can remain valid |
| Capability, grant, forwarding, adapter, route, outcome, timeout/retry, consent, redaction or CSP | Invalidate **all** intents for affected entry, even presentation-only ones | Security-sensitive strict review and multi-approver quorum |
| Compiler/checker/target/materializer/context profile | Invalidate all dependent decisions (all under initial profile) | New exact preview/build approval |
| Resolver/model invocation changes | New decisions/provenance; old approval cannot attach | Reapprove even if values equal |
| Policy/schema/trust epoch changes | Revalidate all; semantic/context policy changes invalidate affected closures | Recompute input if policy changed; quorum checked under current trust |
| Revoked producer/approver or missing trusted context | No trusted retention from revoked producer; signer removal may destroy quorum | Fail closed; do not reclassify as approved |
| Corrupt bytes/signature/digest, duplicate/unknown field | Reject artifact; never "repair" to success | No generation |
| Rebuild differs from approved output | Reject as irreproducible | No publication |

Retention algorithm: parse and validate old artifacts; verify origin under
current policy; rebuild the new source/context/authority graph; match exact
authored IDs; compare intent, schema, direct and transitive context digests;
propagate invalidation over reverse edges to a fixed point; retain only
unchanged valid decisions with original provenance and `retained` lineage;
elaborate stale decisions only on explicit request; construct a new complete
proposal; obtain fresh approvals for its exact BuildInput. Removed intents
become tombstones and cannot leave effective token assignments.

The reverse dependency chain MUST appear in diagnostics. Imported capability
changes are never classified as unrelated merely because a palette does not
mention capabilities. Any unknown change classification is conservative
invalidation, not approval reuse. V2 defines no automatic signature reuse
based on canonical value equality.

## 11. CLI, review, IDE, and CI workflows

The commands below are the proposed shared-engine interface, **not current
commands**. Flags and machine JSON schemas must ship together in implementation.

```text
myelin resolution migrate app.myl --from .myelin/app.lock.json --dry-run
myelin resolve app.myl --artifact-version 2
myelin resolution status app.myl --json
myelin resolution approve app.myl --proposal <proposal.json> --role design-reviewer ...
myelin resolution preview app.myl --proposal <proposal.json> --json
myelin build app.myl --artifact-version 2 --proposal <proposal.json> --json
myelin resolution migrate legacy.myl --legacy-lock <v1.json> --mapping <mapping.json> --json
myelin resolution policy-verify --prior-policy <file> --transition <attestation.json> --evaluation-time <time>
myelin resolution receipt-verify --attestation <attestation.json> --json
```

`resolve` is the only command invoking a provider. It validates strict inputs,
shows the permitted context, produces unapproved data, and cannot sign approval.
`status` reports each decision's bindings, retention reason, trust and approval
state without a model call. `review` uses candidate generation and returns
evidence, not permission. `approve` uses the protected signer boundary, reconstructs the proposal,
source/import graph, declaration/catalog/schema context, toolchain, target,
capability manifest, authority and complete BuildInput from the configured
project root, and fails if any identity is stale or invalid. It never accepts
caller-supplied digest fields, fixes, re-resolves, previews, or materializes
input. Exact output/preview verification, receipts, materialization and build
acceptance use the same reconstructed BuildInput.

`check`, `build`, review and IDE use one verifier API, one schema package and
one deterministic diagnostic ordering (path bytes, source offset, code,
intent key). Check must actually load the selected artifacts. File precedence
is explicit: v2 mode refuses a legacy/v2 ambiguity; callers select a proposal
digest when multiple candidates exist. Basename or newest-file guessing is
forbidden.

IDE cards separate authored intent, proposed/effective value, producer
provenance, changed context, authority diff, and approval quorum. Source
rename preserves IDs; duplication allocates new ones. Unsaved buffers use
distinct candidate snapshots and cannot produce a repository approval until
saved bytes match. Editing after preview disables approval. No private IDE
boolean or local cache can override the CLI verifier.

`--allow-unresolved` remains an explicit legacy/prototyping facility. Under v2
it can check strict semantics or generate a marked candidate, never create
normal deployable output, a successful production receipt, or a CI pass.
Feature selection is explicit until release; old 0.1-0.4 behavior is not
silently retrofitted.

CI checks the protected trust root and epoch; loads only declarative snapshots;
validates schema, source/context/decision coverage, policy and producer trust;
enforces signer separation/quorum/revocation; recomputes capability authority
and every input digest; rebuilds offline in two fresh directories with pinned
toolchain; compares the complete generated inventories against each other
and the approved output digest; then emits a signed receipt. A producer
attestation is not a CI approval. Fork/PR execution never receives signing or
production credentials. Untrusted artifacts are data, not scripts to run.

## 12. Migration from `.myelin/*.lock.json`

Migration is explicit, reversible and fail-closed. Preserve old locks and
source until the new mode is adopted; do not rewrite them in place.

1. Inventory source/config entries and locks. V1 is recognized only by
   `lockVersion: 1`; the graph-only RFC 0002 shape is a separate legacy input,
   not a signed v2 proposal. Reject malformed/ambiguous documents.
2. Verify each legacy source hash and exact decision coverage against the
   original source. A stale lock may be shown for manual comparison but
   cannot supply retained values. V1 provides no proof of imported context.
3. Generate an explicit source-ID/registry patch and 0.5 opt-in for review.
   The mapping records old path/hash/ordinal and new ID. Duplicate prompts,
   moves without the old source, or ambiguous ownership stop automatic
   mapping. No hash-based guess silently chooses among them.
4. Translate only exact catalog values: lowercase six-digit hex is unchanged;
   canonical integer `Npx` in range maps to the typed radius; only exact
   `system-ui, sans-serif` and `Georgia, serif` stacks map to enums.
   Uppercase colors, arbitrary font stacks (including the mock's
   `Inter, system-ui, sans-serif`), missing keys, unknown tokens, duplicate
   token owners, or other values require manual review/new elaboration, not
   approximate conversion.
5. Bind the complete new graph, config, context, policies and toolchain.
   Legacy resolver ID/version is preserved as an unverified historical note
   in the migration report, never fabricated into model provenance.
   Converted values remain an untrusted candidate with `migrated` lineage.
6. Re-elaborate through an allowed v2 producer, even when it proposes the
   same values, to obtain complete observed provenance. Do not waive missing
   provenance by signing a migration report. Review the exact candidate and
   collect fresh independent approval/quorum.
7. Rebuild and compare, report intentional materialization differences, adopt
   v2 mode and commit its snapshot/proposal/attestations. Only then archive the
   old lock. Rollback requires explicit legacy mode and loses v2 guarantees.

Legacy lock presence, Git history, or a source hash never migrates approval.
No-soft-intent projects need no proposal, but v2 authority verification and
build identity still bind their strict inputs. Production CI configured for
v2 rejects legacy artifacts rather than silently falling back.

## 13. Diagnostics and machine results

Slices 1-6 implement schema/identity/context/provenance/trust, migration,
protected-CI and exact-build diagnostics.
Existing
`MYL2100`-`MYL2106` remain legacy resolution diagnostics; `MYL5019` remains a
capability binding/authority diagnostic and may accompany `MYL2212`.

| Code | Stable reason | Required action/evidence |
|---|---|---|
| `MYL2200` | `artifact-schema` | Unsupported kind/version, duplicate/unknown fields, canonical/schema failure; JSON pointer |
| `MYL2201` | `intent-identity` | Missing/duplicate/retired ID or ambiguous migration; source locators |
| `MYL2202` | `decision-coverage` | Missing/extra/duplicate intent or token owner; exact keys |
| `MYL2203` | `decision-forbidden` | Out-of-catalog/authority/code/accessibility override; schema and pointer |
| `MYL2204` | `intent-changed` | Old/new intent or schema digests |
| `MYL2205` | `context-changed` | Old/new direct/transitive digest and dependency path |
| `MYL2206` | `snapshot-changed` | Source graph/config/assets changed or raced a read |
| `MYL2207` | `toolchain-changed` | Incompatible/unpinned compiler/target/extractor/materializer |
| `MYL2208` | `policy-changed` | Exact changed policy and old/new digest |
| `MYL2209` | `unverifiable-provenance` | Missing origin/model revision/read-set evidence or untrusted producer |
| `MYL2210` | `approval-missing` | Missing exact-input approval or incomplete quorum/role |
| `MYL2211` | `approval-untrusted` | Self-approval, bad signature, unknown/revoked/expired signer or stale trust snapshot |
| `MYL2212` | `authority-changed` | Strict authority diff, baseline, global decision invalidation and required roles |
| `MYL2213` | `digest-mismatch` | Declared versus recomputed proposal/input/output binding; no secret bytes |
| `MYL2214` | `irreproducible` | Differing output inventory paths/hashes |
| `MYL2215` | `context-unavailable` | Missing pinned input or forbidden external retrieval |
| `MYL2216` | `legacy-artifact` | Explicit migration required; no approval inferred |
| `MYL2220` | `signature-invalid` | Malformed/unknown/untrusted/revoked/expired key or invalid Ed25519 signature |
| `MYL2221` | `trust-boundary` | Wrong repository/project, stale snapshot, epoch floor or policy digest |
| `MYL2222` | `producer-untrusted` | Missing invocation coverage, retained origin, producer/model allowlist or scope |
| `MYL2223` | `approval-untrusted` | Wrong proposal/decision/policy/role/scope/lifetime, replay, revocation or self-approval |
| `MYL2224` | `quorum-insufficient` | Required distinct human role/principal seats are missing |
| `MYL2225` | `trust-transition-invalid` | Prior administrator quorum, parent digest, epoch or monotonic revocation failed |
| `MYL2229` | `slice-4-required` | Reserved compatibility diagnostic for pre-layer-8b tooling; current tooling performs exact stage acceptance |

Machine results include `code`, `reason`, `severity`, `phase`, `intentKey`
(nullable), source span (nullable), artifact JSON pointer (nullable),
`expectedDigest`/`actualDigest` (nullable), `dependencyPath`, `remediation`,
and `disposition` (`retained`, `stale`, `unapproved`, `untrusted`, `invalid`,
or `approved`). Nullable fields are explicit; secret data never enters messages.
Fatal parse/schema errors stop dependent checks; otherwise report all
independently knowable failures. Normal check/build exits nonzero on any
error and cannot replace invalid decisions with defaults.

## 14. Examples and rejection cases

### 14.1 Bounded palette and independent typography

Given the section 3 source, the palette decision's `values` are:

```json
{
  "color.background": "#f5f2ea",
  "color.surface": "#fffdf8",
  "color.text": "#24312b",
  "color.accent": "#365f4b",
  "radius.control": { "unit": "px", "value": 10 }
}
```

Typography independently supplies:

```json
{
  "font.body": "system-serif",
  "font.heading": "system-serif"
}
```

These are value fragments, **not complete or approved proposal files**. The
writer adds checked source/intent/context/schema bindings and observed
provenance, then the producer signs a `proposal/1` attestation. Reviewer Alice,
who is not a producer/initiator, reviews input I and signs an
`approval/1` payload binding the proposal, complete decision set, exact
BuildInput, authority and policy. A protected trust
snapshot authorizing Alice's role is required; her name in JSON is insufficient.

Changing only the typography prompt invalidates typography and its dependents.
Palette values can be retained under `conservative/1` if all bindings compare
equal, with original provenance. The proposal and exact input change, so Alice
must review and sign the new snapshot; her old signature does not transfer.

### 14.2 Module and capability changes

Moving `app.myl` to `ui/app.myl` preserves `journal-palette`, but changes graph
paths, import resolution and the exact build digest. If context closure changes,
the values also become stale. Copying that ID into another entry is rejected.

Changing an imported network operation's origin, a component's forwarding
edge, a navigation route, payment confirmation contract, adapter digest,
grant reduction, retry policy or redaction rule changes authority. All entry
decisions become stale, including the palette. Strict capability checking must
pass first; independent security/release reviewers must then satisfy quorum.
Approving the palette cannot approve an undeclared origin.

### 14.3 Invalid data and attestations

```json
{ "schema": "presentation.palette/1", "values": { "permission.origin": "https://example.test" } }
```

This fails coverage/schema and `decision-forbidden` even with two valid
signatures. So do `{"color.accent":"url(https://example.test)"}`, raw CSS,
an `accessibility.ignore` key or a model-generated source patch used as a
decision. A rationale asking to omit a failure branch has no effect; removing
the actual strict branch still fails ordinary checking.

An approval for a different proposal with identical color values fails exact
proposal binding. Editing rationale changes the proposal digest. Adding
`"approved": true` is a schema error. Two keys belonging to Alice count as
one principal. A valid signature from a key added only on the PR branch is
untrusted. A revoked producer's retained decision cannot be rescued by a new
unsigned lineage record.

## 15. Threat model and required checks

| Threat | Mandatory control | Residual limitation |
|---|---|---|
| Prompt injection in source/context | Bounded read envelope, no signer/tool authority, closed data schema | Provider can still propose poor in-schema values |
| Code/permission/route/accessibility smuggling | Exact catalog plus post-materialization strict checks; no plugin-defined categories | Checker/materializer correctness is trusted |
| Context omission or mutable design input | Recorder, recomputed closure, pinned bytes, offline verification | Confidential snapshots must remain available |
| Refactor/ordinal/duplicate-intent confusion | Authored IDs, tombstones, exact declaration and graph bindings | Refactors may conservatively require new decisions |
| Branch replaces trust keys or relaxes policy | Protected external root, signed transitions and epoch floor | Compromised administrators remain powerful |
| Self-approval/Sybil signatures | Principal/delegation mapping, independent human signer, distinct-person quorum | Identity enrollment requires governance |
| Replay from another repo, target or old input | Repository/project/target/proposal/input scope and revocation | No implicit freshness proof without trusted snapshot/time |
| Tampered bytes or parser ambiguity | Strict duplicate-key rejection, JCS, domain separation and signatures | Crypto implementations must be vetted |
| TOCTOU or poisoned build cache | Immutable snapshot, input recheck, content-addressed cache and atomic publication | Compromised build host is outside data validation |
| Preview differs from shipped output | Input/output/preview binding, mock disclosure, offline rebuild | Browser/platform observations can vary |
| Secret leakage through provenance | Pre-dispatch redaction/rejection, no secret hashes, safe error schemas | Provider transport/privacy terms remain operational |
| Supply-chain/config execution | Pinned toolchain and dependency bytes; isolated declarative config export | Trusted toolchain compromise needs revocation/release response |
| Missing approval downgraded to defaults | Required-mode fail-closed gates; candidates never normal build | Legacy mode intentionally lacks v2 assurance |

Schema parsers and graph walkers enforce finite limits before allocations:
16 MiB per JSON envelope, depth 64, 10,000 decisions, 100,000 context nodes and
1,000,000 edges; larger input fails `artifact-schema`. Policy may lower these
limits. Artifact readers never fetch URLs, load modules, or execute values.

## 16. Conformance oracle and acceptance criteria

The oracle is the shared deterministic schema/context/materializer/verifier
plus independently checked golden byte vectors and vanilla generated-output
inventories. It is not a model score, a screenshot comparison, or a second call
to the resolver. A mock resolver and fixed fixture keys/times isolate the
probabilistic boundary. Fixture private keys are explicitly test-only and
never trusted outside the suite.

Required fixture families:

| Family | Positive and adversarial assertions |
|---|---|
| Canonical bytes | JCS property ordering including non-ASCII; reordered object equality; array order difference; raw line endings; duplicate keys, lone surrogates, negative zero and numeric limits rejected |
| Graph/identity | Exact source/edge/alias changes; path moves preserve IDs but not input approval; duplicate/tombstoned IDs; identical prompts; module-local intent rejection; case/symlink escapes |
| Context/retention | Independent intent retains; direct/transitive changes stale; A -> B -> C invalidates reverse closure; shared model context prevents false isolation; unknown extractor fields fail closed |
| Catalog | Every key/enum/range boundary; missing/extra/conflicting owners; strict-token precedence; code/URL/authority/accessibility injection rejected even when signed |
| Provenance/redaction | Complete deterministic/mock and model records; mutable model aliases rejected; missing original producer; secret sentinel absent from every persisted artifact/log/error |
| Signers/policy | Good detached Ed25519 vectors; wrong repo/project/target; self-approval; duplicate keys/principals; role quorum; key rotation; retroactive revocation; stale epoch/time/policy rollback |
| Authority | Every M3 class, requirements/forwarding/outcomes/grants/adapter/options/consent/retry/redaction/CSP change invalidates all intents and raises quorum; no-capability baseline |
| Preview/build | Source/proposal/config/toolchain/target/policy/asset/environment mutation changes identity; preview mismatch; post-preview edit; cache poisoning; input race; output inventory tampering |
| Migration | Current repository v1 examples; graph-only legacy input; stale/ambiguous locks; ordinal mappings; exact conversion and refused font approximations; no migrated approval |
| Interfaces | CLI/IDE/review/CI emit equal codes and binding data; check loads artifacts; offline gate performs no network/model call; no partial deployment on error |

Slice 1 MUST publish full canonical proposal, producer, approval, trust-policy,
preview and receipt JSON fixtures with expected digest and signature bytes;
fragments in section 14 are not those vectors. At least one independent JCS
implementation must agree with the reference vectors. Two clean temporary
builds in different absolute paths/locales must match every declared file byte
and the approved output inventory.

M4 acceptance requires all of the following, not just lock parsing:

1. Every wire field has a closed versioned schema and hash/signer test vector.
2. Stable ID/refactor/migration tests and every staleness code above pass.
3. Only catalog data reaches materialization; no authority or accessibility
   exception is expressible through resolution.
4. Independent approval, revocation, protected trust bootstrap and
   capability-sensitive multi-approver policy are enforced offline.
5. Selective retention includes an auditable equality proof and transitive
   invalidation; exact-input approval is never retained across changed inputs.
6. Check/build/IDE/review/CI agree on the exact proposal/input/output/preview
   identity and reject stale, unapproved, untrusted or irreproducible inputs.
7. Existing `npm run test:all` remains green; new conformance, packaged CLI/IDE,
   migration rehearsals and clean-checkout reproduction pass.
8. Docs state the feature gate, compatibility/migration path and residual
   evidence obligations before any release calls this contract Current.

## 17. Implementation slices and dependencies

Each slice is a separate reviewable implementation change, with its own tests.
Slices 1-6 are implemented. Acceptance of the RFC alone did not implement
them; the machine-readable evidence map is
`conformance/resolution-v2.json`.

1. **Schema/identity/canonical foundation:** publish JSON Schemas and golden
   vectors, JCS and strict JSON reader, domain hashes, source graph profile,
   0.5 authored IDs/registry, parser/formatter/tooling gating. Depends on M1/M2.
2. **Context and bounded decisions:** trusted immutable snapshot, conservative
   extractor/read recorder, closed catalog and materializer, per-intent
   closure/retention/invalidation, model/mock provenance/redaction. Depends on
   slice 1 and the M3 manifest/authority projection.
3. **Trust and approval engine:** protected root enrollment, policy transitions,
   Ed25519 producer/approval verification, role separation, revocation and
   snapshot freshness, capability-sensitive quorum. Depends on slices 1-2;
   cannot ship approval based on file presence as an intermediate guarantee.
4. **Exact build and preview:** full BuildInput, declarative config export,
   output inventory, candidate sandbox, shared verification gate, atomic normal
   build and signed receipt. Depends on slices 2-3 and trusted M3 adapters.
5. **Migration and product workflows:** CLI migration/status/review/approve,
   IDE cards and stale-preview handling, legacy-mode diagnostics and seeded
   examples. Uses the same engine, not a second schema or approval store.
6. **CI and conformance closure:** protected-policy CI gate, offline two-root
   reproduction, adversarial fixtures, packaging and migration rehearsal,
   release evidence and status promotion. Required before M4 completion.

M3 semantics are implemented on the baseline, so there is no remaining
conceptual capability dependency blocking this design. Adoption still requires
maintainer RFC acceptance, implementation of the above slices, and each
repository's explicit root/role enrollment. No live signing keys, hosted
identity deployment or production trust root is provisioned by this RFC.

## 18. Alternatives and explicit deferrals

Content hashes or path/ordinal identity were rejected: identical prompts,
insertions and moves cannot distinguish intended continuity. Inferring
approval from Git/PR state was rejected: it does not bind the exact build
inputs or a portable revocation policy. Inline approval was rejected because
producer-controlled records must not authorize themselves. Including approval
signatures in the digest they sign was rejected as circular; detached receipts
bind evidence instead. Whole-source invalidation remains a safe fallback,
but is not a reason to omit verified per-intent dependencies.

Deferred beyond initial v2: module-local/component-instance intent; content
variants, asset selection and layout categories; arbitrary CSS/fonts; semantic
refactor-equivalence proofs; automatic signature reuse; remote live context at
build time; keyless/OIDC/transparency-log profiles and regulated timestamp
services; hardware signer UX; package registries; model-output reproducibility;
general plugin schemas; proof of all runtime accessibility obligations; and
non-vanilla target certification. Each requires a separate governed contract
or target profile; none is an escape hatch from the rules above.
