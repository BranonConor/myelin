import path from "node:path";
import { compilerIdentity } from "../compiler.js";
import { neutralEffects, neutralPresentationManifest, neutralProperties, renderNeutralCss } from "../neutral-presentation.js";
import {
  serializeCapabilityManifest,
  type CapabilityManifest,
} from "../capability-checker.js";
import type { VanillaTargetConfig } from "../config.js";
import { hashValue } from "../hash.js";
import { accessibleClipboard, accessibleMotion } from "../accessible-controls.js";
import { pageMotionSafetyCss } from "./vanilla-motion-runtime.js";
import { evaluateExpression } from "../semantic.js";
import type {
  Expression,
  Literal,
  ResolvedMyelin,
  RuntimeValue,
  StructuralNode,
  UiElement,
} from "../types.js";
import { evaluateInitialState } from "../validate.js";
import { createProjectSourceMap } from "../source-map.js";
import { renderComponentRuntime } from "./vanilla-component-runtime.js";
import { createVanillaPrerender, prerenderProfile } from "./vanilla-prerender.js";
import type { GeneratedFile, TargetBackend } from "./types.js";
import { refuseV2 } from "../resolution/artifact.js";
import {
  publicPresentationAttachmentManifest,
  renderPresentationAttachmentCss,
  renderPresentationAttachmentRuntime,
  type PresentationAttachmentManifest,
} from "../presentation-attachments.js";
import type { AssetManifest } from "../assets.js";

const defaultTokens: Record<string, Literal> = {
  "color.background": "#f7f7f8",
  "color.surface": "#ffffff",
  "color.text": "#1d2433",
  "color.accent": "#3659c9",
  "font.body": "system-ui, sans-serif",
  "font.heading": "system-ui, sans-serif",
  "radius.control": "8px",
  "space.page": "clamp(20px, 5vw, 72px)",
};

const resolutionV2Acceptance = Symbol("resolution-v2-acceptance");

function hasExperiencePolicies(program: ResolvedMyelin): boolean {
  if (program.document.languageVersion === "0.8") {
    const effects = neutralEffects(program);
    return effects.reveal || effects.motion || effects.transitions.length > 0;
  }
  const documents = program.project?.documents.values() ?? [program.document];
  const visit = (nodes: StructuralNode[]): boolean => nodes.some((node) => {
    if (node.nodeKind === "element" && node.properties.some((property) =>
      ["reveal", "transition", "motion", "motionControl"].includes(property.name))) return true;
    return visit(node.children);
  });
  for (const document of documents) {
    if (visit(document.structure) || document.components.some((component) => visit(component.structure))) return true;
  }
  return false;
}

export class VanillaBackend implements TargetBackend<VanillaTargetConfig> {
  readonly type = "vanilla" as const;

  generate(
    program: ResolvedMyelin,
    config: VanillaTargetConfig,
    capabilityManifest?: CapabilityManifest,
    presentationManifest?: PresentationAttachmentManifest,
    assetManifest?: AssetManifest,
    acceptance?: typeof resolutionV2Acceptance,
  ): GeneratedFile[] {
    if (acceptance !== resolutionV2Acceptance
      && (program.document.languageVersion === "0.5"
        || (program.resolution && "artifactVersion" in program.resolution))) refuseV2("generation");
    const tokens = { ...defaultTokens, ...program.tokens };
    const initialState = evaluateInitialState(program.document);
    const motion = accessibleMotion(program.document, program.project?.graph.entry ?? program.document.sourceFile);
    const requestedEffects = program.document.languageVersion === "0.8" ? neutralEffects(program) : undefined;
    const clipboard = [...(program.project?.documents ?? new Map([[program.document.sourceFile, program.document]]))]
      .flatMap(([modulePath, document]) => accessibleClipboard(document, modulePath));
    const prerender = program.document.languageVersion === "0.6" || program.document.languageVersion === "0.7" || program.document.languageVersion === "0.8"
      ? createVanillaPrerender(program, initialState)
      : undefined;
    const initialBody = prerender?.staticHtml ?? (program.document.languageVersion === "0.1"
      ? renderNodes(program.document.structure, createBuildEnvironment(program, initialState))
      : "");
    const css = renderCss(program, tokens, presentationManifest, Boolean(motion));
    const js = renderScript(program, initialState, capabilityManifest, prerender, presentationManifest);
    const inline = config.styling === "inline";
    const csp = createContentSecurityPolicy(capabilityManifest, presentationManifest, inline);
    const html = [
      "<!doctype html>",
      '<html lang="en">',
      "<head>",
      '  <meta charset="utf-8">',
      '  <meta name="viewport" content="width=device-width, initial-scale=1">',
      `  <meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp.value)}">`,
      `  <title>${escapeHtml(program.document.name)}</title>`,
      ...(assetManifest?.favicon && assetManifest.entries[assetManifest.favicon]
        ? [`  <link rel="icon" href="./${escapeHtml(assetManifest.entries[assetManifest.favicon]!.emittedFile)}" type="${assetManifest.entries[assetManifest.favicon]!.mediaType}">`]
        : []),
      inline ? `  <style>\n${indent(css, 4)}\n  </style>` : '  <link rel="stylesheet" href="./styles.css">',
      "</head>",
      "<body>",
      `  <div id="myelin-app" data-myelin-root tabindex="-1"${prerender ? ` data-myelin-prerender="${prerender.profile}" data-myelin-prerender-digest="${prerender.digest}"` : ""}>${initialBody}</div>`,
      `  <script${config.script !== "classic" ? ' type="module"' : ""} src="./app.js"></script>`,
      "</body>",
      "</html>",
      "",
    ].join("\n");
    const semantics = program.document.languageVersion === "0.4" || program.document.languageVersion === "0.6" || program.document.languageVersion === "0.7" || program.document.languageVersion === "0.8"
      ? {
          languageVersion: program.document.languageVersion,
          components: "keyed-runtime",
          slots: "caller-owned-structural-projection",
          events: "committed-fifo-separate-transactions",
          keyedLists: "stable-source-and-key-identity",
          transactions: "queued-atomic-async-phases-one-render",
          invariants: { mode: "enforced", classes: ["static", "always", "after-phase"] },
          behaviorGuards: "enforced",
          asyncRuntime: {
            tasks: "opaque-owned-records",
            adapters: "checker-approved-typed-protocol",
            traces: "metadata-only",
            mockScheduling: "logical-turn-fifo",
          },
          ...(presentationManifest ? {
            presentationAttachments: {
              protocol: "myelin-presentation/1",
              isolation: presentationManifest.isolation,
              ownership: "compiler-owned-surface-inputs-lifecycle-fallback-cleanup",
              implementationAuthority: "csp-contained-hardened-worker-with-attachment-reported-renderer",
              manifestDigest: presentationManifest.digest,
            },
          } : {}),
          browserCapabilities: {
            form: "native-validation-collection-errors-and-focus",
            navigation: "typed-routes-history-focus-and-owner-cancellation",
            storage: "canonical-versioned-browser-storage",
            network: "exact-operation-fetch-with-typed-decoding-and-limits",
            analytics: "enumerated-events-typed-properties-explicit-consent",
            authentication: "trusted-providers-exact-redirects-scopes-and-public-session-shapes",
            payments: "typed-intents-native-confirmation-idempotency-and-redacted-failures",
            files: "user-mediated-open-save-bounded-opaque-handles",
            custom: "registered-policy-exact-adapter-integrity-and-runtime-enforcement",
          },
          structuredConcurrency: {
            latest: "deterministic-supersession-and-stale-result-suppression",
            keyedAll: "typed-stable-key-per-holder",
            explicitCancellation: "owner-scoped-slot-cancellation",
            ownerTeardownCancellation: "synchronous-revocation-with-late-result-suppression",
            timeout: "whole-sequence-deterministic-deadline",
            retry: "bounded-idempotent-fresh-dispatch",
          },
        }
      : program.document.languageVersion === "0.3"
      ? {
          languageVersion: "0.3",
          components: "keyed-runtime",
          slots: "caller-owned-structural-projection",
          events: "committed-fifo-separate-transactions",
          keyedLists: "stable-source-and-key-identity",
          transactions: "atomic-fifo-one-render",
        }
      : program.document.languageVersion === "0.2"
      ? {
          languageVersion: "0.2",
          typedExpressions: true,
          invariants: { mode: "enforced", classes: ["static", "always", "after"] },
          behaviorGuards: "enforced",
          transactions: "atomic-fifo-one-render",
        }
      : {
          languageVersion: "0.1",
          typedExpressions: false,
          invariants: {
            mode: "declarative-only",
            declarations: program.document.invariants.map(({ description, legacyExpression }) => ({ description, expression: legacyExpression })),
          },
          behaviorGuards: "unsupported",
        };
    const files: GeneratedFile[] = [
      { path: "index.html", content: html },
      { path: "app.js", content: js },
      {
        path: "myelin.manifest.json",
        content: `${JSON.stringify({
          generatedBy: compilerIdentity.name,
          sourceHash: program.document.sourceHash,
          compiler: compilerIdentity,
          source: { file: portableSourceName(program.document.sourceFile), hash: program.document.sourceHash },
          project: program.document.project ?? null,
          languageVersion: program.document.languageVersion,
          outputSchema: prerender
            ? { vanilla: 2, prerender: prerender.profile, sourceMap: program.document.languageVersion === "0.8" ? 9 : program.document.languageVersion === "0.7" ? 8 : 7 }
            : { vanilla: 1 },
          semanticSupport: program.document.languageVersion === "0.8" ? "product-operations-and-neutral-typed-presentation" : program.document.languageVersion === "0.7"
            ? "product-operations-and-typed-presentation-attachments"
            : program.document.languageVersion === "0.6"
            ? "product-operations-over-core-browser-capability-adapters"
            : program.document.languageVersion === "0.4"
            ? "core-browser-capability-adapters"
            : program.document.languageVersion === "0.3"
            ? "components-slots-events-keyed-lists"
            : program.document.languageVersion === "0.2" ? "typed-core" : "legacy-core",
          resolutionHash: program.resolution ? hashValue(program.resolution) : null,
          target: config.id,
          targetConfigHash: hashValue({ ...config, languageVersion: program.document.languageVersion }),
          capabilityManifest: capabilityManifest ?? null,
          presentationAttachmentManifest: publicPresentationAttachmentManifest(presentationManifest) ?? null,
          assetManifest: assetManifest ?? null,
          semantics: {
            ...semantics,
            ...(program.document.languageVersion === "0.8" ? { presentation: neutralPresentationManifest(program) } : {}),
            ...(motion || clipboard.length ? { accessibleControls: { profile: "myelin-accessible-controls/1", motion, clipboard } } : {}),
            ...(prerender ? {
              prerender: {
                profile: prerender.profile,
                hydration: "validate-owned-static-projection-then-reconcile",
                mismatch: "fail-closed-visible-event-no-rebuild",
                noJavaScript: prerender.staticHiddenElements.length
                  ? "authored-static-projection-with-hidden-content"
                  : "complete-content-all-tab-panels-visible",
                staticProjection: {
                  content: "initial-state",
                  hiddenElements: prerender.staticHiddenElements,
                  interactions: "require-javascript",
                  ...(motion ? { motion: "static" } : {}),
                  ...(motion || clipboard.length ? { controls: [
                    ...(motion ? [{ id: motion.control.identity, disabled: true, pressed: false }] : []),
                    ...prerender.staticClipboardControls,
                  ] } : {}),
                },
                ownership: "source-entity-and-runtime-instance",
              },
              ...(hasExperiencePolicies(program) ? {
                experience: {
                  ...(!requestedEffects || requestedEffects.reveal ? { reveal: "closed-once-or-repeatable-viewport-policy" } : {}),
                  transitions: requestedEffects?.transitions ?? ["lift", "surface", "selection"],
                  motionPreference: motion ? "system-reduction-wins-with-document-compiler-animation-pause-native-scrolling-preserved" : program.document.languageVersion === "0.8" ? "system-reduction-wins-no-ambient-override" : "system-reduced-motion-with-declared-user-ambient-override",
                  lifecycle: !requestedEffects || requestedEffects.reveal
                    ? "single-owner-observer-listeners-bounded-fallback-visibility-pause-pagehide-cleanup"
                    : motion ? "document-motion-controller-listeners-pagehide-cleanup" : "css-only",
                },
              } : {}),
            } : {}),
            accessibility: ["0.3", "0.4", "0.6", "0.7", "0.8"].includes(program.document.languageVersion)
              ? componentAccessibility(program)
              : program.document.accessibility
              ? { standard: program.document.accessibility.standard ?? null, requirements: program.document.accessibility.requirements }
              : null,
          },
        }, null, 2)}\n`,
      },
      { path: "myelin.sources.json", content: `${JSON.stringify(createSourceMap(program, capabilityManifest), null, 2)}\n` },
    ];
    if (capabilityManifest) {
      files.push({ path: "myelin.capabilities.json", content: serializeCapabilityManifest(capabilityManifest) });
      files.push({
        path: "myelin.authority.json",
        content: `${JSON.stringify({
          version: 1,
          authority: "effective",
          manifestDigest: capabilityManifest.digest,
          capabilities: capabilityManifest.capabilities.map((entry) => ({
            alias: entry.alias,
            contract: entry.contract,
            adapter: entry.adapter,
            operations: entry.operations,
            permissions: entry.permissions.effective,
            sensitivity: entry.sensitivity,
          })),
        }, null, 2)}\n`,
      });
    }
    if (capabilityManifest || presentationManifest) {
      files.push({
        path: "myelin.csp.json",
        content: `${JSON.stringify({
          version: 1,
          authority: "enforced-by-generated-meta-policy",
          directives: csp.directives,
          capabilityManifestDigest: capabilityManifest?.digest ?? null,
          presentationAttachmentManifestDigest: presentationManifest?.digest ?? null,
        }, null, 2)}\n`,
      });
    }
    if (!inline) files.push({ path: "styles.css", content: css });
    return files;
  }
}

function createContentSecurityPolicy(
  capabilityManifest: CapabilityManifest | undefined,
  presentationManifest: PresentationAttachmentManifest | undefined,
  inlineStyles: boolean,
): { directives: Record<string, string[]>; value: string } {
  const formAction = capabilityManifest
    ? ["'self'", ...new Set(capabilityManifest.capabilities.flatMap((entry) =>
        entry.contract.effectClass === "authentication" || entry.contract.effectClass === "payments"
          ? [
              ...(entry.permissions.effective.redirectOrigin ?? []),
              ...(entry.permissions.effective.origin ?? []),
            ].filter((value): value is string => typeof value === "string")
          : []).sort())]
    : ["'self'"];
  const connectivity = capabilityManifest && capabilityManifest.capabilities.length > 0
    ? ["'self'", ...capabilityManifest.connectivity.connectSrc]
    : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": presentationManifest ? ["'self'", "blob:"] : ["'self'"],
    "worker-src": presentationManifest ? ["'self'", "blob:"] : ["'self'"],
    "style-src": inlineStyles ? ["'self'", "'unsafe-inline'"] : ["'self'"],
    "img-src": ["'self'"],
    "connect-src": connectivity.length > 0 ? connectivity : ["'none'"],
    "form-action": formAction,
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
  };
  return {
    directives,
    value: Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`).join("; "),
  };
}

export function generateAcceptedVanilla(
  program: ResolvedMyelin,
  config: VanillaTargetConfig,
  capabilityManifest?: CapabilityManifest,
): GeneratedFile[] {
  return new VanillaBackend().generate(program, config, capabilityManifest, undefined, undefined, resolutionV2Acceptance);
}

function componentAccessibility(program: ResolvedMyelin): object | null {
  const documents = program.project ? [...program.project.documents.values()] : [program.document];
  const requirements = [...new Set(documents.flatMap((document) => [
    ...(document.accessibility?.requirements ?? []),
    ...document.components.flatMap((component) => component.accessibility?.requirements ?? []),
  ]))].sort();
  const standard = program.document.accessibility?.standard ?? null;
  return standard || requirements.length > 0 ? { standard, requirements } : null;
}

function createBuildEnvironment(program: ResolvedMyelin, state: Record<string, RuntimeValue>) {
  const cache = new Map<string, RuntimeValue>();
  const read = (name: string): RuntimeValue | undefined => {
    if (name in state) return state[name];
    if (cache.has(name)) return cache.get(name);
    const declaration = program.document.derived.find((candidate) => candidate.name === name);
    if (!declaration) return undefined;
    const value = evaluateExpression(declaration.expression, { read });
    cache.set(name, value);
    return value;
  };
  return { read };
}

function renderNodes(nodes: StructuralNode[], environment: { read(name: string): RuntimeValue | undefined }): string {
  return nodes.flatMap((node) => {
    if (node.nodeKind === "condition") {
      const visible = Boolean(evaluateExpression(node.expression, environment));
      return visible === (node.mode === "when") ? [renderNodes(node.children, environment)] : [];
    }
    if (node.nodeKind === "element") return [renderElement(node, environment)];
    return [];
  }).filter(Boolean).join("\n");
}

function renderElement(element: UiElement, environment: { read(name: string): RuntimeValue | undefined }): string {
  const properties = Object.fromEntries(element.properties.map((property) => [
    property.name,
    property.expression ? evaluateExpression(property.expression, environment) : property.value,
  ]));
  const attributes = [
    `id="${escapeHtml(element.id)}"`,
    `data-myelin-kind="${element.kind}"`,
    `data-myelin-source="element:${escapeHtml(element.id)}"`,
  ];
  if (properties.action) attributes.push(`data-action="${escapeHtml(String(properties.action))}"`);
  if (properties.disabled === true) attributes.push("disabled");
  if (properties.label && element.kind !== "input") attributes.push(`aria-label="${escapeHtml(String(properties.label))}"`);
  if (properties.role) attributes.push(`data-role="${escapeHtml(String(properties.role))}"`);
  if (properties.typography) attributes.push(`data-typography="${escapeHtml(String(properties.typography))}"`);
  if (properties.variant) attributes.push(`data-variant="${escapeHtml(String(properties.variant))}"`);
  if (properties.reveal === true || typeof properties.reveal === "string") {
    attributes.push(`data-reveal="${escapeHtml(properties.reveal === true ? "once" : String(properties.reveal))}"`);
  }
  if (typeof properties.transition === "string") attributes.push(`data-transition="${escapeHtml(properties.transition)}"`);
  if (typeof properties.motion === "string") attributes.push(`data-motion-policy="${escapeHtml(properties.motion)}"`);
  if (properties.motionControl === true) attributes.push("data-motion-control", "hidden");
  if (properties.motionControl === true && typeof properties.enabledLabel === "string") {
    attributes.push(`data-motion-enabled-label="${escapeHtml(properties.enabledLabel)}"`);
  }
  if (properties.motionControl === true && typeof properties.disabledLabel === "string") {
    attributes.push(`data-motion-disabled-label="${escapeHtml(properties.disabledLabel)}"`);
  }
  if (properties.live) attributes.push(`aria-live="${escapeHtml(String(properties.live))}"`);
  if (properties.labelledBy) attributes.push(`aria-labelledby="${escapeHtml(String(properties.labelledBy))}"`);
  if (properties.hidden === true) attributes.push("hidden");
  const children = renderNodes(element.children, environment);
  const content = escapeHtml(String(properties.content ?? element.content ?? ""));
  switch (element.kind) {
    case "screen": return `<main ${attributes.join(" ")}>\n${indent(children, 2)}\n</main>`;
    case "header": return `<header ${attributes.join(" ")}>${content}${children}</header>`;
    case "nav": return `<nav ${attributes.join(" ")}>${content}${children}</nav>`;
    case "section": return `<section ${attributes.join(" ")}>\n${content}${content && children ? "\n" : ""}${indent(children, 2)}\n</section>`;
    case "article": return `<article ${attributes.join(" ")}>${content}${children}</article>`;
    case "aside": return `<aside ${attributes.join(" ")}>${content}${children}</aside>`;
    case "group": return `<div ${attributes.join(" ")}>\n${content}${content && children ? "\n" : ""}${indent(children, 2)}\n</div>`;
    case "footer": return `<footer ${attributes.join(" ")}>${content}${children}</footer>`;
    case "form": return `<form ${attributes.join(" ")} data-myelin-form="${escapeHtml(String(properties.form ?? element.id))}">\n${content}${content && children ? "\n" : ""}${indent(children, 2)}\n</form>`;
    case "heading": {
      const level = Number(properties.level ?? 2);
      return `<h${level} ${attributes.join(" ")}>${content}${children}</h${level}>`;
    }
    case "text": return `<p ${attributes.join(" ")}>${content}${children}</p>`;
    case "link": return `<a ${attributes.join(" ")} href="${escapeHtml(safeUrl(String(properties.href ?? "")))}">${content}${children}</a>`;
    case "button": return `<button type="${properties.submit === true ? "submit" : "button"}" ${attributes.join(" ")}>${content}</button>`;
    case "input": {
      const inputAttributes = renderInputAttributes(properties, element.id);
      return `<label class="myelin-field">${escapeHtml(String(properties.label ?? ""))}<input ${attributes.join(" ")} ${inputAttributes}></label>`;
    }
    case "image": {
      const width = Number.isInteger(properties.width) && Number(properties.width) > 0
        ? ` width="${Number(properties.width)}"`
        : "";
      const height = Number.isInteger(properties.height) && Number(properties.height) > 0
        ? ` height="${Number(properties.height)}"`
        : "";
      const fit = typeof properties.assetFit === "string"
        ? ` style="object-fit:${escapeHtml(properties.assetFit)}"`
        : "";
      return `<img ${attributes.join(" ")} src="${escapeHtml(safeUrl(String(properties.src ?? "")))}" alt="${escapeHtml(String(properties.alt ?? ""))}"${width}${height}${fit}>`;
    }
    case "list": return `<ul ${attributes.join(" ")}>\n${indent(children, 2)}\n</ul>`;
    case "ordered-list": return `<ol ${attributes.join(" ")}>\n${indent(children, 2)}\n</ol>`;
    case "list-item": return `<li ${attributes.join(" ")}>${content}${children}</li>`;
    case "description-list": return `<dl ${attributes.join(" ")}>${children}</dl>`;
    case "term": return `<dt ${attributes.join(" ")}>${content}${children}</dt>`;
    case "description": return `<dd ${attributes.join(" ")}>${content}${children}</dd>`;
    case "phrase": return `${content}${children}`;
    case "label": return `<span ${attributes.join(" ")}>${content}${children}</span>`;
    case "bold": return `<b ${attributes.join(" ")}>${content}${children}</b>`;
    case "italic": return `<i ${attributes.join(" ")}>${content}${children}</i>`;
    case "strong": return `<strong ${attributes.join(" ")}>${content}${children}</strong>`;
    case "emphasis": return `<em ${attributes.join(" ")}>${content}${children}</em>`;
    case "break": return `<br ${attributes.join(" ")}>`;
    case "symbol": return `<span ${attributes.join(" ")} aria-hidden="true">${escapeHtml(symbolGlyph(String(properties.content ?? element.content ?? "")))}</span>`;
    case "cue": return `<i ${attributes.join(" ")} aria-hidden="true">${escapeHtml(symbolGlyph(String(properties.content ?? element.content ?? "")))}</i>`;
    case "code": return `<code ${attributes.join(" ")}>${content}</code>`;
    case "codeblock": return `<pre ${attributes.join(" ")}><code>${content}${children}</code></pre>`;
    case "tabs": return `<div role="tablist" ${attributes.join(" ")}>${children}</div>`;
    case "tab": {
      const association = properties.association === "positional"
        ? ""
        : ` aria-controls="${escapeHtml(String(properties.controls ?? ""))}"`;
      const tabIndex = properties.focus === "sequential" || properties.selected === true ? "0" : "-1";
      return `<button type="button" role="tab" aria-selected="${properties.selected === true}"${association} tabindex="${tabIndex}" ${attributes.join(" ")}>${content}</button>`;
    }
    case "panel": return `<div role="tabpanel" ${attributes.join(" ")}>${content}${children}</div>`;
  }

  function symbolGlyph(value: string): string {
    const symbols: Record<string, string> = {
      external: "↗",
      down: "↓",
      flow: "→",
      separator: "/",
      brand: "M",
      diamond: "",
      ellipsis: "⋮",
    };
    if (!Object.hasOwn(symbols, value)) throw new Error("MYLR2031");
    return symbols[value]!;
  }

  function renderInputAttributes(properties: Record<string, RuntimeValue | undefined>, fallbackName: string): string {
    const attributes = [
      `name="${escapeHtml(String(properties.field ?? fallbackName))}"`,
      `type="${escapeHtml(String(properties.type ?? "text"))}"`,
    ];
    if (properties.required === true) attributes.push("required");
    if (typeof properties.minLength === "number") attributes.push(`minlength="${properties.minLength}"`);
    if (typeof properties.maxLength === "number") attributes.push(`maxlength="${properties.maxLength}"`);
    if (typeof properties.pattern === "string") attributes.push(`pattern="${escapeHtml(properties.pattern)}"`);
    if (properties.value !== undefined && properties.value !== null) attributes.push(`value="${escapeHtml(String(properties.value))}"`);
    return attributes.join(" ");
  }
}

function renderCss(
  program: ResolvedMyelin,
  tokens: Record<string, Literal>,
  presentationManifest?: PresentationAttachmentManifest,
  pagePause = false,
): string {
  if (program.document.languageVersion === "0.8") {
    return renderNeutralCss(program) + (pagePause ? pageMotionSafetyCss() : "");
  }
  const customProperties = Object.entries(tokens)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `  --myelin-${name.replaceAll(".", "-")}: ${String(value)};`)
    .join("\n");
  const responsive = program.document.responsive.map((breakpoint) => {
    const rules = breakpoint.rules.map((rule) => {
      if (rule.operation === "hide") return `  #${rule.element} { display: none; }`;
      if (rule.operation === "show") return `  #${rule.element} { display: revert; }`;
      return `  #${rule.element} { display: flex; flex-direction: column; }`;
    }).join("\n");
    return `@media (max-width: ${breakpoint.maxWidth}px) {\n${rules}\n}`;
  }).join("\n\n");
  return `:root {
${customProperties}
}

* { box-sizing: border-box; }
body { margin: 0; color: var(--myelin-color-text); background: var(--myelin-color-background); font-family: var(--myelin-font-body); line-height: 1.45; }
[data-myelin-root]:focus { outline: none; }
[data-myelin-root][data-myelin-hydration="mismatch"]::before { content: "This Myelin interface could not start because its prerendered document no longer matches the compiled runtime."; display: block; padding: 1rem; color: #fff; background: #8b0000; font-weight: 700; }
[data-myelin-kind="screen"] { min-height: 100vh; padding: var(--myelin-space-page); overflow-x: hidden; }
[data-myelin-kind="section"]:not([data-role]) { max-width: 72rem; margin: 0 auto; padding: 2rem; background: var(--myelin-color-surface); border-radius: 18px; }
h1, h2, h3, h4, h5, h6 { font-family: var(--myelin-font-heading); }
button, input { font: inherit; border-radius: var(--myelin-radius-control); }
button { padding: 0.7rem 1rem; border: 0; color: white; background: var(--myelin-color-accent); cursor: pointer; }
button:focus-visible, input:focus-visible { outline: 3px solid var(--myelin-color-accent); outline-offset: 3px; }
.myelin-field { display: grid; gap: 0.35rem; }
.myelin-field input { padding: 0.65rem; border: 1px solid color-mix(in srgb, var(--myelin-color-text) 30%, transparent); }

${renderEditorialCss(pagePause)}
${renderPresentationAttachmentCss(presentationManifest)}

${responsive}
${pagePause ? pageMotionSafetyCss() : ""}`;
}

function renderEditorialCss(pagePause = false): string {
  const revealOwner = pagePause ? "#myelin-app.myelin-reveal-ready" : ".myelin-reveal-ready";
  return `
html { width: 100%; max-width: 100%; overflow-x: hidden; scroll-behavior: ${pagePause ? "auto" : "smooth"}; color-scheme: dark; }
body { width: 100%; max-width: 100%; overflow-x: hidden; }
[data-myelin-root] { position: relative; isolation: isolate; --editorial-line: var(--myelin-color-line, rgba(245,245,242,.16)); --editorial-muted: var(--myelin-color-subtle, #a7a7af); --editorial-muted-label: var(--myelin-color-muted, #77777f); --editorial-page: min(91vw, 93.75rem); }
[data-myelin-root]::before { position: fixed; z-index: -1; inset: 0; pointer-events: none; opacity: .42; background: repeating-radial-gradient(ellipse at 70% 22%, transparent 0 12px, color-mix(in srgb, var(--myelin-color-text) 10%, transparent) 12px 24px), radial-gradient(circle at 70% 22%, color-mix(in srgb, var(--myelin-color-text) 9%, transparent), transparent 36%); transform-origin: 70% 22%; animation: myelin-contour-drift 4.8s ease-in-out infinite; content: ""; }
@keyframes myelin-contour-drift {
  0%, 100% { background-position: 0 0, 0 0; transform: scale(1.04, 1.1) translate3d(-3%, 2%, 0); }
  25% { background-position: 4vw -3vh, 2vw -1vh; transform: scale(1.14, 1.04) translate3d(2%, -3%, 0); }
  50% { background-position: -3vw 4vh, -2vw 2vh; transform: scale(1.2, 1.14) translate3d(4%, 1%, 0); }
  75% { background-position: 2vw 2vh, 1vw 3vh; transform: scale(1.08, 1.2) translate3d(-2%, 3%, 0); }
}
[data-myelin-root] a { color: inherit; }
[data-myelin-root] code { font-family: var(--myelin-font-mono); }
[data-typography="display"] { font-family: var(--myelin-font-heading); font-weight: 500; letter-spacing: -.085em; line-height: .73; }
[data-typography="heading"] { font-family: var(--myelin-font-heading); font-weight: 450; letter-spacing: -.065em; line-height: .94; }
[data-typography="body"] { font-family: var(--myelin-font-body); font-weight: 400; }
[data-typography="lede"] { font-family: var(--myelin-font-body); font-weight: 400; line-height: 1.25; }
[data-typography="eyebrow"], [data-typography="label"] { font-family: var(--myelin-font-mono); text-transform: uppercase; }
[data-typography="mono"], [data-typography="code"] { font-family: var(--myelin-font-mono); }
[data-typography="button"] { font-family: var(--myelin-font-body); text-transform: uppercase; }
[data-myelin-root] :focus-visible { outline: 2px solid var(--myelin-color-text); outline-offset: 5px; }
[data-role="skip-link"] { position: fixed; z-index: 20; top: 1rem; left: 1rem; padding: .8rem 1rem; color: var(--myelin-color-background); background: var(--myelin-color-text); transform: translateY(-160%); }
[data-role="skip-link"]:focus { transform: none; }
[data-role="page-header"] { position: absolute; z-index: 10; top: 0; left: 50%; display: flex; width: var(--editorial-page); align-items: center; justify-content: space-between; padding: 1.5rem 0; border-bottom: 1px solid var(--editorial-line); transform: translateX(-50%); }
[data-myelin-root] [data-role="brand"] { display: inline-flex; align-items: center; gap: .65rem; color: var(--myelin-color-text); font-family: var(--myelin-font-body); font-size: 1.15rem; font-weight: 650; letter-spacing: -.04em; text-decoration: none; }
[data-role="brand"] img { display: block; }
[data-role="primary-navigation"] { display: flex; align-items: center; gap: clamp(1rem, 3vw, 3.25rem); font-size: .75rem; letter-spacing: .08em; text-transform: uppercase; }
[data-role="primary-navigation"] a { text-decoration: none; }
[data-role="primary-navigation"] a:not(:last-child) { color: var(--editorial-muted); }
[data-role="primary-navigation"] a:last-child { padding: .65rem 1rem; border: 1px solid var(--editorial-line); border-radius: 999px; }
[data-role="hero"] { position: relative; display: flex; width: var(--editorial-page); min-height: 100svh; margin: auto; padding: clamp(8rem, 15vh, 12rem) 0 4rem; flex-direction: column; justify-content: center; }
[data-role="eyebrow"], [data-role="section-index"] { color: var(--editorial-muted-label); font: .68rem/1.45 var(--myelin-font-mono); letter-spacing: .16em; text-transform: uppercase; }
[data-role="section-index"] { margin: .5rem 0; }
[data-role="eyebrow"] { display: flex; align-items: center; gap: .75rem; color: var(--editorial-muted); }
[data-role="eyebrow"]::before { width: .45rem; height: .45rem; border-radius: 50%; background: var(--myelin-color-text); box-shadow: 0 0 1.4rem var(--myelin-color-text); content: ""; }
[data-role="hero-title"] { margin: clamp(2rem, 7vh, 5rem) 0 2rem; font-size: clamp(5.2rem, 14.5vw, 14rem); font-weight: 500; letter-spacing: -.085em; line-height: .73; }
[data-role="hero-title"] em { margin-left: clamp(2rem, 13vw, 13rem); color: transparent; -webkit-text-stroke: 1px color-mix(in srgb, var(--myelin-color-text) 86%, transparent); font-family: Georgia, serif; font-weight: 400; }
[data-role="hero-lede"] { width: min(44rem, 74vw); margin: clamp(2rem, 7vh, 5rem) 0 2.2rem auto; color: #d3d3d0; font-size: clamp(1.05rem, 1.45vw, 1.4rem); }
[data-role="actions"], [data-role="actions-start"], [data-role="actions-center"] { display: flex; flex-wrap: wrap; gap: .8rem; }
[data-role="actions"] { justify-content: flex-end; }
[data-role="actions-start"] { justify-content: flex-start; margin-top: 2.2rem; }
[data-role="actions-center"] { justify-content: center; margin-top: 1.2rem; }
[data-role="button-primary"], [data-role="button-secondary"] { display: inline-flex; width: auto; max-width: 100%; min-height: 3.4rem; align-items: center; justify-content: space-between; gap: 2.5rem; padding: 0 1.4rem; border: 1px solid var(--editorial-line); border-radius: 999px; font-size: .78rem; letter-spacing: .06em; text-decoration: none; text-transform: uppercase; }
[data-myelin-root] [data-role="button-primary"] { color: var(--myelin-color-background); background: var(--myelin-color-text); }
[data-role="button-secondary"] { color: var(--myelin-color-text); background: rgba(8,8,10,.5); backdrop-filter: blur(12px); }
[data-role="status-row"] { display: grid; margin-top: clamp(3rem, 9vh, 7rem); padding-top: 1rem; border-top: 1px solid var(--editorial-line); grid-template-columns: 1fr 1fr auto auto; align-items: center; gap: 1rem; color: var(--editorial-muted-label); font-family: var(--myelin-font-mono); font-size: .66rem; letter-spacing: .08em; text-transform: uppercase; }
[data-role="status-row"] strong { color: var(--myelin-color-text); font-weight: 400; }
[data-role="status-row"] > * { margin: 0; }
[data-role="scroll-cue"] { position: absolute; right: 0; bottom: 1.5rem; color: #77777f; font: .62rem ui-monospace, monospace; letter-spacing: .1em; text-transform: uppercase; transform: rotate(90deg) translateX(100%); transform-origin: right bottom; }
[data-motion-control] { padding: .35rem .55rem; border: 1px solid var(--editorial-line); border-radius: 999px; color: var(--myelin-color-text); background: transparent; font: inherit; letter-spacing: inherit; text-transform: inherit; }
[data-role="section-grid"], [data-role="section-heading"], [data-role="section-links"] { position: relative; z-index: 1; display: grid; width: var(--editorial-page); margin: auto; padding: clamp(6rem, 12vw, 12rem) 0; border-top: 1px solid var(--editorial-line); grid-template-columns: minmax(7rem,.45fr) 2fr minmax(10rem,.7fr); gap: clamp(2rem,5vw,6rem); }
[data-role="section-heading"] { grid-template-columns: minmax(7rem,.45fr) 2fr .7fr; }
[data-role="section-links"] { grid-template-columns: minmax(7rem,.45fr) 1.5fr 1fr; }
[data-role="inverse-band"], [data-role="inverse-flow-band"] { position: relative; z-index: 1; max-width: none; margin: 0; border-radius: 0; color: var(--myelin-color-background); background: var(--myelin-color-text); --editorial-line: var(--myelin-color-inverse-line, rgba(8,8,10,.22)); --editorial-muted: var(--myelin-color-inverse-muted, #55555d); --editorial-muted-label: var(--myelin-color-inverse-subtle, #66666d); }
[data-role="inverse-band"] { padding: 0 0 clamp(6rem,12vw,12rem); }
[data-role="inverse-flow-band"] { padding: 0; }
[data-role="inverse-band"] > [data-role="section-heading"], [data-role="inverse-flow-band"] > [data-role="section-heading"] { border-color: rgba(8,8,10,.18); }
[data-role="section-grid"] h2, [data-role="section-heading"] h2, [data-role="section-links"] h2, [data-role="editorial-split"] h2, [data-role="balanced-split"] h2, [data-role="layered-split"] h2, [data-role="workspace-split"] h2, [data-role="centered-callout"] h2 { margin: 0; font-size: clamp(3rem, 6.5vw, 7.5rem); font-weight: 450; letter-spacing: -.065em; line-height: .94; }
[data-role="lead"] { max-width: 46rem; margin: 2.5rem 0 0; color: var(--editorial-muted); font-size: clamp(1.3rem,2.1vw,2.2rem); line-height: 1.25; }
[data-role="margin-note"] { align-self: end; padding-left: 1.2rem; border-left: 1px solid var(--myelin-color-text); color: var(--editorial-muted); font-size: .85rem; }
[data-role="note-label"] { display: block; margin-bottom: .8rem; color: var(--myelin-color-text); font: .65rem var(--myelin-font-mono); letter-spacing: .1em; text-transform: uppercase; }
[data-role="workflow"] { width: var(--editorial-page); margin: auto; padding: 0 0 clamp(6rem,12vw,12rem); list-style: none; }
[data-role="workflow"] > [data-role="workflow-item"] { position: relative; display: grid; min-height: 10rem; align-items: center; border-top: 1px solid var(--editorial-line); grid-template-columns: minmax(7rem,.45fr) 2fr .7fr; gap: clamp(2rem,5vw,6rem); }
[data-role="workflow"] > [data-role="workflow-item"]:last-child { border-bottom: 1px solid var(--editorial-line); }
[data-role="workflow-item"] p { max-width: 44rem; margin: .3rem 0 0; color: var(--editorial-muted); }
[data-role="workflow-index"] { margin: 0; color: inherit; font: .72rem var(--myelin-font-mono); }
[data-role="workflow-item"] > strong:last-child { justify-self: end; margin: 0; color: inherit; font: .66rem var(--myelin-font-mono); font-weight: 400; letter-spacing: .1em; text-transform: uppercase; }
[data-role="section-grid"] > *, [data-role="section-heading"] > *, [data-role="section-links"] > *, [data-role="workflow-item"] > *, [data-role="editorial-split"] > *, [data-role="balanced-split"] > *, [data-role="layered-split"] > *, [data-role="workspace-split"] > *, [data-role="site-footer"] > * { min-width: 0; }
[data-role="workflow-item"] h3 { margin: 0; font-size: clamp(1.8rem,3.2vw,3.7rem); font-weight: 500; letter-spacing: -.04em; }
[data-role="editorial-split"], [data-role="balanced-split"], [data-role="layered-split"], [data-role="workspace-split"] { position: relative; z-index: 1; display: grid; width: var(--editorial-page); margin: auto; padding: clamp(6rem,12vw,12rem) 0; border-top: 1px solid var(--editorial-line); grid-template-columns: 1fr 1.25fr; align-items: center; gap: clamp(2rem,5vw,6rem); }
[data-role="balanced-split"] { grid-template-columns: 1fr 1fr; }
[data-role="layered-split"] { grid-template-columns: minmax(18rem,.8fr) minmax(0,1.2fr); align-items: start; }
[data-role="workspace-split"] { grid-template-columns: minmax(18rem,.7fr) minmax(0,1.3fr); }
[data-role="workspace-split"] { padding: clamp(6rem,11vw,11rem) 0; gap: clamp(3rem,7vw,8rem); }
[data-role="editorial-split"] > div:first-child > p:not([data-role="section-index"]), [data-role="balanced-split"] > div:last-child > p:not([data-role="section-index"]), [data-role="layered-split"] > div:first-child > p:not([data-role="section-index"]), [data-role="workspace-split"] > div:first-child > p:not([data-role="section-index"]) { max-width: 38rem; color: var(--editorial-muted); font-size: 1.1rem; }
[data-role="workspace-split"] > div:first-child > p:not([data-role="section-index"]) { max-width: 35rem; margin: 2rem 0 0; font-size: 1.08rem; }
[data-role="workspace-split"] > div:first-child code { color: var(--myelin-color-text); }
[data-role="legend"] { display: flex; margin: 2.5rem 0; flex-wrap: wrap; gap: 1.4rem; color: var(--editorial-muted); font: .72rem var(--myelin-font-mono); }
[data-role="legend-item"] { display: flex; align-items: center; gap: .55rem; }
[data-role="legend"] strong { color: var(--myelin-color-text); }
[data-role="text-link"] { display: inline-flex; gap: 1.2rem; padding-bottom: .35rem; border-bottom: 1px solid #77777f; font: .72rem var(--myelin-font-mono); letter-spacing: .08em; text-decoration: none; text-transform: uppercase; }
[data-role="card-list"] { border-top: 1px solid var(--editorial-line); }
[data-role="card"] { display: grid; padding: 1.35rem 0; border-bottom: 1px solid var(--editorial-line); grid-template-columns: 3rem 1fr auto; gap: 1rem; }
[data-role="card-index"] { color: var(--editorial-muted-label); font: .68rem var(--myelin-font-mono); }
[data-role="card"] h3 { margin: 0; font-size: clamp(1.45rem,2.4vw,2.5rem); font-weight: 500; letter-spacing: -.04em; }
[data-role="card"] p { grid-column: 2 / -1; margin: .25rem 0 0; color: var(--editorial-muted); }
[data-role="card"] > strong { align-self: start; color: #77777f; font: .6rem var(--myelin-font-mono); font-weight: 400; letter-spacing: .06em; text-transform: uppercase; }
[data-role="editorial-note"] { margin: 1.4rem 0 0; padding: 1.1rem 1.2rem; border-left: 2px solid var(--myelin-color-text); color: var(--editorial-muted); background: color-mix(in srgb, var(--myelin-color-text) 4.5%, transparent); }
[data-role="editorial-note"] b { color: var(--myelin-color-text); }
[data-role="card-list"] > [data-role="editorial-note"] { margin-top: .25rem; }
[data-role="code-window"] { max-width: 100%; overflow: hidden; border: 1px solid var(--editorial-line); border-radius: 1.2rem; background: color-mix(in srgb, var(--myelin-color-surface) 84%, transparent); box-shadow: 0 3rem 8rem rgba(0,0,0,.4); }
[data-role="code-chrome"], [data-role="code-caption"] { display: grid; padding: .9rem 1.2rem; border-bottom: 1px solid var(--editorial-line); grid-template-columns: 1fr 1fr 1fr; color: var(--editorial-muted-label); font: .64rem var(--myelin-font-mono); text-transform: uppercase; }
[data-role="code-chrome"] > :nth-child(2) { color: var(--myelin-color-text); text-align: center; text-transform: none; }
[data-role="code-chrome"] > :last-child, [data-role="code-caption"] > :last-child { text-align: right; }
[data-role="code-filename"] { text-transform: none; }
[data-role="strict-indicator"], [data-role="soft-indicator"] { display: inline-block; width: .55rem; height: .55rem; border-radius: 50%; font-family: var(--myelin-font-mono); }
[data-role="code-caption"] { border-top: 1px solid var(--editorial-line); border-bottom: 0; grid-template-columns: 1fr 1fr; }
[data-role="code-window"] pre, [data-role="review-console"] pre { max-width: 100%; overflow: auto; margin: 0; padding: clamp(1.2rem,3vw,2.4rem); white-space: pre; overflow-wrap: normal; color: #a7a7af; font: clamp(.7rem,1vw,.92rem)/1.85 monospace; }
[data-role="code-window"] pre code, [data-role="review-console"] pre code { font: inherit; font-family: var(--myelin-font-mono); }
[data-role="review-console"] { width: var(--editorial-page); max-width: 100%; margin: auto; overflow: hidden; border: 1px solid var(--editorial-line); border-radius: 1.2rem; color: var(--myelin-color-code-strong, #d7d7d2); background: color-mix(in srgb, var(--myelin-color-surface) 84%, transparent); box-shadow: 0 3rem 8rem rgba(0,0,0,.4); }
[data-role="review-toolbar"] { display: flex; min-height: 3.35rem; align-items: stretch; justify-content: space-between; padding: 0; background: rgba(8,8,10,.45); }
[data-myelin-kind="tabs"] { display: flex; min-height: 3.35rem; border-bottom: 1px solid var(--editorial-line); }
[data-myelin-kind="tab"] { position: relative; min-width: 9.5rem; padding: 0 1.15rem; border: 0; border-right: 1px solid #303036; border-radius: 0; color: #77777f; background: #0d0d10; font: .68rem var(--myelin-font-mono); letter-spacing: .02em; text-align: left; text-transform: none; }
[data-myelin-kind="tab"]::before { position: absolute; top: 0; right: 0; left: 0; height: 2px; background: transparent; content: ""; }
[data-myelin-kind="tab"][aria-selected="true"] { color: var(--myelin-color-text); background: #18181c; box-shadow: none; }
[data-myelin-kind="tab"][aria-selected="true"]::before { background: var(--myelin-color-text); }
[data-role="review-file"] { display: flex; align-items: center; padding: 0 1rem; color: var(--myelin-color-code-faint, #66666d); font: .68rem var(--myelin-font-mono); }
[data-role="diff"] { padding: clamp(1rem,3vw,2.5rem); background: rgba(17,17,20,.84); font: clamp(.68rem,1.1vw,.92rem)/1.85 var(--myelin-font-mono); }
[data-role="diff-added"], [data-role="diff-removed"], [data-role="diff-context"] { display: grid; margin: 0; padding: .2rem .8rem; grid-template-columns: 3rem minmax(0,1fr); overflow-wrap: anywhere; }
[data-role="diff-marker"] { color: var(--myelin-color-inverse-muted, #55555d); user-select: none; }
[data-role="diff-content"] { min-width: 0; }
[data-role="diff-context"] { color: var(--myelin-color-code-muted, #8d8d94); }
[data-role="diff-added"] { color: var(--myelin-color-diff-added, #93c9aa); background: var(--myelin-color-diff-added-surface, rgba(42,112,72,.2)); }
[data-role="diff-removed"] { color: var(--myelin-color-diff-removed, #d59a9a); background: var(--myelin-color-diff-removed-surface, rgba(139,55,55,.18)); }
[data-role="verdict"] { display: grid; align-items: center; margin: 1.5rem .8rem 0; padding: 1rem 1.1rem; border: 1px solid var(--myelin-color-code-line, #34343a); border-left: 3px solid var(--myelin-color-text); border-radius: .3rem; color: var(--myelin-color-text); background: var(--myelin-color-code-surface, #18181c); grid-template-columns: auto 1fr auto; gap: 1rem; font-family: var(--myelin-font-body); }
[data-role="verdict-marker"] { width: .75rem; height: .75rem; background: linear-gradient(45deg, transparent 46%, currentColor 46% 54%, transparent 54%) 0 0/50% 50% no-repeat, linear-gradient(-45deg, transparent 46%, currentColor 46% 54%, transparent 54%) 100% 0/50% 50% no-repeat, linear-gradient(-45deg, transparent 46%, currentColor 46% 54%, transparent 54%) 0 100%/50% 50% no-repeat, linear-gradient(45deg, transparent 46%, currentColor 46% 54%, transparent 54%) 100% 100%/50% 50% no-repeat; }
[data-role="verdict"] strong { font-size: .9rem; }
[data-role="verdict"] p { margin: .15rem 0 0; color: var(--myelin-color-subtle, #a7a7af); font-size: .8rem; }
[data-role="verdict-status"] { padding: .25rem .45rem; border: 1px solid var(--myelin-color-inverse-muted, #55555d); border-radius: .2rem; color: var(--myelin-color-subtle, #a7a7af); font: .58rem var(--myelin-font-mono); letter-spacing: .06em; text-transform: uppercase; }
[data-variant="generated-verdict"] { border-left-color: var(--myelin-color-muted, #77777f); background: var(--myelin-color-code-surface-muted, #151518); }
[data-role="boundary-visual"] { position: relative; display: grid; min-height: 42rem; overflow: hidden; place-items: center; background: repeating-radial-gradient(ellipse at 50% 50%, transparent 0 18px, color-mix(in srgb, var(--myelin-color-text) 8%, transparent) 18px 36px); }
[data-role="boundary-visual"] img { position: relative; z-index: 2; }
[data-myelin-root] [data-role="balanced-split"] > [data-role="boundary-copy"] > p:not([data-role="section-index"]) { max-width: 39rem; color: var(--editorial-muted); font-size: 1.05rem; }
[data-role="definition-list"] { display: grid; margin: 2.5rem 0; border-top: 1px solid var(--editorial-line); grid-template-columns: 1fr 2fr; }
[data-role="definition-list"] dt, [data-role="definition-list"] dd { padding: .8rem 0; border-bottom: 1px solid var(--editorial-line); }
[data-role="definition-list"] dt { color: var(--editorial-muted-label); font: .65rem var(--myelin-font-mono); text-transform: uppercase; }
[data-role="definition-list"] dd { margin: 0; font: .78rem var(--myelin-font-mono); }
[data-role="terminal"] { display: grid; width: min(46rem,90vw); margin: 0; padding: 1.4rem; border: 1px solid var(--editorial-line); border-radius: .8rem; grid-template-columns: 1fr auto; background: color-mix(in srgb, var(--myelin-color-surface) 80%, transparent); text-align: left; }
[data-role="terminal"] code { min-width: 0; color: #c9c9c5; overflow-wrap: anywhere; white-space: pre-wrap; font: .78rem/1.8 var(--myelin-font-mono); }
[data-role="terminal"] button { align-self: start; padding: .5rem .7rem; border: 1px solid var(--editorial-line); border-radius: 999px; color: var(--myelin-color-text); background: transparent; font: .62rem var(--myelin-font-mono); text-transform: uppercase; }
[data-role="link-list"] { align-self: end; border-top: 1px solid var(--editorial-line); }
[data-role="link-list"] a { display: grid; padding: 1rem 0; border-bottom: 1px solid var(--editorial-line); grid-template-columns: 1fr auto; text-decoration: none; }
[data-role="link-list"] a > [data-myelin-kind="label"] { color: var(--editorial-muted-label); font: .62rem var(--myelin-font-mono); text-transform: uppercase; }
[data-role="link-list"] a > b { grid-column: 1; font-size: .83rem; font-weight: 400; }
[data-role="link-list"] a > i { grid-row: 1 / 3; grid-column: 2; align-self: center; font-style: normal; }
[data-role="centered-callout"] { position: relative; display: flex; min-height: 100svh; padding: clamp(5rem,10vw,9rem) 5vw; overflow: hidden; align-items: center; flex-direction: column; justify-content: center; color: var(--myelin-color-text); background: var(--myelin-color-callout, #030304); text-align: center; }
[data-role="centered-callout"] > * { position: relative; }
[data-role="centered-callout"] > img { display: block; margin-bottom: 1.4rem; border-radius: 18px; }
[data-role="centered-callout"] h2 { margin: 2rem 0 3rem; }
[data-role="centered-callout"] h2 em { font-family: Georgia, serif; font-weight: 400; }
[data-variant="source-workspace"] > pre { margin: 0; padding: clamp(1.2rem,3vw,2.4rem) 0; color: var(--myelin-color-subtle, #a7a7af); font: clamp(.62rem,.82vw,.78rem)/1.85 var(--myelin-font-mono); white-space: pre; overflow-wrap: normal; }
[data-role="code-line"] { display: block; min-width: max-content; line-height: 1.35; }
[data-role="code-line-number"] { display: inline-block; width: 3rem; margin-right: 1rem; color: #505057; font-style: normal; text-align: right; user-select: none; }
[data-role="code-token-keyword"] { color: var(--myelin-color-text); font-weight: 500; }
[data-role="code-token-string"] { color: #deded9; }
[data-role="code-token-number"] { color: #85858d; }
[data-role="compile-output"] { display: grid; min-width: 0; padding: 1rem; border-top: 1px solid #34343a; grid-template-columns: auto 1.8rem auto 1.8rem minmax(12rem,1fr); align-items: center; gap: .45rem; color: #8d8d94; background: #0a0a0c; font: .6rem var(--myelin-font-mono); }
[data-role="compile-stage"] { display: flex; min-width: 0; flex-direction: column; gap: .35rem; }
[data-role="compile-stage"] > span { color: #66666d; letter-spacing: .06em; text-transform: uppercase; }
[data-role="compile-stage"] strong { color: #d7d7d2; font-weight: 400; white-space: nowrap; }
[data-role="compile-arrow"] { color: #55555d; text-align: center; }
[data-role="compile-stage"] > div { display: flex; min-width: 0; flex-wrap: wrap; gap: .35rem; }
[data-role="compile-stage"] > div b { padding: .25rem .4rem; border: 1px solid #34343a; border-radius: .2rem; color: #c9c9c5; background: #151518; font-weight: 400; }
[data-role="compile-caption"] { grid-column: 1 / -1; margin: .55rem 0 0; padding-top: .65rem; border-top: 1px solid #222226; color: #66666d; }
[data-role="site-footer"] { position: relative; z-index: 1; display: grid; width: var(--editorial-page); min-height: 9rem; margin: auto; align-items: center; grid-template-columns: 1fr 1fr 1fr; color: #77777f; font: .68rem var(--myelin-font-mono); }
[data-role="site-footer"] p { display: flex; margin: 0; align-items: center; flex-direction: column; gap: .35rem; text-align: center; }
[data-role="site-footer"] > div { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 1.5rem; }
[data-role="site-footer"] a { text-decoration: none; }
[data-myelin-root] [data-role="footer-attribution"] { color: var(--myelin-color-text); }
${revealOwner} [data-reveal] { opacity: 0; transform: translateY(28px); transition: opacity .75s ease, transform .75s cubic-bezier(.2,.8,.2,1); }
${revealOwner} [data-reveal].is-visible { opacity: 1; transform: none; }
[data-transition="lift"] { transition: transform .25s, background .25s, color .25s; }
[data-transition="lift"]:hover { transform: translateY(-3px); }
[data-transition="lift"]:active { transform: translateY(-1px); }
[data-transition="surface"] { transition: padding .25s, background .25s; }
[data-transition="surface"]:hover, [data-transition="surface"]:focus-within { padding-inline: 1.4rem; background: color-mix(in srgb, var(--myelin-color-text) 8%, transparent); }
[data-transition="selection"] { transition: color .25s, background .25s, box-shadow .25s; }
@media (prefers-reduced-motion: reduce) {
${pagePause ? "" : "  html { scroll-behavior: auto; }"}
  ${revealOwner} [data-reveal] { opacity: 1; transform: none; transition: none; }
  [data-myelin-root]::before { opacity: .2; animation: none; }
  [data-transition] { transition: none; }
  [data-transition="lift"]:hover, [data-transition="lift"]:active { transform: none; }
  .myelin-motion-enabled [data-myelin-root]::before { animation: myelin-contour-drift 4.8s ease-in-out infinite; }
}
@media (hover: none), (pointer: coarse) {
  [data-transition="lift"]:hover, [data-transition="lift"]:active { transform: none; }
  [data-transition="surface"]:hover, [data-transition="surface"]:focus-within { padding-inline: 0; background: transparent; }
}
@media (max-width: 900px) {
  [data-role="primary-navigation"] a:not(:last-child) { display: none; }
  [data-role="scroll-cue"] { display: none; }
  [data-role="hero-title"] em { margin-left: 0; }
  [data-role="hero-lede"] { width: 100%; margin-left: 0; }
  [data-role="actions"] { justify-content: flex-start; }
  [data-role="status-row"] { grid-template-columns: 1fr; gap: .5rem; }
  [data-role="section-grid"], [data-role="section-heading"], [data-role="section-links"], [data-role="editorial-split"], [data-role="balanced-split"], [data-role="layered-split"], [data-role="workspace-split"] { grid-template-columns: 1fr; }
  [data-role="editorial-split"], [data-role="balanced-split"], [data-role="layered-split"] { gap: clamp(2rem,5vw,6rem); }
  [data-role="margin-note"] { max-width: 28rem; }
  [data-role="workflow"] > [data-role="workflow-item"] { grid-template-columns: 3rem 1fr; gap: 1rem; padding: 2rem 0; }
  [data-role="workflow-item"] > strong:last-child { grid-column: 2; justify-self: start; }
  [data-role="boundary-visual"] { min-height: 28rem; order: 2; }
}
@media (max-width: 560px) {
  [data-myelin-root] { --editorial-page: calc(100vw - 2rem); }
  [data-role="page-header"] { padding-top: 1rem; }
  [data-role="primary-navigation"] { display: none; }
  [data-role="hero"] { padding-top: 7rem; }
  [data-role="hero"] > * { min-width: 0; }
  [data-role="eyebrow"] { max-width: 85%; }
  [data-role="hero-title"] { font-size: clamp(3.1rem,15vw,5.2rem); line-height: .84; }
  [data-role="hero-title"] > *, [data-role="hero-title"] em { max-width: 100%; overflow-wrap: anywhere; }
  [data-role="hero-title"] em { display: inline-block; }
  [data-role="hero-lede"] { width: 100%; margin-left: 0; }
  [data-role="actions"], [data-role="actions-start"], [data-role="actions-center"] { max-width: 100%; }
  [data-role="actions"] > *, [data-role="actions-start"] > *, [data-role="actions-center"] > * { width: 100%; gap: 1rem; }
  [data-role="status-row"] { grid-template-columns: 1fr; }
  [data-role="section-grid"], [data-role="section-heading"], [data-role="section-links"], [data-role="editorial-split"], [data-role="balanced-split"], [data-role="layered-split"], [data-role="workspace-split"] { grid-template-columns: 1fr; padding: 5rem 0; gap: 2rem; }
  [data-role="workspace-split"] { padding: 6rem 0; gap: 3rem; }
  [data-role="section-grid"] h2, [data-role="section-heading"] h2, [data-role="section-links"] h2, [data-role="editorial-split"] h2, [data-role="balanced-split"] h2, [data-role="layered-split"] h2, [data-role="workspace-split"] h2, [data-role="centered-callout"] h2 { font-size: clamp(2.65rem,13.5vw,3.4rem); }
  [data-role="workflow"] > [data-role="workflow-item"] { grid-template-columns: 2.5rem 1fr; gap: 1rem; padding: 1.5rem 0; }
  [data-role="workflow-item"] > :last-child { grid-column: 2; }
  [data-role="workflow-item"] h3 { font-size: 1.65rem; }
  [data-role="code-chrome"], [data-role="code-caption"] { padding-inline: .8rem; }
  [data-role="code-window"] pre { padding-inline: .9rem; white-space: pre-wrap; overflow-wrap: anywhere; }
  [data-role="card"] { grid-template-columns: 2.25rem 1fr; }
  [data-role="card"] > strong, [data-role="card"] p { grid-column: 2; }
  [data-role="verdict"] { grid-template-columns: auto 1fr; }
  [data-role="verdict"] > :last-child { grid-column: 2; }
  [data-role="review-toolbar"] { align-items: stretch; flex-direction: column; }
  [data-role="review-toolbar"] [data-myelin-kind="tabs"] { width: 100%; min-height: 0; overflow-x: auto; }
  [data-role="review-toolbar"] [data-myelin-kind="tab"] { min-width: 50%; flex: 1; padding-block: .9rem; text-align: center; }
  [data-role="review-file"] { min-height: 2.4rem; border-top: 1px solid #303036; }
  [data-role="terminal"] { width: 100%; padding: 1rem; grid-template-columns: 1fr; gap: 1rem; }
  [data-role="compile-output"] { grid-template-columns: 1fr; gap: .8rem; }
  [data-role="compile-arrow"] { text-align: left; transform: rotate(90deg); transform-origin: center; }
  [data-role="site-footer"] { grid-template-columns: 1fr; }
  [data-role="site-footer"] { padding: 2rem 0; gap: 1rem; text-align: center; }
  [data-role="site-footer"] > div { justify-content: center; }
  [data-role="site-footer"] [data-role="brand"] { justify-self: center; }
  [data-myelin-kind="tabs"] { overflow-x: auto; }
  [data-myelin-kind="tab"] { min-width: 8rem; }
}
`;
}

function renderScript(
  program: ResolvedMyelin,
  initialState: Record<string, RuntimeValue>,
  capabilityManifest?: CapabilityManifest,
  prerender?: ReturnType<typeof createVanillaPrerender>,
  presentationManifest?: PresentationAttachmentManifest,
): string {
  if (["0.3", "0.4", "0.6", "0.7", "0.8"].includes(program.document.languageVersion)) {
    return `${renderComponentRuntime(program, initialState, capabilityManifest, prerender)}
${renderPresentationAttachmentRuntime(presentationManifest)}`;
  }
  const runtimeProgram = {
    languageVersion: program.document.languageVersion,
    structure: stripSpans(program.document.structure),
    derived: program.document.derived.map((declaration) => ({ name: declaration.name, expression: stripSpans(declaration.expression) })),
    actions: program.document.actions.map((action) => ({
      name: action.name,
      guard: stripSpans(action.guard),
      operations: action.operations.map((operation) => ({ kind: operation.kind, state: operation.state, value: stripSpans(operation.value) })),
    })),
    invariants: program.document.invariants.filter((invariant) => invariant.class !== "static").map((invariant) => ({
      id: invariant.id,
      class: invariant.class,
      action: invariant.action,
      expression: stripSpans(invariant.expression),
    })),
  };
  const legacyOperationEvidence = program.document.languageVersion === "0.1"
    ? program.document.actions.flatMap((action) => action.operations.map((operation) => operation.kind === "toggle"
      ? `// state[${JSON.stringify(operation.state)}] = !state[${JSON.stringify(operation.state)}];`
      : operation.value?.kind === "literal"
        ? `// state[${JSON.stringify(operation.state)}] = ${JSON.stringify(operation.value.value)};`
        : "")).filter(Boolean).join("\n")
    : "";
  return `const program = ${JSON.stringify(runtimeProgram)};
const state = ${JSON.stringify(initialState, null, 2)};
${legacyOperationEvidence}
const root = document.querySelector?.("[data-myelin-root]") ?? document.documentElement;
const queue = [];
let running = false;
let renderCount = 0;

class EvaluationFailure extends Error {}
const clone = (value) => JSON.parse(JSON.stringify(value));
const finite = (value) => { if (!Number.isFinite(value)) throw new EvaluationFailure(); return value; };
const equal = (left, right) => {
  if (typeof left === "number" && typeof right === "number") return left === right;
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every((value, index) => equal(value, right[index]));
  if (left && right && typeof left === "object" && typeof right === "object") {
    const a = Object.keys(left).sort(); const b = Object.keys(right).sort();
    return a.length === b.length && a.every((key, index) => key === b[index] && equal(left[key], right[key]));
  }
  return false;
};
function evaluate(expression, environment) {
  switch (expression.kind) {
    case "literal": return expression.value;
    case "none": return null;
    case "name": return environment.read(expression.name);
    case "list": return expression.items.map((item) => evaluate(item, environment));
    case "record": return Object.fromEntries(expression.fields.map((field) => [field.name, evaluate(field.value, environment)]));
    case "interpolation": return expression.parts.map((part) => typeof part === "string" ? part : String(evaluate(part, environment))).join("");
    case "unary": return expression.operator === "not" ? !evaluate(expression.operand, environment) : finite(-Number(evaluate(expression.operand, environment)));
    case "conditional": return evaluate(expression.condition, environment) ? evaluate(expression.then, environment) : evaluate(expression.else, environment);
    case "is-none": return expression.negated ? evaluate(expression.value, environment) !== null : evaluate(expression.value, environment) === null;
    case "member": { const object = evaluate(expression.object, environment); return object === null && expression.safe ? null : object?.[expression.field] ?? null; }
    case "index": {
      const object = evaluate(expression.object, environment); const index = evaluate(expression.index, environment);
      return Array.isArray(object) && Number.isInteger(index) && index >= 0 && index < object.length ? object[index] : null;
    }
    case "binary": {
      const left = evaluate(expression.left, environment);
      if (expression.operator === "and") return Boolean(left) && Boolean(evaluate(expression.right, environment));
      if (expression.operator === "or") return Boolean(left) || Boolean(evaluate(expression.right, environment));
      if (expression.operator === "implies") return !left || Boolean(evaluate(expression.right, environment));
      if (expression.operator === "??") return left === null ? evaluate(expression.right, environment) : left;
      const right = evaluate(expression.right, environment);
      if (expression.operator === "+") return finite(Number(left) + Number(right));
      if (expression.operator === "-") return finite(Number(left) - Number(right));
      if (expression.operator === "*") return finite(Number(left) * Number(right));
      if (expression.operator === "==") return equal(left, right);
      if (expression.operator === "!=") return !equal(left, right);
      if (expression.operator === "<") return Number(left) < Number(right);
      if (expression.operator === "<=") return Number(left) <= Number(right);
      if (expression.operator === ">") return Number(left) > Number(right);
      return Number(left) >= Number(right);
    }
    case "call": {
      if (expression.callee === "changed") return environment.changed(expression.args[0].name);
      const args = expression.args.map((argument) => evaluate(argument, environment));
      if (expression.callee === "length") return typeof args[0] === "string" ? Array.from(args[0]).length : args[0].length;
      if (expression.callee === "contains") return typeof args[0] === "string" ? Array.from(args[0]).join("").includes(Array.from(args[1]).join("")) : args[0].some((value) => equal(value, args[1]));
      if (expression.callee === "startsWith") return Array.from(args[0]).join("").startsWith(Array.from(args[1]).join(""));
      if (expression.callee === "endsWith") return Array.from(args[0]).join("").endsWith(Array.from(args[1]).join(""));
      if (expression.callee === "trim") return args[0].replace(/^[\\u0009-\\u000d\\u0020]+|[\\u0009-\\u000d\\u0020]+$/gu, "");
      if (expression.callee === "abs") return finite(Math.abs(args[0]));
      if (expression.callee === "min") return finite(Math.min(args[0], args[1]));
      if (expression.callee === "max") return finite(Math.max(args[0], args[1]));
      return finite(Math.floor(args[0] + 0.5));
    }
  }
}
function environmentFor(values, before, after) {
  const cache = new Map();
  const readDerived = (name, snapshot = values) => {
    if (name in snapshot) return snapshot[name];
    const key = snapshot === values ? name : String(snapshot === before ? "before:" : "after:") + name;
    if (cache.has(key)) return cache.get(key);
    const declaration = program.derived.find((candidate) => candidate.name === name);
    if (!declaration) return undefined;
    const value = evaluate(declaration.expression, { read: (child) => readDerived(child, snapshot), changed: () => false });
    cache.set(key, value); return value;
  };
  const snapshot = (values) => Object.fromEntries([...Object.keys(values), ...program.derived.map((item) => item.name)].map((name) => [name, readDerived(name, values)]));
  return {
    read(name) {
      if (name === "before") return snapshot(before);
      if (name === "after") return snapshot(after);
      return readDerived(name);
    },
    changed(name) { return !equal(before[name], after[name]); },
  };
}
const escapeHtml = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
function renderNodes(nodes, environment) {
  return nodes.flatMap((node) => {
    if (node.nodeKind === "condition") {
      const visible = Boolean(evaluate(node.expression, environment));
      return visible === (node.mode === "when") ? [renderNodes(node.children, environment)] : [];
    }
    const properties = Object.fromEntries(node.properties.map((property) => [property.name, property.expression ? evaluate(property.expression, environment) : property.value]));
    const attributes = ['id="' + escapeHtml(node.id) + '"', 'data-myelin-kind="' + node.kind + '"', 'data-myelin-source="element:' + escapeHtml(node.id) + '"'];
    if (properties.action) attributes.push('data-action="' + escapeHtml(properties.action) + '"');
    if (properties.disabled === true) attributes.push("disabled");
    if (properties.label && node.kind !== "input") attributes.push('aria-label="' + escapeHtml(properties.label) + '"');
    const children = renderNodes(node.children, environment);
    const content = escapeHtml(properties.content ?? node.content ?? "");
    if (node.kind === "screen") return ['<main ' + attributes.join(" ") + '>' + children + '</main>'];
    if (node.kind === "section") return ['<section ' + attributes.join(" ") + '>' + content + children + '</section>'];
    if (node.kind === "group") return ['<div ' + attributes.join(" ") + '>' + content + children + '</div>'];
    if (node.kind === "heading") { const level = Number(properties.level ?? 2); return ['<h' + level + ' ' + attributes.join(" ") + '>' + content + '</h' + level + '>']; }
    if (node.kind === "text") return ['<p ' + attributes.join(" ") + '>' + content + '</p>'];
    if (node.kind === "button") return ['<button type="button" ' + attributes.join(" ") + '>' + content + '</button>'];
    if (node.kind === "input") return ['<label class="myelin-field">' + escapeHtml(properties.label ?? "") + '<input ' + attributes.join(" ") + ' name="' + escapeHtml(node.id) + '"></label>'];
    if (node.kind === "image") {
      const width = Number.isInteger(properties.width) && Number(properties.width) > 0 ? ' width="' + Number(properties.width) + '"' : "";
      const height = Number.isInteger(properties.height) && Number(properties.height) > 0 ? ' height="' + Number(properties.height) + '"' : "";
      const fit = typeof properties.assetFit === "string" ? ' style="object-fit:' + escapeHtml(properties.assetFit) + '"' : "";
      return ['<img ' + attributes.join(" ") + ' src="' + escapeHtml(properties.src ?? "") + '" alt="' + escapeHtml(properties.alt ?? "") + '"' + width + height + fit + '>'];
    }
    return ['<ul ' + attributes.join(" ") + '>' + children + '</ul>'];
  }).join("");
}
function dispatch(type, detail) {
  if (typeof root.dispatchEvent !== "function") return;
  const event = typeof CustomEvent === "function" ? new CustomEvent(type, { bubbles: true, detail }) : { type, bubbles: true, detail };
  root.dispatchEvent(event);
}
function applyRender(html) {
  const active = document.activeElement;
  const ancestry = [];
  for (let node = active; node && node !== root; node = node.parentElement) if (node.id) ancestry.push(node.id);
  root.innerHTML = html;
  renderCount += 1;
  root.dataset.myelinState = JSON.stringify(state);
  root.dataset.myelinRenderCount = String(renderCount);
  document.documentElement.dataset.myelinState = JSON.stringify(state);
  document.documentElement.dataset.myelinRenderCount = String(renderCount);
  if (active && !document.contains?.(active)) {
    const replacement = ancestry.map((id) => document.getElementById?.(id)).find((node) => node && typeof node.focus === "function" && node.matches?.("button,input,[tabindex]:not([tabindex='-1'])"));
    (replacement ?? root).focus?.();
  }
}
function render() {
  applyRender(renderNodes(program.structure, environmentFor(state, state, state)));
}
function invariantFailure(code, invariant, action) {
  dispatch("myelin:invariant-violation", { code, invariant, action });
}
function execute(name) {
  const action = program.actions.find((candidate) => candidate.name === name);
  if (!action) throw new Error("Unknown Myelin action: " + name);
  const before = clone(state);
  try {
    const preEnvironment = environmentFor(before, before, before);
    if (action.guard) {
      const passes = Boolean(evaluate(action.guard.expression, preEnvironment));
      if (passes !== (action.guard.mode === "when")) return;
    }
    const working = clone(before);
    for (const operation of action.operations) {
      if (operation.kind === "toggle") working[operation.state] = !working[operation.state];
      else working[operation.state] = evaluate(operation.value, environmentFor(working, before, working));
    }
    const environment = environmentFor(working, before, working);
    for (const invariant of program.invariants) {
      if (invariant.class === "always" && !evaluate(invariant.expression, environment)) {
        invariantFailure("MYLR3001", invariant.id, name); return;
      }
      if (invariant.class === "after" && invariant.action === name && !evaluate(invariant.expression, environment)) {
        invariantFailure("MYLR3002", invariant.id, name); return;
      }
    }
    const pendingHtml = renderNodes(program.structure, environment);
    for (const key of Object.keys(state)) delete state[key];
    Object.assign(state, working);
    applyRender(pendingHtml);
  } catch (error) {
    if (error instanceof EvaluationFailure) { dispatch("myelin:evaluation-failure", { code: "MYLR3003", action: name }); return; }
    throw error;
  }
}
function invoke(name) {
  queue.push(name);
  if (running) return;
  running = true;
  try { while (queue.length) execute(queue.shift()); } finally { running = false; }
}
document.addEventListener("click", (event) => {
  const trigger = event.target.closest?.("[data-action]");
  if (trigger) invoke(trigger.dataset.action);
});
if (program.languageVersion === "0.2") {
  try {
    const environment = environmentFor(state, state, state);
    const failed = program.invariants.find((invariant) => invariant.class === "always" && !evaluate(invariant.expression, environment));
    if (failed) invariantFailure("MYLR3001", failed.id, "initialize");
    else render();
  } catch (error) {
    if (error instanceof EvaluationFailure) dispatch("myelin:evaluation-failure", { code: "MYLR3003", action: "initialize" });
    else throw error;
  }
} else {
  root.dataset.myelinState = JSON.stringify(state);
  document.documentElement.dataset.myelinState = JSON.stringify(state);
}
globalThis.myelin = { invoke, getState: () => clone(state), getRenderCount: () => renderCount };
`;
}

function stripSpans<T>(value: T): T {
  if (value === undefined) return value;
  if (Array.isArray(value)) return value.map(stripSpans) as T;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !["span", "operatorSpan", "fieldSpan", "calleeSpan", "expressionSpan"].includes(key))
    .map(([key, child]) => [key, stripSpans(child)])) as T;
}

function indent(value: string, spaces: number): string {
  if (!value) return "";
  const prefix = " ".repeat(spaces);
  return value.split("\n").map((line) => `${prefix}${line}`).join("\n");
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function safeUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("//") || trimmed.includes("\\")
    || /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/iu.test(trimmed)
    || /[\u0000-\u001f\u007f]/u.test(trimmed)) {
    throw new Error("MYLR2020");
  }
  if (/^(?:https?:|\/|\.{1,2}\/|#)/iu.test(trimmed) || !trimmed.includes(":")) return trimmed;
  throw new Error("MYLR2020");
}

function portableSourceName(file: string): string {
  if (path.isAbsolute(file)) return path.basename(file);
  if (path.win32.isAbsolute(file)) return path.win32.basename(file);
  return file.replaceAll("\\", "/");
}

function collectPresentationDeclarations(program: ResolvedMyelin): object[] {
  const declarations: object[] = [];
  const visit = (sourceFile: string, nodes: StructuralNode[]): void => {
    for (const node of nodes) {
      if (node.nodeKind === "element") {
        for (const property of node.properties.filter(({ name }) =>
          name === "role" || name === "typography" || name === "variant"
          || (program.document.languageVersion === "0.8" && (Object.hasOwn(neutralProperties, name) || name === "columns")))) {
          declarations.push({
            source: portableSourceName(sourceFile),
            element: node.id,
            property: property.name,
            value: property.value,
            span: property.span,
          });
        }
      }
      visit(sourceFile, node.children);
    }
  };
  for (const document of program.project?.documents.values() ?? [program.document]) {
    visit(document.sourceFile, document.structure);
    for (const component of document.components) visit(document.sourceFile, component.structure);
  }
  return declarations.sort((left, right) => {
    const a = left as { source: string; span: { start: { offset: number } } };
    const b = right as { source: string; span: { start: { offset: number } } };
    return a.source.localeCompare(b.source) || a.span.start.offset - b.span.start.offset;
  });
}

function createSourceMap(program: ResolvedMyelin, capabilityManifest?: CapabilityManifest): object {
  const motion = accessibleMotion(program.document, program.project?.graph.entry ?? program.document.sourceFile);
  const clipboard = [...(program.project?.documents ?? new Map([[program.document.sourceFile, program.document]]))]
    .flatMap(([modulePath, document]) => accessibleClipboard(document, modulePath));
  if (["0.3", "0.4", "0.5", "0.6", "0.7", "0.8"].includes(program.document.languageVersion) && program.project) {
    const sourceMap = createProjectSourceMap(program.project);
    const mapped = program.document.languageVersion === "0.6" || program.document.languageVersion === "0.7" || program.document.languageVersion === "0.8"
      ? {
          ...sourceMap,
          ...(motion || clipboard.length ? { accessibleControls: { profile: "myelin-accessible-controls/1", motion, clipboard } } : {}),
          version: program.document.languageVersion === "0.8" ? 9 : program.document.languageVersion === "0.7" ? 8 : 7,
          domOwnership: {
            profile: prerenderProfile,
            root: "[data-myelin-root]",
            sourceAttribute: "data-myelin-source",
            instanceAttribute: "data-myelin-instance",
            mismatch: "myelin:hydration-mismatch",
          },
          ...(program.document.languageVersion === "0.7" || program.document.languageVersion === "0.8"
            ? { presentationDeclarations: collectPresentationDeclarations(program) }
            : {}),
          ...(program.document.languageVersion === "0.8" ? {
            presentation: neutralPresentationManifest(program),
            componentResponsive: [...program.project.documents].flatMap(([module, document]) =>
              document.components.map((component) => ({ module, component: component.name, responsive: component.responsive ?? [] }))),
          } : {}),
        }
      : sourceMap;
    return capabilityManifest
      ? {
          ...mapped,
          effectiveAuthority: capabilityManifest.capabilities.map((entry) => ({
            alias: entry.alias,
            effectClass: entry.contract.effectClass,
            operations: entry.operations,
            requested: entry.permissions.requested,
            effective: entry.permissions.effective,
            redaction: entry.sensitivity.redaction,
            adapter: entry.adapter
              ? {
                  id: entry.adapter.id,
                  version: entry.adapter.version,
                  integrity: entry.adapter.integrity,
                  registrationEntityId: hashValue({
                    kind: "adapter-registration",
                    alias: entry.alias,
                    adapter: entry.adapter,
                    manifest: capabilityManifest.digest,
                  }),
                }
              : null,
          })),
        }
      : mapped;
  }
  const elements: Record<string, object> = {};
  const conditions: object[] = [];
  const bindings: object[] = [];
  const visit = (node: StructuralNode): void => {
    if (node.nodeKind === "condition") {
      conditions.push({ mode: node.mode, span: sourceSpan(node.span), expression: sourceSpan(node.expression.span) });
    } else if (node.nodeKind === "element") {
      elements[node.id] = { kind: node.kind, span: sourceSpan(node.span) };
      for (const property of node.properties) {
        if (property.expression) bindings.push({ element: node.id, property: property.name, span: sourceSpan(property.span), expression: sourceSpan(property.expression.span) });
      }
    }
    node.children.forEach(visit);
  };
  program.document.structure.forEach(visit);
  return {
    version: program.document.languageVersion === "0.2" ? 2 : 1,
    languageVersion: program.document.languageVersion,
    source: { file: portableSourceName(program.document.sourceFile), hash: program.document.sourceHash },
    elements,
    conditions,
    bindings,
    state: Object.fromEntries(program.document.state.map((declaration) => [
      declaration.name,
      { type: typeForMap(declaration.valueType), span: sourceSpan(declaration.span), initializer: sourceSpan(declaration.initial.span) },
    ])),
    derived: Object.fromEntries(program.document.derived.map((declaration) => [
      declaration.name,
      { type: typeForMap(declaration.valueType), span: sourceSpan(declaration.span), expression: sourceSpan(declaration.expression.span) },
    ])),
    actions: Object.fromEntries(program.document.actions.map((action) => [
      action.name,
      {
        span: sourceSpan(action.span),
        guard: action.guard ? sourceSpan(action.guard.expression.span) : null,
        operations: action.operations.map((operation) => ({
          kind: operation.kind,
          state: operation.state,
          span: sourceSpan(operation.span),
          expression: operation.value ? sourceSpan(operation.value.span) : null,
        })),
      },
    ])),
    invariants: Object.fromEntries(program.document.invariants.map((invariant) => [
      invariant.id,
      {
        class: invariant.class ?? "legacy",
        action: invariant.action ?? null,
        declaration: sourceSpan(invariant.span),
        expression: sourceSpan(invariant.expressionSpan),
      },
    ])),
  };
}

function typeForMap(type: ResolvedMyelin["document"]["state"][number]["valueType"]): object | string {
  if (type.kind === "scalar") return type.name;
  if (type.kind === "optional") return { optional: typeForMap(type.inner) };
  if (type.kind === "list") return { list: typeForMap(type.element) };
  return { record: Object.fromEntries(type.fields.map((field) => [field.name, typeForMap(field.type)])) };
}

function sourceSpan(span: { start: { line: number; column: number; offset: number }; end: { line: number; column: number; offset: number } }): object {
  return {
    start: { line: span.start.line, column: span.start.column, offset: span.start.offset },
    end: { line: span.end.line, column: span.end.column, offset: span.end.offset },
  };
}
