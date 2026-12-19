# Page-motion implementation: retained evidence and scope revision

**Disposition: draft, not merge-ready.** The measured motion-only RFC0009
implementation has a reproducible native current-position scroll-cancellation
failure; its strict assertion remains nonzero. A 2026-12-18 hub decision now
retires that guarantee in favor of compiler-animation pause with native
navigation preserved. This is a docs-only design revision, not a runtime fix or
a retrospective pass. Exact docs `3a0ef3b` were independently reviewed CLEAN,
then the hub authorized revised implementation. The new runtime removes
JavaScript navigation intervention and pause-gated scroll CSS; code-scope
independent review remains pending. No corrective scrolling, geometry
workaround or public route has been introduced.

Broader product status remains `replacementReady: false`,
`independentAcceptance: "pending"`, `routeReplacementApproved: false`.
Clipboard status, enhanced-site integration and the two actual reusable-
composition gaps remain future work. Manual AT, designer, separate security
and full independent product acceptance remain pending.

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

## Measured source identity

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

## Coherent validation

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

## Legacy native baseline and comparator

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

The report-only successor `a36142d8975a047c8a609dd3a2925f8e02da05ec`
(tree `465719bc5070c1aaa245ca6c777c3f144e2283a0`) did **not** receive a separate
exact-head legacy certificate. This subsequent docs-only scope revision also
has no new package or full certificate; the package and candidate hashes above
still name measured source `d69ef23`, not either successor. Further full
certificates are deferred during corrected-design review. The completed source
certificate is retained separately and cannot establish revised runtime
behavior or close the historical failure. No merge, publication, deployment
or route replacement is authorized.
