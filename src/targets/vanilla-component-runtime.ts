import { hashValue } from "../hash.js";
import type {
  ComponentDeclaration,
  MyelinDocument,
  ResolvedMyelin,
  RuntimeValue,
  StructuralNode,
} from "../types.js";

export function renderComponentRuntime(
  program: ResolvedMyelin,
  initialState: Record<string, RuntimeValue>,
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
    },
  ]));
  const components = Object.fromEntries(documents.flatMap(([modulePath, document]) =>
    document.components.map((component) => [
      `${modulePath}#${component.name}`,
      serializeComponent(component, modulePath),
    ])));
  const entryModule = program.project?.graph.entry ?? program.document.sourceFile;
  const runtimeProgram = {
    entryModule,
    modules,
    components,
    app: {
      module: entryModule,
      structure: serializeNodes(program.document.structure, entryModule),
      derived: stripSpans(program.document.derived),
      actions: serializeActions(program.document.actions),
      invariants: stripSpans(program.document.invariants.filter((invariant) => invariant.class !== "static")),
    },
  };

  return `  const program = ${JSON.stringify(runtimeProgram)};
  const initialAppState = ${JSON.stringify(initialState, null, 2)};
  const root = document.querySelector?.("[data-myelin-root]") ?? document.documentElement;
  const externalQueue = [];
  const eventQueue = [];
  let running = false;
  let renderCount = 0;
  let currentHtml = "";
  const trace = [];

class EvaluationFailure extends Error {
  constructor(code = "MYLR3003") { super(code); this.code = code; }
}
class InvariantFailure extends Error {
  constructor(code, invariant, action) { super(code); this.code = code; this.invariant = invariant; this.action = action; }
}
const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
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
function createScope(ownerId, moduleName, definition, identityParent = ownerId) {
  return {
    ownerId,
    identityParent,
    module: moduleName,
    derived: definition.derived,
    actions: definition.actions,
    invariants: definition.invariants,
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
function initializeInstance(runtime, identity, key, component, inputs, parentOwner, handlers) {
  const state = {};
  const temporary = {
    key,
    inputs: clone(inputs),
    state,
    parentOwner,
    handlers: clone(handlers),
  };
  runtime.instances[identity] = temporary;
  const scope = createScope(identity, component.module, component);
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
  if (!instance) instance = initializeInstance(runtime, identity, resolved.key, resolved.component, inputs, callerScope.ownerId, handlers);
  else {
    if (instance.key !== resolved.key) throw new EvaluationFailure("MYLR4002");
    instance.inputs = clone(inputs);
    instance.parentOwner = callerScope.ownerId;
    instance.handlers = clone(handlers);
  }
  context.seen.add(identity);
  const scope = createScope(identity, resolved.component.module, resolved.component);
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
  const scopes = [createScope("$app", program.entryModule, program.app)];
  for (const [identity, instance] of Object.entries(runtime.instances)) {
    const component = program.components[instance.key];
    if (component) scopes.push(createScope(identity, component.module, component));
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
  const appScope = createScope("$app", program.entryModule, program.app);
  const html = renderNodes(program.app.structure, appScope, runtime, context);
  for (const identity of Object.keys(runtime.instances)) {
    if (!context.seen.has(identity)) delete runtime.instances[identity];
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
  if (ownerId === "$app") return { scope: createScope("$app", program.entryModule, program.app), action: program.app.actions.find((item) => item.name === name) };
  const instance = runtime.instances[ownerId];
  const component = instance && program.components[instance.key];
  return {
    scope: component ? createScope(ownerId, component.module, component) : undefined,
    action: component?.actions.find((item) => item.name === name),
  };
}
function execute(ownerId, name, payload) {
  const before = clone(committed);
  const working = clone(committed);
  const resolved = actionDefinition(ownerId, working, name);
  if (!resolved.scope || !resolved.action) throw new Error("Unknown Myelin action: " + name);
  const parameter = resolved.action.parameter ? { name: resolved.action.parameter.name, value: clone(payload) } : undefined;
  const buffered = [];
  trace.push({ type: "transaction-begin", owner: ownerId, action: name });
  try {
    if (resolved.action.guard) {
      const passes = Boolean(evaluate(resolved.action.guard.expression, environmentFor(resolved.scope, working, before, working, parameter)));
      if (passes !== (resolved.action.guard.mode === "when")) {
        trace.push({ type: "transaction-skip", owner: ownerId, action: name });
        return;
      }
    }
    for (const step of resolved.action.steps) {
      if (step.kind === "emit") {
        buffered.push({
          emitter: ownerId,
          event: step.event,
          payload: step.value ? clone(evaluate(step.value, environmentFor(resolved.scope, working, before, working, parameter))) : undefined,
        });
      } else {
        const target = ownerId === "$app" ? working.appState : working.instances[ownerId].state;
        if (step.kind === "toggle") target[step.state] = !target[step.state];
        else target[step.state] = clone(evaluate(step.value, environmentFor(resolved.scope, working, before, working, parameter)));
      }
    }
    const rendered = renderRuntime(working, before, name);
    for (const invariant of resolved.scope.invariants) {
      if (invariant.class === "after" && invariant.action === name
        && !evaluate(invariant.expression, environmentFor(resolved.scope, working, before, working, parameter))) {
        throw new InvariantFailure("MYLR3002", invariant.id, name);
      }
    }
    committed = working;
    applyRender(rendered.html);
    trace.push({ type: "transaction-commit", owner: ownerId, action: name });
    trace.push(...rendered.keyedOps);
    for (const event of buffered) {
      trace.push({ type: "event-queued", emitter: event.emitter, event: event.event });
    }
    eventQueue.push(...buffered);
  } catch (error) {
    if (error instanceof InvariantFailure) {
      trace.push({ type: "transaction-rollback", owner: ownerId, action: name, code: error.code });
      dispatch("myelin:invariant-violation", { code: error.code, invariant: error.invariant, action: error.action });
      return;
    }
    if (error instanceof EvaluationFailure) {
      trace.push({ type: "transaction-rollback", owner: ownerId, action: name, code: error.code });
      dispatch("myelin:evaluation-failure", { code: error.code, action: name });
      return;
    }
    throw error;
  }
}
function deliver(event) {
  if (event.emitter === "$app") return;
  const emitter = committed.instances[event.emitter];
  const action = emitter?.handlers[event.event];
  if (action) {
    trace.push({ type: "event-deliver", emitter: event.emitter, event: event.event, owner: emitter.parentOwner, action });
    execute(emitter.parentOwner, action, event.payload);
  }
}
function drain() {
  while (externalQueue.length) {
    const request = externalQueue.shift();
    execute(request.ownerId, request.name, request.payload);
    while (eventQueue.length) deliver(eventQueue.shift());
  }
}
function invoke(name, ownerId = "$app", payload) {
  externalQueue.push({ ownerId, name, payload: clone(payload) });
  if (running) return;
  running = true;
  try { drain(); } finally { running = false; }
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
  trace.push(...rendered.keyedOps);
} catch (error) {
  if (error instanceof InvariantFailure) dispatch("myelin:invariant-violation", { code: error.code, invariant: error.invariant, action: "initialize" });
  else if (error instanceof EvaluationFailure) dispatch("myelin:evaluation-failure", { code: error.code, action: "initialize" });
  else throw error;
}
globalThis.myelin = {
  invoke,
  getState: () => clone(committed.appState),
  getRenderCount: () => renderCount,
  getHtml: () => currentHtml,
  getTrace: () => clone(trace),
};
`;
}

function serializeComponent(component: ComponentDeclaration, modulePath: string): object {
  return {
    module: modulePath,
    inputs: stripSpans(component.inputs),
    state: stripSpans(component.state),
    derived: stripSpans(component.derived),
    structure: serializeNodes(component.structure, modulePath),
    actions: serializeActions(component.actions),
    invariants: stripSpans(component.invariants.filter((invariant) => invariant.class !== "static")),
  };
}

function serializeActions(actions: MyelinDocument["actions"]): object[] {
  return actions.map((action) => ({
    name: action.name,
    parameter: stripSpans(action.parameter),
    guard: stripSpans(action.guard),
    steps: [
      ...action.operations.map((operation) => ({
        ...stripSpans(operation),
        offset: operation.span.start.offset,
      })),
      ...action.emissions.map((emission) => ({
        kind: "emit",
        event: emission.event,
        value: stripSpans(emission.value),
        offset: emission.span.start.offset,
      })),
    ].sort((left, right) => left.offset - right.offset).map(({ offset: _offset, ...step }) => step),
  }));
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
