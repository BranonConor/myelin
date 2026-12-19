# RFC 0007: Typed bounded presentation attachments

**Status:** Implemented convergence slice

**Target:** Language version 0.7

**Depends on:** RFC 0005 integration authority and exact trusted binding

RFC0009's additive `clipboard-status` policy cannot share a target with an
attachment or motion status. The shared checker reports `MYL2050` for new-policy
conflicts; runtime presentation ownership remains private and single-owner.
This does not tighten valid legacy attachment programs, expand worker authority,
change `myelin-presentation/1`, or weaken isolation/CSP or resource limits.

## Summary

Myelin 0.7 adds one closed product-facing declaration for specialized visual
attachments. An attachment says what visual product role exists and what
people can observe. It cannot name a file, URL, global, DOM selector, function,
shader, provider, permission, or framework hook.

```myelin
presentation
  attachment signalField
    kind decorative-canvas
    region hero
    status rendererStatus
    profile contourField
    inputs viewport pointer time visibility motion data-saving capability
    lifecycle initialize resize render pause resume destroy
    fallback webgpu webgl css
    limits contourFieldBudget
    accessibility hidden
    requires resources decorativeGpu
```

The vocabulary is closed. `decorative-canvas` is the only 0.7 kind.
`accessibility hidden` is mandatory, so an attachment cannot be required for
meaning. Inputs, lifecycle phases, and fallback values are enumerated language
terms. Region and status names are Myelin semantic identities, not selectors.
Profile, limits, and resource names are nominal requests for trusted setup.

## Ownership boundary

Myelin owns and creates the canvas, placement, dimensions, accessibility
attributes, typed snapshots, frame scheduling, visibility and region pause,
fallback selection, timeout, protocol validation, cleanup, review evidence,
an enforced generated CSP, and resource ceilings. The implementation receives
the transferred `OffscreenCanvas` and the closed attachment inputs through
`myelin-presentation/1`; it does not receive ordinary DOM ownership.

The implementation runs in a dedicated module worker with omitted script
credentials. The compiler embeds the reviewed implementation bytes in the
generated runtime, and the bootstrap verifies their complete SHA-256 digest
before importing a blob module. Before import, the bootstrap captures its
protocol primitives and installs non-configurable masks across the worker and
navigator prototype chains for direct network, storage, messaging, nested
worker, and dynamic-code APIs. Build preflight also rejects imports, URLs,
messaging APIs, DOM/storage/network globals, dynamic code and prototype access,
ambient clocks and randomness, path traversal, root escape, symlink escape,
stale bytes, profile mismatch, unknown resources, oversized modules, and
ambient configured bindings.

This is not a general JavaScript sandbox. The generated document enforces CSP
with `connect-src 'none'` when no typed capability requires connectivity, and
the browser matrix exercises the same policy. General JavaScript computation
and requested GPU APIs remain available, but wall clocks and randomness are
masked before module import; time is supplied only through the typed render
input. A compromised reviewed module can consume CPU or GPU until the host
timeout terminates the worker, exploit a browser defect, or attempt to use a
future worker API that is not yet hardened. Exact bytes, hardening, CSP,
budgets, timeouts, protocol validation, deterministic frame evidence, and CSS
fallback are required together.

## Trusted binding and identity

Trusted project configuration maps the source profile to an exact contract
digest, implementation SRI digest, exported factory, toolchain ID/version/build
digest, closed limits, and resource set. The compiler resolves and `realpath`s
the module under the project root, verifies bytes, emits a content-addressed
module, and records the public identity in:

- `myelin.manifest.json`;
- `myelin.attachments.json`;
- `myelin.sources.json`;
- `myelin.csp.json`;
- semantic review configuration and effective authority.

Private host paths are replaced by a stable `project:<digest>` identity.
Renderer failures expose bounded error codes, never raw provider messages or
host paths.

## Runtime and fallback

Initialization, render acknowledgements, messages, pixels, DPR, and frame rate
are bounded. Messages carry protocol version, attachment identity, and a
strictly increasing sequence. Cross-attachment messages, stale sequences,
oversized messages, invalid renderer claims, worker crash/hang, and render
timeout terminate the worker and reveal the existing CSS fallback.
Destroy waits for the matching worker acknowledgement and uses bounded forced
termination only when implementation cleanup does not complete.

Lifecycle delivery is readiness-gated. Resize, resume, and render work received
before asynchronous initialization completes is retained by the generated host
and delivered only after a valid ready acknowledgement; it is never posted to
an uninitialized implementation.

The compiler labels the renderer returned by the worker as attachment-reported
and accepts it only when it is a permitted member of the requested chain. CSS
remains visible until initialization is acknowledged, preventing a premature
GPU status from hiding the fallback. In protected conformance mode, the
generated worker additionally hashes the rendered surface and samples decoded
pixels through a bounded 256×256 readback, so an acknowledgement without
painted output cannot satisfy attachment readiness.
Reduced motion without the declared user override, save-data, low-capability
devices, missing workers, or missing `OffscreenCanvas` select CSS directly.

A trusted presentation profile may provide the complete closed `statusLabels`
object for static, CSS, WebGL, WebGPU, and reduced-motion states.

With explicit 0.7 `motion "user-pause"`, the host instead consumes the private
document effective-motion gate on every start, loop, ready and visibility/
offscreen return. Manual pause and system reduction cannot be overridden by
legacy storage or descriptive DOM attributes. An already submitted render may
finish but cannot schedule another frame; pending initialization cannot start
while paused. Controller failure terminates owned work. Worker authority and
the readiness-gated protocol are unchanged. Renderer status remains separate
from the motion explanation and is never rewritten by preference changes.
RFC0009's hub-approved 2026-12-18 scope revision retains all these private
worker gates, CSP/isolation, resource budgets, lifetime and fail-closed
requirements. Its intended "Pause animations" promise does not adopt or cancel
native fragment/focus/history/user/host scrolling. The old new-policy navigation
path and gated descendant scrolling override are removed; implementation
review remains pending. No worker authority change or native-scroll
cancellation success is implied.
The status element is an authored addressable `text` or `label`; runtime code
selects only among those reviewed strings after a real renderer outcome. Raw
worker errors, provider messages, and host paths never become visible status
copy. The generated root may expose only a bounded failure code for diagnosis.

The settled outcome owns only the status element's text, not its authored
attributes, source identity, or application state. Semantic reconciliation
retains that outcome and tracks current authored text for restoration when
ownership ends; unchanged outcomes do not repeat live-region text mutations.
Ownership requires unique root-scoped region/status nodes and ends on observed
removal or replacement, root detachment, runtime replacement, destroy or
pagehide. Queued removal records are drained before outcomes and reconciliation;
this is native asynchronous observation, not a synchronous DOM-removal hook.
Late worker outcomes cannot reacquire revoked ownership. Missing observation
or ambiguous ownership emits a presentation-fallback event with
`reason: "ownership-unavailable"` and leaves the authored CSS/static path.

## Compatibility

Versions 0.1 through 0.6 retain their syntax and behavior. Presentation
attachments are opt-in and valid only in 0.7. Capability integrations remain
external product operations; presentation profiles cannot be invoked as
capabilities or used to acquire integration authority.
