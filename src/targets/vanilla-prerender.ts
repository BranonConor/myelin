import { hashValue } from "../hash.js";
import { accessibleClipboard, accessibleMotion } from "../accessible-controls.js";
import { evaluateExpression } from "../semantic.js";
import type {
  ComponentDeclaration,
  Expression,
  KeyedListDeclaration,
  ResolvedMyelin,
  RuntimeValue,
  StructuralNode,
  UiElement,
} from "../types.js";

export const prerenderProfile = "myelin-prerender/1";

interface Scope {
  module: string;
  identityParent: string;
  ownerId: string;
  values: Record<string, RuntimeValue>;
  derived: Array<{ name: string; expression: Expression }>;
  bindings: Record<string, RuntimeValue>;
}

interface SlotProjection {
  nodes: StructuralNode[];
  scope: Scope;
}

interface RenderContext {
  slots?: Record<string, SlotProjection>;
  staticFallback: boolean;
  inertForm?: boolean;
  panelLabels: Map<string, string>;
}

export interface VanillaPrerender {
  profile: typeof prerenderProfile;
  digest: string;
  interactiveHtml: string;
  staticHtml: string;
  staticHiddenElements: string[];
  staticClipboardControls: Array<{ id: string; disabled: true }>;
  state: Record<string, RuntimeValue>;
}

export function createVanillaPrerender(
  program: ResolvedMyelin,
  state: Record<string, RuntimeValue>,
): VanillaPrerender {
  const renderer = new PrerenderRenderer(program);
  const interactiveHtml = renderer.render(state, false);
  const staticHtml = renderer.render(state, true);
  const digest = hashValue({
    profile: prerenderProfile,
    sourceGraphHash: program.document.project?.sourceGraphHash ?? program.document.sourceHash,
    state,
    interactiveHtml,
    staticHtml,
  });
  return { profile: prerenderProfile, digest, interactiveHtml, staticHtml, staticHiddenElements: renderer.staticHiddenElements,
    staticClipboardControls: renderer.staticClipboardControls, state };
}

class PrerenderRenderer {
  readonly staticHiddenElements: string[] = [];
  readonly staticClipboardControls: Array<{ id: string; disabled: true }> = [];
  private readonly documents: Map<string, ResolvedMyelin["document"]>;
  private readonly imports = new Map<string, Map<string, { module: string; name: string }>>();
  private readonly motion;
  private readonly clipboard;

  constructor(private readonly program: ResolvedMyelin) {
    this.motion = accessibleMotion(program.document, program.project?.graph.entry ?? program.document.sourceFile);
    this.documents = program.project?.documents ?? new Map([[program.document.sourceFile, program.document]]);
    this.clipboard = [...this.documents].flatMap(([modulePath, document]) => accessibleClipboard(document, modulePath));
    for (const record of program.project?.graph.modules ?? []) {
      this.imports.set(record.path, new Map(record.imports.flatMap((edge) =>
        edge.names.map((item) => [item.local, { module: edge.resolvedPath, name: item.imported }]))));
    }
  }

  render(state: Record<string, RuntimeValue>, staticFallback: boolean): string {
    const module = this.program.project?.graph.entry ?? this.program.document.sourceFile;
    return this.renderNodes(this.program.document.structure, {
      module,
      identityParent: "$app",
      ownerId: "$app",
      values: state,
      derived: this.program.document.derived,
      bindings: {},
    }, { staticFallback, panelLabels: new Map() });
  }

  private renderNodes(nodes: StructuralNode[], scope: Scope, context: RenderContext): string {
    this.registerTabLabels(nodes, scope, context.panelLabels);
    let html = "";
    for (const node of nodes) {
      if (node.nodeKind === "condition") {
        const visible = Boolean(evaluateExpression(node.expression, this.environment(scope)));
        if (visible === (node.mode === "when")) html += this.renderNodes(node.children, scope, context);
      } else if (node.nodeKind === "element") {
        html += this.renderElement(node, scope, context);
      } else if (node.nodeKind === "use") {
        const resolved = this.resolveComponent(scope.module, node.component);
        const supplied = Object.fromEntries(node.inputs.map((input) => [
          input.name,
          clone(evaluateExpression(input.value, this.environment(scope))),
        ]));
        const inputs: Record<string, RuntimeValue> = {};
        for (const declaration of resolved.component.inputs) {
          if (Object.prototype.hasOwnProperty.call(supplied, declaration.name)) {
            inputs[declaration.name] = supplied[declaration.name];
          }
          else if (declaration.defaultValue) {
            inputs[declaration.name] = clone(evaluateExpression(declaration.defaultValue, { read: () => undefined }));
          }
        }
        const identity = instanceIdentity(scope.identityParent, sourceIdentity(node, scope.module));
        const values = Object.assign(Object.create(null) as Record<string, RuntimeValue>, inputs);
        const componentScope: Scope = {
          module: resolved.module,
          identityParent: identity,
          ownerId: identity,
          values,
          derived: resolved.component.derived,
          bindings: {},
        };
        for (const declaration of resolved.component.state) {
          componentScope.values[declaration.name] = clone(
            evaluateExpression(declaration.initial, this.environment(componentScope)),
          );
        }
        const slots = Object.fromEntries(node.slots.map((slot) => [
          slot.name,
          {
            nodes: slot.children,
            scope: { ...scope, identityParent: identity },
          },
        ]));
        html += this.renderNodes(resolved.component.structure, componentScope, { ...context, slots });
      } else if (node.nodeKind === "slot") {
        const fill = context.slots?.[node.name];
        if (fill) html += this.renderNodes(fill.nodes, fill.scope, { ...context, slots: undefined });
      } else {
        html += this.renderFor(node, scope, context);
      }
    }
    return html;
  }

  private renderElement(element: UiElement, scope: Scope, context: RenderContext): string {
    const properties = Object.fromEntries(element.properties.map((property) => [
      property.name,
      property.expression ? evaluateExpression(property.expression, this.environment(scope)) : property.value,
    ]));
    const sourceId = sourceIdentity(element, scope.module);
    const domId = scope.identityParent === "$app" ? element.id : `${scope.identityParent}-${element.id}`;
    const domReference = (value: RuntimeValue | undefined): string =>
      scope.identityParent === "$app" ? String(value ?? "") : `${scope.identityParent}-${String(value ?? "")}`;
    const attributes = [
      `id="${escapeHtml(domId)}"`,
      `data-myelin-kind="${element.kind}"`,
      `data-myelin-source="${sourceId}"`,
      `data-myelin-instance="${escapeHtml(scope.ownerId)}"`,
    ];
    const clipboardPair = this.clipboard.find((pair) => pair.control.source === sourceId);
    const clipboardTarget = this.clipboard.some((pair) => pair.target.source === sourceId);
    if (clipboardPair || clipboardTarget) attributes.push(`data-myelin-projection="${escapeHtml(scope.identityParent)}"`);
    if (clipboardPair) {
      if (properties.disabled !== true && !context.inertForm) attributes.push("disabled");
      if (context.staticFallback) this.staticClipboardControls.push({ id: domId, disabled: true });
    }
    if (clipboardTarget) attributes.push('aria-atomic="true"');
    if (properties.action) attributes.push(`data-action="${escapeHtml(String(properties.action))}"`);
    if (properties.disabled === true || (context.inertForm && (element.kind === "button" || element.kind === "input"))) {
      attributes.push("disabled");
    }
    if (properties.label && element.kind !== "input") attributes.push(`aria-label="${escapeHtml(String(properties.label))}"`);
    if (properties.role) attributes.push(`data-role="${escapeHtml(String(properties.role))}"`);
    if (properties.typography) attributes.push(`data-typography="${escapeHtml(String(properties.typography))}"`);
    if (properties.variant) attributes.push(`data-variant="${escapeHtml(String(properties.variant))}"`);
    if (properties.reveal === true || typeof properties.reveal === "string") {
      attributes.push(`data-reveal="${escapeHtml(properties.reveal === true ? "once" : String(properties.reveal))}"`);
    }
    if (typeof properties.transition === "string") attributes.push(`data-transition="${escapeHtml(properties.transition)}"`);
    if (typeof properties.motion === "string") attributes.push(`data-motion-policy="${escapeHtml(properties.motion)}"`);
    if (properties.motionControl === true) attributes.push("data-motion-control", ...(this.motion ? ["disabled", 'aria-pressed="false"'] : ["hidden"]));
    if (properties.motionControl === true && typeof properties.enabledLabel === "string") {
      attributes.push(`data-motion-enabled-label="${escapeHtml(properties.enabledLabel)}"`);
    }
    if (properties.motionControl === true && typeof properties.disabledLabel === "string") {
      attributes.push(`data-motion-disabled-label="${escapeHtml(properties.disabledLabel)}"`);
    }
    if (properties.live) attributes.push(`aria-live="${escapeHtml(String(properties.live))}"`);
    if (properties.labelledBy) attributes.push(`aria-labelledby="${escapeHtml(domReference(properties.labelledBy))}"`);
    if (element.kind === "panel" && context.panelLabels.has(domId)) {
      attributes.push(`aria-labelledby="${escapeHtml(context.panelLabels.get(domId)!)}"`);
    }
    if (properties.hidden === true) {
      attributes.push('data-myelin-hidden="true"');
      if (!context.staticFallback || properties.staticHidden === true) attributes.push("hidden");
      if (context.staticFallback && properties.staticHidden === true) this.staticHiddenElements.push(domId);
    }
    const childContext = element.kind === "form" && context.staticFallback
      ? { ...context, inertForm: true }
      : context;
    const listKind = element.kind === "list" || element.kind === "ordered-list";
    const children = listKind ? "" : this.renderNodes(element.children, scope, childContext);
    const content = escapeHtml(String(properties.content ?? element.content ?? ""));
    switch (element.kind) {
      case "screen": return `<main ${attributes.join(" ")}>${children}</main>`;
      case "header": return `<header ${attributes.join(" ")}>${content}${children}</header>`;
      case "nav": return `<nav ${attributes.join(" ")}>${content}${children}</nav>`;
      case "section": return `<section ${attributes.join(" ")}>${content}${children}</section>`;
      case "article": return `<article ${attributes.join(" ")}>${content}${children}</article>`;
      case "aside": return `<aside ${attributes.join(" ")}>${content}${children}</aside>`;
      case "group": return `<div ${attributes.join(" ")}>${content}${children}</div>`;
      case "footer": return `<footer ${attributes.join(" ")}>${content}${children}</footer>`;
      case "form": return `<form ${attributes.join(" ")} data-myelin-form="${escapeHtml(String(properties.form ?? element.id))}"${context.staticFallback ? ' data-myelin-static-form aria-disabled="true"' : ""}>${content}${children}</form>`;
      case "heading": {
        const level = Number(properties.level ?? 2);
        return `<h${level} ${attributes.join(" ")}>${content}${children}</h${level}>`;
      }
      case "text": return `<p ${attributes.join(" ")}>${content}${children}</p>`;
      case "link": return `<a ${attributes.join(" ")} href="${escapeHtml(safeUrl(String(properties.href ?? "")))}"${properties.target ? ` target="${escapeHtml(String(properties.target))}"` : ""}${properties.rel ? ` rel="${escapeHtml(String(properties.rel))}"` : ""}>${content}${children}</a>`;
      case "button": return `<button type="${properties.submit === true && !context.inertForm ? "submit" : "button"}" ${attributes.join(" ")}>${content}</button>`;
      case "input": return `<label class="myelin-field">${escapeHtml(String(properties.label ?? ""))}<input ${attributes.join(" ")} ${renderInputAttributes(properties, element.id)}></label>`;
      case "image": {
        const dimensions = [
          Number.isInteger(properties.width) && Number(properties.width) > 0 ? `width="${properties.width}"` : "",
          Number.isInteger(properties.height) && Number(properties.height) > 0 ? `height="${properties.height}"` : "",
        ].filter(Boolean).join(" ");
        const fit = typeof properties.assetFit === "string"
          ? ` style="object-fit:${escapeHtml(properties.assetFit)}"`
          : "";
        return `<img ${attributes.join(" ")} src="${escapeHtml(safeUrl(String(properties.src ?? "")))}" alt="${escapeHtml(String(properties.alt ?? ""))}"${dimensions ? ` ${dimensions}` : ""}${fit}>`;
      }
      case "list": {
        return `<ul ${attributes.join(" ")}>${this.renderListItems(element.children, scope, context)}</ul>`;
      }
      case "ordered-list": return `<ol ${attributes.join(" ")}>${this.renderListItems(element.children, scope, context)}</ol>`;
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
          : ` aria-controls="${escapeHtml(domReference(properties.controls))}"`;
        const tabIndex = properties.focus === "sequential" || properties.selected === true ? "0" : "-1";
        return `<button type="button" role="tab" aria-selected="${properties.selected === true}"${association} tabindex="${tabIndex}" ${attributes.join(" ")}>${content}</button>`;
      }
      case "panel": return `<div role="tabpanel" ${attributes.join(" ")}>${content}${children}</div>`;
    }
  }

  private renderFor(
    node: KeyedListDeclaration,
    scope: Scope,
    context: RenderContext,
    listItems = false,
  ): string {
    const source = evaluateExpression(node.source, this.environment(scope));
    if (!Array.isArray(source)) throw new Error("MYLR4003");
    const loopIdentity = `l-${sourceIdentity(node, scope.module)}-${hashOpaque(scope.identityParent)}`;
    const seen = new Set<string>();
    let html = "";
    for (const item of source) {
      const itemScope = { ...scope, bindings: { ...scope.bindings, [node.item]: item } };
      const canonical = canonicalKey(evaluateExpression(node.key, this.environment(itemScope)));
      if (seen.has(canonical)) throw new Error("MYLR4001");
      seen.add(canonical);
      const identity = keyedIdentity(loopIdentity, canonical);
      itemScope.identityParent = identity;
      const rendered = this.renderNodes(node.children, itemScope, context);
      html += listItems
        ? `<li data-myelin-list-item data-myelin-list-identity="${identity}">${rendered}</li>`
        : rendered;
    }
    return html;
  }

  private renderListItems(nodes: StructuralNode[], scope: Scope, context: RenderContext): string {
    let html = "";
    for (const node of nodes) {
      if (node.nodeKind === "condition") {
        const visible = Boolean(evaluateExpression(node.expression, this.environment(scope)));
        if (visible === (node.mode === "when")) html += this.renderListItems(node.children, scope, context);
      } else if (node.nodeKind === "for") {
        html += this.renderFor(node, scope, context, true);
      } else {
        const rendered = this.renderNodes([node], scope, context);
        if (rendered) {
          if (node.nodeKind === "element" && node.kind === "list-item") {
            html += rendered;
          } else {
            const identity = `s-${sourceIdentity(node, scope.module)}-${hashOpaque(scope.identityParent)}`;
            html += `<li data-myelin-list-item data-myelin-list-identity="${identity}">${rendered}</li>`;
          }
        }
      }
    }
    return html;
  }

  private environment(scope: Scope): { read(name: string): RuntimeValue | undefined } {
    const cache = new Map<string, RuntimeValue>();
    const read = (name: string): RuntimeValue | undefined => {
      if (Object.prototype.hasOwnProperty.call(scope.bindings, name)) return scope.bindings[name];
      if (Object.prototype.hasOwnProperty.call(scope.values, name)) return scope.values[name];
      if (cache.has(name)) return cache.get(name);
      const declaration = scope.derived.find((candidate) => candidate.name === name);
      if (!declaration) return undefined;
      const value = evaluateExpression(declaration.expression, { read });
      cache.set(name, value);
      return value;
    };
    return { read };
  }

  private registerTabLabels(
    nodes: StructuralNode[],
    scope: Scope,
    labels: Map<string, string>,
  ): void {
    for (const node of nodes) {
      if (node.nodeKind === "element") {
        if (node.kind === "tab") {
          const properties = Object.fromEntries(node.properties.map((property) => [
            property.name,
            property.expression ? evaluateExpression(property.expression, this.environment(scope)) : property.value,
          ]));
          if (properties.controls && properties.association !== "positional") {
            const panel = scope.identityParent === "$app"
              ? String(properties.controls)
              : `${scope.identityParent}-${String(properties.controls)}`;
            const tab = scope.identityParent === "$app" ? node.id : `${scope.identityParent}-${node.id}`;
            labels.set(panel, tab);
          }
        }
        this.registerTabLabels(node.children, scope, labels);
      } else if (node.nodeKind === "condition") {
        const visible = Boolean(evaluateExpression(node.expression, this.environment(scope)));
        if (visible === (node.mode === "when")) this.registerTabLabels(node.children, scope, labels);
      }
    }
  }

  private resolveComponent(moduleName: string, localName: string): {
    module: string;
    component: ComponentDeclaration;
  } {
    const local = this.documents.get(moduleName)?.components.find((candidate) => candidate.name === localName);
    if (local) return { module: moduleName, component: local };
    const imported = this.imports.get(moduleName)?.get(localName);
    const component = imported
      ? this.documents.get(imported.module)?.components.find((candidate) => candidate.name === imported.name)
      : undefined;
    if (!imported || !component) throw new Error("MYLR4002");
    return { module: imported.module, component };
  }
}

function renderInputAttributes(
  properties: Record<string, RuntimeValue | undefined>,
  fallbackName: string,
): string {
  return [
    `name="${escapeHtml(String(properties.field ?? fallbackName))}"`,
    `type="${escapeHtml(String(properties.type ?? "text"))}"`,
    properties.required === true ? "required" : "",
    typeof properties.minLength === "number" ? `minlength="${properties.minLength}"` : "",
    typeof properties.maxLength === "number" ? `maxlength="${properties.maxLength}"` : "",
    typeof properties.pattern === "string" ? `pattern="${escapeHtml(properties.pattern)}"` : "",
    properties.value !== undefined && properties.value !== null ? `value="${escapeHtml(String(properties.value))}"` : "",
  ].filter(Boolean).join(" ");
}

function sourceIdentity(node: StructuralNode, modulePath: string): string {
  return hashValue({
    module: modulePath,
    kind: node.nodeKind,
    identity: node.nodeKind === "element" || node.nodeKind === "use"
      ? node.id
      : node.nodeKind === "slot"
        ? node.name
        : node.span.start.offset,
    offset: node.span.start.offset,
  });
}

function hashOpaque(value: string): string {
  let first = 0xcbf29ce484222325n;
  let second = 0x84222325cbf29ce4n;
  for (const character of value) {
    const code = BigInt(character.codePointAt(0) ?? 0);
    first = BigInt.asUintN(64, (first ^ code) * 0x100000001b3n);
    second = BigInt.asUintN(64, (second ^ (code + 0x9dn)) * 0x100000001b3n);
  }
  return first.toString(36) + second.toString(36);
}

function instanceIdentity(parentIdentity: string, sourceId: string): string {
  return `i-${sourceId}-${hashOpaque(parentIdentity)}`;
}

function canonicalKey(value: RuntimeValue): string {
  if (typeof value === "string") return `string:${JSON.stringify(value)}`;
  if (typeof value === "number" && Number.isFinite(value)) return `number:${String(value)}`;
  throw new Error("MYLR4003");
}

function keyedIdentity(loopIdentity: string, canonical: string): string {
  return `k-${hashOpaque(`${loopIdentity}\u0000${canonical}`)}`;
}

function clone<T extends RuntimeValue>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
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
