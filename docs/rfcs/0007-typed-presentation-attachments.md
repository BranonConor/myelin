# RFC 0007: Typed bounded presentation attachments

**Status:** Implemented convergence slice

**Target:** Language version 0.7

**Depends on:** RFC 0005 integration authority and exact trusted binding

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
CSP description, and resource ceilings. The implementation owns only drawing
into the transferred `OffscreenCanvas` through `myelin-presentation/1`.

The implementation runs in a dedicated module worker. The worker bootstrap
removes direct fetch, XHR, WebSocket, EventSource, IndexedDB, Cache Storage, and
`importScripts` globals before loading the exact implementation module. Build
preflight rejects imports, URLs, messaging APIs, DOM/storage/network globals,
path traversal, root escape, symlink escape, stale bytes, profile mismatch,
unknown resources, and ambient configured bindings.

This is the strongest practical browser boundary in this slice, not a general
JavaScript sandbox. A compromised same-origin module may still exploit browser
or JavaScript engine behavior, use computational denial of service before the
host timeout can terminate it, or reach future worker globals not covered by
the current denylist. Exact byte review, a dedicated worker, CSP, hard budgets,
timeouts, protocol validation, and deterministic CSS fallback are therefore
all required together.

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

The compiler reports the renderer returned by the worker only when it is a
permitted member of the requested chain. CSS remains visible until WebGPU or
WebGL initialization is acknowledged, preventing success-shaped GPU status.
Reduced motion without the declared user override, save-data, low-capability
devices, missing workers, or missing `OffscreenCanvas` select CSS directly.

## Compatibility

Versions 0.1 through 0.6 retain their syntax and behavior. Presentation
attachments are opt-in and valid only in 0.7. Capability integrations remain
external product operations; presentation profiles cannot be invoked as
capabilities or used to acquire integration authority.
