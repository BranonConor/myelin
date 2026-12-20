# Product principles

Myelin is a programming language for executable UI product intent. Its core
promise is simple:

> Author and review what the product shows, knows or remembers, does, and
> guarantees. Compile that intent deterministically to portable HTML, CSS, and
> JavaScript.

The primary users are product designers, product managers, design engineers,
frontend engineers, and agents working inside a bounded language. Myelin should
let them discuss a product change in product terms before implementation detail
obscures it. Semantic review is the initial adoption wedge: a useful Myelin
change should be easier to understand as a change in screens, information,
actions, outcomes, and rules than as generated code churn.

## Evaluation lens

Every language, tooling, example, and roadmap proposal should be judged in this
order:

1. **Does ordinary source read like the product?** Prefer product concepts over
   transport, framework, task, permission, or compiler vocabulary.
2. **Can a product reviewer understand the change?** Review should lead with
   visible behavior and guarantees, then expose lower-level evidence when
   needed.
3. **Is the meaning executable and bounded?** Product wording must lower to one
   typed, deterministic contract. Myelin is not a prose prompt.
4. **Does vanilla output remain high quality and portable?** The reference
   compiler emits ordinary HTML, CSS, and JavaScript with no required framework
   runtime and no generated-file authoring.
5. **Can agents help without becoming the compiler?** Agents may author bounded
   `.myl` source and propose explicitly delegated soft choices. `check` and
   `build` do not call a model.
6. **Does engineering rigor serve the product?** Type checking, capabilities,
   provenance, approval, exact build binding, conformance, and sandboxing are
   enabling infrastructure. They protect readable product intent; they are not
   the public personality of the language.

## Product rules

- **Product meaning is the primary source surface.** Ordinary source describes
  semantic structure, information, remembered preferences, temporary
  interaction values, visible status, actions, outcomes, and executable rules.
- **Strict is enforceable; soft is deliberate discretion.** Strict syntax has
  deterministic checking or compilation semantics. `feel` and `prefer` delegate
  bounded creative choices that must become reviewable data before a normal
  build.
- **Review before implementation detail.** Semantic review shows product
  changes, source locations, exact authority changes, and deterministic
  before/after previews. It must not invent a rationale or treat review as
  acceptance.
- **Determinism names all inputs.** Source, accepted resolution data,
  configuration, compiler/backend identity, and target inputs determine output.
  Resolution may be probabilistic; compilation is not.
- **Integrations stay at the boundary.** Product source names small typed
  abilities and their visible outcomes. Providers, URLs, credentials, SDKs,
  adapters, and exact grants remain trusted project setup.
- **Evidence is labeled honestly.** Static checks, runtime guards, executable
  invariants, recorded requirements, signed approval, and aspirations are
  different evidence. Accessibility declarations are not a WCAG proof.
  Browser-side rules are not server authorization. Mock integrations are not
  production services.
- **Framework compatibility is secondary.** Vanilla web output defines the
  reference behavior. A future adapter is useful only if it preserves that
  behavior; framework breadth is not a product milestone by itself.

## Current boundary

The development-only 0.8 correction in
[RFC 0010](rfcs/0010-neutral-typed-presentation.md) separates neutral language
defaults from authored presentation. Earlier editorial convergence imposed
marketing aesthetics beyond source intent; deterministic compilation did not
make those choices author-owned. The new slice demonstrates contrasting
reading, operational and settings compositions, not arbitrary-interface
completeness. Complete marketing and decorative-attachment migration remains
follow-on work; legacy parity is not a language-generality criterion.

Current language versions include typed values and actions, components and
modules, structured asynchronous effects, product information and statuses,
integration declarations, bounded product operations, and executable product
rules. Opt-in 0.7 also includes typed bounded presentation attachments whose
implementation bytes and declared worker boundary are trusted project inputs.
They are CSP-contained hardened JavaScript workers, not a general sandbox. The
local reviewer compares complete project semantics where supported
and runs separate sandboxed base/proposed previews. Three 0.6 dogfood
applications, project-aware tooling, agent-authoring fixtures, and the
resolution-v2 approval/exact-build foundation are shipped.

The current v1 lock remains a reviewable input without independent approval.
Resolution v2 can verify producer and independent approval evidence and bind
exact preview and vanilla build inputs. Legacy migration and protected-policy
CI closure are not on `main`; PR #65 remains separate and must not be implied by
examples or marketing.

The deployed website at `/myelin/` remains the hand-authored oracle in
`site/src`. The compiled `site/app.myl` output remains only a semantic
companion. A first generated candidate now ships at `/myelin-compiled/` from
independent `site/compiled` source under an enforced no-read policy for
`site/src`; its versioned visual-conformance profile and parity inventory
distinguish automated conformance from product acceptance. The full pinned
matrix passes all 288 region and 12 focus cases; the bounded clipboard success
feedback contract is implemented and verified. Candidate heading/action component
reuse remains two inventory gaps. The selected
[draft enhancement design](rfcs/0009-accessible-page-controls-and-enhancement-acceptance.md)
adds opt-in page pause and persistent visible/live clipboard outcomes to a
separate local candidate, without redefining legacy parity or claiming those
features are implemented. Manual assistive-technology evidence remains pending.
Independent final review plus explicit user route-swap
approval are still required before production replacement.
Production integrations still require trusted host implementation and setup.
The policy-settings example is intentionally local: its guards are product
behavior, not authorization.

## Bounded next implementation sequence

1. **Design independence before further parity convergence:** implement and
   validate the approved neutral typed presentation contract, preserving
   legacy reproducibility. Marketing is one authored example, not a privileged
   backend. Then **Myelin Compiles Myelin:** keep the handcrafted production site at
   `/myelin/` as the oracle and build a generated `/myelin-compiled/` candidate
   entirely from Myelin source. Close concrete language/backend gaps until the
   candidate reaches independently verified visual, semantic, interaction,
   responsive, accessibility, lifecycle, and deterministic-output parity.
2. Make 0.6 product vocabulary the default path through the tutorial, examples,
   editor help, and semantic review.
3. Improve product-level semantic summaries, stable rule identity, review
   decision context, and complete graph navigation before expanding low-level
   machinery.
4. Grow representative applications and measure designer/PM comprehension and
   agent authoring quality against canonical source.
5. Add visual editing only as another editor for `.myl`, never as a second
   product model.
6. Continue accessibility, conformance, approval, and release hardening where
   they directly protect authoring, review, and shipping.

Avoid an uncontrolled syntax rewrite. Existing 0.2-0.6 semantics, exact build
binding, capabilities, approvals, tooling, conformance, and shipped dogfood
remain supported while ordinary authoring progressively moves toward the
product-native surface.
