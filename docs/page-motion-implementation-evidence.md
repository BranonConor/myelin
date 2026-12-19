# Page-motion implementation: retained evidence and scope revision

**Disposition: draft, not merge-ready.** The measured motion-only RFC0009
implementation has a reproducible native current-position scroll-cancellation
failure; its strict assertion remains nonzero. A 2026-12-18 hub decision now
retires that guarantee in favor of compiler-animation pause with native
navigation preserved, not a retrospective cancellation pass.
Exact docs `3a0ef3b` were independently reviewed CLEAN,
then the hub authorized revised implementation. The new runtime removes
JavaScript navigation intervention and pause-gated scroll CSS; code-scope
independent review at `cad12f2` found R1/R2 below. The bounded fixes were
independently cleared at exact `1744638`, but its failed evidence-metadata CI
check stopped the authorized guarded merge before any mutation. The correction
below requires fresh exact-head checks and independent review; merge
authorization is suspended. No corrective scrolling, geometry workaround or
public route has been introduced.

Broader product status remains `replacementReady: false`,
`independentAcceptance: "pending"`, `routeReplacementApproved: false`.
Clipboard status, enhanced-site integration and the two actual reusable-
composition gaps remain future work. Manual AT, designer, separate security
and full independent product acceptance remain pending.

## Review-driven R1/R2 revision

The hub authorized one bounded revision of `cad12f20558b71cb4bda99cace108ad3630ab2a4`.
The independent report `independent-pr81-implementation-review-cad12f2.md`
has SHA256 `74a937315e71cf5cc50e967cba9578be92913a4cb052464b382660d732042af2`.
Its original native captures and incorrect rename edits remain unchanged.
Previous passing suites/certificates did not cover or close these findings.

R1 distinguishes private pending initialization from effective pause. Pending
rendering retains static safety CSS without marking unseen once nodes complete.
Valid normal initialization preserves actually visible once nodes and observes
offscreen ones. Reduction, manual pause and failed initialization still expose
content safely; completed or pause-exposed once nodes do not re-hide or replay.
The repeatable viewport observer algorithm is unchanged.

R2 uses a shared cursor-range and document-owner lookup for motion-status
definition/references/rename. It selects only the status target's declaration ID
or the control's literal reference value, excluding component/private/projected
owners. Legal same-spelled actions remain legal and retain their own declaration,
button references and component event handlers. State/component/private-element
and caption collisions are compared against older tooling behavior; this is not
a general expansion of otherwise unsupported symbol navigation.

Focused author checks pass: 32 compiler-motion/server feature tests plus test
and server type checks. The revised native probe asserts three reveal scenarios
alongside the existing seven native groups, thirteen controlled groups and 109
navigation records. In the pre-commit native run, the offscreen once target at
top 2699.5px/900px was uncompleted and observed; first entry at 2219.6ms had
opacity 0.245049 and translateY 10.2802px, before the unchanged three-second
fallback. It completed without replay. Synchronized repeatable viewport exit
reached opacity zero; reentry had opacity 0.19701 and translateY 11.8738px.
Reduced and manual resume retained exposed once content at opacity one.
These are author measurements of a dirty implementation checkout, not an
exact-head certificate or independent clearance.

Before the certificate/report refresh, coherent author validation passed:
241 compiler tests, 27 language-server tests,
three extension tests and 22 site tests; compiler/server/extension types, examples,
20/20 conforming authoring tasks with score 117/140, canonical/bundled/local VSIX
identity checks and mounted `/myelin/` smoke. Canonical build followed the
restricted site build. VSIX SHA256:
`24490cc9b3960f14d64af7ebf6335588ba42c98d55cb5754b7c197ac43600709`.
That pre-refresh 22/22 site result is not a green exact-`1744638` CI result;
the later failure and its bounded correction are recorded below.

The first focused iteration corrected a misplaced test declaration and a probe
assumption that offscreen opacity would already be zero immediately at startup.
The positive probe now waits for real compositor preparation and still requires
first entry before the original fallback deadline. No production timing,
geometry, fallback duration or comparison threshold was changed.

### Exact measured revision source `3948ace`

Source `3948acebf11e0b7b8af60cc11a5b191e28c81a80`, tree
`2079be9c6e057ffdaa5cc04bdb02373ea5b4cb08`, parent `cad12f2`, was clean and
pushed to the same OPEN/DRAFT PR81. Copied GitHub REST HEAD matched that source;
base remains `f63a19cb31637a21dbb02c7843626cec5e610ebf`. The immediate
post-push GraphQL read briefly returned the prior head; that snapshot is retained
separately and is not used as the source identity.

The author packed this source, installed it in isolation and ran
`revision-native-source-3948ace.json` using the runner's explicit package-root
input. It records clean source identity, resolved installed compiler path,
runtime hashes and actual Chrome/159.0.8154.59 binary/CDP identity. All seven
native groups, thirteen controlled groups, 109 navigation records and three
asserted reveal scenarios pass. The first once entrance is observed at
1923.8ms, opacity 0.0279756, translateY 22.9609px, before the unchanged
three-second fallback. The completed once node does not replay. Synchronized
viewport exit reaches opacity zero and reentry reaches opacity 0.112625,
translateY 15.7798px. Exposed initial/reduced/manual-resume once content stays
visible. The measurements are author-executed, not independent clearance.

The unchanged installed legacy native matrix passes 60 cases, lifecycle,
nine adversarial focus fixtures, clipboard and attachment current-content/
lifetime coverage. Unsuppressed normal scroll remains 664px versus 636px
(28px residual); reduced remains 636/636. No suppression or correction occurred.

The full clean-detached npm-pack / isolated installed-compiler certificate
also passes 300/300 (288 regions + 12 focus), four semantic gates each 288/288,
and 144 actual raster comparisons with the original exclusions and thresholds.
Its package hash matches the separately packed installed native compiler.

| Revision source evidence | SHA256 |
|---|---|
| Source package | `77055bad6ea4e7f51a6d28ac8b8a68f5ed9ed1d37202b206041c2b7ce3007452` |
| Installed native receipt | `fca10fc69ccf439290f5b7fb0b870437021aa7247fcf1e37a73bcd842e01bb28` |
| Native runner | `3bdcce970f70a33abbc3b433eeee42978ed2c2b17c1398b606ea88f951517a45` |
| Alternate source fixture | `1652fe2e33af49afb86bbe4bcb72794b10e0e621fe98e95ea260fa086fdb542d` |
| Alternate generated `app.js` | `2478e9c51a765f81003bf0b099449ed52ce0152725dc4568242be05cbc6c744d` |
| Full source visual receipt | `8786ab3341b6bf06dbde89b93b9f3d4d29eeabd6769dc53a76033fef7fbb7e7b` |
| Legacy candidate digest | `fc0901f9f8def881d80ffc98440cf6ca5c9a565861c26d9f880f40f00561b694` |

The oracle digest `77bf0319159ccdb6a1e84cec0d4fca1f9522e2b9e30410a5b258093024b50ef9`,
frozen config digest `1497c1f4c674193051271fb76b8e5fade4d995aa879d250b2bc5d303d2c01a49`
and lockfile digest `dac6c4841c684453b121d40633ba42da3f08b9e7ef94e66328af0c9d92c7564f`
remain unchanged. The checked-in report now names measured source `3948ace`;
its legacy-only readiness result does not change broader false/pending/false.
The report-only successor `1744638` is not the measured source. Its separate
package/native/full certificate and copied GitHub identities are retained
in `revision-final-handoff-1744638.json`, not substituted for source measurements.

### Post-certificate evidence-metadata correction

Independent re-review closed R1/R2 at exact
`17446380d6a1ab45664d5a735c77fc1993e3410c`, tree
`43cb442c14aaa6a7395fb6c3cdccd352be266e63`. The report
`independent-pr81-rereview-1744638.md` has SHA256
`71fe7565f5c1da38b47a70a481f31464c5c759ecc441e47a93987e35d41c13ed`.
The reviewer independently reproduced focused/native/legacy integration and
package identities, not the full 300-case/144-raster run.

The guarded premerge check then found [Actions run 50421451308](https://github.com/BranonConor/myelin/actions/runs/50421451308)
failed at `Check site`: 21/22 site tests passed. The exact equality at
`site/test/site.test.mjs:311` compared the refreshed source certificate's
pixel mismatch maximum `0.00000763` with stale inventory metadata `0`.
No ready/merge attempt, branch deletion or bypass occurred. The failure log
and raw gate responses remain under the implementing session's
`files/merge-1744638/`; `blocked-premerge-receipt.json` has SHA256
`196895958816aa53658426adfaf4a28b58a3bc5c49c7b927b5c164dbfba8300f`.

All 25 `visualConformance.finalFullMatrix` fields were compared with the
corresponding summary, semantic gates, maxima and focus maxima in the
unchanged checked-in report. The profile, report path and measured-source
receipt match: source `3948ace`, package
`77055bad6ea4e7f51a6d28ac8b8a68f5ed9ed1d37202b206041c2b7ce3007452`,
report SHA256 `8786ab3341b6bf06dbde89b93b9f3d4d29eeabd6769dc53a76033fef7fbb7e7b`,
legacy candidate `fc0901f9f8def881d80ffc98440cf6ca5c9a565861c26d9f880f40f00561b694`.
Twenty-three fields already match. Only `pixelMismatchRatioMax` is corrected
from `0` to `0.00000763` and `lumaSimilarityMin` from `0.99992096` to
`0.99991991`; related inventory prose no longer suggests zero mismatch.
These are measured metadata, not acceptance thresholds. The report, assertion,
baseline, comparator, configuration, exclusions, runtime and candidate are
unchanged, as are 31 exact items, two reuse gaps and false/pending/false.

The separately certified `1744638` package remains
`30bc3a0587c44321bd36b69e93acd05b5013465248d395ca0391cf6a40388409`;
its full certificate SHA256 is
`bfe2ef2423467d06e3f863f8cf7772755366b8a0c86221b9068cd15011fe1d33`.
Neither that certificate nor the source certificate is relabeled as measuring
this metadata-only successor. No additional full browser certification is
claimed or required merely to synchronize these measurements. The successor's
exact commit/package identity, post-refresh site tests, CI result and packed
executable comparison are recorded separately for correction review.

## Previous scope implementation: measured source `7be1480`

The revised source is `7be14804badc2e5109e6cbef1474a278fa5189a2`,
tree `7ba6ad0b5e8100c420f3459a74283e985316b5c5`, parent
`3a0ef3b103e4ee47f7f784db891db8eb5b524195`. Copied GitHub HEAD matched
that source; the base remained `f63a19cb31637a21dbb02c7843626cec5e610ebf`.
This later report-only commit is not the measured source. Its own final-head
certificate must be retained separately rather than replacing source attribution.

The runtime delta removes fragment interception/adoption, owned-scroll tracking,
scrollend registration and cancellation writes. CSS removes the gated descendant
`scroll-behavior: auto !important` override and the redundant new-policy
reduced-media scrolling rule; only the ungated emitted auto default remains.
The legacy policy's CSS is unchanged. Authored example messages, shared
catalog/diagnostic wording, semantic-review expectations and the existing
manifest preference description now state the compiler-animation boundary.
No new source syntax, arbitrary event mechanism, worker authority or schema
version was introduced.

### Exact native source receipt

`animation-native-source-7be1480.json` records `cleanCheckout: true`, the source
above and explicit executor `implementing-session-1bcf9083`. The revised runner
requires `MYELIN_EVIDENCE_EXECUTOR`; reviewer runs cannot silently claim author
execution. It uses profile `myelin-compiler-animation-evidence/1` and
`scopeRevision: "2026-12-18"`, separate from the retired cancellation probe.

| Input | SHA256 |
|---|---|
| Native receipt | `1702ad2b8225e9ad5627817b16e818e0bf2abc901c9934a5fe877c9b02f050e5` |
| Revised native runner | `e0c6d459eecee8bb975025f85b095055cf33e06701f1a41b3664e871235c4e2b` |
| Runtime generator | `e62da5e9b47c853a38b5bf6a020e43a8891799258ea37156f68230a45f26653c` |
| Alternate generated source | `8d258026c60bf867e3dccaa849f815378484b835020f239c7b7bd8cdb1281c4b` |
| Alternate generated `app.js` | `926d374620796f597d9b4e9d109a4290281cc400ddee5e283e01f12ad81cbfb0` |
| Runtime delta from cleared docs head | `0570d0a13ec6d5d04e9687073c50703d1054aefe26838c3b03efb4c204730a4c` |

The receipt completed seven native animation/lifecycle groups, thirteen
explicitly controlled groups and 109 navigation observation records. These
are not 129 independent tests: navigation records include paired native
references and repeated observations across the four manual/system states.
The actual CDP product is Chrome/159.0.8154.59, with live executable SHA256
`5cece4d8ec2b7cbd8234951dfb3cc15010a31b51e24dd2710db11e22d4e9e315`.
WebGL uses SwiftShader, not hardware GPU evidence.

Observed native behavior includes actual CSS transform advancement and stopped
CSS/reveal/transition motion, actual worker submissions before/after gating,
pointer/Enter/Space activation with retained name/node/focus, live CDP
reduced-media changes, renderer-status independence and no repeated unchanged
live-status mutation. Controlled visibility, held ready delivery, throwing
transport, DOM/lifetime faults, missing observers/media and tampered hydration
are labeled as such; no simulated AT evidence is claimed.

The navigation reference serves the same generated HTML/CSS without `app.js`,
not an oracle implementation copied into the candidate. Unsupported source
surfaces are explicitly CDP-injected host fixtures with a same-origin external
stylesheet obeying the existing CSP. Native pointer/keyboard inputs cover
focusable/nonfocusable skips and next Tab, literal/encoded/named/missing/top
fragments, cancelled clicks, initial/repeated hashes and history restoration.
Middle/right button, platform Meta/Shift, `_blank`, effective base targets,
actual completed download bytes and external navigation retain browser behavior.
Nested/viewport history matches the native reference. Actual nested, host,
focus-driven and wheel scrolling remain available in every manual/system state.
Live pause/system changes during host scrolling issue no cancellation writes
and leave host smooth CSS effective; their positions are observations, not
current-position cancellation passes.

Early probe-development failures remain in `animation-native-iteration*.json`
and `animation-native-precommit.json`: fixed-time startup sampling, the
browser's capped history length, a non-moving selected fragment, CSP-blocked
inline host fixture geometry, and reading download bytes before browser
completion. The probe now uses bounded actual-animation observation, native
history entry identities, meaningful host targets, a permitted external host
stylesheet and the browser's download-completion event. No production workaround,
CSP relaxation, visual threshold change or retired-assertion conversion resulted.

### Revised-source coherent and legacy evidence

`animation-coherent-validation.log` records 240 compiler tests, 25 language-
server tests, three extension tests and 22 site tests; compiler/type checks,
examples and 20/20 conforming agent-authoring tasks, score 117/140.
That score is not 117 passing tests.
Restricted site build was followed by canonical compiler build before executable
verification/packaging. Local VSIX identities passed; VSIX SHA256 is
`bb99750f9dc6d78cb015b8d801883be08e632be6fed859e118386b83e6244262`.
Local `/myelin/` handcrafted/compiled smoke passed. No package/version/lockfile
change or dependency churn was needed.

`animation-legacy-native-7be1480.log` passed the unchanged 60 native matrix
cases, pointer/resize/pagehide lifecycle, nine adversarial focus fixtures,
clipboard native/lifetime regressions and attachment current-content/lifetime
coverage. Unsuppressed normal focus still reports oracle 664px versus candidate
636px: the same explicit 28px residual. Reduced preference remains 636/636.
No normalization or scrolling correction was applied.

The exact clean-detached npm-pack / isolated installed-compiler certificate
completed for source `7be1480`, with unchanged frozen inputs and gates:

| Legacy certificate | Source result |
|---|---|
| Region / focus / total cases | 288/288 + 12/12 = 300/300 |
| Semantic gates | Four gates, each 288/288 |
| Actual raster comparisons | 144, unchanged region and WebGL exclusions |
| Package version | `myelin@0.1.0`, unpublished |
| Package SHA256 | `79c1f4c89ad20ef9163f8b80f03ad9c32f8869e6d13ff95453590f1e994a9082` |
| Candidate build digest | `a20e5d494f0d4f7afd585e59a92e3adc6c4ed04e940823cec5c88c8b4e849104` |
| Oracle build digest | `77bf0319159ccdb6a1e84cec0d4fca1f9522e2b9e30410a5b258093024b50ef9` |
| Frozen config digest | `1497c1f4c674193051271fb76b8e5fade4d995aa879d250b2bc5d303d2c01a49` |

At that stage the checked-in visual report named measured source `7be1480`; its legacy-only
`replacementReady: true` is not broader product or animation approval.
Source receipt copies use the `animation-source-*-7be1480.json` names alongside
`animation-legacy-cert-source-7be1480.log` in the implementing session's
persistent artifacts. Final report-only successor identity, copied GitHub
HEAD/base, package hash and complete final certificate belong in a separate
immutable handoff receipt after that commit is measured. Do not attribute the
source package hash to that successor.

## Docs-only design decision at `3a0ef3b` (historical)

This section records the cleared documentation-only stage before implementation.
Its pending-work statements describe that stage, not the revised runtime.

The hub exercised the user's delegated routine design authority after reading
the assessor's `motion-scroll-adjudication-d69ef23.md` and
`motion-native-navigation-feasibility-d69ef23.md`. The original `d69ef23`
controller genuinely adopted the tested same-root smooth fragment and failed
its owned current-position cancellation obligation. The failure below must
not be renamed as a host-only test or removed from the historical results.

The approved prospective promise is **"Pause animations"**, with source-authored
guidance such as **"Decorative animations paused. Navigation and scrolling
remain available."** Those strings are configurable, not compiler-hardcoded.
The scope gates compiler decorative CSS, worker scheduling, reveals and
transitions. System reduction still wins; manual pressed state, memory-only
selection, private authority, static/no-JS/hydration safety, retained content/
focus, root/pair lifetime, failure handling, CSP and worker limits are unchanged.

Native fragments, focus/history/user/host scrolling and nested scrollports
are explicit exceptions, including host-smooth same-root fragments. Generated
auto navigation remains a default, not enforced host-style suppression.
Pending runtime work will remove the new controller's fragment interception/
adoption, scroll tracking, scrollend listener and cancellation. Leaving links
native addresses its modifier/target/download/cancelled-click interference
without building a router or synthesizing native semantics. No later-rAF
boundary or tolerance change is authorized.

This revision changes only Markdown documentation. Actual example source still
uses the earlier broad wording, and runtime/probes are unchanged. The original
strict failing fixture remains historical evidence, not silently converted to
green. The revised native-navigation regression matrix in
[RFC0009 section 8](rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md#revised-native-navigation-regression-matrix)
requires native URL/hash/history, skip/focus/next-Tab, repeat/initial fragments,
real pointer/keyboard/modifiers, cancelled clicks, targets/downloads,
encoded/missing/top targets, nested and host-root observations. That coverage
has not yet been implemented or certified. No synthetic native-event emulation,
new full certificate, frozen-input change, build-mode integration or broader
acceptance is claimed.

## Original measured source identity: `d69ef23`

These results describe the implementation commit, **not this later report's
commit**:

| Input | Exact identity |
|---|---|
| Source commit | `d69ef2340ae3f4b4a82e6888cbbb3a25968cf278` |
| Source tree | `3b97619c9e49243414d93b8c621cdeed4401d4f3` |
| Parent / copied GitHub base | `f63a19cb31637a21dbb02c7843626cec5e610ebf` |
| GitHub head when source evidence was collected | `d69ef2340ae3f4b4a82e6888cbbb3a25968cf278` |
| Lockfile SHA256 | `dac6c4841c684453b121d40633ba42da3f08b9e7ef94e66328af0c9d92c7564f` |
| Native harness SHA256 | `aace290d0cefe2b31af668ee328f1e03769ec8925a3eb8210f7e6085133d9e9c` |
| Motion runtime generator SHA256 | `f59f41b775e933d5f9e9527918bc973322ea4b031a74365050842bb6012de788` |

The exact clean source native run is retained as
`motion-native-d69ef23.json` in the implementing session's persistent evidence
artifacts. Its SHA256 is
`d13302a751b99927848c274708a4582004cc975e55486fea452412bdeb32f068`.
It records `sourceCommit` above and `cleanCheckout: true`.
Earlier failed attempts and API comparisons are retained separately, not
overwritten by that receipt.

## Measured original implementation boundary

The opt-in spans shared entry/component checking, version/catalog checks,
prerender and interactive disabled-state agreement, private effective-motion
ownership, attachment start/loop/ready gates, current-content restoration,
root/ancestor lifetime revocation, semantic review/source references, editor
completion/hover/navigation/grammar, formatter and ordinary alternate source.
No parser production or arbitrary event/DOM/ARIA/style escape was added.

The native control retains its name and node; pressed state means only manual
pause. System reduction wins and manual choice is document memory only.
Renderer status remains separately owned. Default new-policy fragment
navigation is instant; legacy `user-toggle` storage/reload behavior is unchanged.
The generated root's safety CSS and reveal readiness are root-scoped.

`examples/page-motion` is an independent observatory product. Native tests
generate additional ordinary source and independent actual-WebGL/failing
worker fixtures in temporary directories. Test observers are injected by CDP,
never emitted as production DOM or runtime authority.

## Native evidence: original failed requirement

Actual CDP reports `Chrome/159.0.8154.59`. The live executable path was obtained
from `Browser.getBrowserCommandLine`, then its actual bytes were hashed:
`5cece4d8ec2b7cbd8234951dfb3cc15010a31b51e24dd2710db11e22d4e9e315`.
The wrapper alone was not treated as browser proof. WebGL used native Chrome
with SwiftShader; this is not a hardware-GPU or mobile-device claim.

The clean-source receipt contains seven native **groups** and seventeen
controlled **groups**, not 24 newly counted individual tests. Native coverage
includes normal/reduced CSS and actual WebGL startup; live media changes;
pointer, Enter and Space; retained focus/name/node; unrelated actions; resize;
genuine offscreen exit/return; reveal resume; actual worker failure; and no-JS.
Assertions inspect worker submissions and computed motion, not labels alone.
Controlled cases identify held ready delivery, visibility property changes,
transport exceptions, DOM/lifecycle removals, forged descriptive attributes,
tampered hydration and unavailable initialization separately.

For cancellation, the harness deliberately supplies **controlled host smooth
CSS**, then activates a real same-root fragment. That is not the default
instant behavior of emitted new-policy navigation. The runtime explicitly
adopts that fragment's scroll lifetime, so it cannot be dismissed as unrelated
host scrolling.

The clean-source measurements were:

| Application | Immediate cancellation sample | Settled sample | Exact-position result |
|---|---:|---:|---|
| Trusted Enter pause, repetition 1 | 136 | 181 | Fail |
| System reduction, repetition 1 | 215 | 215 | Pass at application callback |
| Trusted Enter pause, repetition 2 | 136 | 263 | Fail |
| System reduction, repetition 2 | 215 | 215 | Pass at application callback |
| Trusted Enter pause, repetition 3 | 136 | 136 | Pass |
| System reduction, repetition 3 | 215 | 215 | Pass at application callback |

System media callbacks follow delivered scroll updates; those samples are not
timing-equivalent to the external emulation request. Foreground visibility and
focus, capture input, cancellation calls, scroll events and successive rAF
offsets are retained. Unowned host scrolling receives no compiler cancellation
request; native keyboard input may independently stop it. Eventual stopping is
not recorded as satisfying the literal current-position contract.

The existing independent assessor reproduced the exact source failure and
isolated it in compiler-free, same-origin HTTP HTML with fixed native controls:
five immediate standard cancellation methods each failed four repetitions.
Preventing Enter default and removing focus movement did not establish a fix.
One-shot rAF cancellation held at its later callback position but moved from
the earlier request position; it is **not** an approved remedy.

Independent narrow adjudication:
`motion-scroll-adjudication-d69ef23.md` in the assessor's persistent artifacts.
Its compiler-free receipt `motion-minimal-http-browser.json` has SHA256
`08e532b34b43c62b97dedbe757d60f87aba42c7b15c1a804c51aaa78b4ab730a`.
This is a narrow causal investigation, not full implementation acceptance.
No synchronous one-shot standards-based fix has been established for this
pinned environment. The original strict fixture and negative results remain
intact. Only the prospective contract is revised by the explicit hub decision
above; these observations did not satisfy the retired original requirement.

## Original coherent validation

The source tree passed:

- Compiler/type checks and canonical executable verification; 240 compiler
  tests, 25 language-server tests and three extension tests.
- 22 site tests, restricted source site build, then canonical `npm run build`
  before dist consumers; smoke at the local `/myelin/` mount.
- Examples and 20 **agent-authoring** conformance tasks, all conforming,
  score 117/140. This is not 20 extra browser tests or perfect scoring.
- Local VSIX packaging and bundled/executable identity checks. VSIX SHA256:
  `9b0e3dcb549096be82660bd64b3bb2a9bdb2cb59ab35ddf70468955d1e75e42e`.

Existing dependencies were restored only after a missing-tool failure.
Package versions and the lockfile were unchanged. Explicit implementation
manifest slots were refreshed, new implementation files were deliberately
included, and the existing dogfood updater changed only three generated
`app.js` hashes. Existing compiled-site config changed only its exact
attachment toolchain digest; its source and semantics were not enhanced.

## Original legacy native baseline and comparator

An initial pre-commit candidate native run failed at compiled wheel reentry.
That failure is retained as unexplained; unchanged CSS alone was not used to
declare it preexisting.

A clean detached baseline at `f63a19c` and the exact `d69ef23` candidate then
each passed the unchanged 60-case native matrix, pointer/resize/pagehide
lifecycle, nine adversarial focus fixtures, native clipboard and lifetime
regressions, and PR79 attachment current-content/lifetime cases. Their
generated legacy HTML and CSS were byte-identical. Exact setup and hashes are
retained in `legacy-baseline-candidate-identities.json`, with separate baseline,
candidate-retry and initial-failure logs.

Both runs re-observed the unsuppressed 1440x900 normal-scroll residual:
oracle 664px, candidate 636px (28px); reduced preference 636px for both.
Both primary controls were visible. No normalization was applied.

The clean-detached npm-pack / isolated installed-compiler certificate for
**source `d69ef23`** completed all unchanged cases:

| Legacy obligation | Result |
|---|---|
| Regions | 288/288 |
| Focus | 12/12 |
| Total | 300/300 |
| Semantic gates | Four gates, each 288/288 |
| Actual raster comparisons | 144, unchanged exclusions |
| Package version | `myelin@0.1.0`, not published |
| Package SHA256 | `2e80977859875f0f6d7fea48501bb281c8ce36795266e82bd235e3e00ab4a7a9` |
| Candidate build digest | `0b9788958213a4008b7e9bf83ef9393f174677c6e820d12026837a5ad90e5e61` |
| Oracle build digest | `77bf0319159ccdb6a1e84cec0d4fca1f9522e2b9e30410a5b258093024b50ef9` |
| Config digest | `1497c1f4c674193051271fb76b8e5fade4d995aa879d250b2bc5d303d2c01a49` |

The checked-in visual report records the measured source SHA honestly.
Its historical `summary.replacementReady: true` is strictly the legacy
comparator result, not broader product readiness or motion acceptance.
Manifesto, layers, dogfood and footer remain raster-excluded; WebGL remains
pixel-excluded contract evidence. No frozen input, profile, baseline,
exclusion, threshold or capture rule changed.

At the historical docs-review stage, report-only successor
`a36142d8975a047c8a609dd3a2925f8e02da05ec`
(tree `465719bc5070c1aaa245ca6c777c3f144e2283a0`) did **not** receive a separate
exact-head legacy certificate. Docs-only `3a0ef3b` also had no new package/full
certificate. The original package and candidate hashes in this historical
section name `d69ef23`, not those successors or the revised implementation.
Full certificates were deferred during corrected-design review. That original
certificate cannot establish revised behavior or close the historical failure.
The revised-source evidence above is separate. No merge, publication,
deployment or route replacement is authorized.
