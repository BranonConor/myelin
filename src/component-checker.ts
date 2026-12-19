import { errorDiagnostic } from "./diagnostics.js";
import { validateAccessibleClipboard, validateAccessibleMotion, validateClipboardPlacement } from "./accessible-controls.js";
import { validateCapabilityProject } from "./capability-checker.js";
import { validateClipboardFeedback } from "./validate.js";
import {
  assignable,
  checkExpression,
  evaluateExpression,
  sameType,
  scalarType,
  typeName,
} from "./semantic.js";
import { sortProjectDiagnostics } from "./project.js";
import type {
  ActionDeclaration,
  ComponentDeclaration,
  ComponentUse,
  Diagnostic,
  Expression,
  MyelinDocument,
  MyelinProject,
  RuntimeValue,
  SlotDeclaration,
  StructuralNode,
  TypeNode,
  ValidationResult,
} from "./types.js";

interface ComponentSymbol {
  key: string;
  path: string;
  declaration: ComponentDeclaration;
}

interface Scope {
  document: MyelinDocument;
  owner?: ComponentDeclaration;
  names: Map<string, TypeNode>;
  state: Map<string, TypeNode>;
  derived: Map<string, TypeNode>;
  actions: Map<string, ActionDeclaration>;
  components: Map<string, ComponentSymbol>;
  slots: Map<string, SlotDeclaration>;
  structuralIds: Map<string, StructuralNode>;
  handlerPayloads: Map<string, Array<TypeNode | undefined>>;
}

const bindingTypes: Partial<Record<
  Extract<StructuralNode, { nodeKind: "element" }>["kind"],
  Record<string, "string" | "boolean" | "number">
>> = {
  heading: { content: "string" },
  text: { content: "string" },
  link: { content: "string", href: "string" },
  button: { content: "string", disabled: "boolean" },
  input: { disabled: "boolean", label: "string" },
  image: { alt: "string", width: "number", height: "number" },
  term: { content: "string" },
  description: { content: "string" },
  phrase: { content: "string" },
  label: { content: "string" },
  bold: { content: "string" },
  strong: { content: "string" },
  italic: { content: "string" },
  emphasis: { content: "string" },
  symbol: { content: "string" },
  cue: { content: "string" },
  code: { content: "string" },
  codeblock: { content: "string" },
  tab: { content: "string", selected: "boolean" },
  panel: { hidden: "boolean" },
};

export function validateProject(project: MyelinProject): ValidationResult {
  const diagnostics: Diagnostic[] = [];
  const symbols = createSymbols(project, diagnostics);
  const componentEdges = new Map<string, Set<string>>();
  const visible = new Map<string, Map<string, ComponentSymbol>>();

  for (const modulePath of project.graph.order) {
    const document = project.documents.get(modulePath);
    if (!document) continue;
    validateAccessibleMotion(document, document.languageVersion ?? "0.1", diagnostics);
    validateAccessibleClipboard(document, document.languageVersion ?? "0.1", diagnostics);
    const components = visibleComponents(project, modulePath, symbols, diagnostics);
    visible.set(modulePath, components);
    validateRoot(document, components, diagnostics, componentEdges);
    for (const component of document.components) {
      validateComponent(document, component, components, diagnostics, componentEdges);
    }
    validateClipboardPlacement(project.entry, diagnostics, (module, name) => {
      const symbol = visible.get(module)?.get(name);
      const document = symbol && project.documents.get(symbol.path);
      return symbol && document ? { module: symbol.path, component: symbol.declaration, document } : undefined;
    });
  }
  validateCompositionCycles(symbols, componentEdges, diagnostics);
  diagnostics.push(...validateCapabilityProject(project).diagnostics);
  const ordered = sortProjectDiagnostics(diagnostics);
  return { diagnostics: ordered, valid: !ordered.some((diagnostic) => diagnostic.severity === "error") };
}

function createSymbols(project: MyelinProject, diagnostics: Diagnostic[]): Map<string, ComponentSymbol> {
  const symbols = new Map<string, ComponentSymbol>();
  for (const [modulePath, document] of project.documents) {
    const seen = new Set<string>();
    for (const component of document.components) {
      if (seen.has(component.name)) {
        diagnostics.push(errorDiagnostic("MYL4001", `Duplicate component declaration \`${component.name}\`.`, component.span));
      }
      seen.add(component.name);
      symbols.set(symbolKey(modulePath, component.name), {
        key: symbolKey(modulePath, component.name),
        path: modulePath,
        declaration: component,
      });
    }
  }
  return symbols;
}

function visibleComponents(
  project: MyelinProject,
  modulePath: string,
  symbols: Map<string, ComponentSymbol>,
  diagnostics: Diagnostic[],
): Map<string, ComponentSymbol> {
  const visible = new Map<string, ComponentSymbol>();
  const document = project.documents.get(modulePath);
  if (!document) return visible;
  for (const component of document.components) {
    visible.set(component.name, symbols.get(symbolKey(modulePath, component.name))!);
  }
  const record = project.graph.modules.find((candidate) => candidate.path === modulePath);
  for (const edge of record?.imports ?? []) {
    for (const item of edge.names) {
      const imported = symbols.get(symbolKey(edge.resolvedPath, item.imported));
      if (!imported) continue;
      if (visible.has(item.local)) {
        const declaration = document.imports
          .flatMap((entry) => entry.items)
          .find((entry) => entry.local === item.local);
        diagnostics.push(errorDiagnostic(
          "MYL4023",
          `Imported component name \`${item.local}\` conflicts with a local component or import.`,
          declaration?.span,
        ));
        continue;
      }
      visible.set(item.local, imported);
    }
  }
  return visible;
}

function validateRoot(
  document: MyelinDocument,
  components: Map<string, ComponentSymbol>,
  diagnostics: Diagnostic[],
  componentEdges: Map<string, Set<string>>,
): void {
  if (document.moduleKind !== "app") return;
  const scope = createScope(document, undefined, components, diagnostics);
  registerStructuralIds(document.structure, scope, diagnostics);
  validateScopeDeclarations(scope, diagnostics);
  validateActions(scope, diagnostics);
  validateInvariants(scope, diagnostics);
  validateStructure(document.structure, scope, diagnostics, componentEdges, []);
  validateActionParameters(scope, diagnostics);
}

function validateComponent(
  document: MyelinDocument,
  component: ComponentDeclaration,
  components: Map<string, ComponentSymbol>,
  diagnostics: Diagnostic[],
  componentEdges: Map<string, Set<string>>,
): void {
  const scope = createScope(document, component, components, diagnostics);
  registerStructuralIds(component.structure, scope, diagnostics);
  if (component.structure.length !== 1 || component.structure[0]?.nodeKind !== "element") {
    diagnostics.push(errorDiagnostic(
      "MYL4013",
      `Component \`${component.name}\` must have exactly one authored element root.`,
      component.span,
    ));
  }
  if (component.accessibility?.standard) {
    diagnostics.push(errorDiagnostic(
      "MYL4028",
      `Component \`${component.name}\` cannot declare an accessibility standard; the application owns it.`,
      component.accessibility.span,
    ));
  }
  validateScopeDeclarations(scope, diagnostics);
  validateSlotOutlets(scope, diagnostics);
  validateActions(scope, diagnostics);
  validateInvariants(scope, diagnostics);
  validateStructure(component.structure, scope, diagnostics, componentEdges, []);
  validateActionParameters(scope, diagnostics);
}

function createScope(
  document: MyelinDocument,
  component: ComponentDeclaration | undefined,
  components: Map<string, ComponentSymbol>,
  diagnostics: Diagnostic[],
): Scope {
  const information = component?.information ?? document.information;
  const informationState = information.flatMap((declaration) =>
    declaration.kind === "status"
      ? [{
          name: declaration.name,
          valueType: scalarType("string", declaration.span),
          span: declaration.span,
        }]
      : declaration.category === "derived" ? [] : [{
          name: declaration.name,
          valueType: declaration.valueType,
          span: declaration.span,
        }]);
  const informationDerived = information.flatMap((declaration) =>
    declaration.kind === "value" && declaration.category === "derived"
      ? [{ name: declaration.name, valueType: declaration.valueType, span: declaration.span }]
      : []);
  const stateDeclarations = [...(component?.state ?? document.state), ...informationState];
  const derivedDeclarations = [...(component?.derived ?? document.derived), ...informationDerived];
  const actions = component?.actions ?? document.actions;
  const names = new Map<string, TypeNode>();
  for (const input of component?.inputs ?? []) addValueName(names, input.name, input.valueType, input.span, diagnostics);
  for (const declaration of stateDeclarations) addValueName(names, declaration.name, declaration.valueType, declaration.span, diagnostics);
  for (const declaration of derivedDeclarations) addValueName(names, declaration.name, declaration.valueType, declaration.span, diagnostics);
  for (const declaration of information) {
    if (declaration.kind !== "status") continue;
    for (const statusCase of declaration.cases) {
      if (!names.has(statusCase.name)) names.set(statusCase.name, scalarType("string", statusCase.span));
    }
  }
  return {
    document,
    owner: component,
    names,
    state: new Map(stateDeclarations.map((declaration) => [declaration.name, declaration.valueType])),
    derived: new Map(derivedDeclarations.map((declaration) => [declaration.name, declaration.valueType])),
    actions: new Map(actions.map((action) => [action.name, action])),
    components,
    slots: new Map((component?.slots ?? []).map((slot) => [slot.name, slot])),
    structuralIds: new Map(),
    handlerPayloads: new Map(),
  };
}

function addValueName(
  names: Map<string, TypeNode>,
  name: string,
  type: TypeNode,
  span: TypeNode["span"],
  diagnostics: Diagnostic[],
): void {
  if (names.has(name)) {
    diagnostics.push(errorDiagnostic("MYL4028", `Value name \`${name}\` collides with an input, state, or derived value.`, span));
  }
  names.set(name, type);
}

function validateScopeDeclarations(scope: Scope, diagnostics: Diagnostic[]): void {
  const component = scope.owner;
  if (component) {
    const inputs = new Set<string>();
    for (const input of component.inputs) {
      if (inputs.has(input.name)) diagnostics.push(errorDiagnostic("MYL4004", `Duplicate component input \`${input.name}\`.`, input.span));
      inputs.add(input.name);
      if (!input.defaultValue) continue;
      const before = diagnostics.length;
      const actual = checkExpression(input.defaultValue, { names: new Map(), diagnostics, constantOnly: true }, input.valueType);
      if (actual && !assignable(actual, input.valueType)) {
        diagnostics.push(errorDiagnostic(
          "MYL4006",
          `Default for input \`${input.name}\` has type ${typeName(actual)}; expected ${typeName(input.valueType)}.`,
          input.defaultValue.span,
        ));
      } else if (diagnostics.length > before) {
        diagnostics.push(errorDiagnostic(
          "MYL4006",
          `Default for input \`${input.name}\` must be compile-time evaluable.`,
          input.defaultValue.span,
        ));
      }
    }
    const slots = new Set<string>();
    for (const slot of component.slots) {
      if (slots.has(slot.name)) diagnostics.push(errorDiagnostic("MYL4007", `Duplicate slot declaration \`${slot.name}\`.`, slot.span));
      slots.add(slot.name);
    }
    const events = new Set<string>();
    for (const event of component.events) {
      if (events.has(event.name)) diagnostics.push(errorDiagnostic("MYL4009", `Duplicate event declaration \`${event.name}\`.`, event.span));
      events.add(event.name);
    }
  }

  const stateDeclarations = component?.state ?? scope.document.state;
  const inputNames = new Set(component?.inputs.map((input) => input.name) ?? []);
  for (const declaration of stateDeclarations) {
    const allowed = component
      ? new Map(component.inputs.map((input) => [input.name, input.valueType]))
      : new Map<string, TypeNode>();
    const actual = checkExpression(declaration.initial, { names: allowed, diagnostics }, declaration.valueType);
    reportPrivateAccess(declaration.initial, scope, diagnostics);
    if (actual && !assignable(actual, declaration.valueType)) {
      diagnostics.push(errorDiagnostic(
        "MYL3003",
        `Initial expression has type ${typeName(actual)}; expected ${typeName(declaration.valueType)}.`,
        declaration.initial.span,
      ));
    }
    for (const name of expressionNames(declaration.initial)) {
      if (component && !inputNames.has(name)) {
        diagnostics.push(errorDiagnostic(
          "MYL4028",
          `Component state initializer may reference inputs only; \`${name}\` is not an input.`,
          declaration.initial.span,
        ));
      }
    }
  }
  for (const declaration of component?.derived ?? scope.document.derived) {
    const actual = checkExpression(declaration.expression, { names: scope.names, diagnostics }, declaration.valueType);
    reportPrivateAccess(declaration.expression, scope, diagnostics);
    if (actual && !assignable(actual, declaration.valueType)) {
      diagnostics.push(errorDiagnostic(
        "MYL3003",
        `Derived expression has type ${typeName(actual)}; expected ${typeName(declaration.valueType)}.`,
        declaration.expression.span,
      ));
    }
    validateDerivedCycles(component?.derived ?? scope.document.derived, diagnostics);
  }
}

function validateSlotOutlets(scope: Scope, diagnostics: Diagnostic[]): void {
  const counts = new Map<string, number>();
  visitNodes(scope.owner?.structure ?? [], (node) => {
    if (node.nodeKind === "slot") counts.set(node.name, (counts.get(node.name) ?? 0) + 1);
  });
  for (const slot of scope.owner?.slots ?? []) {
    if (counts.get(slot.name) !== 1) {
      diagnostics.push(errorDiagnostic(
        "MYL4008",
        `Slot \`${slot.name}\` must have exactly one outlet; found ${counts.get(slot.name) ?? 0}.`,
        slot.span,
      ));
    }
  }
  for (const [name] of counts) {
    if (!scope.slots.has(name)) {
      const outlet = findNode(scope.owner?.structure ?? [], (node) => node.nodeKind === "slot" && node.name === name);
      diagnostics.push(errorDiagnostic("MYL4008", `Slot outlet \`${name}\` has no declaration.`, outlet?.span));
    }
  }
}

function validateActions(scope: Scope, diagnostics: Diagnostic[]): void {
  const seen = new Set<string>();
  const events = new Map((scope.owner?.events ?? []).map((event) => [event.name, event]));
  for (const action of scope.actions.values()) {
    if (seen.has(action.name)) diagnostics.push(errorDiagnostic("MYL2014", `Duplicate action name \`${action.name}\`.`, action.span));
    seen.add(action.name);
    const names = new Map(scope.names);
    if (action.parameter) {
      if (names.has(action.parameter.name)) {
        diagnostics.push(errorDiagnostic("MYL4028", `Action parameter \`${action.parameter.name}\` shadows a visible value.`, action.parameter.span));
      }

      names.set(action.parameter.name, action.parameter.valueType);
    }
    if (action.guard) {
      const guard = checkExpression(action.guard.expression, { names, diagnostics });
      reportPrivateAccess(action.guard.expression, scope, diagnostics);
      if (guard?.kind !== "scalar" || guard.name !== "boolean") {
        diagnostics.push(errorDiagnostic("MYL3004", "Action guards must be boolean.", action.guard.expression.span));
      }
    }

    for (const step of action.steps) {
      if (step.kind !== "copy") continue;
      const actual = checkExpression(step.value, { names, diagnostics }, scalarType("string", step.span));
      reportPrivateAccess(step.value, scope, diagnostics);
      if (actual && (actual.kind !== "scalar" || actual.name !== "string")) {
        diagnostics.push(errorDiagnostic("MYL3003", `Clipboard content has type ${typeName(actual)}; expected string.`, step.value.span));
      }
    }
    for (const operation of action.operations) {
      const stateType = scope.state.get(operation.state);
      if (!stateType) {
        diagnostics.push(errorDiagnostic("MYL2006", `Action \`${action.name}\` references unknown private state \`${operation.state}\`.`, operation.span));
      } else if (operation.kind === "toggle") {
        if (stateType.kind !== "scalar" || stateType.name !== "boolean") {
          diagnostics.push(errorDiagnostic("MYL2007", `Only boolean state can be toggled; \`${operation.state}\` is ${typeName(stateType)}.`, operation.span));
        }
      } else if (operation.value) {
        const actual = checkExpression(operation.value, { names, diagnostics }, stateType);
        reportPrivateAccess(operation.value, scope, diagnostics);
        if (actual && !assignable(actual, stateType)) {
          diagnostics.push(errorDiagnostic("MYL3003", `Set expression has type ${typeName(actual)}; expected ${typeName(stateType)}.`, operation.value.span));
        }
      }
    }
    for (const emission of action.emissions) {
      if (!scope.owner) {
        diagnostics.push(errorDiagnostic("MYL4011", "`emit` is valid only inside a component action.", emission.span));
        continue;
      }
      const event = events.get(emission.event);
      if (!event) {
        diagnostics.push(errorDiagnostic("MYL4011", `Action \`${action.name}\` emits undeclared event \`${emission.event}\`.`, emission.span));
        continue;
      }
      if (!event.payloadType && emission.value) {
        diagnostics.push(errorDiagnostic("MYL4011", `Payloadless event \`${event.name}\` cannot carry a value.`, emission.value.span));
      } else if (event.payloadType && !emission.value) {
        diagnostics.push(errorDiagnostic("MYL4011", `Event \`${event.name}\` requires payload ${typeName(event.payloadType)}.`, emission.span));
      } else if (event.payloadType && emission.value) {
        const actual = checkExpression(emission.value, { names, diagnostics }, event.payloadType);
        reportPrivateAccess(emission.value, scope, diagnostics);
        if (actual && !assignable(actual, event.payloadType)) {
          diagnostics.push(errorDiagnostic(
            "MYL4011",
            `Event \`${event.name}\` payload has type ${typeName(actual)}; expected ${typeName(event.payloadType)}.`,
            emission.value.span,
          ));
        }
      }
    }
  }
}

function validateInvariants(scope: Scope, diagnostics: Diagnostic[]): void {
  const invariants = scope.owner?.invariants ?? scope.document.invariants;
  for (const invariant of invariants) {
    if (!invariant.class || !invariant.expression) {
      diagnostics.push(errorDiagnostic("MYL3011", "0.3 invariants require a class and typed expression.", invariant.span));
      continue;
    }
    if (invariant.class === "static") {
      const before = diagnostics.length;
      const actual = checkExpression(invariant.expression, {
        names: scope.names,
        diagnostics,
        constantOnly: true,
      });
      reportPrivateAccess(invariant.expression, scope, diagnostics);
      if (actual?.kind !== "scalar" || actual.name !== "boolean") {
        diagnostics.push(errorDiagnostic("MYL3014", "Invariant expression must be boolean.", invariant.expression.span));
      } else if (diagnostics.length === before) {
        try {
          if (evaluateExpression(invariant.expression, { read: () => undefined }) !== true) {
            diagnostics.push(errorDiagnostic("MYL3013", "Static invariant evaluates to false.", invariant.expression.span));
          }
        } catch {
          diagnostics.push(errorDiagnostic("MYL3020", "Expression produced a non-finite number.", invariant.expression.span));
        }
      }
      continue;
    }
    if (invariant.class === "always") {
      const actual = checkExpression(invariant.expression, { names: scope.names, diagnostics });
      reportPrivateAccess(invariant.expression, scope, diagnostics);
      if (actual?.kind !== "scalar" || actual.name !== "boolean") {
        diagnostics.push(errorDiagnostic("MYL3014", "Invariant expression must be boolean.", invariant.expression.span));
      }
      continue;
    }
    if (!invariant.action || !scope.actions.has(invariant.action)) {
      diagnostics.push(errorDiagnostic("MYL3015", `Unknown action \`${invariant.action ?? ""}\` in after invariant.`, invariant.span));
    }
    const snapshot: TypeNode = {
      kind: "record",
      fields: [...scope.state, ...scope.derived].map(([name, type]) => ({ name, type, span: type.span })),
      span: invariant.expression.span,
    };
    const actual = checkExpression(invariant.expression, {
      names: new Map([["before", snapshot], ["after", snapshot]]),
      diagnostics,
      allowChanged: true,
      stateNames: new Set(scope.state.keys()),
    });
    reportPrivateAccess(invariant.expression, scope, diagnostics);
    if (actual?.kind !== "scalar" || actual.name !== "boolean") {
      diagnostics.push(errorDiagnostic("MYL3014", "Invariant expression must be boolean.", invariant.expression.span));
    }
  }
}

function validateStructure(
  nodes: StructuralNode[],
  scope: Scope,
  diagnostics: Diagnostic[],
  componentEdges: Map<string, Set<string>>,
  loopBindings: Array<{ name: string; type: TypeNode }>,
): void {
  const names = new Map(scope.names);
  for (const binding of loopBindings) names.set(binding.name, binding.type);
  for (const node of nodes) {
    if (node.nodeKind === "element") {
      validateElement(node, names, scope, diagnostics);
      validateStructure(node.children, scope, diagnostics, componentEdges, loopBindings);
      continue;
    }
    if (node.nodeKind === "condition") {
      const actual = checkExpression(node.expression, { names, diagnostics });
      reportPrivateAccess(node.expression, scope, diagnostics);
      if (actual?.kind !== "scalar" || actual.name !== "boolean") {
        diagnostics.push(errorDiagnostic("MYL3004", "Structural conditions must be boolean.", node.expression.span));
      }
      validateStructure(node.children, scope, diagnostics, componentEdges, loopBindings);
      continue;
    }
    if (node.nodeKind === "slot") continue;
    if (node.nodeKind === "use") {
      validateUse(node, scope, names, diagnostics, componentEdges, loopBindings);
      continue;
    }
    validateLoop(node, scope, names, diagnostics, componentEdges, loopBindings);
  }
}

function validateElement(
  node: Extract<StructuralNode, { nodeKind: "element" }>,
  names: Map<string, TypeNode>,
  scope: Scope,
  diagnostics: Diagnostic[],
): void {
  const seen = new Set<string>();
  const action = node.properties.find((property) => property.name === "action");
  validateClipboardFeedback(node, [...scope.actions.values()], scope.document.languageVersion ?? "0.1", diagnostics);
  if (action && (typeof action.value !== "string" || !scope.actions.has(action.value))) {
    diagnostics.push(errorDiagnostic("MYL2002", `Element \`${node.id}\` references unknown action \`${String(action.value)}\`.`, action.span));
  }
  for (const property of node.properties) {
    if (seen.has(property.name)) {
      diagnostics.push(errorDiagnostic("MYL3002", `Duplicate property \`${property.name}\`.`, property.span));
    }
    seen.add(property.name);
    if (!property.expression) continue;
    const expectedName = bindingTypes[node.kind]?.[property.name];
    if (!expectedName) {
      checkExpression(property.expression, { names, diagnostics });
      diagnostics.push(errorDiagnostic(
        "MYL3021",
        `Property \`${property.name}\` is not a portable expression binding on ${node.kind}.`,
        property.span,
      ));
      continue;
    }
    const expected = scalarType(expectedName, property.span);
    const actual = checkExpression(property.expression, { names, diagnostics }, expected);
    if (actual && !sameType(actual, expected)) {
      diagnostics.push(errorDiagnostic(
        "MYL3003",
        `Binding has type ${typeName(actual)}; expected ${expectedName}.`,
        property.expression.span,
      ));
    }
    reportPrivateAccess(property.expression, scope, diagnostics);
  }
  if (node.kind === "heading") {
    const level = node.properties.find((property) => property.name === "level");
    if (!level || typeof level.value !== "number" || level.value < 1 || level.value > 6) {
      diagnostics.push(errorDiagnostic("MYL2003", `Heading \`${node.id}\` requires a numeric level from 1 to 6.`, node.span));
    }
  }
  if (node.kind === "input") {
    const label = node.properties.find((property) => property.name === "label");
    if (!label || (label.expression === undefined && (typeof label.value !== "string" || !label.value.trim()))) {
      diagnostics.push(errorDiagnostic("MYL2004", `Input \`${node.id}\` requires a non-empty label.`, node.span));
    }
  }
  if (node.kind === "image") {
    const source = node.properties.find((property) => property.name === "src");
    if (source && (typeof source.value !== "string" || !isSafeUrl(source.value))) {
      diagnostics.push(errorDiagnostic(
        "MYL2020",
        `Image \`${node.id}\` has an unsafe or unsupported URL.`,
        source.span,
        "Use an http(s), root-relative, path-relative, or fragment URL.",
      ));
    }
  }
}

function validateUse(
  use: ComponentUse,
  scope: Scope,
  names: Map<string, TypeNode>,
  diagnostics: Diagnostic[],
  componentEdges: Map<string, Set<string>>,
  loopBindings: Array<{ name: string; type: TypeNode }>,
): void {
  const symbol = scope.components.get(use.component);
  if (!symbol) {
    diagnostics.push(errorDiagnostic("MYL4002", `Unknown component \`${use.component}\`.`, use.span));
    return;
  }
  if (scope.owner) {
    const owner = symbolKey(scope.document.sourceFile, scope.owner.name);
    const edges = componentEdges.get(owner) ?? new Set<string>();
    edges.add(symbol.key);
    componentEdges.set(owner, edges);
  }
  const inputs = new Map(symbol.declaration.inputs.map((input) => [input.name, input]));
  const supplied = new Set<string>();
  for (const input of use.inputs) {
    if (supplied.has(input.name) || !inputs.has(input.name)) {
      diagnostics.push(errorDiagnostic(
        "MYL4004",
        supplied.has(input.name) ? `Duplicate input \`${input.name}\`.` : `Unknown input \`${input.name}\` for component \`${use.component}\`.`,
        input.span,
      ));
      continue;
    }
    supplied.add(input.name);
    const expected = inputs.get(input.name)!.valueType;
    const actual = checkExpression(input.value, { names, diagnostics }, expected);
    if (actual && !assignable(actual, expected)) {
      diagnostics.push(errorDiagnostic(
        "MYL4005",
        `Input \`${input.name}\` has type ${typeName(actual)}; expected ${typeName(expected)}.`,
        input.value.span,
      ));
    }
    reportPrivateAccess(input.value, scope, diagnostics);
  }
  for (const input of symbol.declaration.inputs) {
    if (!input.defaultValue && !supplied.has(input.name)) {
      diagnostics.push(errorDiagnostic(
        "MYL4003",
        `Component \`${use.component}\` requires input \`${input.name}\`.`,
        use.span,
      ));
    }
  }

  const slots = new Map(symbol.declaration.slots.map((slot) => [slot.name, slot]));
  const filled = new Set<string>();
  for (const fill of use.slots) {
    const declaration = slots.get(fill.name);
    if (filled.has(fill.name) || !declaration) {
      diagnostics.push(errorDiagnostic(
        "MYL4007",
        filled.has(fill.name) ? `Duplicate fill for slot \`${fill.name}\`.` : `Unknown slot \`${fill.name}\` on component \`${use.component}\`.`,
        fill.span,
      ));
    } else {
      filled.add(fill.name);
      if ((declaration.cardinality === "one" && fill.children.length !== 1)
        || (declaration.cardinality === "optional" && fill.children.length > 1)) {
        diagnostics.push(errorDiagnostic(
          "MYL4007",
          `Slot \`${fill.name}\` with cardinality \`${declaration.cardinality}\` received ${fill.children.length} top-level nodes.`,
          fill.span,
        ));
      }
    }
    validateStructure(fill.children, scope, diagnostics, componentEdges, loopBindings);
  }
  for (const slot of symbol.declaration.slots) {
    if (slot.cardinality === "one" && !filled.has(slot.name)) {
      diagnostics.push(errorDiagnostic("MYL4007", `Component \`${use.component}\` requires slot \`${slot.name}\`.`, use.span));
    }
  }

  const events = new Map(symbol.declaration.events.map((event) => [event.name, event]));
  const handled = new Set<string>();
  for (const handler of use.handlers) {
    const event = events.get(handler.event);
    const action = scope.actions.get(handler.action);
    if (handled.has(handler.event) || !event || !action) {
      diagnostics.push(errorDiagnostic(
        "MYL4009",
        handled.has(handler.event)
          ? `Duplicate handler for event \`${handler.event}\`.`
          : !event
            ? `Component \`${use.component}\` does not declare event \`${handler.event}\`.`
            : `Unknown handler action \`${handler.action}\`.`,
        handler.span,
      ));
      continue;
    }
    handled.add(handler.event);
    const payloads = scope.handlerPayloads.get(action.name) ?? [];
    payloads.push(event.payloadType);
    scope.handlerPayloads.set(action.name, payloads);
    if (!handlerMatches(event.payloadType, action.parameter?.valueType)) {
      diagnostics.push(errorDiagnostic(
        "MYL4010",
        `Handler \`${action.name}\` signature does not match event \`${handler.event}\` payload ${typeName(event.payloadType)}.`,
        handler.span,
      ));
    }
  }
}

function validateLoop(
  loop: Extract<StructuralNode, { nodeKind: "for" }>,
  scope: Scope,
  names: Map<string, TypeNode>,
  diagnostics: Diagnostic[],
  componentEdges: Map<string, Set<string>>,
  loopBindings: Array<{ name: string; type: TypeNode }>,
): void {
  const sourceType = checkExpression(loop.source, { names, diagnostics });
  reportPrivateAccess(loop.source, scope, diagnostics);
  if (sourceType?.kind !== "list") {
    diagnostics.push(errorDiagnostic("MYL4015", `Loop source must be a list; found ${typeName(sourceType)}.`, loop.source.span));
  }
  if (names.has(loop.item)) {
    diagnostics.push(errorDiagnostic("MYL4028", `Loop item \`${loop.item}\` shadows a visible value.`, loop.span));
  }
  const loopNames = new Map(names);
  const itemType = sourceType?.kind === "list"
    ? sourceType.element
    : { kind: "scalar", name: "string", span: loop.source.span } as const;
  loopNames.set(loop.item, itemType);
  const keyType = checkExpression(loop.key, { names: loopNames, diagnostics });
  reportPrivateAccess(loop.key, scope, diagnostics);
  if (keyType?.kind !== "scalar" || !["string", "number"].includes(keyType.name)) {
    diagnostics.push(errorDiagnostic("MYL4016", `Loop key must be a non-optional string or number; found ${typeName(keyType)}.`, loop.key.span));
  }
  if (loop.children.length !== 1 || !["element", "use"].includes(loop.children[0]?.nodeKind ?? "")) {
    diagnostics.push(errorDiagnostic("MYL4017", "A keyed-list body must contain exactly one element or component-use root.", loop.span));
  }
  checkStaticDuplicateKeys(loop, diagnostics);
  validateStructure(
    loop.children,
    scope,
    diagnostics,
    componentEdges,
    [...loopBindings, { name: loop.item, type: itemType }],
  );
}

function checkStaticDuplicateKeys(
  loop: Extract<StructuralNode, { nodeKind: "for" }>,
  diagnostics: Diagnostic[],
): void {
  if (loop.source.kind !== "list") return;
  const keys = new Set<string>();
  try {
    for (const item of loop.source.items) {
      const value = evaluateExpression(item, { read: () => undefined });
      const key = evaluateExpression(loop.key, {
        read: (name) => name === loop.item ? value : undefined,
      });
      if ((typeof key !== "string" && typeof key !== "number") || (typeof key === "number" && !Number.isFinite(key))) return;
      const encoded = `${typeof key}:${String(key)}`;
      if (keys.has(encoded)) {
        diagnostics.push(errorDiagnostic("MYL4018", `Loop has a provable duplicate static key \`${String(key)}\`.`, loop.key.span));
        return;
      }
      keys.add(encoded);
    }
  } catch {
    // Non-constant keys remain a runtime responsibility.
  }
}

function validateActionParameters(scope: Scope, diagnostics: Diagnostic[]): void {
  for (const action of scope.actions.values()) {
    const payloads = scope.handlerPayloads.get(action.name) ?? [];
    if (action.parameter && payloads.length === 0) {
      diagnostics.push(errorDiagnostic(
        "MYL4012",
        `Action \`${action.name}\` declares a parameter but is not used as a typed event handler.`,
        action.parameter.span,
      ));
    }

  }
}

function validateDerivedCycles(
  declarations: Array<{ name: string; expression: Expression; span: TypeNode["span"] }>,
  diagnostics: Diagnostic[],
): void {
  const byName = new Map(declarations.map((declaration) => [declaration.name, declaration]));
  const dependencies = new Map(declarations.map((declaration) => [
    declaration.name,
    expressionNames(declaration.expression).filter((name) => byName.has(name)),
  ]));
  const active = new Set<string>();
  const visited = new Set<string>();
  const visit = (name: string): void => {
    if (active.has(name)) {
      diagnostics.push(errorDiagnostic("MYL3008", `Derived-value dependency cycle includes \`${name}\`.`, byName.get(name)?.span));
      return;
    }
    if (visited.has(name)) return;
    visited.add(name);
    active.add(name);
    for (const dependency of dependencies.get(name) ?? []) visit(dependency);
    active.delete(name);
  };
  for (const name of dependencies.keys()) visit(name);
}

function validateCompositionCycles(
  symbols: Map<string, ComponentSymbol>,
  edges: Map<string, Set<string>>,
  diagnostics: Diagnostic[],
): void {
  const active: string[] = [];
  const visited = new Set<string>();
  const reported = new Set<string>();
  const visit = (key: string): void => {
    const start = active.indexOf(key);
    if (start >= 0) {
      const cycle = [...active.slice(start), key];
      const label = cycle.map((entry) => symbols.get(entry)?.declaration.name ?? entry).join(" -> ");
      if (!reported.has(label)) {
        reported.add(label);
        diagnostics.push(errorDiagnostic(
          "MYL4014",
          `Component composition cycle: ${label}.`,
          symbols.get(key)?.declaration.span,
        ));
      }
      return;
    }
    if (visited.has(key)) return;
    visited.add(key);
    active.push(key);
    for (const target of [...(edges.get(key) ?? [])].sort()) visit(target);
    active.pop();
  };
  for (const key of [...symbols.keys()].sort()) visit(key);
}

function registerStructuralIds(
  nodes: StructuralNode[],
  scope: Scope,
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (node.nodeKind === "element" || node.nodeKind === "use") {
      if (scope.structuralIds.has(node.id)) {
        diagnostics.push(errorDiagnostic("MYL4019", `Duplicate structural or use-site id \`${node.id}\` in one template.`, node.span));
      } else {
        scope.structuralIds.set(node.id, node);
      }
    }
    registerStructuralIds(node.children, scope, diagnostics);
  }
}

function reportPrivateAccess(expression: Expression, scope: Scope, diagnostics: Diagnostic[]): void {
  if (expression.kind === "member" && expression.object.kind === "name" && scope.structuralIds.has(expression.object.name)) {
    diagnostics.push(errorDiagnostic(
      "MYL4028",
      `Component use \`${expression.object.name}\` is not a value; child state and derived values are private.`,
      expression.span,
    ));
  }
  for (const child of expressionChildren(expression)) reportPrivateAccess(child, scope, diagnostics);
}

function handlerMatches(expected: TypeNode | undefined, actual: TypeNode | undefined): boolean {
  return expected ? sameType(expected, actual) : actual === undefined;
}

function symbolKey(path: string, name: string): string {
  return `${path}#${name}`;
}

function expressionNames(expression: Expression): string[] {
  const names: string[] = [];
  const visit = (value: Expression): void => {
    if (value.kind === "name") names.push(value.name);
    for (const child of expressionChildren(value)) visit(child);
  };
  visit(expression);
  return names;
}

function expressionChildren(expression: Expression): Expression[] {
  switch (expression.kind) {
    case "literal":
    case "none":
    case "name":
      return [];
    case "list":
      return expression.items;
    case "record":
      return expression.fields.map((field) => field.value);
    case "interpolation":
      return expression.parts.filter((part): part is Expression => typeof part !== "string");
    case "unary":
      return [expression.operand];
    case "binary":
      return [expression.left, expression.right];
    case "conditional":
      return [expression.condition, expression.then, expression.else];
    case "is-none":
      return [expression.value];
    case "member":
      return [expression.object];
    case "index":
      return [expression.object, expression.index];
    case "call":
      return expression.args;
  }
}

function visitNodes(nodes: StructuralNode[], visitor: (node: StructuralNode) => void): void {
  for (const node of nodes) {
    visitor(node);
    visitNodes(node.children, visitor);
  }
}

function findNode(
  nodes: StructuralNode[],
  predicate: (node: StructuralNode) => boolean,
): StructuralNode | undefined {
  for (const node of nodes) {
    if (predicate(node)) return node;
    const child = findNode(node.children, predicate);
    if (child) return child;
  }
  return undefined;
}

function isSafeUrl(value: string): boolean {
  const trimmed = value.trim();
  if (/^asset:[A-Za-z][A-Za-z0-9_-]{0,63}(?:@[A-Za-z][A-Za-z0-9_-]{0,31})?$/u.test(trimmed)) return true;
  if (
    !trimmed
    || trimmed.startsWith("//")
    || trimmed.includes("\\")
    || /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/iu.test(trimmed)
    || /[\u0000-\u001f\u007f]/u.test(trimmed)
  ) return false;
  if (/^(?:https?:|\/|\.{1,2}\/|#)/iu.test(trimmed)) return true;
  return !trimmed.includes(":");
}
