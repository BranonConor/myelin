import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import type {
  MyelinConfig,
  PresentationAttachmentBindingConfig,
  PresentationAttachmentLimitsConfig,
  PresentationAttachmentProfileConfig,
  TargetConfig,
} from "./config.js";
import { errorDiagnostic } from "./diagnostics.js";
import { hashValue } from "./hash.js";
import { sortProjectDiagnostics } from "./project.js";
import { IMPLEMENTATION_MANIFEST } from "./resolution/implementation-manifest.js";
import type {
  Diagnostic,
  MyelinProject,
  PresentationAttachmentDeclaration,
} from "./types.js";
import type { GeneratedFile } from "./targets/types.js";

export interface PresentationAttachmentManifestEntry {
  name: string;
  region: string;
  status?: string;
  declarationDigest: string;
  profile: string;
  contract: {
    kind: "decorative-canvas";
    inputs: PresentationAttachmentDeclaration["inputs"];
    lifecycle: PresentationAttachmentDeclaration["lifecycle"];
    fallback: PresentationAttachmentDeclaration["fallback"];
    limitsProfile: string;
    accessibility: "hidden";
    resourceProfile: string;
    statusLabels?: PresentationAttachmentProfileConfig["statusLabels"];
  };
  limits: PresentationAttachmentLimitsConfig;
  resources: string[];
  implementation: {
    module: string;
    export: string;
    integrity: string;
    toolchain: PresentationAttachmentBindingConfig["implementation"]["toolchain"];
    emittedModule: string;
    runtimeSource?: string;
  };
}

export interface PresentationAttachmentManifest {
  version: 1;
  target: { id: string; type: string };
  projectGraphDigest: string;
  isolation: "dedicated-module-worker-offscreen-canvas";
  entries: PresentationAttachmentManifestEntry[];
  digest: string;
}

export interface PreparedPresentationAttachments {
  diagnostics: Diagnostic[];
  manifest?: PresentationAttachmentManifest;
  files: GeneratedFile[];
}

export function publicPresentationAttachmentManifest(
  manifest?: PresentationAttachmentManifest,
): PresentationAttachmentManifest | undefined {
  if (!manifest) return undefined;
  return {
    ...manifest,
    entries: manifest.entries.map((entry) => ({
      ...entry,
      implementation: {
        module: entry.implementation.module,
        export: entry.implementation.export,
        integrity: entry.implementation.integrity,
        toolchain: entry.implementation.toolchain,
        emittedModule: entry.implementation.emittedModule,
      },
    })),
  };
}

export function presentationAttachmentToolchainIdentity(): PresentationAttachmentBindingConfig["implementation"]["toolchain"] {
  return {
    id: "myelin-vanilla-presentation-worker",
    version: "1",
    buildDigest: `sha256:${hashValue({
      build: IMPLEMENTATION_MANIFEST.build,
      artifacts: {
        presentation: IMPLEMENTATION_MANIFEST.implementations.targetRuntime.artifacts["src/presentation-attachments.ts"],
        vanilla: IMPLEMENTATION_MANIFEST.implementations.targetBackend.artifacts["src/targets/vanilla.ts"],
      },
    })}`,
  };
}

export function renderPresentationAttachmentCss(manifest?: PresentationAttachmentManifest): string {
  if (!manifest?.entries.length) return "";
  return `
[data-myelin-attachment] { position: fixed; z-index: -1; inset: 0; width: 100%; height: 100%; pointer-events: none; opacity: .68; mix-blend-mode: screen; }
[data-myelin-root].myelin-attachment-active::before { opacity: 0; animation: none; }
@media (prefers-reduced-motion: reduce) {
  [data-myelin-attachment] { display: none; }
  .myelin-motion-enabled [data-myelin-attachment] { display: block; }
}
`;
}

export function renderPresentationAttachmentRuntime(manifest?: PresentationAttachmentManifest): string {
  if (!manifest?.entries.length) return "";
  return `
(() => {
  if (!startupReady) return;
  const attachmentMotion = typeof pageMotion === "undefined" ? null : pageMotion;
  const manifest = ${JSON.stringify(manifest)};
  const workerSource = ${JSON.stringify(renderAttachmentWorker())};
  const runtimes = new Map();
  const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
  const ownedElement = (id) => {
    const matches = [...root.querySelectorAll("[id]")].filter((node) => node.id === id);
    return matches.length === 1 && matches[0].dataset.myelinSource
      && matches[0].dataset.myelinInstance === "$app" ? matches[0] : undefined;
  };
  const safeStatus = (runtime, value) => {
    const status = runtime.status;
    if (!status?.isCurrent()) return;
    status.value = value;
    if (status.element.textContent !== value) status.element.textContent = value;
  };
  let ancestors = [];
  let stopped = false;
  const Observer = globalThis.MutationObserver ?? document.defaultView?.MutationObserver;
  const observer = typeof Observer === "function" ? new Observer((records) => synchronize(records)) : undefined;
  const synchronize = (records = observer?.takeRecords() ?? []) => {
    if (stopped) return;
    for (const runtime of [...runtimes.values()]) {
      if (runtime.destroying) continue;
      const removed = records.some((record) => [...record.removedNodes].some((node) =>
        node === root || node.contains?.(runtime.region) || (runtime.status && node.contains?.(runtime.status.element))));
      if (removed || !root.isConnected || ownedElement(runtime.region.id) !== runtime.region
        || runtime.region.dataset.myelinSource !== runtime.regionSource
        || (runtime.status && (ownedElement(runtime.status.element.id) !== runtime.status.element
          || runtime.status.element.dataset.myelinSource !== runtime.status.source))) runtime.destroy();
    }
    const next = [];
    for (let node = root.parentNode; node; node = node.parentNode) next.push(node);
    if (next.length === ancestors.length && next.every((node, index) => node === ancestors[index])) return;
    observer?.disconnect();
    ancestors = next;
    observer?.observe(root, { childList: true, subtree: true });
    for (const ancestor of ancestors) observer?.observe(ancestor, { childList: true });
  };
  const syncRootState = () => {
    if (destroyed || root[runtimeOwnerKey] !== runtimeApi) return;
    const states = [...runtimes.values()];
    const active = states.filter((runtime) => !runtime.failed && !runtime.destroying);
    root.classList.toggle("myelin-attachment-active", active.some((runtime) => runtime.ready));
    if (!root.dataset) return;
    root.dataset.myelinPresentationState = active.length === 0
      ? "fallback"
      : active.every((runtime) => (runtime.renderedFrames ?? 0) > 0)
        ? "stable-frame"
        : active.every((runtime) => runtime.ready) ? "ready" : "initializing";
    root.dataset.myelinPresentationFrame = String(active.reduce(
      (minimum, runtime) => Math.min(minimum, runtime.renderedFrames ?? 0),
      active.length ? Number.MAX_SAFE_INTEGER : 0,
    ));
    const fallbackNames = states.filter((runtime) => runtime.failed).map((runtime) => runtime.name).sort();
    if (fallbackNames.length) root.dataset.myelinPresentationFallback = fallbackNames.join(",");
    else delete root.dataset.myelinPresentationFallback;
  };
  const fallback = (entry, runtime, reason = "static", code = "") => {
    synchronize();
    if (runtime.failed || runtime.destroying || destroyed) return;
    runtime.failed = true;
    runtime.fallback = reason;
    runtime.running = false;
    if (runtime.frame) cancelAnimationFrame(runtime.frame);
    runtime.frame = 0;
    runtime.initializationTimeout && clearTimeout(runtime.initializationTimeout);
    runtime.renderTimeout && clearTimeout(runtime.renderTimeout);
    runtime.worker?.terminate();
    runtime.canvas?.remove();
    runtime.observer?.disconnect();
    runtime.resizeObserver?.disconnect();
    runtime.cleanupListeners?.();
    runtime.pending?.clear();
    if (root?.dataset && code) root.dataset.myelinPresentationFailureCode = code;
    syncRootState();
    const reducedMotion = attachmentMotion ? attachmentMotion.systemReduced() : globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true
      && !document.documentElement.classList.contains("myelin-motion-enabled");
    const statusKey = reason === "css" ? (reducedMotion ? "reducedMotion" : "css") : "static";
    const statusLabel = entry.contract.statusLabels?.[statusKey];
    if (statusLabel) safeStatus(runtime, statusLabel);
    document.dispatchEvent(new CustomEvent("myelin:presentation-fallback", { detail: { attachment: entry.name, renderer: "css", reason } }));
  };
  const initialize = (entry) => {
    const region = ownedElement(entry.region);
    const element = entry.status ? ownedElement(entry.status) : undefined;
    if (!region || (entry.status && !element) || !observer || (element && presentationStatuses.has(element))) {
      dispatch("myelin:presentation-fallback", { attachment: entry.name, renderer: "css", reason: "ownership-unavailable" });
      return;
    }
    const runtime = {
      name: entry.name,
      region,
      regionSource: region.dataset.myelinSource,
      id: entry.name + ":" + manifest.digest.slice(-16),
      sequence: 0,
      acknowledged: true,
      ready: false,
      running: false,
      visible: true,
      failed: false,
      pointer: { x: .72, y: .24 },
      lastFrame: 0,
      frame: 0,
      pending: new Map(),
      inboundRate: { started: Date.now(), count: 0 },
      outboundRate: { started: Date.now(), count: 0 },
    };
    if (element) {
      runtime.status = {
        element,
        source: element.dataset.myelinSource,
        content: element.textContent,
        value: undefined,
        isCurrent: () => {
          synchronize();
          return !destroyed && !runtime.destroying && presentationStatuses.get(element) === runtime.status;
        },
      };
      presentationStatuses.set(element, runtime.status);
    }
    runtime.destroy = () => {
      if (runtime.destroying) return;
      runtime.destroying = true;
      runtime.running = false;
      if (runtime.frame) cancelAnimationFrame(runtime.frame);
      runtime.frame = 0;
      clearTimeout(runtime.initializationTimeout);
      clearTimeout(runtime.renderTimeout);
      runtime.observer?.disconnect();
      runtime.cleanupListeners?.();
      if (runtime.status && presentationStatuses.get(element) === runtime.status) {
        presentationStatuses.delete(element);
        if (element.textContent !== runtime.status.content) element.textContent = runtime.status.content;
      }
      syncRootState();
      if (runtime.destroyWorker) runtime.destroyWorker();
      else runtimes.delete(entry.name);
    };
    runtimes.set(entry.name, runtime);
    synchronize();
    syncRootState();
    const reduced = attachmentMotion ? { matches: attachmentMotion.systemReduced() }
      : globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: false };
    const saveData = navigator.connection?.saveData === true;
    const lowCapability = typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 2;
    const forced = /(?:^|[?&])myelin-presentation=(webgl|css)(?:&|$)/u.exec(document.location?.search ?? "")?.[1];
    const conformanceTokenMatch = /(?:^|[?&])myelin-conformance-token=([a-f0-9]{64})(?:&|$)/u.exec(document.location?.search ?? "");
    const conformanceToken = conformanceTokenMatch?.[1];
    const conformance = forced === "webgl"
      && typeof globalThis.__MYELIN_VISUAL_HARNESS__ === "object"
      && globalThis.__MYELIN_VISUAL_HARNESS__?.protocol === "myelin-visual-harness/1"
      && typeof conformanceToken === "string"
      && conformanceToken.length >= 32
      && conformanceToken === globalThis.__MYELIN_VISUAL_HARNESS__?.token
      ? Object.freeze({
          time: Number(globalThis.__MYELIN_VISUAL_HARNESS__?.frameTime) || 1250,
          pointer: Object.freeze({ x: .72, y: .24 }),
        })
      : undefined;
    runtime.conformance = conformance;
    if (root?.dataset) root.dataset.myelinPresentationState = "initializing";
    const motionEnabled = attachmentMotion ? attachmentMotion.allowed() : !reduced.matches || document.documentElement.classList.contains("myelin-motion-enabled");
    let chain = [...entry.contract.fallback];
    if (forced === "webgl") chain = chain.filter((value) => value !== "webgpu");
    if (forced === "css") chain = ["css"];
    if (!motionEnabled || saveData || lowCapability) chain = ["css"];
    if (chain[0] === "css" || typeof Worker !== "function" || typeof HTMLCanvasElement === "undefined"
      || typeof HTMLCanvasElement.prototype.transferControlToOffscreen !== "function") {
      fallback(entry, runtime, "css");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.dataset.myelinAttachment = entry.name;
    canvas.setAttribute("aria-hidden", "true");
    canvas.setAttribute("role", "presentation");
    document.body.prepend(canvas);
    runtime.canvas = canvas;
    const mobile = matchMedia("(pointer: coarse)").matches || Math.min(innerWidth, innerHeight) < 720;
    const maxDpr = mobile ? entry.limits.maxDprMobile : entry.limits.maxDprDesktop;
    const frameInterval = 1000 / (mobile ? entry.limits.maxFpsMobile : entry.limits.maxFpsDesktop);
    const size = () => {
      const dpr = clamp(devicePixelRatio || 1, 1, maxDpr);
      const scale = Math.min(1, Math.sqrt(entry.limits.maxCssPixels / Math.max(1, innerWidth * innerHeight * dpr * dpr)));
      return {
        width: Math.max(1, Math.floor(innerWidth * dpr * scale)),
        height: Math.max(1, Math.floor(innerHeight * dpr * scale)),
        cssWidth: Math.max(1, innerWidth),
        cssHeight: Math.max(1, innerHeight),
        dpr,
      };
    };
    const initialViewport = size();
    canvas.width = initialViewport.width;
    canvas.height = initialViewport.height;
    canvas.dataset.myelinPixelWidth = String(initialViewport.width);
    canvas.dataset.myelinPixelHeight = String(initialViewport.height);
    canvas.dataset.myelinDpr = String(initialViewport.dpr);
    const offscreen = canvas.transferControlToOffscreen();
    const workerUrl = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
    let worker;
    try {
      worker = new Worker(workerUrl, {
        type: "module",
        name: "myelin:" + entry.name,
        credentials: "omit",
      });
    } finally {
      URL.revokeObjectURL(workerUrl);
    }
    runtime.worker = worker;
    const withinBudget = (rate, bytes) => {
      const now = Date.now();
      if (now - rate.started >= 1000) {
        rate.started = now;
        rate.count = 0;
      }
      rate.count += 1;
      return rate.count <= entry.limits.maxMessagesPerSecond && bytes <= entry.limits.maxMessageBytes;
    };
    const send = (type, detail = {}, transfer = []) => {
      if (runtime.failed) return;
      const message = { protocol: "myelin-presentation/1", attachmentId: runtime.id, sequence: ++runtime.sequence, type, ...detail };
      const bytes = JSON.stringify({ ...message, canvas: undefined, source: undefined }).length;
      if (!withinBudget(runtime.outboundRate, bytes) || runtime.pending.size >= 16) return fallback(entry, runtime, "protocol");
      runtime.pending.set(message.sequence, type);
      worker.postMessage(message, transfer);
      return message.sequence;
    };
    const resize = () => {
      if (!runtime.ready || runtime.destroying) return;
      const viewport = size();
      canvas.dataset.myelinPixelWidth = String(viewport.width);
      canvas.dataset.myelinPixelHeight = String(viewport.height);
      canvas.dataset.myelinDpr = String(viewport.dpr);
      send("resize", { input: viewport });
    };
    const loop = (time) => {
      runtime.frame = 0;
      if (!runtime.running || runtime.failed || runtime.destroying || document.hidden || !runtime.visible || (attachmentMotion && !attachmentMotion.allowed())) return;
      if (runtime.acknowledged && time - runtime.lastFrame >= frameInterval) {
        runtime.acknowledged = false;
        runtime.lastFrame = time;
        const sequence = send("render", { input: {
          time: runtime.conformance?.time ?? Math.round(time),
          pointer: runtime.conformance?.pointer ?? { x: clamp(runtime.pointer.x, 0, 1), y: clamp(runtime.pointer.y, 0, 1) },
          viewport: size(),
          visibility: "visible",
          motion: (attachmentMotion ? attachmentMotion.allowed() : motionEnabled) ? "full" : "reduced",
          dataSaving: saveData,
          capability: { webgpu: Boolean(navigator.gpu), webgl: true },
        } });
        runtime.renderTimeout = setTimeout(() => {
          if (!runtime.acknowledged && runtime.pending.get(sequence) === "render") fallback(entry, runtime, "render-timeout");
        }, entry.limits.renderTimeoutMs);
      }
      runtime.frame = requestAnimationFrame(loop);
    };
    const start = () => {
      if (!runtime.ready || runtime.failed || runtime.destroying || runtime.running || document.hidden || !runtime.visible || (attachmentMotion && !attachmentMotion.allowed())) return;
      runtime.running = true;
      send("resume");
      runtime.frame = requestAnimationFrame(loop);
    };
    const stop = () => {
      if (!runtime.running) return;
      runtime.running = false;
      if (runtime.frame) cancelAnimationFrame(runtime.frame);
      runtime.frame = 0;
      send("pause");
    };
    worker.addEventListener("message", (event) => {
      synchronize();
      if (runtime.destroying && event.data?.type !== "destroyed") return;
      if (runtime.failed || runtime.destroyed) return;
      const message = event.data;
      let bytes;
      try {
        bytes = JSON.stringify(message).length;
      } catch {
        return fallback(entry, runtime, "protocol");
      }
      if (!message || message.protocol !== "myelin-presentation/1" || message.attachmentId !== runtime.id
        || !Number.isSafeInteger(message.sequence) || !withinBudget(runtime.inboundRate, bytes)) return fallback(entry, runtime, "protocol");
      const allowedKeys = new Set([
        "protocol", "attachmentId", "sequence", "type", "renderer", "code", "frameDigest", "paintedPixels",
      ]);
      if (Object.keys(message).some((key) => !allowedKeys.has(key))
        || (message.renderer !== undefined && typeof message.renderer !== "string")
        || (message.code !== undefined && typeof message.code !== "string")
        || (message.frameDigest !== undefined && !/^sha256:[a-f0-9]{64}$/u.test(message.frameDigest))
        || (message.paintedPixels !== undefined && (!Number.isSafeInteger(message.paintedPixels) || message.paintedPixels < 0))) {
        return fallback(entry, runtime, "protocol");
      }
      const pendingType = runtime.pending.get(message.sequence);
      if (!pendingType) return fallback(entry, runtime, "protocol");
      const expected = pendingType === "initialize" ? ["ready", "failure"]
        : pendingType === "destroy" ? ["destroyed", "failure"] : ["ack", "failure"];
      if (!expected.includes(message.type)) return fallback(entry, runtime, "protocol");
      runtime.pending.delete(message.sequence);
      if (pendingType === "initialize") clearTimeout(runtime.initializationTimeout);
      if (pendingType === "render") {
        clearTimeout(runtime.renderTimeout);
        runtime.acknowledged = true;
        runtime.renderedFrames = (runtime.renderedFrames ?? 0) + 1;
        runtime.frameDigest = message.frameDigest;
        runtime.paintedPixels = message.paintedPixels;
        if (canvas.dataset) {
          canvas.dataset.myelinPresentationState = "stable-frame";
          canvas.dataset.myelinPresentationFrame = String(runtime.renderedFrames);
          if (message.frameDigest) canvas.dataset.myelinFrameDigest = message.frameDigest;
          if (message.paintedPixels !== undefined) canvas.dataset.myelinPaintedPixels = String(message.paintedPixels);
        }
        syncRootState();
        document.dispatchEvent(new CustomEvent("myelin:presentation-frame", {
          detail: { attachment: entry.name, renderer: message.renderer ?? root?.dataset?.myelinPresentationRenderer, frame: runtime.renderedFrames },
        }));
        if (runtime.conformance) stop();
      }
      if (message.type === "failure") return fallback(entry, runtime, "worker-failure", message.code);
      if (message.type === "destroyed") {
        runtime.destroyResolve?.();
        return;
      }
      if (message.type === "ready") {
        if (!chain.includes(message.renderer) || message.renderer === "css") return fallback(entry, runtime, "protocol");
        runtime.ready = true;
        const statusLabel = entry.contract.statusLabels?.[message.renderer];
        if (canvas.dataset) {
          canvas.dataset.myelinPresentationState = "ready";
          canvas.dataset.myelinPresentationRenderer = statusLabel ?? message.renderer;
          canvas.dataset.myelinPresentationRendererId = message.renderer;
        }
        if (root.dataset && manifest.entries.length === 1) {
          root.dataset.myelinPresentationRenderer = statusLabel ?? message.renderer;
          root.dataset.myelinPresentationRendererId = message.renderer;
        }
        syncRootState();
        if (statusLabel) safeStatus(runtime, statusLabel);
        resize();
        start();
      }
    });
    worker.addEventListener("error", () => fallback(entry, runtime, "worker-crash"));
    worker.addEventListener("messageerror", () => fallback(entry, runtime, "protocol"));
    runtime.initializationTimeout = setTimeout(() => fallback(entry, runtime, "initialization-timeout"), entry.limits.initializationTimeoutMs);
    send("initialize", {
      canvas: offscreen,
      source: entry.implementation.runtimeSource,
      integrity: entry.implementation.integrity,
      exportName: entry.implementation.export,
      fallback: chain.filter((value) => value !== "css"),
      resources: entry.resources,
      limits: entry.limits,
      conformance: Boolean(runtime.conformance),
    }, [offscreen]);
    const pointer = (event) => {
      runtime.pointer.x += (clamp(event.clientX / Math.max(1, innerWidth), 0, 1) - runtime.pointer.x) * .28;
      runtime.pointer.y += (1 - clamp(event.clientY / Math.max(1, innerHeight), 0, 1) - runtime.pointer.y) * .28;
    };
    const visibility = () => document.hidden ? stop() : start();
    const unsubscribeMotion = attachmentMotion?.subscribe({
      update: () => attachmentMotion.allowed() ? start() : stop(),
      stop,
      terminate: () => {
        try { runtime.destroy(); } finally { worker.terminate(); }
      },
    });
    globalThis.addEventListener?.("pointermove", pointer, { passive: true });
    globalThis.addEventListener?.("resize", resize, { passive: true });
    document.addEventListener("visibilitychange", visibility);
    runtime.cleanupListeners = () => {
      globalThis.removeEventListener?.("pointermove", pointer);
      globalThis.removeEventListener?.("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      unsubscribeMotion?.();
    };
    runtime.observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([record]) => {
      runtime.visible = Boolean(record?.isIntersecting);
      runtime.visible ? start() : stop();
    }, { threshold: 0 }) : undefined;
    runtime.observer?.observe(region);
    runtime.destroyWorker = () => {
      const finalize = () => {
        if (runtime.destroyed) return;
        runtime.destroyed = true;
        clearTimeout(runtime.destroyTimeout);
        worker.terminate();
        canvas.remove();
        runtimes.delete(entry.name);
        syncRootState();
      };
      runtime.destroyResolve = finalize;
      const sequence = send("destroy");
      if (!sequence) return finalize();
      runtime.destroyTimeout = setTimeout(finalize, Math.max(100, entry.limits.renderTimeoutMs));
    };
  };
  for (const entry of manifest.entries) initialize(entry);
  presentationCleanups.add(() => {
    stopped = true;
    observer?.disconnect();
    for (const runtime of [...runtimes.values()]) runtime.destroy();
    root.classList.remove("myelin-attachment-active");
  });
})();
`;
}

const requiredLifecycle = ["initialize", "resize", "render", "pause", "resume", "destroy"];
const allowedInputs = new Set(["viewport", "pointer", "time", "visibility", "motion", "data-saving", "capability"]);
const allowedFallback = new Set(["webgpu", "webgl", "css"]);
const forbiddenImplementationSource = /\b(?:document|window|globalThis|self|Date|performance|crypto|localStorage|sessionStorage|indexedDB|caches|cookieStore|fetch|XMLHttpRequest|WebSocket|WebSocketStream|WebTransport|RTCPeerConnection|EventSource|BroadcastChannel|Worker|SharedWorker|importScripts|postMessage|onmessage|eval|Function|Proxy|Reflect|constructor|__proto__|import)\b|\bMath\s*(?:\.\s*random|\[\s*["']random["']\s*\])|\bObject\s*\.\s*(?:getPrototypeOf|setPrototypeOf|defineProperty|defineProperties)\b|\bnavigator\s*\.\s*(?:storage|locks|serviceWorker|clipboard)\b|(?:\bexport\b[^;]*\bfrom\b)|(?:https?:|data:|blob:)/u;

export function presentationAttachmentDigest(
  modulePath: string,
  declaration: PresentationAttachmentDeclaration,
): string {
  return hashValue({
    module: modulePath,
    name: declaration.name,
    kind: declaration.kind,
    region: declaration.region,
    status: declaration.status ?? null,
    profile: declaration.profile,
    inputs: declaration.inputs,
    lifecycle: declaration.lifecycle,
    fallback: declaration.fallback,
    limitsProfile: declaration.limitsProfile,
    accessibility: declaration.accessibility,
    resourceProfile: declaration.resourceProfile,
  });
}

export async function preparePresentationAttachments(
  project: MyelinProject,
  config: MyelinConfig,
  target: TargetConfig,
  root: string,
  configFile = "myelin.config",
): Promise<PreparedPresentationAttachments> {
  if (project.entry.languageVersion !== "0.7") return { diagnostics: [], files: [] };
  const diagnostics: Diagnostic[] = [];
  const declarations = [...project.documents.entries()].flatMap(([modulePath, document]) =>
    document.presentationAttachments.map((declaration) => ({ modulePath, declaration })));
  const names = new Set<string>();
  const entries: PresentationAttachmentManifestEntry[] = [];
  const files: GeneratedFile[] = [];

  for (const { modulePath, declaration } of declarations) {
    validateDeclaration(declaration, diagnostics);
    if (names.has(declaration.name)) {
      diagnostics.push(errorDiagnostic("MYL7010", `Presentation attachment \`${declaration.name}\` must have a unique project identity.`, declaration.nameSpan));
      continue;
    }
    names.add(declaration.name);
    const profile = config.presentation?.profiles[declaration.profile];
    const binding = config.presentation?.bindings[declaration.name];
    const limits = config.presentation?.limits[declaration.limitsProfile];
    const resources = config.presentation?.resources[declaration.resourceProfile];
    if (!profile || !binding || !limits || !resources) {
      diagnostics.push(errorDiagnostic(
        "MYL7011",
        `Attachment \`${declaration.name}\` requires trusted profile \`${declaration.profile}\`, limits \`${declaration.limitsProfile}\`, resources \`${declaration.resourceProfile}\`, and an exact binding in ${configFile}.`,
        declaration.span,
      ));
      continue;
    }
    if (!profileMatches(profile, declaration) || binding.profile !== declaration.profile) {
      diagnostics.push(errorDiagnostic("MYL7012", `Trusted attachment profile \`${declaration.profile}\` does not exactly match the product contract.`, declaration.profileSpan));
      continue;
    }
    const digest = presentationAttachmentDigest(modulePath, declaration);
    if (binding.contract.module !== modulePath
      || binding.contract.name !== declaration.name
      || binding.contract.digest !== digest) {
      diagnostics.push(errorDiagnostic(
        "MYL7013",
        `Attachment binding \`${declaration.name}\` has a stale or substituted contract identity; expected \`${modulePath}#${declaration.name}\` with digest \`${digest}\`.`,
        declaration.span,
      ));
      continue;
    }
    if (JSON.stringify(binding.implementation.toolchain) !== JSON.stringify(presentationAttachmentToolchainIdentity())) {
      diagnostics.push(errorDiagnostic(
        "MYL7020",
        `Attachment binding \`${declaration.name}\` has a stale or substituted toolchain build identity.`,
        declaration.span,
      ));
      continue;
    }
    validateLimits(limits, declaration, diagnostics);
    if (!resources.allowed.includes("offscreen-canvas") || !resources.allowed.includes("animation-frame")) {
      diagnostics.push(errorDiagnostic("MYL7014", `Resource profile \`${declaration.resourceProfile}\` must explicitly allow offscreen-canvas and animation-frame.`, declaration.resourcesSpan));
      continue;
    }
    const loaded = await loadImplementation(root, binding, declaration, diagnostics);
    if (!loaded) continue;
    const emittedModule = `attachments/${safeArtifactName(declaration.name)}-${loaded.digestHex.slice(0, 16)}.mjs`;
    files.push({ path: emittedModule, content: loaded.source });
    entries.push({
      name: declaration.name,
      region: declaration.region,
      ...(declaration.status ? { status: declaration.status } : {}),
      declarationDigest: digest,
      profile: declaration.profile,
      contract: {
        kind: declaration.kind,
        inputs: declaration.inputs,
        lifecycle: declaration.lifecycle,
        fallback: declaration.fallback,
        limitsProfile: declaration.limitsProfile,
        accessibility: declaration.accessibility,
        resourceProfile: declaration.resourceProfile,
        ...(profile.statusLabels ? { statusLabels: { ...profile.statusLabels } } : {}),
      },
      limits,
      resources: [...resources.allowed],
      implementation: {
        module: publicModuleIdentity(binding.implementation.module),
        export: binding.implementation.export,
        integrity: binding.implementation.integrity,
        toolchain: binding.implementation.toolchain,
        emittedModule,
        runtimeSource: loaded.source,
      },
    });
  }

  for (const name of Object.keys(config.presentation?.bindings ?? {})) {
    if (!names.has(name)) diagnostics.push(errorDiagnostic("MYL7015", `Configured attachment binding \`${name}\` is ambient presentation authority not requested by source.`));
  }
  const ordered = sortProjectDiagnostics(diagnostics);
  if (ordered.some((diagnostic) => diagnostic.severity === "error")) return { diagnostics: ordered, files: [] };
  const publicEntries = entries.map((entry) => publicPresentationAttachmentManifest({
    version: 1,
    target: { id: target.id, type: target.type },
    projectGraphDigest: project.graph.hash,
    isolation: "dedicated-module-worker-offscreen-canvas",
    entries: [entry],
    digest: "",
  })!.entries[0]!);
  const base = {
    version: 1 as const,
    target: { id: target.id, type: target.type },
    projectGraphDigest: project.graph.hash,
    isolation: "dedicated-module-worker-offscreen-canvas" as const,
    entries: publicEntries.sort((left, right) => left.name.localeCompare(right.name)),
  };
  const publicManifest = { ...base, digest: hashValue(base) };
  const sourceByName = new Map(entries.map((entry) => [entry.name, entry.implementation.runtimeSource]));
  const manifest: PresentationAttachmentManifest = {
    ...publicManifest,
    entries: publicManifest.entries.map((entry) => ({
      ...entry,
      implementation: {
        ...entry.implementation,
        runtimeSource: sourceByName.get(entry.name),
      },
    })),
  };
  files.push(
    { path: "myelin.attachments.json", content: `${JSON.stringify(publicManifest, null, 2)}\n` },
    { path: "myelin-attachment-worker.js", content: renderAttachmentWorker() },
  );
  return { diagnostics: ordered, manifest, files };
}

function validateDeclaration(declaration: PresentationAttachmentDeclaration, diagnostics: Diagnostic[]): void {
  if (declaration.kind !== "decorative-canvas") diagnostics.push(errorDiagnostic("MYL7003", "The first presentation slice supports only `decorative-canvas` attachments.", declaration.span));
  if (declaration.accessibility !== "hidden") diagnostics.push(errorDiagnostic("MYL7004", "Decorative canvas attachments must be accessibility-hidden and cannot carry meaning.", declaration.span));
  if (new Set(declaration.inputs).size !== declaration.inputs.length || declaration.inputs.some((input) => !allowedInputs.has(input))) {
    diagnostics.push(errorDiagnostic("MYL7005", "Attachment inputs must be unique members of the closed typed input set.", declaration.span));
  }
  if (requiredLifecycle.some((phase) => !declaration.lifecycle.includes(phase as never))
    || declaration.lifecycle.length !== requiredLifecycle.length) {
    diagnostics.push(errorDiagnostic("MYL7006", `Attachment lifecycle must be exactly ${requiredLifecycle.join(", ")}.`, declaration.span));
  }
  if (new Set(declaration.fallback).size !== declaration.fallback.length
    || declaration.fallback.some((fallback) => !allowedFallback.has(fallback))
    || !declaration.fallback.includes("css")
    || declaration.fallback.at(-1) !== "css") {
    diagnostics.push(errorDiagnostic("MYL7007", "Attachment fallback must be a unique deterministic chain ending in `css`.", declaration.span));
  }
}

function profileMatches(profile: PresentationAttachmentProfileConfig, declaration: PresentationAttachmentDeclaration): boolean {
  return profile.kind === declaration.kind
    && profile.limitsProfile === declaration.limitsProfile
    && profile.accessibility === declaration.accessibility
    && profile.resourceProfile === declaration.resourceProfile
    && JSON.stringify(profile.inputs) === JSON.stringify(declaration.inputs)
    && JSON.stringify(profile.lifecycle) === JSON.stringify(declaration.lifecycle)
    && JSON.stringify(profile.fallback) === JSON.stringify(declaration.fallback);
}

function validateLimits(
  limits: PresentationAttachmentLimitsConfig,
  declaration: PresentationAttachmentDeclaration,
  diagnostics: Diagnostic[],
): void {
  const valid = Number.isInteger(limits.maxCssPixels) && limits.maxCssPixels >= 1 && limits.maxCssPixels <= 8_294_400
    && limits.maxDprDesktop > 0 && limits.maxDprDesktop <= 2
    && limits.maxDprMobile > 0 && limits.maxDprMobile <= limits.maxDprDesktop
    && Number.isInteger(limits.maxFpsDesktop) && limits.maxFpsDesktop >= 1 && limits.maxFpsDesktop <= 60
    && Number.isInteger(limits.maxFpsMobile) && limits.maxFpsMobile >= 1 && limits.maxFpsMobile <= 30
    && Number.isInteger(limits.initializationTimeoutMs) && limits.initializationTimeoutMs >= 100 && limits.initializationTimeoutMs <= 10_000
    && Number.isInteger(limits.renderTimeoutMs) && limits.renderTimeoutMs >= 16 && limits.renderTimeoutMs <= 2_000
    && Number.isInteger(limits.maxMessagesPerSecond) && limits.maxMessagesPerSecond >= 1 && limits.maxMessagesPerSecond <= 240
    && Number.isInteger(limits.maxMessageBytes) && limits.maxMessageBytes >= 256 && limits.maxMessageBytes <= 16_384;
  if (!valid) diagnostics.push(errorDiagnostic("MYL7016", `Attachment limits profile \`${declaration.limitsProfile}\` exceeds compiler hard ceilings.`, declaration.limitsSpan));
}

async function loadImplementation(
  root: string,
  binding: PresentationAttachmentBindingConfig,
  declaration: PresentationAttachmentDeclaration,
  diagnostics: Diagnostic[],
): Promise<{ source: string; digestHex: string } | undefined> {
  const modulePath = binding.implementation.module;
  if (!isPortablePath(modulePath)) {
    diagnostics.push(errorDiagnostic("MYL7017", "Attachment implementation modules must be portable project-relative paths without traversal.", declaration.span));
    return undefined;
  }
  const projectRoot = await realpath(root);
  const absolute = path.resolve(projectRoot, modulePath);
  let resolved: string;
  try {
    resolved = await realpath(absolute);
  } catch {
    diagnostics.push(errorDiagnostic("MYL7018", `Attachment implementation for \`${declaration.name}\` is missing.`, declaration.span));
    return undefined;
  }
  if (resolved !== projectRoot && !resolved.startsWith(`${projectRoot}${path.sep}`)) {
    diagnostics.push(errorDiagnostic("MYL7017", "Attachment implementation resolves outside the project root or through a disallowed symlink.", declaration.span));
    return undefined;
  }
  const source = await readFile(resolved, "utf8");
  if (Buffer.byteLength(source, "utf8") > 262_144) {
    diagnostics.push(errorDiagnostic("MYL7021", `Attachment implementation for \`${declaration.name}\` exceeds the 256 KiB compiler ceiling.`, declaration.span));
    return undefined;
  }
  const digest = createHash("sha256").update(source).digest();
  const integrity = `sha256-${digest.toString("base64")}`;
  if (integrity !== binding.implementation.integrity) {
    diagnostics.push(errorDiagnostic("MYL7013", `Attachment implementation bytes for \`${declaration.name}\` are stale or substituted; expected ${binding.implementation.integrity}.`, declaration.span));
    return undefined;
  }
  const normalizedSource = stripJavaScriptComments(source);
  if (!normalizedSource || forbiddenImplementationSource.test(normalizedSource)) {
    diagnostics.push(errorDiagnostic(
      "MYL7019",
      `Attachment implementation \`${declaration.name}\` requests ambient globals, messaging, imports, or URLs outside the isolated drawing contract.`,
      declaration.span,
    ));
    return undefined;
  }

  function stripJavaScriptComments(source: string): string | undefined {
    let result = "";
    let quote = "";
    for (let index = 0; index < source.length; index += 1) {
      const character = source[index]!;
      const next = source[index + 1];
      if (quote) {
        result += character;
        if (character === "\\") {
          if (next !== undefined) result += source[++index]!;
        } else if (character === quote) {
          quote = "";
        }
        continue;
      }
      if (character === '"' || character === "'") {
        quote = character;
        result += character;
        continue;
      }
      if (character === "/" && next === "/") {
        result += "  ";
        index += 2;
        while (index < source.length && source[index] !== "\n") {
          result += " ";
          index += 1;
        }
        if (index < source.length) result += "\n";
        continue;
      }
      if (character === "/" && next === "*") {
        result += "  ";
        index += 2;
        let closed = false;
        while (index < source.length) {
          if (source[index] === "*" && source[index + 1] === "/") {
            result += "  ";
            index += 1;
            closed = true;
            break;
          }
          result += source[index] === "\n" ? "\n" : " ";
          index += 1;
        }
        if (!closed) return undefined;
        continue;
      }
      result += character;
    }
    return quote ? undefined : result;
  }
  return { source, digestHex: digest.toString("hex") };
}

function isPortablePath(value: string): boolean {
  return value.length > 0 && !path.isAbsolute(value) && !value.includes("\\") && !value.split("/").includes("..");
}

function publicModuleIdentity(value: string): string {
  return `project:${createHash("sha256").update(value).digest("hex").slice(0, 16)}`;
}

function safeArtifactName(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/gu, "-");
}

function renderAttachmentWorker(): string {
  return `const workerGlobal = self;
const sendMessage = workerGlobal.postMessage.bind(workerGlobal);
const closeWorker = workerGlobal.close.bind(workerGlobal);
const addWorkerListener = workerGlobal.addEventListener.bind(workerGlobal);
const now = Date.now.bind(Date);
const stringify = JSON.stringify.bind(JSON);
const subtleDigest = workerGlobal.crypto.subtle.digest.bind(workerGlobal.crypto.subtle);
const createObjectURL = URL.createObjectURL.bind(URL);
const revokeObjectURL = URL.revokeObjectURL.bind(URL);
const BlobConstructor = Blob;
const TextEncoderConstructor = TextEncoder;
const OffscreenCanvasConstructor = OffscreenCanvas;
const createBitmap = createImageBitmap;
const safeDefine = Object.defineProperty.bind(Object);
const safeGetPrototypeOf = Object.getPrototypeOf.bind(Object);
const safeKeys = Object.keys.bind(Object);
const safeSet = Set;
const safeError = Error;
let hardeningFailure = "";
const hardenProperty = (object, name) => {
  if (!object) return;
  try {
    safeDefine(object, name, { value: undefined, writable: false, configurable: false });
  } catch {
    if (object[name] !== undefined && !hardeningFailure) hardeningFailure = name;
  }
};
const hardenChain = (name) => {
  let object = workerGlobal;
  while (object) {
    if (name in object) hardenProperty(object, name);
    object = safeGetPrototypeOf(object);
  }
};
const blockedGlobals = [
  "fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebTransport", "RTCPeerConnection",
  "EventSource", "BroadcastChannel", "Worker", "SharedWorker", "indexedDB", "caches", "cookieStore",
  "importScripts", "postMessage", "onmessage", "removeEventListener",
];
let attachmentId;
let host;
let surface;
let lastSequence = -1;
let limits;
let conformance = false;
let rateStarted = now();
let messageCount = 0;
const allowedTypes = new safeSet(["initialize", "resize", "render", "pause", "resume", "destroy"]);
const reply = (type, sequence, detail = {}) => sendMessage({ protocol: "myelin-presentation/1", attachmentId, type, sequence, ...detail });
const base64 = (bytes) => {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value);
};
addWorkerListener("message", async (event) => {
  event.stopImmediatePropagation();
  const message = event.data;
  const timestamp = now();
  if (timestamp - rateStarted >= 1000) {
    rateStarted = timestamp;
    messageCount = 0;
  }
  messageCount += 1;
  let bytes;
  try { bytes = stringify({ ...message, canvas: undefined, source: undefined }).length; } catch { return; }
  if (messageCount > (limits?.maxMessagesPerSecond ?? 240) || bytes > (limits?.maxMessageBytes ?? 16384)) return;
  if (!message || message.protocol !== "myelin-presentation/1" || typeof message.attachmentId !== "string"
    || !Number.isSafeInteger(message.sequence) || message.sequence <= lastSequence || !allowedTypes.has(message.type)) return;
  if (attachmentId && attachmentId !== message.attachmentId) return;
  attachmentId = message.attachmentId;
  lastSequence = message.sequence;
  try {
    if (message.type === "initialize") {
      if (host) throw new Error("already-initialized");
      for (const name of blockedGlobals) hardenChain(name);
      for (const name of ["Date", "performance", "crypto"]) hardenChain(name);
      hardenProperty(Math, "random");
      for (const name of ["storage", "locks", "serviceWorker", "clipboard"]) {
        let object = workerGlobal.navigator;
        while (object) {
          if (name in object) hardenProperty(object, name);
          object = safeGetPrototypeOf(object);
        }
      }
      if (hardeningFailure) throw new safeError("worker-hardening-" + hardeningFailure);
      limits = message.limits;
      conformance = message.conformance === true;
      surface = message.canvas;
      if (typeof message.source !== "string" || message.source.length > 262144
        || typeof message.integrity !== "string" || !/^sha256-[A-Za-z0-9+/]{43}=$/.test(message.integrity)) {
        throw new safeError("invalid-module-identity");
      }
      const digest = new Uint8Array(await subtleDigest("SHA-256", new TextEncoderConstructor().encode(message.source)));
      if ("sha256-" + base64(digest) !== message.integrity) throw new safeError("module-integrity-failure");
      const moduleUrl = createObjectURL(new BlobConstructor([message.source], { type: "text/javascript" }));
      let implementation;
      try {
        implementation = await import(moduleUrl);
      } finally {
        revokeObjectURL(moduleUrl);
      }
      const factory = implementation[message.exportName];
      if (typeof factory !== "function") throw new Error("missing-factory");
      host = await factory({
        canvas: message.canvas,
        fallback: message.fallback,
        resources: message.resources,
        limits: message.limits,
      });
      if (!host || typeof host.renderer !== "string" || !message.fallback.includes(host.renderer)
        || !["resize", "render", "pause", "resume", "destroy"].every((method) => typeof host[method] === "function")) {
        throw new Error("invalid-host-contract");
      }
      reply("ready", message.sequence, { renderer: host.renderer });
      return;
    }
    if (!host) throw new Error("not-initialized");
    if (message.type === "render") {
      await host.render(message.input);
      let frameEvidence = {};
      if (conformance && surface) {
        const bitmap = await createBitmap(surface);
        const sampleWidth = Math.max(1, Math.min(256, bitmap.width));
        const sampleHeight = Math.max(1, Math.min(256, bitmap.height));
        const sampleSurface = new OffscreenCanvasConstructor(sampleWidth, sampleHeight);
        const context = sampleSurface.getContext("2d", { willReadFrequently: true });
        if (!context) throw new safeError("frame-evidence-unavailable");
        context.drawImage(bitmap, 0, 0, sampleWidth, sampleHeight);
        bitmap.close();
        const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data;
        const frameHash = new Uint8Array(await subtleDigest("SHA-256", pixels));
        let paintedPixels = 0;
        for (let offset = 0; offset < pixels.length; offset += 4) {
          if (pixels[offset + 3] > 0 && (pixels[offset] > 0 || pixels[offset + 1] > 0 || pixels[offset + 2] > 0)) {
            paintedPixels += 1;
          }
        }
        frameEvidence = { frameDigest: "sha256:" + [...frameHash].map((byte) => byte.toString(16).padStart(2, "0")).join(""), paintedPixels };
      }
      reply("ack", message.sequence, frameEvidence);
      return;
    }
    else if (message.type === "resize") {
      if (surface && Number.isInteger(message.input?.width) && Number.isInteger(message.input?.height)) {
        surface.width = message.input.width;
        surface.height = message.input.height;
      }
      await host.resize(message.input);
    }
    else if (message.type === "pause") await host.pause();
    else if (message.type === "resume") await host.resume();
    else if (message.type === "destroy") {
      await host.destroy();
      host = undefined;
      surface = undefined;
      reply("destroyed", message.sequence);
      closeWorker();
      return;
    }
    reply("ack", message.sequence);
  } catch (error) {
    try { await host?.destroy?.(); } catch {}
    host = undefined;
    reply("failure", message.sequence, { code: String(error?.message ?? "attachment-failure").slice(0, 80).replace(/[^a-z0-9_-]/gi, "-") });
  }
}, { capture: true });
`;
}
