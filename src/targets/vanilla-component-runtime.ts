import { hashValue } from "../hash.js";
import { neutralEffects } from "../neutral-presentation.js";
import { accessibleClipboard, accessibleMotion } from "../accessible-controls.js";
import { renderPageMotionRuntime } from "./vanilla-motion-runtime.js";
import { renderClipboardStatusRuntime } from "./vanilla-clipboard-runtime.js";
import {
  capabilityContractDigest,
  type CapabilityManifest,
} from "../capability-checker.js";
import type {
  CapabilityDeclaration,
  ComponentDeclaration,
  MyelinDocument,
  ResolvedMyelin,
  RuntimeValue,
  StructuralNode,
} from "../types.js";
import type { VanillaPrerender } from "./vanilla-prerender.js";

export function renderComponentRuntime(
  program: ResolvedMyelin,
  initialState: Record<string, RuntimeValue>,
  capabilityManifest?: CapabilityManifest,
  prerender?: VanillaPrerender,
): string {
  const documents = program.project
    ? [...program.project.documents.entries()]
    : [[program.document.sourceFile, program.document] as const];
  const graphRecords = new Map(program.project?.graph.modules.map((record) => [record.path, record]));
  const modules = Object.fromEntries(documents.map(([modulePath, document]) => [
    modulePath,
    {
      imports: Object.fromEntries((graphRecords.get(modulePath)?.imports ?? []).flatMap((edge) =>
        edge.names.map((item) => [item.local, `${edge.resolvedPath}#${item.imported}`]))),
      locals: Object.fromEntries(document.components.map((component) => [
        component.name,
        `${modulePath}#${component.name}`,
      ])),
      contracts: Object.fromEntries(document.capabilities.map((capability) => [
        capability.name,
        `${modulePath}#${capability.name}`,
      ])),
    },
  ]));
  const components = Object.fromEntries(documents.flatMap(([modulePath, document]) =>
    document.components.map((component) => [
      `${modulePath}#${component.name}`,
      serializeComponent(component, modulePath),
    ])));
  const contracts = Object.fromEntries(documents.flatMap(([modulePath, document]) =>
    document.capabilities.map((capability) => [
      `${modulePath}#${capability.name}`,
      serializeCapability(capability, modulePath),
    ])));
  const entryModule = program.project?.graph.entry ?? program.document.sourceFile;
  const motion = accessibleMotion(program.document, entryModule);
  const neutral = program.document.languageVersion === "0.8";
  const requested = neutral ? neutralEffects(program) : undefined;
  const emitReveal = !neutral || requested!.reveal;
  const emitExperienceListeners = emitReveal || Boolean(motion);
  const clipboard = documents.flatMap(([modulePath, document]) => accessibleClipboard(document, modulePath));
  const runtimeProgram = {
    entryModule,
    ...(motion ? { accessibleMotion: motion } : {}),
    ...(clipboard.length ? { accessibleClipboard: clipboard } : {}),
    motionStorageKey: `myelin-motion:${hashValue(program.document.project?.sourceGraphHash ?? program.document.sourceHash)}`,
    modules,
    components,
    contracts,
    app: {
      module: entryModule,
      capabilityRequirements: stripSpans(program.document.capabilityRequirements),
      structure: serializeNodes(program.document.structure, entryModule),
      derived: stripSpans(program.document.derived),
      actions: serializeActions(program.document.actions, entryModule, "$app"),
      invariants: stripSpans(program.document.invariants.filter((invariant) => invariant.class !== "static")),
    },
  };
  const prerenderContract = prerender
    ? {
        profile: prerender.profile,
        digest: prerender.digest,
        interactiveHtml: prerender.interactiveHtml,
        staticHtml: prerender.staticHtml,
        state: prerender.state,
      }
    : null;

  return `  const program = ${embedJson(runtimeProgram)};
  const capabilityManifest = ${embedJson(capabilityManifest ?? null)};
  const prerenderContract = ${embedJson(prerenderContract)};
  const initialAppState = ${embedJson(initialState)};
  const root = document.querySelector?.("[data-myelin-root]") ?? document.documentElement;
  const runtimeOwnerKey = Symbol.for("myelin.runtime.owner");
  root[runtimeOwnerKey]?.destroy?.();
  const externalQueue = [];
  const eventQueue = [];
  const adapterStartQueue = [];
  const installedAdapters = new Map();
  const internalTasks = new Map();
  const activeSlots = new Map();
  const taskRecords = [];
  const mockCompletions = [];
  const logicalWakeups = [];
  const formErrors = new Map();
  const feedbackControls = new Map();
  const presentationStatuses = new Map();
  const presentationCleanups = new Set();
  let feedbackRootObserver;
  let feedbackRootAncestors = [];
  let feedbackObservationUnavailable = false;
  let running = false;
  let renderCount = 0;
  let currentHtml = "";
  let taskSequence = 0;
  let ownerGenerationSequence = 0;
  let scheduleSequence = 0;
  let traceSequence = 0;
  let logicalTurn = 0;
  let startupReady = false;
  const trace = [];

class EvaluationFailure extends Error {
  constructor(code = "MYLR3003") { super(code); this.code = code; }
}
class InvariantFailure extends Error {
  constructor(code, invariant, action) { super(code); this.code = code; this.invariant = invariant; this.action = action; }
}
class CapabilityFailure extends Error {
  constructor(code, reason, metadata = {}) { super(code); this.code = code; this.reason = reason; this.metadata = metadata; }
}
class HydrationFailure extends Error {
  constructor(reason) { super("MYLR6001"); this.code = "MYLR6001"; this.reason = reason; }
}
const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const recordTrace = (entry) => trace.push({ order: ++traceSequence, turn: logicalTurn, ...entry });
let committed = { appState: clone(initialAppState), instances: {}, keyed: {} };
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
    case "member": {
      const object = evaluate(expression.object, environment);
      if (object === null && !expression.safe) throw new EvaluationFailure();
      return object === null ? null : object?.[expression.field] ?? null;
    }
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
      if (expression.callee === "contains") return typeof args[0] === "string" ? args[0].includes(args[1]) : args[0].some((value) => equal(value, args[1]));
      if (expression.callee === "startsWith") return args[0].startsWith(args[1]);
      if (expression.callee === "endsWith") return args[0].endsWith(args[1]);
      if (expression.callee === "trim") return args[0].replace(/^[\\\\u0009-\\\\u000d\\\\u0020]+|[\\\\u0009-\\\\u000d\\\\u0020]+$/gu, "");
      if (expression.callee === "abs") return finite(Math.abs(args[0]));
      if (expression.callee === "min") return finite(Math.min(args[0], args[1]));
      if (expression.callee === "max") return finite(Math.max(args[0], args[1]));
      return finite(Math.floor(args[0] + 0.5));
    }
  }
}
function resolveComponent(moduleName, localName) {
  const module = program.modules[moduleName];
  const key = module?.locals[localName] ?? module?.imports[localName];
  const component = key ? program.components[key] : undefined;
  if (!component) throw new EvaluationFailure("MYLR4002");
  return { key, component };
}
function resolveContract(moduleName, localName) {
  const module = program.modules[moduleName];
  const key = module?.contracts?.[localName] ?? module?.imports[localName];
  const contract = key ? program.contracts[key] : undefined;
  if (!contract) throw new CapabilityFailure("MYLR5001", "unknown-contract");
  return { key, contract };
}
function valuesFor(scope, runtime) {
  if (scope.ownerId === "$app") return runtime.appState;
  const instance = runtime.instances[scope.ownerId];
  if (!instance) throw new EvaluationFailure("MYLR4002");
  return { ...instance.inputs, ...instance.state };
}
function environmentFor(scope, runtime, beforeRuntime = runtime, afterRuntime = runtime, parameter) {
  const cache = new Map();
  const readFrom = (name, selectedRuntime) => {
    if (parameter && name === parameter.name) return parameter.value;
    if (scope.bindings && Object.prototype.hasOwnProperty.call(scope.bindings, name)) return scope.bindings[name];
    const values = valuesFor(scope, selectedRuntime);
    if (Object.prototype.hasOwnProperty.call(values, name)) return values[name];
    const declaration = scope.derived.find((candidate) => candidate.name === name);
    if (!declaration) return undefined;
    const cacheKey = selectedRuntime === runtime ? name : String(selectedRuntime === beforeRuntime ? "before:" : "after:") + name;
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const value = evaluate(declaration.expression, {
      read: (child) => readFrom(child, selectedRuntime),
      changed: () => false,
    });
    cache.set(cacheKey, value);
    return value;
  };
  const snapshot = (selectedRuntime) => {
    const values = valuesFor(scope, selectedRuntime);
    return Object.fromEntries([...Object.keys(values), ...scope.derived.map((item) => item.name)]
      .map((name) => [name, readFrom(name, selectedRuntime)]));
  };
  return {
    read(name) {
      if (name === "before") return snapshot(beforeRuntime);
      if (name === "after") return snapshot(afterRuntime);
      return readFrom(name, runtime);
    },
    changed(name) {
      const before = valuesFor(scope, beforeRuntime);
      const after = valuesFor(scope, afterRuntime);
      return !equal(before[name], after[name]);
    },
  };
}
function createScope(ownerId, moduleName, definition, identityParent = ownerId, capabilities = {}) {
  return {
    ownerId,
    identityParent,
    module: moduleName,
    derived: definition.derived,
    actions: definition.actions,
    invariants: definition.invariants,
    capabilityRequirements: definition.capabilityRequirements ?? [],
    capabilities,
    bindings: {},
  };
}
function hashOpaque(value) {
  let first = 0xcbf29ce484222325n;
  let second = 0x84222325cbf29ce4n;
  for (const character of value) {
    const code = BigInt(character.codePointAt(0));
    first = BigInt.asUintN(64, (first ^ code) * 0x100000001b3n);
    second = BigInt.asUintN(64, (second ^ (code + 0x9dn)) * 0x100000001b3n);
  }
  return first.toString(36) + second.toString(36);
}
function instanceIdentity(parentIdentity, sourceId) {
  return "i-" + sourceId + "-" + hashOpaque(parentIdentity);
}
function canonicalKey(value) {
  if (typeof value === "string") return "string:" + JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return "number:" + String(value);
  throw new EvaluationFailure("MYLR4003");
}
function keyedIdentity(loopIdentity, canonical) {
  return "k-" + hashOpaque(loopIdentity + "\\u0000" + canonical);
}
function initializeInstance(runtime, identity, key, component, inputs, parentOwner, handlers, capabilities, sourceId) {
  const state = Object.create(null);
  const temporary = {
    key,
    inputs: clone(inputs),
    state,
    parentOwner,
    handlers: clone(handlers),
    capabilities: clone(capabilities),
    sourceId,
    generation: ++ownerGenerationSequence,
  };
  runtime.instances[identity] = temporary;
  const scope = createScope(identity, component.module, component, identity, capabilities);
  for (const declaration of component.state) {
    state[declaration.name] = clone(evaluate(declaration.initial, environmentFor(scope, runtime)));
  }
  return temporary;
}
const escapeHtml = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
function safeUrl(value) {
  const trimmed = String(value).trim();
  if (!trimmed || trimmed.startsWith("//") || trimmed.includes("\\\\") || /&(?:#\\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/i.test(trimmed) || /[\\u0000-\\u001f\\u007f]/.test(trimmed)) {
    throw new EvaluationFailure("MYLR2020");
  }
  if (/^(?:https?:|\\/|\\.{1,2}\\/|#)/i.test(trimmed) || !trimmed.includes(":")) return trimmed;
  throw new EvaluationFailure("MYLR2020");
}
function symbolGlyph(value) {
  const symbols = { external: "↗", down: "↓", flow: "→", separator: "/", brand: "M", diamond: "", ellipsis: "⋮" };
  if (!Object.hasOwn(symbols, value)) throw new EvaluationFailure("MYLR2031");
  return symbols[value];
}
function renderElement(node, scope, runtime, context) {
  const environment = environmentFor(scope, runtime);
  const properties = Object.fromEntries(node.properties.map((property) => [
    property.name,
    property.expression ? evaluate(property.expression, environment) : property.value,
  ]));
  const domId = scope.identityParent === "$app" ? node.id : scope.identityParent + "-" + node.id;
  const domReference = (value) => scope.identityParent === "$app" ? value : scope.identityParent + "-" + value;
  const attributes = [
    'id="' + escapeHtml(domId) + '"',
    'data-myelin-kind="' + node.kind + '"',
    'data-myelin-source="' + node.sourceId + '"',
    'data-myelin-instance="' + escapeHtml(scope.ownerId) + '"',
  ];
  const clipboardPair = program.accessibleClipboard?.find((pair) => pair.control.source === node.sourceId);
  const clipboardTarget = program.accessibleClipboard?.some((pair) => pair.target.source === node.sourceId);
  if (clipboardPair || clipboardTarget) attributes.push('data-myelin-projection="' + escapeHtml(scope.identityParent) + '"');
  if (clipboardPair) {
    if (properties.disabled !== true) attributes.push("disabled");
    context.clipboard.controls.push({ contract: clipboardPair, domId, source: node.sourceId,
      owner: scope.ownerId, projection: scope.identityParent, disabled: properties.disabled === true });
  }
  if (clipboardTarget) {
    attributes.push('aria-atomic="true"');
    context.clipboard.targets.push({ domId, source: node.sourceId, owner: scope.ownerId,
      projection: scope.identityParent, content: String(properties.content ?? node.content ?? ""),
      expression: node.properties.find((property) => property.name === "content")?.expression, scope });
  }
  if (properties.action) attributes.push('data-action="' + escapeHtml(properties.action) + '"');
  if (properties.disabled === true) attributes.push("disabled");
  if (properties.label && node.kind !== "input") attributes.push('aria-label="' + escapeHtml(properties.label) + '"');
  if (properties.role) attributes.push('data-role="' + escapeHtml(properties.role) + '"');
  if (properties.typography) attributes.push('data-typography="' + escapeHtml(properties.typography) + '"');
  if (properties.variant) attributes.push('data-variant="' + escapeHtml(properties.variant) + '"');
  if (properties.reveal === true || typeof properties.reveal === "string") {
    attributes.push('data-reveal="' + escapeHtml(properties.reveal === true ? "once" : properties.reveal) + '"');
  }
  if (typeof properties.transition === "string") attributes.push('data-transition="' + escapeHtml(properties.transition) + '"');
  if (typeof properties.motion === "string") attributes.push('data-motion-policy="' + escapeHtml(properties.motion) + '"');
  if (properties.motionControl === true) attributes.push("data-motion-control", ...(program.accessibleMotion ? ["disabled", 'aria-pressed="false"'] : ["hidden"]));
  if (properties.motionControl === true && typeof properties.enabledLabel === "string") attributes.push('data-motion-enabled-label="' + escapeHtml(properties.enabledLabel) + '"');
  if (properties.motionControl === true && typeof properties.disabledLabel === "string") attributes.push('data-motion-disabled-label="' + escapeHtml(properties.disabledLabel) + '"');
  if (properties.live) attributes.push('aria-live="' + escapeHtml(properties.live) + '"');
  if (properties.labelledBy) attributes.push('aria-labelledby="' + escapeHtml(domReference(properties.labelledBy)) + '"');
  if (node.kind === "panel" && context.panelLabels.has(domId)) attributes.push('aria-labelledby="' + escapeHtml(context.panelLabels.get(domId)) + '"');
  if (properties.hidden === true) attributes.push('data-myelin-hidden="true"', "hidden");
  const listKind = node.kind === "list" || node.kind === "ordered-list";
  const children = listKind ? "" : renderNodes(node.children, scope, runtime, context);
  const content = escapeHtml(properties.content ?? node.content ?? "");
  if (node.kind === "button" && properties.feedback === "clipboard-success") {
    context.feedback.push({
      domId, source: node.sourceId, owner: scope.ownerId, action: properties.action,
      label: properties.feedbackLabel, duration: properties.feedbackDuration,
      content: String(properties.content ?? node.content ?? ""),
    });
  }
  if (node.kind === "screen") return '<main ' + attributes.join(" ") + '>' + children + '</main>';
  if (node.kind === "header") return '<header ' + attributes.join(" ") + '>' + content + children + '</header>';
  if (node.kind === "nav") return '<nav ' + attributes.join(" ") + '>' + content + children + '</nav>';
  if (node.kind === "section") return '<section ' + attributes.join(" ") + '>' + content + children + '</section>';
  if (node.kind === "article") return '<article ' + attributes.join(" ") + '>' + content + children + '</article>';
  if (node.kind === "aside") return '<aside ' + attributes.join(" ") + '>' + content + children + '</aside>';
  if (node.kind === "group") return '<div ' + attributes.join(" ") + '>' + content + children + '</div>';
  if (node.kind === "footer") return '<footer ' + attributes.join(" ") + '>' + content + children + '</footer>';
  if (node.kind === "form") return '<form ' + attributes.join(" ") + ' data-myelin-form="' + escapeHtml(properties.form ?? node.id) + '">' + content + children + '</form>';
  if (node.kind === "heading") { const level = Number(properties.level ?? 2); return '<h' + level + ' ' + attributes.join(" ") + '>' + content + children + '</h' + level + '>'; }
  if (node.kind === "text") return '<p ' + attributes.join(" ") + '>' + content + children + '</p>';
  if (node.kind === "link") return '<a ' + attributes.join(" ") + ' href="' + escapeHtml(safeUrl(properties.href)) + '"' + (properties.target ? ' target="' + escapeHtml(properties.target) + '"' : "") + (properties.rel ? ' rel="' + escapeHtml(properties.rel) + '"' : "") + '>' + content + children + '</a>';
  if (node.kind === "button") return '<button type="' + (properties.submit === true ? "submit" : "button") + '" ' + attributes.join(" ") + '>' + content + '</button>';
  if (node.kind === "input") {
    const inputAttributes = [
      'name="' + escapeHtml(properties.field ?? node.id) + '"',
      'type="' + escapeHtml(properties.type ?? "text") + '"',
      properties.required === true ? "required" : "",
      typeof properties.minLength === "number" ? 'minlength="' + properties.minLength + '"' : "",
      typeof properties.maxLength === "number" ? 'maxlength="' + properties.maxLength + '"' : "",
      typeof properties.pattern === "string" ? 'pattern="' + escapeHtml(properties.pattern) + '"' : "",
      properties.value !== undefined && properties.value !== null ? 'value="' + escapeHtml(properties.value) + '"' : "",
    ].filter(Boolean).join(" ");
    return '<label class="myelin-field">' + escapeHtml(properties.label ?? "") + '<input ' + attributes.join(" ") + " " + inputAttributes + '></label>';
  }
  if (node.kind === "image") {
    const dimensions = [
      Number.isInteger(properties.width) && properties.width > 0 ? 'width="' + properties.width + '"' : "",
      Number.isInteger(properties.height) && properties.height > 0 ? 'height="' + properties.height + '"' : "",
    ].filter(Boolean).join(" ");
    const fit = typeof properties.assetFit === "string" ? ' style="object-fit:' + escapeHtml(properties.assetFit) + '"' : "";
    return '<img ' + attributes.join(" ") + ' src="' + escapeHtml(safeUrl(properties.src ?? "")) + '" alt="' + escapeHtml(properties.alt ?? "") + '"' + (dimensions ? " " + dimensions : "") + fit + '>';
  }
  if (node.kind === "list") return '<ul ' + attributes.join(" ") + '>' + renderListItems(node.children, scope, runtime, context) + '</ul>';
  if (node.kind === "ordered-list") return '<ol ' + attributes.join(" ") + '>' + renderListItems(node.children, scope, runtime, context) + '</ol>';
  if (node.kind === "list-item") return '<li ' + attributes.join(" ") + '>' + content + children + '</li>';
  if (node.kind === "description-list") return '<dl ' + attributes.join(" ") + '>' + children + '</dl>';
  if (node.kind === "term") return '<dt ' + attributes.join(" ") + '>' + content + children + '</dt>';
  if (node.kind === "description") return '<dd ' + attributes.join(" ") + '>' + content + children + '</dd>';
  if (node.kind === "phrase") return content + children;
  if (node.kind === "label") return '<span ' + attributes.join(" ") + '>' + content + children + '</span>';
  if (node.kind === "bold") return '<b ' + attributes.join(" ") + '>' + content + children + '</b>';
  if (node.kind === "italic") return '<i ' + attributes.join(" ") + '>' + content + children + '</i>';
  if (node.kind === "strong") return '<strong ' + attributes.join(" ") + '>' + content + children + '</strong>';
  if (node.kind === "emphasis") return '<em ' + attributes.join(" ") + '>' + content + children + '</em>';
  if (node.kind === "break") return '<br ' + attributes.join(" ") + '>';
  if (node.kind === "symbol") return '<span ' + attributes.join(" ") + ' aria-hidden="true">' + escapeHtml(symbolGlyph(properties.content ?? node.content ?? "")) + '</span>';
  if (node.kind === "cue") return '<i ' + attributes.join(" ") + ' aria-hidden="true">' + escapeHtml(symbolGlyph(properties.content ?? node.content ?? "")) + '</i>';
  if (node.kind === "code") return '<code ' + attributes.join(" ") + '>' + content + '</code>';
  if (node.kind === "codeblock") return '<pre ' + attributes.join(" ") + '><code>' + content + children + '</code></pre>';
  if (node.kind === "tabs") return '<div role="tablist" ' + attributes.join(" ") + '>' + children + '</div>';
  if (node.kind === "tab") {
    const association = properties.association === "positional" ? "" : ' aria-controls="' + escapeHtml(domReference(properties.controls)) + '"';
    const tabIndex = properties.focus === "sequential" || properties.selected === true ? "0" : "-1";
    return '<button type="button" role="tab" aria-selected="' + String(properties.selected === true) + '"' + association + ' tabindex="' + tabIndex + '" ' + attributes.join(" ") + '>' + content + '</button>';
  }
  if (node.kind === "panel") return '<div role="tabpanel" ' + attributes.join(" ") + '>' + content + children + '</div>';
  throw new EvaluationFailure("MYLR2032");
}
function renderUse(node, callerScope, runtime, context) {
  const resolved = resolveComponent(callerScope.module, node.component);
  const inputEnvironment = environmentFor(callerScope, runtime);
  const supplied = Object.fromEntries(node.inputs.map((input) => [input.name, clone(evaluate(input.value, inputEnvironment))]));
  const inputs = Object.create(null);
  for (const declaration of resolved.component.inputs) {
    inputs[declaration.name] = Object.prototype.hasOwnProperty.call(supplied, declaration.name)
      ? supplied[declaration.name]
      : clone(evaluate(declaration.defaultValue, { read: () => undefined, changed: () => false }));
  }
  const identity = instanceIdentity(callerScope.identityParent, node.sourceId);
  let instance = runtime.instances[identity];
  const handlers = Object.fromEntries(node.handlers.map((handler) => [handler.event, handler.action]));
  const capabilities = Object.fromEntries(node.capabilities.map((supply) => [
    supply.requirement,
    callerScope.capabilities[supply.capability],
  ]));
  if (Object.values(capabilities).some((alias) => !alias)) throw new CapabilityFailure("MYLR5003", "capability-forwarding-denied");
  if (!instance) instance = initializeInstance(runtime, identity, resolved.key, resolved.component, inputs, callerScope.ownerId, handlers, capabilities, node.sourceId);
  else {
    if (instance.key !== resolved.key) throw new EvaluationFailure("MYLR4002");
    instance.inputs = clone(inputs);
    instance.parentOwner = callerScope.ownerId;
    instance.handlers = clone(handlers);
    instance.capabilities = clone(capabilities);
    instance.sourceId = node.sourceId;
  }
  context.seen.add(identity);
  const scope = createScope(identity, resolved.component.module, resolved.component, identity, instance.capabilities);
  const slots = Object.fromEntries(node.slots.map((slot) => [
    slot.name,
    { nodes: slot.children, scope: { ...callerScope, identityParent: identity } },
  ]));
  return renderNodes(resolved.component.structure, scope, runtime, { ...context, slots });
}
function renderFor(node, scope, runtime, context, listItems = false) {
  const source = evaluate(node.source, environmentFor(scope, runtime));
  if (!Array.isArray(source)) throw new EvaluationFailure("MYLR4003");
  const loopIdentity = "l-" + node.sourceId + "-" + hashOpaque(scope.identityParent);
  const previous = context.beforeRuntime.keyed[loopIdentity] ?? [];
  const next = [];
  const seen = new Set();
  let html = "";
  for (const item of source) {
    const itemScope = {
      ...scope,
      bindings: { ...scope.bindings, [node.item]: item },
    };
    const canonical = canonicalKey(evaluate(node.key, environmentFor(itemScope, runtime)));
    if (seen.has(canonical)) throw new EvaluationFailure("MYLR4001");
    seen.add(canonical);
    next.push(canonical);
    const identity = keyedIdentity(loopIdentity, canonical);
    itemScope.identityParent = identity;
    const rendered = renderNodes(node.children, itemScope, runtime, context);
    html += listItems
      ? '<li data-myelin-list-item data-myelin-list-identity="' + identity + '">' + rendered + '</li>'
      : rendered;
  }
  for (let index = 0; index < next.length; index += 1) {
    const canonical = next[index];
    const previousIndex = previous.indexOf(canonical);
    context.keyedOps.push({
      type: previousIndex < 0 ? "keyed-create" : previousIndex === index ? "keyed-retain" : "keyed-move",
      loop: loopIdentity,
      identity: keyedIdentity(loopIdentity, canonical),
    });
  }
  for (const canonical of previous) {
    if (!seen.has(canonical)) {
      context.keyedOps.push({
        type: "keyed-remove",
        loop: loopIdentity,
        identity: keyedIdentity(loopIdentity, canonical),
      });
    }
  }
  runtime.keyed[loopIdentity] = next;
  context.seenLoops.add(loopIdentity);
  return html;
}
function renderListItems(nodes, scope, runtime, context) {
  let html = "";
  for (const node of nodes) {
    if (node.nodeKind === "condition") {
      const visible = Boolean(evaluate(node.expression, environmentFor(scope, runtime)));
      if (visible === (node.mode === "when")) html += renderListItems(node.children, scope, runtime, context);
    } else if (node.nodeKind === "for") {
      html += renderFor(node, scope, runtime, context, true);
    } else {
      const rendered = renderNodes([node], scope, runtime, context);
      if (rendered) {
        if (node.nodeKind === "element" && node.kind === "list-item") html += rendered;
        else {
          const identity = "s-" + node.sourceId + "-" + hashOpaque(scope.identityParent);
          html += '<li data-myelin-list-item data-myelin-list-identity="' + identity + '">' + rendered + '</li>';
        }
      }
    }
  }
  return html;
}
function renderNodes(nodes, scope, runtime, context) {
  registerTabLabels(nodes, scope, runtime, context.panelLabels);
  let html = "";
  for (const node of nodes) {
    if (node.nodeKind === "condition") {
      const visible = Boolean(evaluate(node.expression, environmentFor(scope, runtime)));
      if (visible === (node.mode === "when")) html += renderNodes(node.children, scope, runtime, context);
      continue;
    }
    if (node.nodeKind === "element") { html += renderElement(node, scope, runtime, context); continue; }
    if (node.nodeKind === "use") { html += renderUse(node, scope, runtime, context); continue; }
    if (node.nodeKind === "slot") {
      const fill = context.slots?.[node.name];
      if (fill) html += renderNodes(fill.nodes, fill.scope, runtime, { ...context, slots: undefined });
      continue;
    }
    if (node.nodeKind === "for") {
      html += renderFor(node, scope, runtime, context);
      continue;
    }
    throw new EvaluationFailure("MYLR4003");
  }
  return html;
}
function registerTabLabels(nodes, scope, runtime, labels) {
  for (const node of nodes) {
    if (node.nodeKind === "element") {
      if (node.kind === "tab") {
        const environment = environmentFor(scope, runtime);
        const properties = Object.fromEntries(node.properties.map((property) => [
          property.name,
          property.expression ? evaluate(property.expression, environment) : property.value,
        ]));
        if (properties.controls && properties.association !== "positional") {
          const panel = scope.identityParent === "$app" ? String(properties.controls) : scope.identityParent + "-" + String(properties.controls);
          const tab = scope.identityParent === "$app" ? node.id : scope.identityParent + "-" + node.id;
          labels.set(panel, tab);
        }
      }
      registerTabLabels(node.children, scope, runtime, labels);
    } else if (node.nodeKind === "condition") {
      const visible = Boolean(evaluate(node.expression, environmentFor(scope, runtime)));
      if (visible === (node.mode === "when")) registerTabLabels(node.children, scope, runtime, labels);
    }
  }
}
function allScopes(runtime) {
  const appCapabilities = Object.fromEntries(program.app.capabilityRequirements.map((requirement) => [requirement.alias, requirement.alias]));
  const scopes = [createScope("$app", program.entryModule, program.app, "$app", appCapabilities)];
  for (const [identity, instance] of Object.entries(runtime.instances)) {
    const component = program.components[instance.key];
    if (component) scopes.push(createScope(identity, component.module, component, identity, instance.capabilities));
  }
  return scopes;
}
function evaluateAlwaysInvariants(runtime, beforeRuntime, actionName) {
  for (const scope of allScopes(runtime)) {
    for (const invariant of scope.invariants) {
      if (invariant.class === "always" && !evaluate(invariant.expression, environmentFor(scope, runtime, beforeRuntime, runtime))) {
        throw new InvariantFailure("MYLR3001", invariant.id, actionName);
      }
    }
  }
}
function renderRuntime(runtime, beforeRuntime, actionName) {
  const context = {
    seen: new Set(),
    seenLoops: new Set(),
    keyedOps: [],
    removedOwners: [],
    beforeRuntime,
    slots: undefined,
    panelLabels: new Map(),
    feedback: [],
    clipboard: { controls: [], targets: [] },
  };
  const appCapabilities = Object.fromEntries(program.app.capabilityRequirements.map((requirement) => [requirement.alias, requirement.alias]));
  const appScope = createScope("$app", program.entryModule, program.app, "$app", appCapabilities);
  const html = renderNodes(program.app.structure, appScope, runtime, context);
  for (const identity of Object.keys(runtime.instances)) {
    if (!context.seen.has(identity)) {
      context.removedOwners.push(identity);
      delete runtime.instances[identity];
    }
  }
  for (const identity of Object.keys(runtime.keyed)) {
    if (!context.seenLoops.has(identity)) delete runtime.keyed[identity];
  }
  evaluateAlwaysInvariants(runtime, beforeRuntime, actionName);
  return { html, keyedOps: context.keyedOps, removedOwners: context.removedOwners, feedback: context.feedback, clipboard: context.clipboard };
}
function dispatch(type, detail) {
  if (typeof root.dispatchEvent !== "function") return;
  const event = typeof CustomEvent === "function" ? new CustomEvent(type, { bubbles: true, detail }) : { type, bubbles: true, detail };
  root.dispatchEvent(event);
}
function syncAttributes(current, desired) {
  for (const attribute of [...current.attributes]) {
    if (!desired.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
  }
  for (const attribute of [...desired.attributes]) {
    if (current.getAttribute(attribute.name) !== attribute.value) current.setAttribute(attribute.name, attribute.value);
  }
}
function reconcileNode(current, desired) {
  if (current.nodeType !== desired.nodeType
    || (current.nodeType === 1 && current.tagName !== desired.tagName)) {
    current.replaceWith(desired.cloneNode(true));
    return;
  }
  if (current.nodeType === 3) {
    if (current.nodeValue !== desired.nodeValue) current.nodeValue = desired.nodeValue;
    return;
  }
  pageMotion?.reconcile(current, desired);
  clipboardStatus?.reconcileNode(current, desired);
  syncAttributes(current, desired);
  const status = presentationStatuses.get(current);
  if (status?.isCurrent()) {
    status.content = desired.textContent;
    if (status.value !== undefined) desired.textContent = status.value;
  }
  reconcileChildren(current, desired);
}
function reconcileChildren(currentParent, desiredParent) {
  const desiredChildren = [...desiredParent.childNodes];
  for (let index = 0; index < desiredChildren.length; index += 1) {
    const desired = desiredChildren[index];
    const desiredId = desired.nodeType === 1
      ? desired.id || desired.getAttribute("data-myelin-list-identity") || ""
      : "";
    let current = currentParent.childNodes[index];
    const currentId = current?.nodeType === 1
      ? current.id || current.getAttribute("data-myelin-list-identity") || ""
      : "";
    if (desiredId && currentId !== desiredId) {
      const retained = [...currentParent.children].find((candidate) =>
        (candidate.id || candidate.getAttribute("data-myelin-list-identity")) === desiredId);
      if (retained) {
        synchronizeFeedbackRoot();
        currentParent.insertBefore(retained, current ?? null);
        clipboardStatus?.retainedMove(retained);
        current = retained;
      } else {
        currentParent.insertBefore(desired.cloneNode(true), current ?? null);
        continue;
      }
    }
    if (!current) currentParent.appendChild(desired.cloneNode(true));
    else reconcileNode(current, desired);
  }
  while (currentParent.childNodes.length > desiredChildren.length) currentParent.lastChild.remove();
}
function applyRender(html, feedback = [], clipboard = { controls: [], targets: [] }) {
  clipboardStatus?.prepare(clipboard);
  synchronizeFeedbackRoot();
  const active = document.activeElement;
  const activeId = active?.id;
  const focusAncestors = [];
  for (let node = active?.parentElement; node && node !== root; node = node.parentElement) {
    if (node.id) focusAncestors.push(node.id);
  }
  if (typeof document.createElement === "function" && root.childNodes) {
    const template = document.createElement("template");
    template.innerHTML = html;
    reconcileChildren(root, template.content);
  } else {
    root.innerHTML = html;
  }
  currentHtml = html;
  renderCount += 1;
  const publicState = clone(committed.appState);
  root.dataset.myelinState = JSON.stringify(publicState);
  root.dataset.myelinRenderCount = String(renderCount);
  document.documentElement.dataset.myelinState = JSON.stringify(publicState);
  document.documentElement.dataset.myelinRenderCount = String(renderCount);
  applyFormErrors();
  enhanceDocument();
  reconcileFeedback(feedback);
  clipboardStatus?.reconcile();
  if (active && !document.contains?.(active)) {
    const replacement = activeId ? document.getElementById?.(activeId) : undefined;
    const ancestor = focusAncestors
      .map((id) => document.getElementById?.(id))
      .find((node) => node?.matches?.("button,input,[tabindex]:not([tabindex='-1'])"));
    (replacement?.matches?.("button,input,[tabindex]:not([tabindex='-1'])") ? replacement : ancestor ?? root).focus?.();
  }
  function applyFormErrors() {
    for (const [formId, errors] of formErrors) {
      const form = [...(root.querySelectorAll?.("[data-myelin-form]") ?? [])]
        .find((candidate) => candidate.getAttribute("data-myelin-form") === formId);
      if (!form) continue;
      for (const prior of form.querySelectorAll?.("[data-myelin-error-for]") ?? []) prior.remove();
      for (const error of errors) {
        const control = form.elements?.namedItem?.(error.field);
        if (!control) continue;
        const errorId = String(control.id || formId + "-" + error.field) + "-error";
        const message = document.createElement?.("p");
        if (message) {
          message.id = errorId;
          message.dataset.myelinErrorFor = error.field;
          message.setAttribute("role", "alert");
          message.textContent = error.message;
          control.closest?.("label")?.append?.(message);
        }
        control.setAttribute?.("aria-invalid", "true");
        control.setAttribute?.("aria-errormessage", errorId);
      }
    }
  }
}
function feedbackNow() {
  return globalThis.performance?.now?.() ?? Date.now();
}
function synchronizeFeedbackRoot(records = feedbackRootObserver?.takeRecords() ?? []) {
  if (!feedbackRootObserver || destroyed) return;
  clipboardStatus?.synchronize(records);
  const removed = records.some((record) =>
    [...record.removedNodes].some((node) => feedbackRootAncestors.includes(node)));
  if (removed || !root.isConnected) {
    for (const record of feedbackControls.values()) clearFeedback(record);
  }
  const ancestors = [];
  for (let node = root; node; node = node.parentNode) ancestors.push(node);
  if (ancestors.length === feedbackRootAncestors.length
    && ancestors.every((node, index) => node === feedbackRootAncestors[index])) return;
  feedbackRootObserver.disconnect();
  feedbackRootAncestors = ancestors;
  if (program.accessibleClipboard?.length) feedbackRootObserver.observe(root, { childList: true, subtree: true,
    attributes: true, attributeFilter: ["id", "data-myelin-root", "data-myelin-source", "data-myelin-instance", "data-myelin-projection", "hidden", "aria-live", "aria-atomic", "type"] });
  for (const ancestor of ancestors.slice(1)) feedbackRootObserver.observe(ancestor, { childList: true,
    ...(program.accessibleClipboard?.length ? { attributes: true, attributeFilter: ["hidden"] } : {}) });
}
function observeFeedbackRoot() {
  if (feedbackRootObserver || feedbackObservationUnavailable) return;
  const Observer = globalThis.MutationObserver ?? document.defaultView?.MutationObserver;
  if (typeof Observer !== "function") {
    feedbackObservationUnavailable = true;
    dispatch("myelin:feedback-failure", { code: "MYLR6003", reason: "mutation-observer-unavailable" });
    return;
  }
  feedbackRootObserver = new Observer((records) => synchronizeFeedbackRoot(records));
  synchronizeFeedbackRoot();
}
function clearFeedback(record) {
  record.generation += 1;
  if (record.timer !== null) clearTimeout(record.timer);
  record.timer = null;
  record.until = null;
  record.element.textContent = record.content;
}
function feedbackOwned(record, generation = record.generation) {
  return !destroyed && Boolean(feedbackRootObserver) && feedbackControls.get(record.element) === record
    && record.generation === generation && record.element.isConnected && root.contains(record.element)
    && record.element.dataset.myelinSource === record.source
    && record.element.dataset.myelinInstance === record.owner
    && (record.owner === "$app" || committed.instances[record.owner]?.generation === record.ownerGeneration);
}
function reconcileFeedback(specifications) {
  if (!specifications.length && !feedbackControls.size) return;
  if (specifications.length) observeFeedbackRoot();
  const elements = new Map([...(root.querySelectorAll?.('[data-myelin-kind="button"]') ?? [])]
    .map((element) => [element.id, element]));
  const retained = new Set();
  for (const specification of specifications) {
    const element = elements.get(specification.domId);
    if (!element || !root.contains(element) || element.dataset.myelinSource !== specification.source
      || element.dataset.myelinInstance !== specification.owner) continue;
    let record = feedbackControls.get(element);
    const ownerGeneration = specification.owner === "$app" ? null : committed.instances[specification.owner]?.generation;
    if (record && (record.ownerGeneration !== ownerGeneration || record.action !== specification.action
      || record.source !== specification.source)) {
      clearFeedback(record);
      feedbackControls.delete(element);
      record = undefined;
    }
    if (!record) {
      record = { ...specification, element, ownerGeneration, generation: 0, timer: null, until: null };
      feedbackControls.set(element, record);
    }
    record.content = specification.content;
    retained.add(element);
    if (record.until !== null) {
      if (feedbackNow() >= record.until) clearFeedback(record);
    }
    element.textContent = record.until === null ? record.content : record.label;
  }
  for (const [element, record] of feedbackControls) {
    if (retained.has(element)) continue;
    clearFeedback(record);
    feedbackControls.delete(element);
  }
}
function beginFeedback(trigger) {
  synchronizeFeedbackRoot();
  const record = feedbackControls.get(trigger);
  if (!record || !feedbackOwned(record)) return undefined;
  clearFeedback(record);
  return { record, generation: record.generation };
}
function settleClipboard(request) {
  synchronizeFeedbackRoot();
  const { operation, failure } = request;
  if (destroyed || (operation.owner !== "$app"
    && committed.instances[operation.owner]?.generation !== operation.ownerGeneration)) return;
  const token = operation.feedback;
  if (token && !feedbackOwned(token.record, token.generation)) {
    if (token.record.generation === token.generation) {
      clearFeedback(token.record);
      feedbackControls.delete(token.record.element);
    }
    return;
  }
  if (failure) {
    dispatch("myelin:clipboard-failure", { action: operation.action, reason: failure });
    clipboardStatus?.settle(operation.status, failure);
    return;
  }
  clipboardStatus?.settle(operation.status);
  if (!token) return;
  const { record, generation } = token;
  record.until = feedbackNow() + record.duration;
  record.element.textContent = record.label;
  record.timer = setTimeout(() => {
    enqueueExternal({ kind: "feedback-reset", record, generation });
    pump();
  }, record.duration);
}
function writeClipboard(value, request) {
  const operation = {
    owner: request.ownerId, action: request.name,
    ownerGeneration: request.ownerId === "$app" ? null : committed.instances[request.ownerId]?.generation,
    feedback: request.userInitiated === true ? beginFeedback(request.trigger) : undefined,
    status: request.userInitiated === true ? clipboardStatus?.begin(request.clipboard) : undefined,
  };
  const complete = (failure) => {
    enqueueExternal({ kind: "clipboard-terminal", operation, failure });
    pump();
  };
  if (request.userInitiated !== true) {
    complete("user-activation-required");
    return;
  }
  try {
    const clipboard = navigator.clipboard;
    const writeText = clipboard?.writeText;
    if (typeof writeText !== "function") {
      complete("unavailable");
      return;
    }
    Promise.resolve(writeText.call(clipboard, value)).then(() => complete(), () => complete("rejected"));
  } catch {
    complete("rejected");
  }
}
function validatePrerender() {
  if (!prerenderContract) return false;
  const profile = root.getAttribute?.("data-myelin-prerender");
  if (!program.accessibleMotion && !program.accessibleClipboard?.length && profile !== prerenderContract.profile && root.hasAttribute?.("data-myelin-unprerendered")) return false;
  const reason = profile !== prerenderContract.profile
    ? "profile"
    : root.getAttribute("data-myelin-prerender-digest") !== prerenderContract.digest
    ? "digest"
    : !prerenderDomMatches()
      ? "dom"
      : !equal(JSON.parse(JSON.stringify(initialAppState)), prerenderContract.state)
        ? "state"
        : undefined;
  if (!reason) {
    return true;
  }
  root.dataset.myelinHydration = "mismatch";
  dispatch("myelin:hydration-mismatch", {
    code: "MYLR6001",
    reason,
    profile: prerenderContract.profile,
    digest: prerenderContract.digest,
  });
  throw new HydrationFailure(reason);
}
function prerenderDomMatches() {
  if (typeof document.createElement !== "function" || !root.childNodes) return root.innerHTML === prerenderContract.staticHtml;
  const template = document.createElement("template");
  template.innerHTML = prerenderContract.staticHtml;
  return sameDomChildren(root, template.content);
}
function sameDomChildren(current, expected) {
  const currentChildren = [...current.childNodes];
  const expectedChildren = [...expected.childNodes];
  return currentChildren.length === expectedChildren.length
    && currentChildren.every((node, index) => sameDomNode(node, expectedChildren[index]));
}
function sameDomNode(current, expected) {
  if (!expected || current.nodeType !== expected.nodeType) return false;
  if (current.nodeType === 3) return current.nodeValue === expected.nodeValue;
  if (current.nodeType !== 1 || current.tagName !== expected.tagName) return false;
  const currentAttributes = [...current.attributes].map((attribute) => [attribute.name, attribute.value]).sort();
  const expectedAttributes = [...expected.attributes].map((attribute) => [attribute.name, attribute.value]).sort();
  return equal(currentAttributes, expectedAttributes) && sameDomChildren(current, expected);
}
${emitReveal ? `let revealObserver;
let revealFallback;
` : ""}let destroyed = false;
${emitReveal ? `let revealTraceActive = false;
${neutral ? "" : "let motionTraceRecorded = false;\n"}const observedReveals = new Set();
` : ""}const reducedMotionQuery = ${motion || !emitReveal ? "undefined" : 'globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")'};
${renderPageMotionRuntime(Boolean(motion))}
${renderClipboardStatusRuntime(clipboard.length > 0)}
${emitReveal ? `function setRevealVisible(element, visible = true) {
  if (typeof root.contains === "function" && !root.contains(element)) {
    revealObserver?.unobserve?.(element);
    observedReveals.delete(element);
    return;
  }
  element.classList?.toggle("is-visible", visible);
}
function showRevealElement(element, complete = true) {
  setRevealVisible(element, true);
  if (!complete) return;
  revealObserver?.unobserve?.(element);
  observedReveals.delete(element);
}
function showAllRevealElements() {
  for (const element of root.querySelectorAll?.("[data-reveal]") ?? []) {
    showRevealElement(element, element.dataset.reveal !== "viewport");
  }
}
function observeRevealElement(element) {
  if (observedReveals.has(element)) return;
  revealObserver?.observe?.(element);
  observedReveals.add(element);
}
function pauseReveal() {
  clearTimeout(revealFallback);
  revealFallback = undefined;
  revealObserver?.disconnect();
  observedReveals.clear();
}` : `function pauseReveal() {}
function showAllRevealElements() {}`}
${neutral ? "function applyMotionPolicy() {}" : `function applyMotionPolicy() {
  if (pageMotion) return;
  const policy = root.querySelector?.('[data-motion-policy="user-toggle"]');
  if (!policy) return;
  let forced = false;
  try {
    forced = globalThis.localStorage?.getItem(program.motionStorageKey) === "on";
  } catch (error) {
    dispatch("myelin:motion-policy-failure", { code: "MYLR6002", operation: "read", message: String(error?.message ?? error) });
  }
  document.documentElement?.classList?.toggle("myelin-motion-enabled", forced);
  document.documentElement?.classList?.toggle("myelin-motion-reduced", reducedMotionQuery?.matches === true);
  for (const control of root.querySelectorAll?.("[data-motion-control]") ?? []) {
    control.hidden = reducedMotionQuery?.matches !== true;
    control.textContent = forced
      ? control.dataset.motionEnabledLabel ?? "Motion enabled"
      : control.dataset.motionDisabledLabel ?? "Enable motion";
    control.removeAttribute?.("aria-pressed");
    control.removeAttribute?.("aria-label");
  }
  if (!motionTraceRecorded) {
    motionTraceRecorded = true;
    recordTrace({ type: "motion-policy", reduced: reducedMotionQuery?.matches === true, ambientOverride: forced });
  }
}`}
function enhanceDocument() {
  if (destroyed) return;
  for (const tab of root.querySelectorAll?.('[role="tab"][aria-controls]') ?? []) {
    const panel = document.getElementById?.(tab.getAttribute("aria-controls"));
    if (panel?.getAttribute?.("role") === "tabpanel") panel.setAttribute("aria-labelledby", tab.id);
  }
${emitReveal ? `  // Static safety CSS keeps content readable without completing unseen reveals.
  if (pageMotion?.pending()) return;
  const revealElements = [...(root.querySelectorAll?.("[data-reveal]") ?? [])];
  for (const element of observedReveals) {
    if (!root.contains?.(element)) {
      revealObserver?.unobserve?.(element);
      observedReveals.delete(element);
    }
  }
  if ((pageMotion && !pageMotion.allowed()) || reducedMotionQuery?.matches === true || typeof IntersectionObserver !== "function") {
    for (const element of revealElements) showRevealElement(element);
    (pageMotion ? root : document.documentElement)?.classList?.add("myelin-reveal-ready");
    applyMotionPolicy();
    if (!revealTraceActive) {
      revealTraceActive = true;
      recordTrace({ type: "reveal-owner", mode: reducedMotionQuery?.matches === true ? "reduced" : "fallback", count: revealElements.length });
    }
    return;
  }
  revealObserver ??= new IntersectionObserver((entries) => {
    if (destroyed || document.hidden || (pageMotion && !pageMotion.allowed())) return;
    for (const entry of entries) {
      const policy = entry.target.dataset.reveal;
      if (pageMotion && policy === "viewport" && !pageMotion.revealEntry(entry)) continue;
      if (policy === "viewport") setRevealVisible(entry.target, entry.isIntersecting);
      else if (entry.isIntersecting) showRevealElement(entry.target);
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: .08 });
  for (const element of revealElements) {
    const policy = element.dataset.reveal;
    if (element.getBoundingClientRect?.().top < innerHeight * 1.05) {
      showRevealElement(element, policy !== "viewport");
      if (policy === "viewport") observeRevealElement(element);
    } else if (policy === "once" && element.classList?.contains("is-visible")) {
      showRevealElement(element);
    } else {
      observeRevealElement(element);
    }
  }
  clearTimeout(revealFallback);
  revealFallback = setTimeout(() => {
    revealFallback = undefined;
    showAllRevealElements();
  }, 3000);
  (pageMotion ? root : document.documentElement)?.classList?.add("myelin-reveal-ready");
  applyMotionPolicy();
  if (!revealTraceActive) {
    revealTraceActive = true;
    recordTrace({ type: "reveal-owner", mode: "observer", count: revealElements.length });
  }
` : ""}}
${emitExperienceListeners ? `const revealVisibilityHandler = () => {
  pageMotion?.refresh();
  if (document.hidden) {
    pauseReveal();
    recordTrace({ type: "reveal-visibility", state: "paused" });
  } else {
    recordTrace({ type: "reveal-visibility", state: "resumed" });
    enhanceDocument();
  }
};
const reducedMotionHandler = () => {
  pauseReveal();
  enhanceDocument();
  applyMotionPolicy();
};
` : ""}${emitReveal ? `function cleanupReveal() {
  pauseReveal();
  revealObserver = undefined;
  if (revealTraceActive) {
    revealTraceActive = false;
    recordTrace({ type: "reveal-owner", mode: "destroyed" });
  }
}` : "function cleanupReveal() {}"}
function actionDefinition(ownerId, runtime, name) {
  if (ownerId === "$app") {
    const capabilities = Object.fromEntries(program.app.capabilityRequirements.map((requirement) => [requirement.alias, requirement.alias]));
    return {
      scope: createScope("$app", program.entryModule, program.app, "$app", capabilities),
      action: program.app.actions.find((item) => item.name === name),
    };
  }
  const instance = runtime.instances[ownerId];
  const component = instance && program.components[instance.key];
  return {
    scope: component ? createScope(ownerId, component.module, component, ownerId, instance.capabilities) : undefined,
    action: component?.actions.find((item) => item.name === name),
  };
}
function validType(value, type) {
  if (type.kind === "optional") return value === null || validType(value, type.inner);
  if (type.kind === "scalar") {
    if (type.name === "number") return typeof value === "number" && Number.isFinite(value);
    return typeof value === type.name;
  }
  if (type.kind === "list") return Array.isArray(value) && value.every((item) => validType(item, type.element));
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  const allowed = new Set(type.fields.map((field) => field.name));
  if (actual.some((name) => !allowed.has(name))) return false;
  return type.fields.every((field) =>
    Object.prototype.hasOwnProperty.call(value, field.name)
      ? validType(value[field.name], field.type)
      : field.type.kind === "optional");
}
function capabilityFor(scope, step) {
  if (!capabilityManifest) throw new CapabilityFailure("MYLR5003", "missing-capability-manifest");
  const requirement = scope.capabilityRequirements.find((item) => item.alias === step.capability);
  const rootAlias = scope.capabilities[step.capability];
  if (!requirement || !rootAlias) throw new CapabilityFailure("MYLR5003", "capability-not-owned");
  const resolved = resolveContract(scope.module, requirement.contract);
  const effect = resolved.contract.effects.find((candidate) => candidate.name === step.operation);
  const manifest = capabilityManifest.capabilities.find((entry) => entry.alias === rootAlias);
  if (!effect || !manifest || manifest.status !== "required"
    || !manifest.operations.includes(step.operation)
    || manifest.contract.module !== resolved.contract.module
    || manifest.contract.name !== resolved.contract.name
    || manifest.contract.digest !== resolved.contract.digest) {
    throw new CapabilityFailure("MYLR5003", "permission-enforcement-denied", {
      capability: rootAlias,
      operation: step.operation,
      action: "",
      site: step.site,
    });
  }
  return { rootAlias, contract: resolved.contract, effect, manifest };
}
function prepareAwait(step, scope, working, before, parameter, actionName) {
  const resolved = capabilityFor(scope, step);
  const environment = environmentFor(scope, working, before, working, parameter);
  const input = clone(evaluate(step.input, environment));
  if (!validType(input, resolved.effect.inputType)) {
    throw new CapabilityFailure("MYLR5004", "invalid-input-payload", {
      capability: resolved.rootAlias,
      operation: step.operation,
      action: actionName,
      site: step.site,
    });
  }
  const slot = scope.ownerId + "\\u0000" + actionName + "\\u0000" + step.site;
  let holderKey = null;
  if (step.policy?.kind === "all") {
    holderKey = canonicalKey(evaluate(step.policy.key, environment));
    const duplicate = activeSlots.get(slot + "\\u0000" + holderKey);
    if (duplicate) {
      throw new CapabilityFailure("MYLR5002", "duplicate-active-all-key", {
        capability: resolved.rootAlias,
        operation: step.operation,
        action: actionName,
        site: step.site,
      });
    }
  }
  const superseded = step.policy?.kind === "latest" ? activeSlots.get(slot) : undefined;
  return { step, input, slot, holderKey, superseded, ...resolved };
}
function phaseFor(steps, actionName) {
  const awaited = steps.find((step) => step.kind === "await");
  return awaited ? awaited.site + ".start" : actionName;
}
function reportCapabilityFailure(error, action, phase) {
  const detail = {
    code: error.code,
    capability: error.metadata.capability ?? null,
    operation: error.metadata.operation ?? null,
    action: error.metadata.action || action,
    site: error.metadata.site ?? null,
    phase,
    reason: error.reason,
  };
  recordTrace({ type: "runtime-failure", ...detail });
  dispatch("myelin:capability-failure", detail);
}
function execute(request) {
  const { ownerId, name, payload } = request;
  const before = clone(committed);
  const working = clone(committed);
  const resolved = actionDefinition(ownerId, working, name);
  if (!resolved.scope || !resolved.action) throw new Error("Unknown Myelin action: " + name);
  const parameter = resolved.action.parameter ? { name: resolved.action.parameter.name, value: clone(payload) } : undefined;
  if (request.bindings) resolved.scope.bindings = clone(request.bindings);
  const steps = request.steps ?? resolved.action.steps;
  const phase = request.phase ?? phaseFor(steps, name);
  const buffered = [];
  const cancellations = [];
  const clipboardWrites = [];
  let launch;
  recordTrace({ type: "transaction-begin", owner: ownerId, action: name, phase });
  if (capabilityManifest) recordTrace({ type: "phase-begin", owner: ownerId, action: name, phase });
  try {
    if (!request.continuation && resolved.action.guard) {
      const passes = Boolean(evaluate(resolved.action.guard.expression, environmentFor(resolved.scope, working, before, working, parameter)));
      if (passes !== (resolved.action.guard.mode === "when")) {
        recordTrace({ type: "transaction-skip", owner: ownerId, action: name, phase });
        return { committed: false, launched: false };
      }
    }
    for (const step of steps) {
      if (step.kind === "emit") {
        buffered.push({
          emitter: ownerId,
          event: step.event,
          payload: step.value ? clone(evaluate(step.value, environmentFor(resolved.scope, working, before, working, parameter))) : undefined,
        });
      } else if (step.kind === "copy") {
        clipboardWrites.push(String(evaluate(step.value, environmentFor(resolved.scope, working, before, working, parameter))));
      } else if (step.kind === "set" || step.kind === "toggle") {
        const target = ownerId === "$app" ? working.appState : working.instances[ownerId].state;
        if (step.kind === "toggle") target[step.state] = !target[step.state];
        else target[step.state] = clone(evaluate(step.value, environmentFor(resolved.scope, working, before, working, parameter)));
      } else if (step.kind === "await") {
        launch = prepareAwait(step, resolved.scope, working, before, parameter, name);
        break;
      } else {
        cancellations.push({ ownerId, action: step.action, site: step.site });
      }
    }
    const rendered = renderRuntime(working, before, name);
    for (const invariant of resolved.scope.invariants) {
      if (invariant.class === "after" && invariant.action === name
        && (invariant.phase ? invariant.phase === phase : !launch && !request.continuation)
        && !evaluate(invariant.expression, environmentFor(resolved.scope, working, before, working, parameter))) {
        throw new InvariantFailure("MYLR3002", invariant.id, name);
      }
    }
    clipboardStatus?.refresh(working);
    for (const removedOwner of rendered.removedOwners) revokeOwner(removedOwner, "owner-teardown");
    committed = working;
    applyRender(rendered.html, rendered.feedback, rendered.clipboard);
    for (const value of clipboardWrites) {
      writeClipboard(value, request);
    }
    recordTrace({ type: "transaction-commit", owner: ownerId, action: name, phase });
    if (capabilityManifest) recordTrace({ type: "phase-commit", owner: ownerId, action: name, phase });
    for (const operation of rendered.keyedOps) recordTrace(operation);
    for (const event of buffered) {
      recordTrace({ type: "event-queued", emitter: event.emitter, event: event.event });
    }
    eventQueue.push(...buffered);
    for (const cancellation of cancellations) cancelSlot(cancellation.ownerId, cancellation.action, cancellation.site, "explicit", true);
    if (launch) {
      if (request.taskId) advanceTask(request.taskId, phase, launch);
      else createTask(ownerId, name, phase, launch);
    }
    return { committed: true, launched: Boolean(launch) };
  } catch (error) {
    if (error instanceof InvariantFailure) {
      recordTrace({ type: "transaction-rollback", owner: ownerId, action: name, phase, code: error.code });
      if (capabilityManifest) recordTrace({ type: "phase-rollback", owner: ownerId, action: name, phase, code: error.code });
      dispatch("myelin:invariant-violation", { code: error.code, invariant: error.invariant, action: error.action });
      return false;
    }
    if (error instanceof EvaluationFailure) {
      recordTrace({ type: "transaction-rollback", owner: ownerId, action: name, phase, code: error.code });
      if (capabilityManifest) recordTrace({ type: "phase-rollback", owner: ownerId, action: name, phase, code: error.code });
      dispatch("myelin:evaluation-failure", { code: error.code, action: name });
      return { committed: false, launched: false };
    }
    if (error instanceof CapabilityFailure) {
      recordTrace({ type: "transaction-rollback", owner: ownerId, action: name, phase, code: error.code });
      if (capabilityManifest) recordTrace({ type: "phase-rollback", owner: ownerId, action: name, phase, code: error.code });
      reportCapabilityFailure(error, name, phase);
      return { committed: false, launched: false };
    }
    throw error;
  }
}
function createTask(ownerId, action, phase, launch) {
  const sequence = ++taskSequence;
  const id = "t-" + hashOpaque(ownerId + "\\u0000" + action + "\\u0000" + launch.step.site + "\\u0000" + sequence).slice(0, 20);
  const ownerSource = ownerId === "$app" ? "application" : committed.instances[ownerId]?.sourceId ?? "detached";
  const ownerGeneration = ownerId === "$app" ? 0 : committed.instances[ownerId]?.generation;
  const sensitivity = {
    input: launch.effect.sensitive.includes("input"),
    success: launch.effect.sensitive.includes("success"),
    failure: launch.effect.sensitive.includes("failure"),
  };
  const record = {
    id,
    owner: ownerId,
    ownerSource,
    action,
    site: launch.step.site,
    capability: launch.rootAlias,
    operation: launch.step.operation,
    operationId: launch.step.operationEntityId,
    taskEntityId: launch.step.taskEntityId,
    phase,
    status: "pending",
    outcome: null,
    cancellationReason: null,
    sensitivity,
    redaction: "metadata-only",
    createdOrder: traceSequence + 1,
    startedOrder: null,
    settledOrder: null,
    attempt: 0,
    logicalOrder: sequence,
  };
  const internal = {
    record,
    ownerGeneration,
    input: launch.input,
    effect: launch.effect,
    contract: launch.contract,
    manifest: launch.manifest,
    step: launch.step,
    slot: launch.slot,
    holderKey: launch.holderKey,
    resumeAuthority: true,
    adapterCancel: null,
    timeoutHandle: null,
    timeoutToken: null,
    attemptToken: 0,
  };
  if (launch.superseded) cancelTask(launch.superseded, "superseded", true);
  taskRecords.push(record);
  internalTasks.set(id, internal);
  claimSlot(internal);
  recordTrace({ type: "task-create", task: id, owner: ownerId, ownerSource, action, site: record.site, capability: record.capability, operation: record.operation, phase, status: record.status });
  scheduleTimeout(internal);
  adapterStartQueue.push(id);
}
function advanceTask(id, phase, launch) {
  const task = internalTasks.get(id);
  if (!task) return;
  releaseSlot(task);
  task.record.site = launch.step.site;
  task.record.capability = launch.rootAlias;
  task.record.operation = launch.step.operation;
  task.record.operationId = launch.step.operationEntityId;
  task.record.taskEntityId = launch.step.taskEntityId;
  task.record.phase = phase;
  task.record.status = "pending";
  task.record.outcome = null;
  task.record.cancellationReason = null;
  task.record.attempt = 0;
  task.input = launch.input;
  task.effect = launch.effect;
  task.contract = launch.contract;
  task.manifest = launch.manifest;
  task.step = launch.step;
  task.slot = launch.slot;
  task.holderKey = launch.holderKey;
  task.resumeAuthority = true;
  task.adapterCancel = null;
  task.attemptToken = 0;
  if (launch.superseded && launch.superseded !== id) cancelTask(launch.superseded, "superseded", true);
  claimSlot(task);
  scheduleTimeout(task);
  recordTrace({ type: "task-await", task: id, owner: task.record.owner, action: task.record.action, site: task.record.site, phase });
  adapterStartQueue.push(id);
}
function slotKey(task) {
  return task.holderKey === null ? task.slot : task.slot + "\\u0000" + task.holderKey;
}
function claimSlot(task) {
  activeSlots.set(slotKey(task), task.record.id);
}
function releaseSlot(task) {
  if (activeSlots.get(slotKey(task)) === task.record.id) activeSlots.delete(slotKey(task));
}
function ownsSlot(task) {
  return activeSlots.get(slotKey(task)) === task.record.id;
}
function durationMilliseconds(duration) {
  if (!duration) return 0;
  return duration.value * (duration.unit === "s" ? 1000 : 1);
}
function scheduleLogical(task, kind, delay) {
  const token = ++scheduleSequence;
  logicalWakeups.push({
    due: logicalTurn + Math.max(1, delay),
    sequence: token,
    taskId: task.record.id,
    kind,
    attemptToken: task.attemptToken,
  });
  logicalWakeups.sort((left, right) => left.due - right.due || left.sequence - right.sequence);
  return token;
}
function scheduleTimeout(task) {
  clearTaskTimeout(task);
  const delay = durationMilliseconds(task.step.timeout);
  if (!delay) return;
  const adapter = installedAdapters.get(task.record.capability);
  if (adapter?.mock) {
    task.timeoutToken = scheduleLogical(task, "timeout", delay);
  } else if (typeof setTimeout === "function") {
    const token = ++scheduleSequence;
    task.timeoutToken = token;
    task.timeoutHandle = setTimeout(() => {
      enqueueExternal({ kind: "task-control", taskId: task.record.id, control: "timeout", token });
      pump();
    }, delay);
  }
}
function clearTaskTimeout(task) {
  if (task.timeoutHandle !== null && typeof clearTimeout === "function") clearTimeout(task.timeoutHandle);
  task.timeoutHandle = null;
  task.timeoutToken = null;
}
function ownerAlive(task) {
  return task.record.owner === "$app"
    || committed.instances[task.record.owner]?.generation === task.ownerGeneration;
}
function cancelTask(id, reason, runBranch) {
  const task = internalTasks.get(id);
  if (!task || !["pending", "running", "retry-wait"].includes(task.record.status)) return false;
  task.resumeAuthority = false;
  releaseSlot(task);
  clearTaskTimeout(task);
  task.record.status = "ready";
  task.record.outcome = "cancelled";
  task.record.cancellationReason = reason;
  task.record.settledOrder = traceSequence + 1;
  task.adapterCancel?.(reason);
  recordTrace({ type: "adapter-cancel", task: id, owner: task.record.owner, action: task.record.action, site: task.record.site, reason });
  recordTrace({ type: "task-cancel", task: id, owner: task.record.owner, action: task.record.action, site: task.record.site, capability: task.record.capability, operation: task.record.operation, status: task.record.status, reason });
  if (runBranch && ownerAlive(task)) enqueueExternal({ kind: "continuation", taskId: id, outcome: { kind: "cancelled", reason }, cancellation: true });
  else {
    task.record.status = "cancelled";
    recordTrace({ type: "task-complete", task: id, owner: task.record.owner, action: task.record.action, site: task.record.site, phase: task.record.phase, status: task.record.status, outcome: "cancelled", cancellationReason: reason });
  }
  return true;
}
function cancelSlot(ownerId, action, site, reason, runBranch) {
  for (const task of internalTasks.values()) {
    if (task.record.owner === ownerId && task.record.action === action && task.record.site === site) {
      cancelTask(task.record.id, reason, runBranch);
    }
  }
}
function revokeOwner(ownerId, reason) {
  clipboardStatus?.revokeOwner(ownerId);
  for (const [element, record] of feedbackControls) {
    if (ownerId !== "$app" && record.owner !== ownerId) continue;
    clearFeedback(record);
    feedbackControls.delete(element);
  }
  for (const task of internalTasks.values()) {
    if (ownerId === "$app" || task.record.owner === ownerId) cancelTask(task.record.id, reason, false);
  }
}
function protocolFailure(task, reason, code = "MYLR5001") {
  if (!task.resumeAuthority && task.record.cancellationReason) {
    suppressLate(task, { kind: "protocol" }, task.record.cancellationReason);
    return;
  }
  if (["succeeded", "failed", "cancelled", "runtime-failure", "protocol-failure"].includes(task.record.status)) {
    reportCapabilityFailure(new CapabilityFailure(code, reason, {
      capability: task.record.capability,
      operation: task.record.operation,
      action: task.record.action,
      site: task.record.site,
    }), task.record.action, task.record.phase);
    return;
  }
  task.resumeAuthority = false;
  releaseSlot(task);
  clearTaskTimeout(task);
  task.adapterCancel?.("protocol-violation");
  task.record.status = "protocol-failure";
  task.record.outcome = "protocol-failure";
  task.record.settledOrder = traceSequence + 1;
  recordTrace({ type: "task-cancel", task: task.record.id, owner: task.record.owner, action: task.record.action, site: task.record.site, capability: task.record.capability, operation: task.record.operation, status: task.record.status, reason });
  reportCapabilityFailure(new CapabilityFailure(code, reason, {
    capability: task.record.capability,
    operation: task.record.operation,
    action: task.record.action,
    site: task.record.site,
  }), task.record.action, task.record.phase);
}
function validateOutcome(task, outcome) {
  if (!outcome || typeof outcome !== "object") return false;
  if (outcome.kind === "success") return validType(outcome.value, task.effect.successType);
  if (outcome.kind === "failure") {
    const failure = task.effect.failures.find((candidate) => candidate.name === outcome.failure);
    if (!failure) return false;
    return failure.payloadType ? validType(outcome.payload, failure.payloadType) : outcome.payload === undefined;
  }
  return outcome.kind === "cancelled"
    && ["adapter", "explicit", "target-shutdown"].includes(outcome.reason);
}
function suppressLate(task, outcome, reason) {
  recordTrace({
    type: "task-suppress",
    task: task.record.id,
    owner: task.record.owner,
    action: task.record.action,
    site: task.record.site,
    outcome: outcome?.kind ?? "invalid",
    reason,
  });
}
function completeTask(id, outcome, attemptToken) {
  const task = internalTasks.get(id);
  if (!task) return;
  if (attemptToken !== task.attemptToken) {
    suppressLate(task, outcome, "superseded-attempt");
    return;
  }
  if (!task.resumeAuthority || !ownsSlot(task) || !ownerAlive(task)) {
    suppressLate(task, outcome, task.record.cancellationReason ?? "lost-resume-authority");
    return;
  }
  if (task.record.status === "ready") {
    protocolFailure(task, "duplicate-settlement");
    return;
  }
  if (task.record.status !== "running") {
    suppressLate(task, outcome, "settlement-after-terminal");
    return;
  }
  if (!validateOutcome(task, outcome)) {
    protocolFailure(task, "invalid-terminal-payload", "MYLR5004");
    return;
  }
  const retryFailure = outcome.kind === "failure"
    ? task.effect.failures.find((candidate) => candidate.name === outcome.failure)
    : undefined;
  if (outcome.kind === "failure"
    && task.step.retry?.kind === "bounded"
    && task.step.retry.failures.includes(outcome.failure)) {
    if (!task.effect.idempotent || !retryFailure?.retryable) {
      protocolFailure(task, "unsafe-retry-policy");
      return;
    }
    if (task.record.attempt >= task.step.retry.max) {
      releaseSlot(task);
      clearTaskTimeout(task);
    } else {
      task.record.status = "retry-wait";
      recordTrace({
        type: "task-retry",
        task: id,
        owner: task.record.owner,
        action: task.record.action,
        site: task.record.site,
        attempt: task.record.attempt,
        delay: durationMilliseconds(task.step.retry.backoff),
        reason: outcome.failure,
      });
      const delay = durationMilliseconds(task.step.retry.backoff);
      const adapter = installedAdapters.get(task.record.capability);
      if (adapter?.mock) task.timeoutToken = scheduleLogical(task, "retry", delay);
      else if (typeof setTimeout === "function") {
        const token = ++scheduleSequence;
        task.timeoutToken = token;
        task.timeoutHandle = setTimeout(() => {
          enqueueExternal({ kind: "task-control", taskId: id, control: "retry", token, attemptToken: task.attemptToken });
          pump();
        }, delay);
      }
      return;
    }
  }
  releaseSlot(task);
  clearTaskTimeout(task);
  task.record.status = "ready";
  task.record.outcome = outcome.kind;
  task.record.cancellationReason = outcome.kind === "cancelled" ? outcome.reason : null;
  task.record.settledOrder = traceSequence + 1;
  recordTrace({
    type: "adapter-terminal",
    task: id,
    owner: task.record.owner,
    action: task.record.action,
    site: task.record.site,
    capability: task.record.capability,
    operation: task.record.operation,
    outcome: outcome.kind,
    cancellationReason: task.record.cancellationReason,
  });
  enqueueExternal({ kind: "continuation", taskId: id, outcome });
}
function dispatchAdapter(id) {
  const task = internalTasks.get(id);
  if (!task || task.record.status !== "pending") return;
  const adapter = installedAdapters.get(task.record.capability);
  if (!adapter) {
    protocolFailure(task, "adapter-not-installed");
    return;
  }
  task.record.status = "running";
  task.record.attempt += 1;
  task.attemptToken += 1;
  const attemptToken = task.attemptToken;
  task.record.startedOrder = traceSequence + 1;
  recordTrace({ type: "adapter-start", task: id, owner: task.record.owner, action: task.record.action, site: task.record.site, capability: task.record.capability, operation: task.record.operation, status: task.record.status, attempt: task.record.attempt });
  let settled = false;
  const complete = (outcome) => {
    if (settled) {
      protocolFailure(task, "duplicate-settlement");
      return;
    }
    settled = true;
    enqueueExternal({ kind: "adapter-terminal", taskId: id, outcome: clone(outcome), attemptToken });
    if (!running) pump();
  };
  const signal = { aborted: false, reason: null };
  Object.defineProperty(signal, "addEventListener", {
    enumerable: false,
    value(_type, listener) { Object.defineProperty(signal, "listener", { configurable: true, writable: true, value: listener }); },
  });
  task.adapterCancel = (reason) => {
    signal.aborted = true;
    signal.reason = reason;
    signal.listener?.({ type: "abort" });
  };
  const request = Object.freeze({
    contract: clone(task.manifest.contract),
    operation: task.record.operation,
    invocationId: task.record.id + "-a" + task.record.attempt,
    taskId: task.record.id,
    attempt: task.record.attempt,
    idempotencyKey: task.effect.idempotent ? task.record.id : null,
    input: clone(task.input),
    grant: clone(task.manifest.permissions.effective),
    signature: clone({
      input: task.effect.inputType,
      success: task.effect.successType,
      failures: task.effect.failures.map((failure) => ({
        name: failure.name,
        payload: failure.payloadType ?? null,
      })),
    }),
    signal,
    policy: {
      timeout: task.step.timeout ? clone(task.step.timeout) : null,
      retry: task.step.retry?.kind === "bounded" ? clone(task.step.retry) : null,
    },
  });
  try {
    const result = adapter.invoke(request, complete);
    if (result && typeof result.then === "function") {
      result.catch(() => protocolFailure(task, "adapter-throw"));
    }
  } catch {
    protocolFailure(task, "adapter-throw");
  }
}
function continuationSteps(task, outcome) {
  if (outcome.kind === "success") {
    const steps = task.step.outcome.success.steps;
    return {
      steps,
      bindings: { [task.step.outcome.success.binding]: clone(outcome.value) },
      phase: task.step.site + (steps.some((step) => step.kind === "await") ? ".next" : ".success"),
    };
  }
  if (outcome.kind === "cancelled") {
    const steps = task.step.outcome.cancelled.steps;
    return {
      steps,
      bindings: {},
      phase: task.step.site + (steps.some((step) => step.kind === "await") ? ".next" : ".cancelled"),
    };
  }
  const branch = task.step.outcome.failure.cases.find((candidate) => candidate.name === outcome.failure)
    ?? task.step.outcome.failure.otherwise;
  const bindings = branch?.binding ? { [branch.binding]: clone(outcome.payload) } : {};
  const steps = [...(branch?.steps ?? []), ...(task.step.outcome.failure.finally?.steps ?? [])];
  return {
    steps,
    bindings,
    phase: task.step.site + (steps.some((step) => step.kind === "await") ? ".next" : ".failure"),
  };
}
function resumeTask(id, outcome, cancellation = false) {
  const task = internalTasks.get(id);
  if (!task || task.record.status !== "ready") return;
  if ((!cancellation && (!task.resumeAuthority || !ownerAlive(task))) || (cancellation && !ownerAlive(task))) {
    suppressLate(task, outcome, "stale-before-continuation");
    task.record.status = "cancelled";
    return;
  }
  const continuation = continuationSteps(task, outcome);
  task.record.phase = continuation.phase;
  const result = execute({
    kind: "continuation",
    continuation: true,
    taskId: id,
    ownerId: task.record.owner,
    name: task.record.action,
    steps: continuation.steps,
    bindings: continuation.bindings,
    phase: continuation.phase,
  });
  if (result.committed && !result.launched) {
    task.resumeAuthority = false;
    clearTaskTimeout(task);
  }
  task.record.status = result.launched
    ? task.record.status
    : result.committed
    ? outcome.kind === "success" ? "succeeded" : outcome.kind === "failure" ? "failed" : "cancelled"
    : "runtime-failure";
  if (result.launched) return;
  recordTrace({
    type: "task-complete",
    task: id,
    owner: task.record.owner,
    action: task.record.action,
    site: task.record.site,
    capability: task.record.capability,
    operation: task.record.operation,
    phase: continuation.phase,
    status: task.record.status,
    outcome: task.record.outcome,
    cancellationReason: task.record.cancellationReason,
  });
}
function deliver(event) {
  if (event.emitter === "$app") return;
  const emitter = committed.instances[event.emitter];
  const action = emitter?.handlers[event.event];
  if (action) {
    recordTrace({ type: "event-deliver", emitter: event.emitter, event: event.event, owner: emitter.parentOwner, action });
    execute({ kind: "action", ownerId: emitter.parentOwner, name: action, payload: event.payload });
  }
}
function enqueueExternal(request) {
  if (destroyed) return;
  externalQueue.push(request);
  if (capabilityManifest) recordTrace({ type: "queue-insert", queue: "external", request: request.kind, task: request.taskId ?? null });
}
function handleTaskControl(request) {
  const task = internalTasks.get(request.taskId);
  if (!task) return;
  if (request.control === "timeout") {
    if (request.token !== task.timeoutToken) return;
    cancelTask(task.record.id, "timeout", true);
    return;
  }
  if (request.control === "retry"
    && task.record.status === "retry-wait"
    && request.token === task.timeoutToken
    && (request.attemptToken === undefined || request.attemptToken === task.attemptToken)
    && task.resumeAuthority
    && ownsSlot(task)
    && ownerAlive(task)) {
    clearTaskTimeout(task);
    task.record.status = "pending";
    adapterStartQueue.push(task.record.id);
  }
}
function pump() {
  if (running) return;
  running = true;
  try {
    while (externalQueue.length || eventQueue.length || adapterStartQueue.length) {
      if (externalQueue.length) {
        const request = externalQueue.shift();
        if (capabilityManifest) recordTrace({ type: "queue-dequeue", queue: "external", request: request.kind, task: request.taskId ?? null });
        if (request.kind === "continuation") resumeTask(request.taskId, request.outcome, request.cancellation === true);
        else if (request.kind === "adapter-terminal") completeTask(request.taskId, request.outcome, request.attemptToken);
        else if (request.kind === "task-control") handleTaskControl(request);
        else if (request.kind === "owner-cancel") revokeOwner(request.ownerId, request.reason);
        else if (request.kind === "clipboard-terminal") settleClipboard(request);
        else if (request.kind === "feedback-reset") {
          synchronizeFeedbackRoot();
          if (request.record.generation === request.generation) {
            const owned = feedbackOwned(request.record, request.generation);
            clearFeedback(request.record);
            if (!owned) feedbackControls.delete(request.record.element);
          }
        }
        else execute(request);
      }
    while (eventQueue.length) deliver(eventQueue.shift());
      while (!eventQueue.length && adapterStartQueue.length) dispatchAdapter(adapterStartQueue.shift());
    }
  } finally {
    running = false;
  }
}
function invoke(name, ownerId = "$app", payload, trigger) {
  if (!startupReady) throw new HydrationFailure("startup");
  enqueueExternal({ kind: "action", ownerId, name, payload: clone(payload), userInitiated: Boolean(trigger), trigger,
    clipboard: trigger ? clipboardStatus?.capture(trigger) : undefined });
  pump();
}
function installAdapter(alias, adapter) {
  const binding = capabilityManifest?.capabilities.find((entry) => entry.alias === alias)?.adapter;
  if (!binding || !adapter || adapter.id !== binding.id || adapter.version !== binding.version
    || adapter.integrity !== binding.integrity || typeof adapter.invoke !== "function") {
    dispatch("myelin:capability-failure", {
      code: "MYLR5001",
      capability: alias,
      operation: null,
      action: null,
      site: null,
      phase: null,
      reason: "adapter-identity-mismatch",
    });
    return false;
  }
  installedAdapters.set(alias, adapter);
  return true;
}
function installMockAdapter(alias, script) {
  const binding = capabilityManifest?.capabilities.find((entry) => entry.alias === alias)?.adapter;
  if (!binding || !Array.isArray(script)) return false;
  const entries = clone(script);
  return installAdapter(alias, {
    ...binding,
    mock: true,
    invoke(request, complete) {
      const entry = entries.shift();
      if (!entry || entry.operation !== request.operation) throw new Error("mock-script-mismatch");
      if (entry.input !== undefined && !equal(entry.input, request.input)) throw new Error("mock-input-mismatch");
      if (entry.attempt !== undefined && entry.attempt !== request.attempt) throw new Error("mock-attempt-mismatch");
      if (entry.idempotencyKey === "required" && typeof request.idempotencyKey !== "string") throw new Error("mock-idempotency-key-missing");
      mockCompletions.push({
        due: logicalTurn + Math.max(0, Number(entry.afterTurns ?? 1)),
        sequence: ++scheduleSequence,
        complete,
        outcome: clone(entry.outcome),
      });
      mockCompletions.sort((left, right) => left.due - right.due || left.sequence - right.sequence);
      if (mockCompletions[0]?.due <= logicalTurn) {
        const ready = mockCompletions.shift();
        ready.complete(ready.outcome);
      }
    },
  });
}
function permissionValues(request, name) {
  return Array.isArray(request.grant?.[name]) ? request.grant[name] : [];
}
function permissionIncludes(request, name, value) {
  return permissionValues(request, name).some((candidate) => equal(candidate, value));
}
function defaultForType(type, seed = {}) {
  if (!type) return undefined;
  if (type.kind === "optional") return null;
  if (type.kind === "list") return [];
  if (type.kind === "record") {
    return Object.fromEntries(type.fields.map((field) => [
      field.name,
      Object.prototype.hasOwnProperty.call(seed, field.name) ? clone(seed[field.name]) : defaultForType(field.type),
    ]));
  }
  if (type.name === "string") return String(seed.message ?? seed.code ?? "");
  if (type.name === "number") return Number(seed.status ?? 0);
  return Boolean(seed.value ?? false);
}
function safeFailure(request, complete, preferred, seed = {}) {
  const failure = preferred.map((name) => request.signature.failures.find((candidate) => candidate.name === name))
    .find(Boolean) ?? request.signature.failures[0];
  if (!failure) throw new Error("no-declared-failure");
  complete({
    kind: "failure",
    failure: failure.name,
    ...(failure.payload ? { payload: defaultForType(failure.payload, seed) } : {}),
  });
  operationStatus(request, "failed", { outcome: failure.name });
}
function operationStatus(request, status, detail = {}) {
  dispatch("myelin:capability-operation", {
    capability: request.contract.effectClass,
    operation: request.operation,
    invocationId: request.invocationId,
    status,
    ...detail,
  });
}
function onlyPermission(request, name) {
  const values = permissionValues(request, name);
  return values.length === 1 ? values[0] : undefined;
}
function formAdapter(options) {
  return {
    invoke(request, complete) {
      operationStatus(request, "started");
      const formId = request.input?.form ?? onlyPermission(request, "form");
      if (typeof formId !== "string" || !permissionIncludes(request, "form", formId)) {
        safeFailure(request, complete, ["denied", "invalid"], { code: "form-denied" });
        return;
      }
      if (permissionValues(request, "validation").length > 0
        && !permissionIncludes(request, "validation", "native")) {
        safeFailure(request, complete, ["denied"], { code: "form-validation-denied" });
        return;
      }
      const form = [...(root.querySelectorAll?.("[data-myelin-form]") ?? [])]
        .find((candidate) => candidate.getAttribute("data-myelin-form") === formId);
      if (!form) {
        safeFailure(request, complete, ["unavailable", "invalid"], { code: "form-missing" });
        return;
      }
      formErrors.delete(formId);
      for (const prior of form.querySelectorAll?.("[data-myelin-error-for]") ?? []) prior.remove();
      const fields = request.signature.success.kind === "record" ? request.signature.success.fields : [];
      const grantedFields = permissionValues(request, "field");
      const value = Object.create(null);
      const errors = [];
      for (const field of fields) {
        if (grantedFields.length > 0 && !permissionIncludes(request, "field", field.name)) {
          safeFailure(request, complete, ["denied"], { code: "field-denied" });
          return;
        }
        const control = form.elements?.namedItem?.(field.name);
        if (!control || typeof control.value !== "string") {
          errors.push({ field: field.name, message: "Field is required." });
          continue;
        }
        control.setAttribute?.("aria-invalid", "false");
        control.removeAttribute?.("aria-errormessage");
        if (typeof control.checkValidity === "function" && !control.checkValidity()) {
          errors.push({ field: field.name, message: control.validationMessage || "Enter a valid value." });
          continue;
        }
        if (field.type.kind === "scalar" && field.type.name === "number") {
          const number = Number(control.value);
          if (!Number.isFinite(number)) errors.push({ field: field.name, message: "Enter a valid number." });
          else value[field.name] = number;
        } else if (field.type.kind === "scalar" && field.type.name === "boolean") {
          value[field.name] = Boolean(control.checked);
        } else {
          value[field.name] = control.value;
        }
      }
      if (errors.length > 0) {
        formErrors.set(formId, clone(errors));
        for (const error of errors) {
          const control = form.elements?.namedItem?.(error.field);
          if (!control) continue;
          const errorId = String(control.id || formId + "-" + error.field) + "-error";
          const message = document.createElement?.("p");
          if (message) {
            message.id = errorId;
            message.dataset.myelinErrorFor = error.field;
            message.setAttribute("role", "alert");
            message.textContent = error.message;
            control.closest?.("label")?.append?.(message);
          }
          control.setAttribute?.("aria-invalid", "true");
          control.setAttribute?.("aria-errormessage", errorId);
        }
        form.querySelector?.('[aria-invalid="true"]')?.focus?.();
        const invalid = request.signature.failures.find((failure) => failure.name === "invalid");
        if (invalid?.payload?.kind === "record" && invalid.payload.fields.some((field) => field.name === "fields")) {
          complete({ kind: "failure", failure: "invalid", payload: { fields: errors } });
        } else {
          safeFailure(request, complete, ["invalid", "denied"], { code: "invalid-form" });
        }
        operationStatus(request, "failed", { outcome: "invalid" });
        return;
      }
      formErrors.delete(formId);
      form.setAttribute?.("aria-busy", "true");
      for (const button of form.querySelectorAll?.('button[type="submit"],input[type="submit"]') ?? []) button.disabled = true;
      complete({ kind: "success", value });
      form.removeAttribute?.("aria-busy");
      for (const button of form.querySelectorAll?.('button[type="submit"],input[type="submit"]') ?? []) button.disabled = false;
      operationStatus(request, "completed", { outcome: "success" });
    },
  };
}
function navigationAdapter(options) {
  const routes = options.routes && typeof options.routes === "object" ? options.routes : {};
  const external = options.external && typeof options.external === "object" ? options.external : {};
  return {
    invoke(request, complete) {
      operationStatus(request, "started");
      const routeId = request.input?.route;
      const externalId = request.input?.external;
      if (typeof routeId === "string") {
        const route = routes[routeId];
        if (!route || !permissionIncludes(request, "route", routeId)) {
          safeFailure(request, complete, ["denied", "invalid"], { code: "route-denied" });
          return;
        }
        const historyMode = request.input?.history ?? route.history ?? "push";
        if (!permissionIncludes(request, "history", historyMode)) {
          safeFailure(request, complete, ["denied"], { code: "history-denied" });
          return;
        }
        let target = String(route.path ?? "");
        const params = request.input?.params ?? {};
        let invalidParameter = false;
        target = target.replace(/:([A-Za-z][A-Za-z0-9_]*)/gu, (_match, name) => {
          if (!(name in params) || !["string", "number", "boolean"].includes(typeof params[name])) {
            invalidParameter = true;
            return "";
          }
          return encodeURIComponent(String(params[name]));
        });
        if (invalidParameter || !target.startsWith("/") || target.startsWith("//") || /:[A-Za-z]/u.test(target)) {
          safeFailure(request, complete, ["invalid", "denied"], { code: "invalid-route" });
          return;
        }
        try {
          cancelForNavigation(request.taskId);
          const state = { myelinRoute: routeId, params: clone(params) };
          if (historyMode === "replace") history.replaceState(state, "", target);
          else history.pushState(state, "", target);
          if (typeof route.title === "string") document.title = route.title;
          const heading = route.heading ? document.getElementById?.(route.heading) : null;
          const focusTarget = heading ?? root;
          if (focusTarget === heading && !heading.hasAttribute?.("tabindex")) heading.setAttribute?.("tabindex", "-1");
          focusTarget.focus?.();
          announceNavigation(document.title);
        } catch {
          safeFailure(request, complete, ["invalid", "denied"], { code: "navigation-unavailable" });
          return;
        }
        complete({ kind: "success", value: defaultForType(request.signature.success, { route: routeId }) });
        operationStatus(request, "completed", { outcome: "success", route: routeId });
        return;
      }
      function announceNavigation(title) {
        let region = document.getElementById?.("myelin-navigation-announcement");
        if (!region && document.createElement) {
          region = document.createElement("div");
          region.id = "myelin-navigation-announcement";
          region.setAttribute("role", "status");
          region.setAttribute("aria-live", "polite");
          region.hidden = true;
          document.body?.append?.(region);
        }
        if (region) region.textContent = String(title ?? "");
      }
      if (typeof externalId === "string") {
        const target = external[externalId];
        let parsed;
        try { parsed = new URL(String(target)); } catch {
          safeFailure(request, complete, ["invalid", "denied"], { code: "invalid-external-target" });
          return;
        }
        if (parsed.protocol !== "https:" || !permissionIncludes(request, "externalOrigin", parsed.origin)) {
          safeFailure(request, complete, ["denied"], { code: "external-origin-denied" });
          return;
        }
        try {
          location.assign(parsed.href);
        } catch {
          safeFailure(request, complete, ["invalid", "denied"], { code: "external-navigation-unavailable" });
          return;
        }
        complete({ kind: "success", value: defaultForType(request.signature.success) });
        operationStatus(request, "completed", { outcome: "success", externalOrigin: parsed.origin });
        return;
      }
      safeFailure(request, complete, ["invalid", "denied"], { code: "navigation-target-required" });
    },
  };
}
function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
function utf8Size(value) {
  if (typeof TextEncoder === "function") return new TextEncoder().encode(value).byteLength;
  return unescape(encodeURIComponent(value)).length;
}
function storageAdapter(options) {
  const schemaVersion = Number.isInteger(options.schemaVersion) && options.schemaVersion > 0 ? options.schemaVersion : 1;
  return {
    invoke(request, complete) {
      operationStatus(request, "started");
      const operation = request.operation;
      if (!permissionIncludes(request, "operation", operation)) {
        safeFailure(request, complete, ["denied"], { code: "storage-operation-denied" });
        return;
      }
      const namespace = request.input?.namespace ?? onlyPermission(request, "namespace");
      const key = request.input?.key;
      if (typeof namespace !== "string" || !permissionIncludes(request, "namespace", namespace) || typeof key !== "string") {
        safeFailure(request, complete, ["denied", "invalid"], { code: "storage-key-denied" });
        return;
      }
      const exact = permissionIncludes(request, "key", key);
      const prefix = permissionValues(request, "prefix").some((candidate) => typeof candidate === "string" && key.startsWith(candidate));
      if (!exact && !prefix) {
        safeFailure(request, complete, ["denied"], { code: "storage-key-denied" });
        return;
      }
      const persistence = onlyPermission(request, "persistence");
      const store = persistence === "session" ? sessionStorage : persistence === "local" ? localStorage : null;
      if (!store) {
        safeFailure(request, complete, ["denied", "unavailable"], { code: "storage-persistence-denied" });
        return;
      }
      const storageKey = "myelin:" + namespace + ":" + key;
      try {
        if (operation === "read") {
          const raw = store.getItem(storageKey);
          if (raw === null) {
            complete({ kind: "success", value: defaultForType(request.signature.success, { value: null }) });
          } else {
            const envelope = JSON.parse(raw);
            if (!envelope || envelope.version !== schemaVersion || !validType(envelope.value, request.signature.success)) {
              safeFailure(request, complete, ["schema", "invalid", "unavailable"], { code: "storage-schema" });
              return;
            }
            complete({ kind: "success", value: clone(envelope.value) });
          }
        } else if (operation === "write") {
          const value = request.input?.value;
          const serialized = canonicalJson({ version: schemaVersion, value });
          const quota = Number(onlyPermission(request, "quota"));
          if (!Number.isFinite(quota) || utf8Size(serialized) > quota) {
            safeFailure(request, complete, ["quota", "size", "denied"], { code: "storage-quota" });
            return;
          }
          store.setItem(storageKey, serialized);
          complete({ kind: "success", value: defaultForType(request.signature.success) });
        } else if (operation === "delete") {
          store.removeItem(storageKey);
          complete({ kind: "success", value: defaultForType(request.signature.success) });
        } else {
          safeFailure(request, complete, ["denied"], { code: "storage-operation-denied" });
          return;
        }
        operationStatus(request, "completed", { outcome: "success", persistence });
      } catch {
        safeFailure(request, complete, ["quota", "unavailable", "denied"], { code: "storage-unavailable" });
      }
    },
  };
}
function networkAdapter(options) {
  const operations = options.operations && typeof options.operations === "object" ? options.operations : {};
  return {
    async invoke(request, complete) {
      operationStatus(request, "started");
      const operation = operations[request.operation];
      if (!operation || !permissionIncludes(request, "operation", request.operation)) {
        safeFailure(request, complete, ["denied"], { code: "network-operation-denied" });
        return;
      }
      let origin;
      try { origin = new URL(String(operation.origin)).origin; } catch {
        safeFailure(request, complete, ["denied"], { code: "network-origin-invalid" });
        return;
      }
      const method = String(operation.method ?? "GET").toUpperCase();
      const pathTemplate = String(operation.path ?? "");
      if (!permissionIncludes(request, "origin", origin)
        || !permissionIncludes(request, "method", method)
        || !permissionIncludes(request, "path", pathTemplate)) {
        safeFailure(request, complete, ["denied"], { code: "network-grant-denied" });
        return;
      }
      let path = pathTemplate;
      const params = request.input?.params ?? {};
      let invalidParameter = false;
      path = path.replace(/:([A-Za-z][A-Za-z0-9_]*)/gu, (_match, name) => {
        if (!(name in params) || !["string", "number", "boolean"].includes(typeof params[name])) {
          invalidParameter = true;
          return "";
        }
        return encodeURIComponent(String(params[name]));
      });
      if (invalidParameter || !path.startsWith("/") || path.startsWith("//") || /:[A-Za-z]/u.test(path)) {
        safeFailure(request, complete, ["invalid", "denied"], { code: "network-path-invalid" });
        return;
      }
      const body = request.input?.body === undefined ? undefined : canonicalJson(request.input.body);
      const requestLimit = Number(onlyPermission(request, "requestBytes"));
      const responseLimit = Number(onlyPermission(request, "responseBytes"));
      if (!Number.isFinite(requestLimit) || !Number.isFinite(responseLimit)) {
        safeFailure(request, complete, ["denied"], { code: "network-size-grant-invalid" });
        return;
      }
      if (body !== undefined && utf8Size(body) > requestLimit) {
        safeFailure(request, complete, ["size", "invalid"], { code: "request-too-large" });
        return;
      }
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      request.signal.addEventListener?.("abort", () => controller?.abort());
      const credential = String(operation.credential ?? onlyPermission(request, "credential") ?? "omit");
      if (!permissionIncludes(request, "credential", credential)) {
        safeFailure(request, complete, ["denied"], { code: "credential-mode-denied" });
        return;
      }
      try {
        const response = await fetch(origin + path, {
          method,
          credentials: credential,
          redirect: "error",
          headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
          body,
          signal: controller?.signal,
        });
        const text = await response.text();
        if (utf8Size(text) > responseLimit) {
          safeFailure(request, complete, ["size", "schema"], { code: "response-too-large", status: response.status });
          return;
        }
        if (!response.ok) {
          safeFailure(request, complete, ["http", "rejected", "unavailable"], { code: "http-failure", status: response.status });
          return;
        }
        let value;
        try { value = text === "" ? defaultForType(request.signature.success) : JSON.parse(text); } catch {
          safeFailure(request, complete, ["schema", "invalid"], { code: "response-schema" });
          return;
        }
        if (!validType(value, request.signature.success)) {
          safeFailure(request, complete, ["schema", "invalid"], { code: "response-schema" });
          return;
        }
        complete({ kind: "success", value });
        operationStatus(request, "completed", { outcome: "success", origin, httpStatus: response.status });
      } catch {
        if (request.signal.aborted) {
          complete({ kind: "cancelled", reason: "adapter" });
          operationStatus(request, "failed", { outcome: "cancelled", origin });
        } else {
          safeFailure(request, complete, ["offline", "unavailable", "csp"], { code: "network-unavailable" });
        }
      }
    },
  };
}
function analyticsAdapter() {
  return {
    invoke(request, complete) {
      operationStatus(request, "started");
      if (request.operation !== "record" || !permissionIncludes(request, "operation", "record")) {
        safeFailure(request, complete, ["denied", "invalid"], { code: "analytics-operation-denied" });
        return;
      }
      const event = request.input?.event;
      const purpose = request.input?.purpose;
      const consent = request.input?.consent;
      const properties = request.input?.properties;
      if (typeof event !== "string" || !permissionIncludes(request, "event", event)
        || typeof purpose !== "string" || !permissionIncludes(request, "purpose", purpose)
        || !permissionIncludes(request, "consent", "required")
        || consent !== "granted"
        || !properties || typeof properties !== "object" || Array.isArray(properties)) {
        safeFailure(request, complete, consent === "granted" ? ["denied", "invalid"] : ["consent", "denied"], { code: "analytics-consent-or-event-denied" });
        return;
      }
      const allowed = permissionValues(request, "property");
      if (Object.keys(properties).some((name) => !allowed.includes(name))) {
        safeFailure(request, complete, ["denied", "invalid"], { code: "analytics-property-denied" });
        return;
      }
      dispatch("myelin:analytics", {
        event,
        purpose,
        properties: Object.keys(properties).sort(),
        outcome: "recorded",
      });
      complete({ kind: "success", value: defaultForType(request.signature.success, { recorded: true }) });
      operationStatus(request, "completed", { outcome: "success", event, purpose });
    },
  };
}
function authenticationAdapter(options) {
  const providers = options.providers && typeof options.providers === "object" ? options.providers : {};
  return {
    invoke(request, complete) {
      operationStatus(request, "started");
      if (!permissionIncludes(request, "operation", request.operation)
        || !["sign-in", "sign-out", "session"].includes(request.operation)) {
        safeFailure(request, complete, ["denied", "invalid"], { code: "authentication-operation-denied" });
        return;
      }
      const provider = request.input?.provider ?? onlyPermission(request, "provider");
      const providerConfig = typeof provider === "string" ? providers[provider] : null;
      const expectedIntegrity = onlyPermission(request, "providerIntegrity");
      if (typeof provider !== "string" || !permissionIncludes(request, "provider", provider)
        || !providerConfig || providerConfig.integrity !== expectedIntegrity) {
        safeFailure(request, complete, ["denied", "provider"], { code: "authentication-provider-denied" });
        return;
      }
      if (request.operation === "sign-in") {
        const redirectOrigin = request.input?.redirectOrigin;
        const scopes = request.input?.scopes;
        let exactOrigin = null;
        try { exactOrigin = new URL(String(redirectOrigin)).origin; } catch {}
        if (exactOrigin !== redirectOrigin || !permissionIncludes(request, "redirectOrigin", exactOrigin)
          || !Array.isArray(scopes) || scopes.some((scope) => typeof scope !== "string" || !permissionIncludes(request, "scope", scope))) {
          safeFailure(request, complete, ["denied", "invalid"], { code: "authentication-redirect-or-scope-denied" });
          return;
        }
        cancelForNavigation(request.taskId);
        dispatch("myelin:authentication-navigation", {
          provider,
          redirectOrigin: exactOrigin,
          scopes: [...scopes].sort(),
        });
      }
      if (request.signal.aborted) {
        complete({ kind: "cancelled", reason: "adapter" });
        operationStatus(request, "failed", { outcome: "cancelled", provider });
        return;
      }
      const seed = { provider, authenticated: request.operation !== "sign-out" };
      complete({ kind: "success", value: defaultForType(request.signature.success, seed) });
      operationStatus(request, "completed", { outcome: "success", provider });
    },
  };
}
function paymentsAdapter(options) {
  const providers = options.providers && typeof options.providers === "object" ? options.providers : {};
  return {
    invoke(request, complete) {
      operationStatus(request, "started");
      if (!permissionIncludes(request, "operation", request.operation)
        || !["create-intent", "confirm"].includes(request.operation)) {
        safeFailure(request, complete, ["denied", "invalid"], { code: "payment-operation-denied" });
        return;
      }
      const provider = request.input?.provider ?? onlyPermission(request, "provider");
      const providerConfig = typeof provider === "string" ? providers[provider] : null;
      if (typeof provider !== "string" || !permissionIncludes(request, "provider", provider)
        || !providerConfig || providerConfig.integrity !== onlyPermission(request, "providerIntegrity")) {
        safeFailure(request, complete, ["denied", "provider"], { code: "payment-provider-denied" });
        return;
      }
      const currency = request.input?.currency;
      const amount = request.input?.amount;
      if (typeof currency !== "string" || !permissionIncludes(request, "currency", currency)
        || typeof amount !== "number" || !permissionIncludes(request, "amount", amount)) {
        safeFailure(request, complete, ["denied", "invalid"], { code: "payment-amount-denied" });
        return;
      }
      if (request.operation === "create-intent" && !request.idempotencyKey) {
        safeFailure(request, complete, ["denied", "invalid"], { code: "payment-idempotency-required" });
        return;
      }
      if (request.operation === "confirm") {
        dispatch("myelin:payment-confirmation", {
          provider,
          currency,
          amount,
          boundary: "native-user-confirmation",
        });
        if (!permissionIncludes(request, "confirmation", true)
          || typeof globalThis.confirm !== "function"
          || globalThis.confirm("Confirm payment?") !== true) {
          complete({ kind: "cancelled", reason: "adapter" });
          operationStatus(request, "failed", { outcome: "cancelled", provider, currency, amount });
          return;
        }
      }
      const seed = {
        provider,
        currency,
        amount,
        confirmed: request.operation === "confirm",
        intent: request.input?.intent ?? request.idempotencyKey ?? "",
      };
      complete({ kind: "success", value: defaultForType(request.signature.success, seed) });
      operationStatus(request, "completed", { outcome: "success", provider, currency, amount });
    },
  };
}
const browserFileHandles = new Map();
function acceptedFile(request, file) {
  const accepted = permissionValues(request, "accept");
  return accepted.some((constraint) => {
    if (typeof constraint !== "string") return false;
    if (constraint.startsWith(".")) return String(file.name ?? "").toLowerCase().endsWith(constraint.toLowerCase());
    if (constraint.endsWith("/*")) return String(file.type ?? "").startsWith(constraint.slice(0, -1));
    return file.type === constraint;
  });
}
function filesAdapter() {
  return {
    invoke(request, complete) {
      operationStatus(request, "started");
      if (!permissionIncludes(request, "operation", request.operation)
        || !["open", "save"].includes(request.operation)) {
        safeFailure(request, complete, ["denied", "invalid"], { code: "file-operation-denied" });
        return;
      }
      const countLimit = Number(onlyPermission(request, "count"));
      const sizeLimit = Number(onlyPermission(request, "size"));
      if (!Number.isSafeInteger(countLimit) || countLimit <= 0 || !Number.isSafeInteger(sizeLimit) || sizeLimit <= 0) {
        safeFailure(request, complete, ["denied"], { code: "file-limits-invalid" });
        return;
      }
      if (request.operation === "save") {
        const content = request.input?.content;
        const mediaType = request.input?.mediaType;
        if (typeof content !== "string" || typeof mediaType !== "string"
          || !permissionIncludes(request, "accept", mediaType) || utf8Size(content) > sizeLimit) {
          safeFailure(request, complete, ["size", "type", "invalid", "denied"], { code: "file-save-denied" });
          return;
        }
        if (typeof Blob !== "function" || typeof URL?.createObjectURL !== "function") {
          safeFailure(request, complete, ["unavailable", "denied"], { code: "file-save-unavailable" });
          return;
        }
        const anchor = document.createElement("a");
        const objectUrl = URL.createObjectURL(new Blob([content], { type: mediaType }));
        anchor.href = objectUrl;
        anchor.download = "download";
        anchor.click();
        URL.revokeObjectURL?.(objectUrl);
        const handle = "file-" + hashOpaque(request.invocationId).slice(0, 20);
        browserFileHandles.set(handle, { mediaType, size: utf8Size(content) });
        complete({ kind: "success", value: defaultForType(request.signature.success, { handle, mediaType, size: utf8Size(content) }) });
        operationStatus(request, "completed", { outcome: "success", mediaType, size: utf8Size(content) });
        return;
      }
      const input = document.createElement("input");
      input.type = "file";
      input.accept = permissionValues(request, "accept").join(",");
      input.multiple = countLimit > 1;
      input.hidden = true;
      let settled = false;
      const settleCancelled = () => {
        if (settled) return;
        settled = true;
        input.remove();
        complete({ kind: "cancelled", reason: "adapter" });
        operationStatus(request, "failed", { outcome: "cancelled" });
      };
      request.signal.addEventListener?.("abort", settleCancelled);
      input.addEventListener("change", () => {
        if (settled) return;
        const files = [...(input.files ?? [])];
        if (files.length === 0) return settleCancelled();
        if (files.length > countLimit || files.some((file) => file.size > sizeLimit || !acceptedFile(request, file))) {
          settled = true;
          input.remove();
          safeFailure(request, complete, files.some((file) => file.size > sizeLimit) ? ["size", "invalid", "denied"] : ["type", "invalid", "denied"], { code: "file-selection-denied" });
          return;
        }
        const values = files.map((file, index) => {
          const handle = "file-" + hashOpaque(request.invocationId + "\\u0000" + index + "\\u0000" + file.size + "\\u0000" + file.lastModified).slice(0, 20);
          const metadata = { handle, mediaType: file.type, size: file.size, lastModified: file.lastModified };
          browserFileHandles.set(handle, { file, ...metadata });
          return metadata;
        });
        settled = true;
        input.remove();
        const seed = request.signature.success.kind === "list"
          ? values
          : values.length === 1 ? values[0] : { files: values };
        const value = request.signature.success.kind === "list"
          ? values.map((entry) => defaultForType(request.signature.success.element, entry))
          : defaultForType(request.signature.success, seed);
        complete({ kind: "success", value });
        operationStatus(request, "completed", { outcome: "success", count: values.length });
      }, { once: true });
      root.append(input);
      input.click();
    },
  };
}
function cancelForNavigation(exceptTaskId) {
  for (const task of internalTasks.values()) {
    if (task.record.id !== exceptTaskId) cancelTask(task.record.id, "navigation", false);
  }
}
function installBuiltInAdapters() {
  for (const entry of capabilityManifest?.capabilities ?? []) {
    const binding = entry.adapter;
    if (!binding?.builtIn) continue;
    const factory = entry.contract.effectClass === "form" ? formAdapter
      : entry.contract.effectClass === "navigation" ? navigationAdapter
      : entry.contract.effectClass === "storage" ? storageAdapter
      : entry.contract.effectClass === "network" ? networkAdapter
      : entry.contract.effectClass === "analytics" ? analyticsAdapter
      : entry.contract.effectClass === "authentication" ? authenticationAdapter
      : entry.contract.effectClass === "payments" ? paymentsAdapter
      : entry.contract.effectClass === "files" ? filesAdapter
      : null;
    if (factory) installAdapter(entry.alias, { ...binding, invoke: factory(binding.publicOptions ?? {}).invoke });
  }
}
function advanceMockScheduler(turns = 1) {
  const count = Math.max(0, Number(turns));
  for (let index = 0; index < count; index += 1) {
    logicalTurn += 1;
    const dueCompletions = mockCompletions.filter((entry) => entry.due <= logicalTurn)
      .map((entry) => ({ ...entry, kind: "completion" }));
    mockCompletions.splice(0, dueCompletions.length);
    const dueWakeups = logicalWakeups.filter((entry) => entry.due <= logicalTurn);
    logicalWakeups.splice(0, dueWakeups.length);
    const due = [...dueCompletions, ...dueWakeups].sort((left, right) => left.due - right.due || left.sequence - right.sequence);
    for (const entry of due) {
      if (entry.kind === "completion") entry.complete(entry.outcome);
      else enqueueExternal({
        kind: "task-control",
        taskId: entry.taskId,
        control: entry.kind,
        token: entry.sequence,
        attemptToken: entry.attemptToken,
      });
    }
    pump();
  }
}
installBuiltInAdapters();
const clickHandler = (event) => {
  if (!startupReady) return;
  const motionControl = event.target.closest?.("[data-motion-control]");
  if (motionControl) {
    if (event.isTrusted !== true) return;
    if (pageMotion) { pageMotion.activate(motionControl); return; }
    try {
      const forced = globalThis.localStorage?.getItem(program.motionStorageKey) === "on";
      if (forced) globalThis.localStorage?.removeItem(program.motionStorageKey);
      else globalThis.localStorage?.setItem(program.motionStorageKey, "on");
      globalThis.location?.reload?.();
    } catch (error) {
      dispatch("myelin:motion-policy-failure", { code: "MYLR6002", operation: "write", message: String(error?.message ?? error) });
    }
    return;
  }
  const trigger = event.target.closest?.("[data-action]");
  if (trigger && root.contains(trigger) && trigger.dataset.myelinSource) {
    invoke(trigger.dataset.action, trigger.dataset.myelinInstance ?? "$app", undefined,
      event.isTrusted === true ? trigger : undefined);
  }
};
const keydownHandler = (event) => {
  if (!startupReady) return;
  const tab = event.target?.closest?.('[role="tab"]');
  if (!tab || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = [...tab.parentElement.querySelectorAll('[role="tab"]')];
  if (tabs.every((candidate) => candidate.tabIndex === 0)) return;
  const current = tabs.indexOf(tab);
  const next = event.key === "Home" ? 0
    : event.key === "End" ? tabs.length - 1
    : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  event.preventDefault();
  tabs[next]?.focus();
  tabs[next]?.click();
};
const submitHandler = (event) => {
  const form = event.target?.closest?.("[data-myelin-form]");
  if (!form) return;
  event.preventDefault?.();
  if (!startupReady || !form.dataset.action) return;
  invoke(form.dataset.action, form.dataset.myelinInstance ?? "$app");
};
const popstateHandler = () => {
  cancelForNavigation(null);
  dispatch("myelin:navigation", { kind: "popstate", state: clone(history.state) });
  if (program.app.actions.some((action) => action.name === "navigationChanged")) {
    enqueueExternal({ kind: "action", ownerId: "$app", name: "navigationChanged", payload: clone(history.state) });
  }
  pump();
};
const pagehideHandler = () => shutdownRuntime();
function attachRuntimeListeners() {
  document.addEventListener("click", clickHandler);
  document.addEventListener("keydown", keydownHandler);
  document.addEventListener("submit", submitHandler);
  globalThis.addEventListener?.("pagehide", pagehideHandler, { once: true });
  ${emitExperienceListeners ? `document.addEventListener?.("visibilitychange", revealVisibilityHandler);
  reducedMotionQuery?.addEventListener?.("change", reducedMotionHandler);` : ""}
  globalThis.addEventListener?.("popstate", popstateHandler);
}
try {
  const initial = clone(committed);
  const rendered = renderRuntime(initial, committed, "initialize");
  const hydrated = validatePrerender();
  if (hydrated && rendered.html !== prerenderContract.interactiveHtml) throw new HydrationFailure("compiler-runtime");
  committed = initial;
  if (hydrated) {
    root.dataset.myelinHydration = "validated";
    recordTrace({ type: "hydrate", profile: prerenderContract.profile, digest: prerenderContract.digest });
  }
  applyRender(rendered.html, rendered.feedback, rendered.clipboard);
  startupReady = true;
  attachRuntimeListeners();
  for (const operation of rendered.keyedOps) recordTrace(operation);
} catch (error) {
  if (error instanceof InvariantFailure) dispatch("myelin:invariant-violation", { code: error.code, invariant: error.invariant, action: "initialize" });
  else if (error instanceof EvaluationFailure) dispatch("myelin:evaluation-failure", { code: error.code, action: "initialize" });
  else if (error instanceof CapabilityFailure) reportCapabilityFailure(error, "initialize", "initialize");
  else if (error instanceof HydrationFailure) {
    if (root.dataset.myelinHydration !== "mismatch") {
      root.dataset.myelinHydration = "mismatch";
      dispatch("myelin:hydration-mismatch", {
        code: error.code,
        reason: error.reason,
        profile: prerenderContract?.profile,
        digest: prerenderContract?.digest,
      });
    }
  }
  else throw error;
}
function shutdownRuntime() {
  if (destroyed) return;
  pageMotion?.destroy();
  clipboardStatus?.destroy();
  destroyed = true;
  startupReady = false;
  for (const cleanup of presentationCleanups) cleanup();
  presentationCleanups.clear();
  presentationStatuses.clear();
  for (const record of feedbackControls.values()) clearFeedback(record);
  feedbackControls.clear();
  feedbackRootObserver?.disconnect();
  feedbackRootObserver = undefined;
  feedbackRootAncestors = [];
  for (const task of internalTasks.values()) cancelTask(task.record.id, "target-shutdown", false);
  externalQueue.length = 0;
  eventQueue.length = 0;
  adapterStartQueue.length = 0;
  mockCompletions.length = 0;
  logicalWakeups.length = 0;
  cleanupReveal();
  document.removeEventListener?.("click", clickHandler);
  document.removeEventListener?.("keydown", keydownHandler);
  document.removeEventListener?.("submit", submitHandler);
  ${emitExperienceListeners ? `document.removeEventListener?.("visibilitychange", revealVisibilityHandler);
  reducedMotionQuery?.removeEventListener?.("change", reducedMotionHandler);` : ""}
  globalThis.removeEventListener?.("pagehide", pagehideHandler);
  globalThis.removeEventListener?.("popstate", popstateHandler);
  if (root[runtimeOwnerKey] === runtimeApi) delete root[runtimeOwnerKey];
  if (globalThis.myelin === runtimeApi) {
    try { delete globalThis.myelin; } catch { globalThis.myelin = undefined; }
  }
}
const runtimeApi = {
  invoke(name, ownerId, payload) { invoke(name, ownerId, payload); },
  cancelOwner(ownerId = "$app", reason = "target-shutdown") {
    if (ownerId === "$app") pageMotion?.destroy();
    const classification = ["navigation", "owner-teardown", "target-shutdown"].includes(reason)
      ? reason
      : "target-shutdown";
    enqueueExternal({ kind: "owner-cancel", ownerId, reason: classification });
    pump();
  },
  destroy() {
    shutdownRuntime();
  },
  installAdapter,
  installMockAdapter,
  advanceMockScheduler,
  getState: () => clone(committed.appState),
  getRenderCount: () => renderCount,
  getHtml: () => currentHtml,
  getTrace: () => clone(trace),
  getTasks: () => clone(taskRecords),
};
root[runtimeOwnerKey] = runtimeApi;
globalThis.myelin = runtimeApi;
if (startupReady) pageMotion?.initialize();
`;
}

function serializeComponent(component: ComponentDeclaration, modulePath: string): object {
  return {
    module: modulePath,
    capabilityRequirements: stripSpans(component.capabilityRequirements),
    inputs: stripSpans(component.inputs),
    state: stripSpans(component.state),
    derived: stripSpans(component.derived),
    structure: serializeNodes(component.structure, modulePath),
    actions: serializeActions(component.actions, modulePath, component.name),
    invariants: stripSpans(component.invariants.filter((invariant) => invariant.class !== "static")),
  };
}

function serializeActions(
  actions: MyelinDocument["actions"],
  modulePath: string,
  owner: string,
): object[] {
  return actions.map((action) => ({
    name: action.name,
    parameter: stripSpans(action.parameter),
    guard: stripSpans(action.guard),
    steps: serializeSteps(action.steps, action.name, `${modulePath}#${owner}`),
  }));
}

function serializeSteps(
  steps: MyelinDocument["actions"][number]["steps"],
  actionName: string,
  owner: string,
): object[] {
  return steps.map((step) => {
    if (step.kind !== "await") return stripSpans(step);
    const operationEntityId = hashValue({
      kind: "effect-operation",
      owner,
      action: actionName,
      site: step.site,
      capability: step.capability,
      operation: step.operation,
      offset: step.span.start.offset,
    });
    const taskEntityId = hashValue({
      kind: "runtime-task",
      owner,
      action: actionName,
      site: step.site,
      offset: step.span.start.offset,
    });
    return {
      ...stripSpans(step),
      operationEntityId,
      taskEntityId,
      phaseEntityIds: Object.fromEntries(["start", "success", "failure", "cancelled", "next"].map((phase) => [
        phase,
        hashValue({
          kind: "async-phase",
          owner,
          action: actionName,
          site: step.site,
          phase,
          offset: step.span.start.offset,
        }),
      ])),
      outcome: step.outcome ? {
        success: {
          binding: step.outcome.success.binding,
          steps: serializeSteps(step.outcome.success.steps, actionName, owner),
        },
        failure: {
          cases: step.outcome.failure.cases.map((branch) => ({
            name: branch.name,
            binding: branch.binding,
            steps: serializeSteps(branch.steps, actionName, owner),
          })),
          otherwise: step.outcome.failure.otherwise
            ? { steps: serializeSteps(step.outcome.failure.otherwise.steps, actionName, owner) }
            : undefined,
          finally: step.outcome.failure.finally
            ? { steps: serializeSteps(step.outcome.failure.finally.steps, actionName, owner) }
            : undefined,
        },
        cancelled: { steps: serializeSteps(step.outcome.cancelled.steps, actionName, owner) },
      } : undefined,
    };
  });
}

function serializeCapability(capability: CapabilityDeclaration, modulePath: string): object {
  return {
    module: modulePath,
    name: capability.name,
    digest: capabilityContractDigest(modulePath, capability),
    effectClass: capability.effectClass,
    effects: capability.effects.map((effect) => ({
      name: effect.name,
      inputType: stripSpans(effect.inputType),
      successType: stripSpans(effect.successType),
      failures: effect.failures.map((failure) => ({
        name: failure.name,
        payloadType: stripSpans(failure.payloadType),
        retryable: failure.retryable,
      })),
      idempotent: effect.idempotent,
      sensitive: [...effect.sensitive],
    })),
  };
}

function serializeNodes(nodes: StructuralNode[], modulePath: string): object[] {
  return nodes.map((node) => {
    const sourceId = hashValue({
      module: modulePath,
      kind: node.nodeKind,
      identity: node.nodeKind === "element" || node.nodeKind === "use"
        ? node.id
        : node.nodeKind === "slot"
          ? node.name
          : node.span.start.offset,
      offset: node.span.start.offset,
    });
    return {
      ...stripSpans(node),
      sourceId,
      children: serializeNodes(node.children, modulePath),
      ...(node.nodeKind === "use"
        ? { slots: node.slots.map((slot) => ({ ...stripSpans(slot), children: serializeNodes(slot.children, modulePath) })) }
        : {}),
    };
  });
}

function embedJson(value: unknown): string {
  return `JSON.parse(${JSON.stringify(JSON.stringify(value))})`;
}

function stripSpans<T>(value: T): T {
  if (value === undefined) return value;
  if (Array.isArray(value)) return value.map(stripSpans) as T;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !["span", "operatorSpan", "fieldSpan", "calleeSpan", "expressionSpan"].includes(key))
    .map(([key, child]) => [key, stripSpans(child)])) as T;
}
