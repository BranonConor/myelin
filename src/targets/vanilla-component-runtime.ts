import { hashValue } from "../hash.js";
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

export function renderComponentRuntime(
  program: ResolvedMyelin,
  initialState: Record<string, RuntimeValue>,
  capabilityManifest?: CapabilityManifest,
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
  const runtimeProgram = {
    entryModule,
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

  return `  const program = ${JSON.stringify(runtimeProgram)};
  const capabilityManifest = ${JSON.stringify(capabilityManifest ?? null)};
  const initialAppState = ${JSON.stringify(initialState, null, 2)};
  const root = document.querySelector?.("[data-myelin-root]") ?? document.documentElement;
  const externalQueue = [];
  const eventQueue = [];
  const adapterStartQueue = [];
  const installedAdapters = new Map();
  const internalTasks = new Map();
  const taskRecords = [];
  const mockCompletions = [];
  let running = false;
  let renderCount = 0;
  let currentHtml = "";
  let taskSequence = 0;
  let traceSequence = 0;
  let logicalTurn = 0;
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
    if (scope.bindings && name in scope.bindings) return scope.bindings[name];
    const values = valuesFor(scope, selectedRuntime);
    if (name in values) return values[name];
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
  const state = {};
  const temporary = {
    key,
    inputs: clone(inputs),
    state,
    parentOwner,
    handlers: clone(handlers),
    capabilities: clone(capabilities),
    sourceId,
  };
  runtime.instances[identity] = temporary;
  const scope = createScope(identity, component.module, component, identity, capabilities);
  for (const declaration of component.state) {
    state[declaration.name] = clone(evaluate(declaration.initial, environmentFor(scope, runtime)));
  }
  return temporary;
}
const escapeHtml = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
function renderElement(node, scope, runtime, context) {
  const environment = environmentFor(scope, runtime);
  const properties = Object.fromEntries(node.properties.map((property) => [
    property.name,
    property.expression ? evaluate(property.expression, environment) : property.value,
  ]));
  const domId = scope.identityParent === "$app" ? node.id : scope.identityParent + "-" + node.id;
  const attributes = [
    'id="' + escapeHtml(domId) + '"',
    'data-myelin-kind="' + node.kind + '"',
    'data-myelin-source="' + node.sourceId + '"',
    'data-myelin-instance="' + escapeHtml(scope.ownerId) + '"',
  ];
  if (properties.action) attributes.push('data-action="' + escapeHtml(properties.action) + '"');
  if (properties.disabled === true) attributes.push("disabled");
  if (properties.label && node.kind !== "input") attributes.push('aria-label="' + escapeHtml(properties.label) + '"');
  const children = renderNodes(node.children, scope, runtime, context);
  const content = escapeHtml(properties.content ?? node.content ?? "");
  if (node.kind === "screen") return '<main ' + attributes.join(" ") + '>' + children + '</main>';
  if (node.kind === "section") return '<section ' + attributes.join(" ") + '>' + content + children + '</section>';
  if (node.kind === "group") return '<div ' + attributes.join(" ") + '>' + content + children + '</div>';
  if (node.kind === "heading") { const level = Number(properties.level ?? 2); return '<h' + level + ' ' + attributes.join(" ") + '>' + content + '</h' + level + '>'; }
  if (node.kind === "text") return '<p ' + attributes.join(" ") + '>' + content + '</p>';
  if (node.kind === "button") return '<button type="button" ' + attributes.join(" ") + '>' + content + '</button>';
  if (node.kind === "input") return '<label class="myelin-field">' + escapeHtml(properties.label ?? "") + '<input ' + attributes.join(" ") + ' name="' + escapeHtml(domId) + '"></label>';
  if (node.kind === "image") return '<img ' + attributes.join(" ") + ' src="' + escapeHtml(properties.src ?? "") + '" alt="' + escapeHtml(properties.alt ?? "") + '">';
  return '<ul ' + attributes.join(" ") + '>' + children + '</ul>';
}
function renderUse(node, callerScope, runtime, context) {
  const resolved = resolveComponent(callerScope.module, node.component);
  const inputEnvironment = environmentFor(callerScope, runtime);
  const supplied = Object.fromEntries(node.inputs.map((input) => [input.name, clone(evaluate(input.value, inputEnvironment))]));
  const inputs = {};
  for (const declaration of resolved.component.inputs) {
    inputs[declaration.name] = declaration.name in supplied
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
function renderFor(node, scope, runtime, context) {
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
    html += renderNodes(node.children, itemScope, runtime, context);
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
function renderNodes(nodes, scope, runtime, context) {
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
    beforeRuntime,
    slots: undefined,
  };
  const appCapabilities = Object.fromEntries(program.app.capabilityRequirements.map((requirement) => [requirement.alias, requirement.alias]));
  const appScope = createScope("$app", program.entryModule, program.app, "$app", appCapabilities);
  const html = renderNodes(program.app.structure, appScope, runtime, context);
  for (const identity of Object.keys(runtime.instances)) {
    if (!context.seen.has(identity)) {
      const activeTask = taskRecords.find((task) => task.owner === identity && ["pending", "running", "ready"].includes(task.status));
      if (activeTask) throw new CapabilityFailure("MYLR5005", "owner-teardown-cancellation-unsupported", {
        capability: activeTask.capability,
        operation: activeTask.operation,
        action: activeTask.action,
        site: activeTask.site,
      });
      delete runtime.instances[identity];
    }
  }
  for (const identity of Object.keys(runtime.keyed)) {
    if (!context.seenLoops.has(identity)) delete runtime.keyed[identity];
  }
  evaluateAlwaysInvariants(runtime, beforeRuntime, actionName);
  return { html, keyedOps: context.keyedOps };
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
  syncAttributes(current, desired);
  reconcileChildren(current, desired);
}
function reconcileChildren(currentParent, desiredParent) {
  const desiredChildren = [...desiredParent.childNodes];
  for (let index = 0; index < desiredChildren.length; index += 1) {
    const desired = desiredChildren[index];
    const desiredId = desired.nodeType === 1 ? desired.id : "";
    let current = currentParent.childNodes[index];
    if (desiredId && current?.id !== desiredId) {
      const retained = [...currentParent.children].find((candidate) => candidate.id === desiredId);
      if (retained) {
        currentParent.insertBefore(retained, current ?? null);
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
function applyRender(html) {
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
  if (active && !document.contains?.(active)) {
    const replacement = activeId ? document.getElementById?.(activeId) : undefined;
    const ancestor = focusAncestors
      .map((id) => document.getElementById?.(id))
      .find((node) => node?.matches?.("button,input,[tabindex]:not([tabindex='-1'])"));
    (replacement?.matches?.("button,input,[tabindex]:not([tabindex='-1'])") ? replacement : ancestor ?? root).focus?.();
  }
}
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
  if (step.policy?.kind !== "latest" || step.timeout || step.retry?.kind === "bounded") {
    throw new CapabilityFailure("MYLR5005", "structured-concurrency-unsupported", {
      capability: step.capability,
      operation: step.operation,
      action: actionName,
      site: step.site,
    });
  }
  const active = taskRecords.find((task) =>
    task.owner === scope.ownerId
    && task.action === actionName
    && task.site === step.site
    && ["pending", "running", "ready"].includes(task.status));
  if (active) {
    throw new CapabilityFailure("MYLR5005", "latest-supersession-unsupported", {
      capability: step.capability,
      operation: step.operation,
      action: actionName,
      site: step.site,
    });
  }
  const resolved = capabilityFor(scope, step);
  const input = clone(evaluate(step.input, environmentFor(scope, working, before, working, parameter)));
  if (!validType(input, resolved.effect.inputType)) {
    throw new CapabilityFailure("MYLR5004", "invalid-input-payload", {
      capability: resolved.rootAlias,
      operation: step.operation,
      action: actionName,
      site: step.site,
    });
  }
  return { step, input, ...resolved };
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
  let launch;
  recordTrace({ type: "transaction-begin", owner: ownerId, action: name, phase });
  if (capabilityManifest) recordTrace({ type: "phase-begin", owner: ownerId, action: name, phase });
  try {
    if (!request.continuation && resolved.action.guard) {
      const passes = Boolean(evaluate(resolved.action.guard.expression, environmentFor(resolved.scope, working, before, working, parameter)));
      if (passes !== (resolved.action.guard.mode === "when")) {
        recordTrace({ type: "transaction-skip", owner: ownerId, action: name, phase });
        return false;
      }
    }
    for (const step of steps) {
      if (step.kind === "emit") {
        buffered.push({
          emitter: ownerId,
          event: step.event,
          payload: step.value ? clone(evaluate(step.value, environmentFor(resolved.scope, working, before, working, parameter))) : undefined,
        });
      } else if (step.kind === "set" || step.kind === "toggle") {
        const target = ownerId === "$app" ? working.appState : working.instances[ownerId].state;
        if (step.kind === "toggle") target[step.state] = !target[step.state];
        else target[step.state] = clone(evaluate(step.value, environmentFor(resolved.scope, working, before, working, parameter)));
      } else if (step.kind === "await") {
        launch = prepareAwait(step, resolved.scope, working, before, parameter, name);
        break;
      } else {
        throw new CapabilityFailure("MYLR5005", "explicit-cancellation-unsupported", {
          action: name,
          site: step.site,
        });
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
    committed = working;
    applyRender(rendered.html);
    recordTrace({ type: "transaction-commit", owner: ownerId, action: name, phase });
    if (capabilityManifest) recordTrace({ type: "phase-commit", owner: ownerId, action: name, phase });
    for (const operation of rendered.keyedOps) recordTrace(operation);
    for (const event of buffered) {
      recordTrace({ type: "event-queued", emitter: event.emitter, event: event.event });
    }
    eventQueue.push(...buffered);
    if (launch) createTask(ownerId, name, phase, launch);
    return true;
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
      return false;
    }
    if (error instanceof CapabilityFailure) {
      recordTrace({ type: "transaction-rollback", owner: ownerId, action: name, phase, code: error.code });
      if (capabilityManifest) recordTrace({ type: "phase-rollback", owner: ownerId, action: name, phase, code: error.code });
      reportCapabilityFailure(error, name, phase);
      return false;
    }
    throw error;
  }
}
function createTask(ownerId, action, phase, launch) {
  const sequence = ++taskSequence;
  const id = "t-" + hashOpaque(ownerId + "\\u0000" + action + "\\u0000" + launch.step.site + "\\u0000" + sequence).slice(0, 20);
  const ownerSource = ownerId === "$app" ? "application" : committed.instances[ownerId]?.sourceId ?? "detached";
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
  };
  const internal = { record, input: launch.input, effect: launch.effect, contract: launch.contract, manifest: launch.manifest, step: launch.step };
  taskRecords.push(record);
  internalTasks.set(id, internal);
  recordTrace({ type: "task-create", task: id, owner: ownerId, ownerSource, action, site: record.site, capability: record.capability, operation: record.operation, phase, status: record.status });
  adapterStartQueue.push(id);
}
function protocolFailure(task, reason, code = "MYLR5001") {
  if (["succeeded", "failed", "cancelled", "runtime-failure", "protocol-failure"].includes(task.record.status)) {
    reportCapabilityFailure(new CapabilityFailure(code, reason, {
      capability: task.record.capability,
      operation: task.record.operation,
      action: task.record.action,
      site: task.record.site,
    }), task.record.action, task.record.phase);
    return;
  }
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
function completeTask(id, outcome) {
  const task = internalTasks.get(id);
  if (!task) return;
  if (task.record.status === "ready") {
    protocolFailure(task, "duplicate-settlement");
    return;
  }
  if (task.record.status !== "running") {
    protocolFailure(task, "settlement-after-terminal");
    return;
  }
  if (!validateOutcome(task, outcome)) {
    protocolFailure(task, "invalid-terminal-payload", "MYLR5004");
    return;
  }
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
  task.record.startedOrder = traceSequence + 1;
  recordTrace({ type: "adapter-start", task: id, owner: task.record.owner, action: task.record.action, site: task.record.site, capability: task.record.capability, operation: task.record.operation, status: task.record.status });
  let settled = false;
  const complete = (outcome) => {
    if (settled) {
      protocolFailure(task, "duplicate-settlement");
      return;
    }
    settled = true;
    completeTask(id, clone(outcome));
    if (!running) pump();
  };
  const request = Object.freeze({
    contract: clone(task.manifest.contract),
    operation: task.record.operation,
    invocationId: task.record.id,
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
    signal: Object.freeze({ aborted: false, reason: null }),
    policy: { timeout: null, retry: null },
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
    return {
      steps: task.step.outcome.success.steps,
      bindings: { [task.step.outcome.success.binding]: clone(outcome.value) },
      phase: task.step.site + ".success",
    };
  }
  if (outcome.kind === "cancelled") {
    return { steps: task.step.outcome.cancelled.steps, bindings: {}, phase: task.step.site + ".cancelled" };
  }
  const branch = task.step.outcome.failure.cases.find((candidate) => candidate.name === outcome.failure)
    ?? task.step.outcome.failure.otherwise;
  const bindings = branch?.binding ? { [branch.binding]: clone(outcome.payload) } : {};
  return {
    steps: [...(branch?.steps ?? []), ...(task.step.outcome.failure.finally?.steps ?? [])],
    bindings,
    phase: task.step.site + ".failure",
  };
}
function resumeTask(id, outcome) {
  const task = internalTasks.get(id);
  if (!task || task.record.status !== "ready") return;
  const continuation = continuationSteps(task, outcome);
  task.record.phase = continuation.phase;
  const committedPhase = execute({
    kind: "continuation",
    continuation: true,
    ownerId: task.record.owner,
    name: task.record.action,
    steps: continuation.steps,
    bindings: continuation.bindings,
    phase: continuation.phase,
  });
  task.record.status = committedPhase
    ? outcome.kind === "success" ? "succeeded" : outcome.kind === "failure" ? "failed" : "cancelled"
    : "runtime-failure";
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
  externalQueue.push(request);
  if (capabilityManifest) recordTrace({ type: "queue-insert", queue: "external", request: request.kind, task: request.taskId ?? null });
}
function pump() {
  if (running) return;
  running = true;
  try {
    while (externalQueue.length || eventQueue.length || adapterStartQueue.length) {
      if (externalQueue.length) {
        const request = externalQueue.shift();
        if (capabilityManifest) recordTrace({ type: "queue-dequeue", queue: "external", request: request.kind, task: request.taskId ?? null });
        if (request.kind === "continuation") resumeTask(request.taskId, request.outcome);
        else execute(request);
      }
    while (eventQueue.length) deliver(eventQueue.shift());
      while (!eventQueue.length && adapterStartQueue.length) dispatchAdapter(adapterStartQueue.shift());
    }
  } finally {
    running = false;
  }
}
function invoke(name, ownerId = "$app", payload) {
  enqueueExternal({ kind: "action", ownerId, name, payload: clone(payload) });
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
    invoke(request, complete) {
      const entry = entries.shift();
      if (!entry || entry.operation !== request.operation) throw new Error("mock-script-mismatch");
      if (entry.input !== undefined && !equal(entry.input, request.input)) throw new Error("mock-input-mismatch");
      mockCompletions.push({
        due: logicalTurn + Math.max(0, Number(entry.afterTurns ?? 1)),
        sequence: taskRecords.findIndex((task) => task.id === request.invocationId),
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
function advanceMockScheduler(turns = 1) {
  const count = Math.max(0, Number(turns));
  for (let index = 0; index < count; index += 1) {
    logicalTurn += 1;
    const due = mockCompletions.filter((entry) => entry.due <= logicalTurn);
    mockCompletions.splice(0, due.length);
    for (const entry of due) entry.complete(entry.outcome);
    pump();
  }
}
document.addEventListener("click", (event) => {
  const trigger = event.target.closest?.("[data-action]");
  if (trigger) invoke(trigger.dataset.action, trigger.dataset.myelinInstance ?? "$app");
});
try {
  const initial = clone(committed);
  const rendered = renderRuntime(initial, committed, "initialize");
  committed = initial;
  applyRender(rendered.html);
  for (const operation of rendered.keyedOps) recordTrace(operation);
} catch (error) {
  if (error instanceof InvariantFailure) dispatch("myelin:invariant-violation", { code: error.code, invariant: error.invariant, action: "initialize" });
  else if (error instanceof EvaluationFailure) dispatch("myelin:evaluation-failure", { code: error.code, action: "initialize" });
  else if (error instanceof CapabilityFailure) reportCapabilityFailure(error, "initialize", "initialize");
  else throw error;
}
globalThis.myelin = {
  invoke,
  installAdapter,
  installMockAdapter,
  advanceMockScheduler,
  getState: () => clone(committed.appState),
  getRenderCount: () => renderCount,
  getHtml: () => currentHtml,
  getTrace: () => clone(trace),
  getTasks: () => clone(taskRecords),
};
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
      phaseEntityIds: Object.fromEntries(["start", "success", "failure", "cancelled"].map((phase) => [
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

function stripSpans<T>(value: T): T {
  if (value === undefined) return value;
  if (Array.isArray(value)) return value.map(stripSpans) as T;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !["span", "operatorSpan", "fieldSpan", "calleeSpan", "expressionSpan"].includes(key))
    .map(([key, child]) => [key, stripSpans(child)])) as T;
}
