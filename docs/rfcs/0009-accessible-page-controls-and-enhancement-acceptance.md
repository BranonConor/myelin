# RFC 0009: Accessible page controls and enhancement acceptance

**Status:** Motion-only implementation under review, with strict native
current-position scroll cancellation still blocked. Clipboard status,
enhanced-artifact integration, component reuse and human acceptance remain
proposed/pending. The design merge alone is not runtime or acceptance evidence.

**Target:** Additive, explicit language version 0.7; normative target is vanilla.

**Depends on:** RFC 0002 composition, RFC 0006 documents/clipboard feedback,
RFC 0007 attachments, and RFC 0008 assets.

## 1. Decision and scope

The selected product direction is a separate legacy parity fixture and an
enhanced candidate, not an undisclosed change to frozen-oracle acceptance.
The enhanced candidate will use a page-level pause that never overrides system
reduced motion, and persistent authored clipboard outcomes. Routine design
choices below are selected for implementation review, not left as user questions.
The page-motion slice is implemented separately, but has not met all native
acceptance requirements. Its unchanged required contract is specified in
[the normative specification](../specification.md#document-page-pause-explicit-07).
The remaining proposals are not Current under [governance](../governance.md).

Baseline: main `22d1a69094e4a4a8da389072cac8f69d57f26564`, tree
`e3d14861577d47a8f2c9ca548c58fc356b8a049f` (merged PR #79). Existing
`motion "user-toggle"` is a reduced-preference ambient opt-in, hidden for
normal preference, with source-bound storage and reload. Existing 0.7
`feedback "clipboard-success"` changes a button temporarily after fulfillment.
Neither contract is redefined. All existing programs retain their semantics.

The new policies are independent opt-ins. Earlier versions reject them; neither
source-language default nor package/release version changes here. This is not a
generic async API, an arbitrary DOM/ARIA/style escape, a new component system,
or a permission to publish, deploy, replace a route, or merge.

Keep broader `replacementReady: false`, `independentAcceptance: "pending"`,
and `routeReplacementApproved: false`. Automated legacy visual readiness is a
separate historical claim. Author results, a merged design, or correct ARIA
cannot supply human acceptance.

## 2. Proposed source and static contract

The following property spellings were **not supported syntax on the baseline**.
Section 2.1 is now implemented; section 2.2 remains proposed. They use the existing literal property grammar;
there is no new parser production, event handler, or continuation form.

### 2.1 Page motion

```myelin
screen main motion "user-pause"
  button pause-motion "Pause page motion" motionControl true motionStatus "motion-status" motionFollowLabel "Page motion follows your system setting." motionPausedLabel "Page motion paused." motionReducedLabel "Motion is reduced by your system setting." motionPausedReducedLabel "Page motion paused. Your system also requests reduced motion."
  text motion-status "Page motion is off. Page motion controls are unavailable." live "polite"
```

`motion "user-pause"` requires exactly one screen owner and exactly one
descendant regular `motionControl true` button with all five `motion*`
properties above. The four messages are nonempty literal strings. The button
has a nonempty stable literal caption; any explicit accessible label is also
literal and stable. The enhanced site uses the caption shown, without a
different accessible name. The control cannot also have `action`, `submit`,
`feedback`, `enabledLabel`, `disabledLabel`, or an authored `disabled` property.
The compiler owns its disabled and pressed states, not its name.

`motionStatus` is a literal semantic reference to one addressable, leaf
`text` or `label` with `live "polite"` and authored unavailable/static guidance.
Both control and target must be unconditional document-owned descendants of
the screen, outside component uses, slots and loops. No motion policy, control,
or motion-status ownership is introduced into reusable components. This
preserves the current document-level boundary rather than exposing lifecycle
authority through components.

### 2.2 Clipboard outcomes

```myelin
group terminal
  code commands "git clone https://github.com/BranonConor/myelin.git\ncd myelin && npm install\nnpm run policy:review"
  button copy-commands "COPY" action "copyCommands" label "Copy local try commands" feedback "clipboard-status" feedbackTarget "copy-status" feedbackPending "Copying commands..." feedbackSuccess "Commands copied." feedbackFailure "Could not copy the commands." feedbackRecovery "Try Copy again, or select the commands and copy them manually."
  text copy-status "Copy these commands, or select the text and copy it manually." live "polite"
  text copy-guidance "You can select the commands and copy them manually."
```

The action remains an ordinary parameterless local action containing exactly
one direct `copy` and no `await` or `cancel`, as required for existing feedback.
Its checked string is the copied payload; rendered command decoration is not
silently copied. Synchronous state changes, guards, invariants, rollbacks and
emitted handlers retain their existing atomic semantics. Only the direct copy
is described, not aggregate action or handler success.

All five `feedback*` properties in this example are required with
`feedback "clipboard-status"`: target plus pending, success, failure and
recovery strings. Messages are nonempty literals, not raw browser errors.
The target is one leaf `text` or `label` with explicit `live "polite"`;
the closed policy additionally emits `aria-atomic="true"` on that target.
Failure renders the failure and recovery strings joined by one space.
The initial authored target content and adjacent manual-copy guidance remain
ordinary reviewable content. Commands must remain selectable.

Only a regular button may declare this policy. Submit/motion controls are
excluded. `feedbackLabel` and `feedbackDuration` belong only to the existing
`clipboard-success` policy and cannot be mixed with it. The enhanced page
does not use a transient overlay as well. The button's caption, accessible name,
DOM node and focus remain unchanged throughout the attempt.

### 2.3 References and ownership

References name authored semantic identities, never CSS selectors, raw DOM
IDs, input-supplied strings, or opaque instance hashes. Resolve them before
generation into source identity plus the existing runtime instance/projection
identity. Prerender and runtime must use the same qualification.

For clipboard, support document-local pairs and component-local pairs. A
component's control/action/target must be in its own lexical template; two
instances remain independent. Caller-projected controls may refer only to a
target in the same slot fill and projection identity, using the caller's local
action. Do not equate caller action ownership with unqualified DOM identity,
or reach between a component and its slot, sibling fills/instances, or roots.
Existing same-owner conditional/keyed lifetimes are supported; target absence
at activation is an explicit ownership failure, not a document-global lookup.

Require exactly one declared presentation owner per target, even if branches
appear mutually exclusive. Reject sharing among clipboard controls, motion
status and attachment status. Targets cannot contain child controls/content
that an overlay would erase, or declare hidden/staticHidden presentation.
Statically hidden ancestors are invalid; dynamic disappearance revokes the
live lifetime. A target may use an existing portable content binding: track
its latest authored value for restoration, not its initial DOM string.

Do not retrofit these stricter new-policy rules onto existing valid programs.
Existing attachment and legacy-feedback contracts continue unchanged.

### 2.4 Diagnostic contract

Use the shared CLI/checker/editor diagnostics, not editor-only acceptance.
Existing codes keep their old meaning for old inputs. Motion now emits the
applicable 3018/2049/2050/2051/2052 diagnostics; clipboard-status additions remain
reserved.

| Code | Proposed diagnostic |
|---|---|
| `MYL3018` | Either new policy/property family used outside explicit 0.7. |
| `MYL2047` | Malformed clipboard policy/messages, missing required property, or mixed legacy/status properties. Extend the existing feedback-shape diagnostic only for opted-in source. |
| `MYL2048` | Invalid clipboard button/action (existing single-direct-copy restriction). |
| `MYL2049` | New-policy target missing, wrong kind/live contract, hidden, or structurally unsuitable. |
| `MYL2050` | New-policy target has multiple presentation owners, including attachment conflict. |
| `MYL2051` | Incomplete `user-pause` contract, unstable name, mixed control properties, or wrong control count. |
| `MYL2052` | New-policy reference crosses a lexical/root/component/projection lifetime boundary. |
| `MYL2027` / `MYL2028` / `MYL2029` | Existing unknown motion policy, invalid control, and document-owner diagnostics remain applicable. |

Point errors to the property/reference span, with related declaration spans
where available. Duplicate properties still use `MYL3002`; unsupported
expression bindings use `MYL3021`. Do not accept a property merely because the
generic parser can represent it.

## 3. Motion semantics

The button expresses **manual pause**, not renderer readiness. Its stable name
is "Pause page motion"; `aria-pressed` is true exactly when the person selected
manual pause. Clearing it returns to system policy, never unconditional motion.

| System preference | Manual pause | Pressed | Explanation |
|---|---|---|---|
| Normal | No | false | `motionFollowLabel` |
| Normal | Yes | true | `motionPausedLabel` |
| Reduced | No | false | `motionReducedLabel` |
| Reduced | Yes | true | `motionPausedReducedLabel` |

Motion may run only after validated hydration, without manual pause or system
reduction, and subject to existing visibility/offscreen/resource/capability
gates. System preference changes apply immediately. Returning to normal cannot
clear manual pause. Follow-system copy does not promise a GPU or animation;
the existing renderer-status region continues to report actual renderer
outcomes under PR #79 ownership.

Only trusted activation of the validated native control changes manual
selection; ordinary action invocation, synthetic clicks and authored state
cannot forge the motion controller. Manual selection lives in memory for the
current document only. Unrelated
actions, reconciliation, resize, offscreen and visibility changes retain it.
Reload resets to system; do not read/migrate legacy `"on"` storage, write
storage, synchronize tabs, reload, navigate, or move focus on a toggle.
Runtime replacement/pagehide/destroy revokes the old owner and its callbacks;
a fresh validated runtime starts in the static/follow-system sequence.

Pause covers all compiler-owned nonessential movement in the generated root,
including header/footer siblings of the policy screen, not unrelated host
documents or embeds: contour CSS animation,
worker render scheduling, reveal transforms/transitions, smooth scrolling,
and lift/surface/selection animation. Static hover/focus/selected cues remain.
Content, semantic nodes, current state and focus are retained. Cancel an
in-flight smooth scroll at its current position; subsequent navigation is
instant while reduced/paused. No corrective scrolling or padding hacks.

Pausing reveals content immediately. Resume cannot re-hide or replay content
currently exposed. For repeatable viewport reveals, a later genuine exit and
entry may animate again when motion is allowed; currently visible content must
not flash. The existing once-reveal completion stays complete.

One compiler-owned effective-motion controller supplies private lifecycle
gates to CSS/reveal/navigation and attachment hosts. Do not add a writable DOM
attribute, custom event, global callback, or authored selector as an authority
channel. Existing generated attributes may describe state, not grant it.
All attachment `start`, `loop`, ready, fallback and resume paths consult the
current gate, not a captured startup preference. Stop scheduling immediately;
an already submitted render may finish but cannot schedule another frame.
Keep the last decorative frame or static CSS. Preserve the existing
readiness-gated pause/resume protocol, budgets and worker termination/fallback;
there is no new worker capability or general attachment command.

An attachment initialized while paused cannot start a loop. Visibility,
offscreen return, resizing, late ready messages and fallback must not bypass
pause. CSS chosen under initial reduction need not upgrade to GPU when that
preference ends. Renderer labels remain truthful and independent; motion
changes must not overwrite attachment outcomes.

If motion ownership, media observation, or pause application fails, retain
static output, stop/terminate owned work as needed, disable the control and
restore authored unavailable guidance when its target remains safely owned.
Emit `myelin:motion-policy-failure` with existing family `MYLR6002`,
new-policy `operation: "initialize" | "apply"` and a closed
`reason: "motion-state-unavailable" | "ownership-unavailable" | "pause-failed"`.
Do not expose raw exception text or claim an effective pause while movement
continues. Legacy read/write failure payloads are not changed by this addition.

## 4. Clipboard state and lifetime

1. A committed, trusted native activation with a validated owned pair
   allocates a new control/target generation and publishes `feedbackPending`
   before native clipboard access.
   Guard skips, rollback and programmatic invocation start no outcome
   generation. Programmatic copy retains `user-activation-required` reporting
   and cannot erase a current result or manufacture trusted activation.
2. Actual `writeText` fulfillment queues success; unavailable API queues
   failure with reason `unavailable`; getter/call exceptions and promise
   rejection queue failure with reason `rejected`. Preserve existing
   `myelin:clipboard-failure` events. Never infer permission denial or success
   from synchronous action commit, a test double, or a dispatched event.
3. Only the latest still-live generation publishes its terminal string.
   Success/failure remains until the next accepted trusted attempt or
   revocation. No duration, reset timer, automatic retry or focus transfer.
   An unavailable or throwing API still has a pending-to-failure transition,
   even when both occur too quickly to be separately perceived.
4. Drain queued removal records before activation, settlement and
   reconciliation. Root/ancestor removal (including same-batch reconnect),
   control/target removal or replacement, component/key/conditional teardown,
   owner cancellation, runtime replacement, pagehide and destroy revoke the
   activation. Observed removal is not a synchronous DOM-removal hook.
   Reconnection permits a new validated activation, never revival of an old
   result. Writes already in flight cannot be cancelled.
5. Reconciliation retains the compiler-owned outcome while tracking latest
   authored target content. Restore that current content on revocation where
   the original node is still safely owned, including a detached original;
   never mutate an unrelated replacement or reacquire a dead lifetime.
   Repeated ordinary renders/attachment events must not rewrite identical
   result text or cause new live-region mutations.

Observe both the pair and the root's ancestor chain; legacy root-only feedback
observation alone is insufficient for the new target. At runtime, require
unique source/instance/projection identity, connectedness and live generation
for both nodes. Missing observation emits existing `myelin:feedback-failure`
(`MYLR6003`, `mutation-observer-unavailable`). Add closed new-policy reasons
`target-missing`, `target-ambiguous`, and `ownership-unavailable`. Safe authored
guidance must remain visible; diagnostic failure is never success-shaped.
If ownership fails after hydration, trusted clipboard I/O may retain its
existing semantics, but it cannot write an unowned status. Restore authored
guidance only on a safely identified target; do not recreate or select a
foreign node. Adjacent selectable commands/manual guidance remain the fallback.

Every new attempt with live presentation ownership publishes pending followed
by at most one terminal outcome. Ownership failure follows the explicit
diagnostic/fallback path above, not a fictional published outcome.
This creates a truthful repeated-attempt state change, **not a promise
of exactly-once speech**. Fast settlements may be coalesced by AT. No invisible
counters, artificial delays, blanking/remounting regions, or extra synthetic
events to force speech. Repeat-success/failure usability needs real AT evidence;
if it is not perceivable, record the failure and revise this bounded contract
before enhanced acceptance, rather than treating DOM mutation as success.

## 5. Static projection, hydration and provenance

For `user-pause` only, emit a static no-motion projection. Both new control
policies emit disabled controls until validated hydration; opting into
clipboard status alone does not change any motion policy. Motion target contains
authored unavailable guidance; clipboard target and ordinary guidance explain
manual copy. The initial pause pressed state is false (no manual choice), not
an assertion that motion is running. Existing `staticHidden` initial-panel
limits remain unchanged. No-JS is a reading/manual-copy path, not every
interactive state.

Hydration validates source, instance and projection identities before enabling
controls or motion. For clipboard, hydration readiness is an additional gate,
not permission to override an authored disabled binding or action guard.
Missing/tampered handshake remains visibly failed and
static, without rebuilding content or attaching handlers. Prerender and
interactive expectations must explicitly account for compiler-disabled
controls; adding disabled attributes only to one side would cause mismatch.
Preserve `myelin-prerender/1` and its digest/ownership discipline.

Required implementation surfaces, not claims of work in this PR:

| Surface | Required integration |
|---|---|
| Checker/model | `src/validate.ts`, `src/component-checker.ts`, existing typed properties and runtime serialization: shared version, shape, reference and one-owner checks across entry, modules and slot projections. |
| Generated output | `src/targets/vanilla-prerender.ts`, `vanilla-component-runtime.ts`, `vanilla.ts`, `src/presentation-attachments.ts`: consistent static/interactive expectations, private effective-motion gates, actual outcomes, current-content restoration and teardown. |
| Review/source correspondence | `src/review/model.ts`, `src/source-map.ts`: expose policies, target edges, messages/recovery, preference lifetime, source spans and instance mappings; changed copy is a semantic change, not hidden runtime configuration. |
| Tooling | `src/language.ts`, formatter, language-server diagnostics/navigation and VS Code grammar: shared catalog and property references, no accepted editor-only syntax. |
| Normative/current docs | Incorporate accepted/implemented behavior into specification, RFC0006/0007, language/lexicon and tooling docs when implemented, not now. |
| Fixtures/identity | Alternate non-site products, source-map/review fixtures, deterministic build/toolchain identity and installed-package receipts. No hardcoded marketing IDs or strings in the compiler. |

Current 0.7 output identifies vanilla schema 2, source-map schema 8,
`myelin-prerender/1`, `myelin-presentation/1`, and typed assets version 1.
Do not silently bump or relabel them here. Preserve existing manifest field
types. The implementation must add a versioned, additive
`semantics.accessibleControls` record with
`profile: "myelin-accessible-controls/1"`, `motion` (null or resolved policy/control/target,
four messages, `preferenceLifetime: "document"`, `systemReduction: "wins"`),
and `clipboard` (resolved control/action/target plus four messages per pair).
References carry source identities and existing instance/projection templates,
not captured browser IDs.

Also declare the emitted static control IDs/disabled state and static motion
policy alongside the existing `semantics.prerender.staticProjection`; retain
its actual hidden-element list and `interactions: "require-javascript"`.
For opted-in output, `experience.motionPreference` must describe
system-reduction plus manual pause, not falsely advertise the old ambient
override. Old output retains its existing values. A manifest records declared
guarantees and artifact inputs, not live renderer success or AT certification.
If implementation requires an incompatible schema/protocol change, amend the
RFC and its compatibility plan before emission, rather than disguising it as
an additive field.

No resolver-owned decision, new capability grant, model build, raw source
escape or trust bypass is introduced. Existing exact attachment/asset binding,
CSP, source graph, build-input and approval-staleness rules still apply. New
compiler bytes require fresh exact identities/evidence; this is not package
publication approval. A separate final security review follows runtime
implementation; this design is not a vulnerability audit.

## 6. Two artifacts and two acceptance claims

### 6.1 Minimal real separation (future integration PR)

The current build does not provide an enhanced mode:

- `site/scripts/build-compiled.mjs` hardcodes `site/compiled`, its four input
  files, `app.myl`, `myelin.config.json`, and `site/dist/myelin-compiled`.
  Both the orchestrator and compiler child have restricted filesystem grants.
- `site/compiled/myelin.config.json` names target
  `marketing-compiled-candidate` and that output directory.
- `site/scripts/build.mjs` rebuilds `site/dist`, copies the handcrafted oracle,
  builds the companion/candidate and copies frozen architecture text. The Pages
  workflow uploads **all of `site/dist`**.
- `visual-certify.mjs` creates an exact clean detached installed-package build
  and copies three fixed report files back. `visual-conformance.mjs` hardcodes
  output/config/baseline and separately serves `site/dist/myelin-compiled`;
  report-name overrides do not select a different source/output. The native
  browser matrix also has fixed candidate routes.

Keep `site/compiled/app.myl` and its current config as the explicitly named
**legacy-parity** source fixture, built with the new compiler at the existing
output/route. Do not change its semantics or frozen inputs to make tests pass.
Use **enhanced-local** for a separate proposed `site/enhanced/app.myl` and
`site/enhanced/myelin.config.json`, target `marketing-enhanced-local`, explicit
0.7, output `site/local/dist/enhanced`. These paths/identities do not exist yet.
The output is outside the Pages upload tree; it must not be copied by
`site:build`, CI packaging or any preview-route change.

Extend the restricted build with a closed named-artifact descriptor, defaulting
to legacy-parity. Each descriptor fixes source root, entry/config, permitted
source graph/assets/attachment modules and output root. Validate config outDir
against that descriptor, retain installed compiler support, and apply grants
to every child/compiler subprocess. No arbitrary path argument, unrestricted
parent, inherited broad permission, runtime query switch, or source fallback.
Keep ordinary enhanced `.myl` source separate; share only deliberately declared
ordinary modules/assets where the graph and grants account for them. Do not
copy/rewrite generated HTML/CSS/JS. The shared contour implementation remains
an exact typed attachment; its existing legacy/oracle bytes must not drift.

Add a harness-only artifact selection for candidate serving/digesting and
separate report destinations; leave frozen config, baseline, selectors,
capture rules, comparison algorithms, thresholds and exclusions unchanged.
The detached certifier must build the named artifact with its packed compiler
and return reports under the matching identity. Keep both receipts rather than
overwriting legacy with enhanced results. Local mounted-path/link smoke must
use `/myelin/` without making a public route; explicitly serve required
legacy/companion dependencies from the local harness and record the mapping.

Each receipt must bind artifact ID, entry/config paths and digests, source-graph
digest, exact commit/tree, clean-checkout status, lockfile, compiler package
version/digest and installed provenance, attachment/assets, output digest,
actual browser version, and acceptance contract/profile/config/baseline hashes.
Record author vs independent executor and attempted/completed cases. Identity
is input-derived; naming a report "enhanced" is not sufficient provenance.

### 6.2 Legacy comparison and enhancement acceptance

Legacy-parity must run all **288 region + 12 focus = 300** existing cases with
the unchanged oracle/profile/baseline. There are **144 actual raster
comparisons**, not 300. Manifesto, layers, dogfood and footer remain
raster-excluded; WebGL remains pixel-excluded contract evidence.

Run that same unchanged comparator against enhanced output too. Retain its
raw mismatches, failures and nonzero result, including new control order,
status text, no-JS motion, geometry and projected IDs. Never suppress new
controls, disguise enhanced as legacy, omit cases, change thresholds, or apply
enhanced selector mappings inside the frozen comparison. Missing selectors or
setup failures are evidence failures, not passes or exclusions. If existing
fail-fast capture prevents a complete run, record the attempted/incomplete
matrix and exact failure; do not report 300 completed. The integration harness
must preserve all case outcomes (including capture errors) without changing
comparison rules before it can claim a full enhanced comparison receipt.

Separately introduce a reviewed acceptance contract identified as
`myelin-accessible-enhancement-acceptance/1` in the integration PR. It names
enhanced source regions/states, intended differences, semantic selector/source
maps and human evidence; it is **not a replacement frozen baseline**. Retain
both `legacyComparison` and `enhancementAcceptance` in the enhanced receipt,
plus manual/designer/security disposition and independent acceptance.
No legacy pass can populate enhanced readiness.

Initial intentional differences are the visible normal-preference pause
button and adjacent explanation, no reduced-motion override, in-document
preference lifetime, static no-JS motion/disabled controls, stable copy caption
with persistent pending/outcome/recovery region, and corresponding focus order
and layout. Place motion control/explanation in the hero status area without
replacing renderer status; place clipboard status/guidance next to the terminal.
Surrounding meaning, names, landmarks, links and navigation stay acceptance
obligations. Human review must approve the actual enhanced layout, including
non-raster regions and live motion; author screenshots are not approval.

Existing native-scroll residual: at 1440x900 normal preference, oracle 664px
and candidate 636px, with both primary controls visible; reduced mode 636px
on both. PR #79 restored hero reveal but did not remove this 28px difference.
Record/re-observe it without capture-only normalization; do not label it fixed,
infer a new persistent offscreen-focus defect, or introduce a speculative
scroll-equality blocker.

## 7. Existing-component reuse: read-only feasibility

The inventory remains **31 exact / 0 substantial / 2 gaps**. Definitions,
imports, inline duplication, or this assessment do not close either gap.
This is source-level feasibility, not compiled/rendered equivalence evidence.

`renderUse` in `vanilla-component-runtime.ts` and the use branch in
`vanilla-prerender.ts` retain caller action ownership but set projected
`identityParent` to the receiving instance. `renderElement` qualifies IDs and
`labelledBy`/tab references through that identity. A use-site name is not a
public DOM ID. Plain-string SectionHeading inputs cannot preserve existing
phrase/break/emphasis structure. Use named structural slots, not HTML strings.

| Obligation | Two actual sites | Selected existing-structure approach |
|---|---|---|
| Reusable paired actions | `hero-actions`: hero-primary, hero-secondary; `try-actions`: try-github, try-tutorial | Add ActionLinks with one `group` root, static `role "actions"`, and `primary`/`secondary` slots of cardinality one. Keep app-owned hero `role "actions" reveal "viewport"` and try `role "actions-center"` wrappers. Each wrapper contains one use; the margin-free inner root supplies existing flex/wrap/gap treatment, while wrappers position the pair and retain hero reveal. Project the actual authored links/glyphs in order. |
| Reusable section heading composition | `conduction` / `workflow-heading` / `conduction-title`; `review` / `review-heading` / `review-title` | Adapt SectionHeading into a named section composition: one `section` root with `role "inverse-flow-band" labelledBy "sectionTitle"`; a `group role "section-heading"` contains index input, component-owned h2 `sectionTitle` with rich title slot, and optional introduction slot. A body slot follows the heading group within that same section. Both sites genuinely use the shared heading structure. |

For headings, retain `#conduction` and `#review` as ordinary **app-owned group
anchors**, not duplicate named sections. The shared component supplies exactly
one named section and one h2 at each site. Keep review's outer
`role "inverse-band"` for its bottom padding; workflow's anchor group needs no
role. Both component section roots use the existing inverse-flow-band role,
avoiding the generic unstyled-section card defaults; its direct heading group
retains the existing inverse heading-border rule. No new role or dynamic style
binding is required. This is a small explicit semantic/layout restructuring,
not a claim of identical DOM or pixels.

For actions, do not use `actions-start` for the inner root: that role adds
`margin-top: 2.2rem`, introducing unintended hero spacing and stacking with the
try wrapper's `1.2rem` margin. The selected inner `actions` role has no margin;
it end-justifies its links and switches to start justification under existing
mobile rules. Outer wrappers position the naturally sized pair end/center.
Wrapped-line alignment and narrow-width geometry remain explicit rendered
acceptance obligations, not proven equivalence from this source recipe.

Put each section's original body in its body slot: the workflow list and
review console remain within the corresponding named region. The component
owns both `labelledBy "sectionTitle"` and the h2, so the relationship resolves
within one qualified instance. Title phrases/breaks remain caller-authored
slot content. The section name is derived from the actual heading, not a
duplicated `aria-label`. Preserve ten total sections, heading levels/order,
one main/nav, and the same accessible section names. Navigation to `#review`
and other public fragments continues to address stable app-owned anchors;
do not make app links point at opaque qualified heading IDs.

Review tabs/panels projected in the same body fill retain caller actions and
matching qualified local associations; their IDs, including generated-tab,
will no longer be global. Workflow's frozen `#conduction-title` selector also
changes. Action slot links acquire qualified IDs even though their names,
destinations, link order, transitions and caller handlers remain unchanged.
Keep motion/attachment ownership and the copy pair document-owned and outside
these reuse refactors.

The future enhanced acceptance map must name source use-site plus local
identity (for example workflow heading -> SectionHeading use/h2), and resolve
through source maps or semantic region/heading relationships, never a copied
opaque hash. Map review-tab setup and action/focus probes explicitly too.
Frozen selectors remain untouched and must disclose failures as in section 6.
Do not close the gap by substituting h3/card reuse for the actual repeated
section-heading obligation.

Implementation proof must check both real uses, a shared-source change reaching
both, source maps, deterministic prerender/hydration, semantic heading/landmark
names, mounted fragment navigation, ordered link destinations and caller action
ownership, responsive flex/grid geometry, focus and reveal behavior. The extra
action wrapper and section/anchor restructuring require actual rendering
evidence before equivalence is claimed. No new global-ID, cross-owner selector,
transparent-fragment or component system is authorized.

## 8. Acceptance evidence

| Area | Required cases and distinction |
|---|---|
| Static/typing | Both opt-ins accepted only in 0.7; malformed/mixed properties, wrong/duplicate/foreign targets, two owners, wrong action shape, component/slot references and legacy compatibility. Format round trip, shared editor diagnostics, source-map/review message changes. |
| Motion | Normal/reduced startup and live media changes; native pointer/Enter/Space pause/clear with stable node/name/focus/pressed state; CSS and actual WebGL ready/failure; initialize while paused; resize/visibility/offscreen/unrelated action; reveal resume; in-flight smooth scroll; teardown/late replies; alternate product without site IDs. Assert no new render submissions and no CSS/reveal/transition motion while gated. |
| Clipboard | Real native write/read and pointer/Enter/Space; separately labeled controlled unavailable/getter-throw/rejection; pending then actual terminal; fast/repeated attempts, stale settlements, guard/rollback/programmatic calls; current-content restoration and no identical reconciliation mutations. |
| Lifetime | Root/ancestor/control/target remove/reinsert, replacement, conditional/keyed teardown, cancellation, pagehide/destroy/runtime replacement; sibling/component independence and unavailable observation. Drain queued mutation races before accepting settlement. |
| Static safety | No-JS and missing/tampered prerender: static content, disabled opt-in controls, readable guidance/selectable commands, no false success, unchanged staticHidden limitation. |
| Artifact separation | Both named builds remain source-isolated and deterministic; installed compiler has no source fallback; frozen oracle/config/baseline unchanged; enhanced bytes absent from Pages artifact; separate receipts and unchanged comparison plus enhanced assertions. |
| Reuse | Both actual use sites for each obligation and the identity/name/navigation/layout assertions in section 7, not merely component definitions. |

Use smallest relevant existing checker/runtime/site tests during each
implementation PR, then one coherent final exact-head installed compiler and
tooling/VSIX compatibility pass. Preserve PR #78/#79 regressions and report
overlapping conformance as overlap, not extra tests. Real native browser I/O
and workers are distinct from deterministic doubles. No test DOM,
screenshots-as-output, or model build can satisfy product output.

### Human evidence plan

Proposed primary manual pairing: **local macOS VoiceOver with Chrome
159.0.8154.59**. Record actual macOS/VoiceOver version, actual Chrome binary and
live version, artifact/commit identity, settings, tester/date, steps and observed
speech/focus/visual outcomes. This pairing is planned, not certified. Do not
launch or change the person's assistive technology automatically.

Observe locating and understanding motion/manual/system state; toggling without
losing reading position; system reduction while manually paused; first and
repeated rapid copy success; failure/recovery, retry and manual text selection;
landmark/heading/fragment navigation and sequential tabs/active panel. Include
keyboard-only, enlarged text, narrow reflow and visual designer review,
especially raster-excluded regions and actual motion. Actual AT utterances and
usability observations are required; AX/DOM snapshots do not prove speech.
Record failed, unavailable and not-run cases explicitly. No Safari, Firefox,
mobile hardware or other AT/device certification is inferred.

Manual AT evidence and independent final security/product/designer acceptance
are final enhanced-product gates, not prerequisites for merging this docs-only
design PR. They remain pending until actually performed. A repeat-announcement
failure requires a bounded contract correction, not fabricated success.

## 9. Serial implementation and remaining limits

1. Review this exact-head contract/acceptance design; no runtime changes here.
2. Implement motion opt-in across checker, output, attachments, tooling,
   normative docs and alternate-product evidence; independent review.
3. Implement clipboard status opt-in with preserved trust/atomic/lifetime
   contracts and native/controlled evidence; independent review.
4. Integrate separate local enhanced source/build/acceptance and report its
   unchanged frozen comparison honestly; no new public route.
5. Implement existing component/slot reuse at the four real sites above;
   preserve names/navigation and add enhanced-only acceptance mapping.
6. Produce coherent exact-head installed-package/tooling evidence, real manual
   AT/designer observations and separate final security review. Publication and
   route replacement still require their own explicit approvals.

No unresolved design choice requires a new language/component mechanism.
The shared effective-motion gate and document motion-pair lifetime validation
are now implemented. Clipboard status-pair validation, separate restricted
build/certifier plumbing and enhanced identity mapping remain unimplemented.
Rendered reuse equivalence and
repeat-outcome speech remain unproved. Do not report these as completed or as
new failures of the already accepted legacy contracts.
