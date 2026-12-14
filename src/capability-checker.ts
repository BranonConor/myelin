import { errorDiagnostic } from "./diagnostics.js";
import { sortProjectDiagnostics } from "./project.js";
import { assignable, checkExpression, typeName } from "./semantic.js";
import type {
  ActionDeclaration,
  ActionStep,
  CapabilityDeclaration,
  CapabilityRequirement,
  ComponentDeclaration,
  Diagnostic,
  Expression,
  MyelinDocument,
  MyelinProject,
  StructuralNode,
  TypeNode,
  ValidationResult,
} from "./types.js";

interface ContractSymbol {
  path: string;
  declaration: CapabilityDeclaration;
}

interface ComponentSymbol {
  path: string;
  declaration: ComponentDeclaration;
}

export function validateCapabilityProject(project: MyelinProject): ValidationResult {
  const diagnostics: Diagnostic[] = [];
  if (project.entry.languageVersion !== "0.4") return { diagnostics, valid: true };
  const contracts = new Map<string, ContractSymbol>();
  const components = new Map<string, ComponentSymbol>();
  for (const [modulePath, document] of project.documents) {
    for (const contract of document.capabilities) contracts.set(symbolKey(modulePath, contract.name), { path: modulePath, declaration: contract });
    for (const component of document.components) components.set(symbolKey(modulePath, component.name), { path: modulePath, declaration: component });
  }

  for (const [modulePath, document] of project.documents) {
    const visibleContracts = visibleSymbols(project, modulePath, contracts);
    const visibleComponents = visibleSymbols(project, modulePath, components);
    if (document.moduleKind === "app") {
      validateScope(
        document,
        document.capabilityRequirements,
        document.actions,
        document.structure,
        new Map([...document.state, ...document.derived].map((declaration) => [declaration.name, declaration.valueType])),
        visibleContracts,
        visibleComponents,
        diagnostics,
      );
    }
    for (const component of document.components) {
      validateScope(
        document,
        component.capabilityRequirements,
        component.actions,
        component.structure,
        new Map([...component.inputs, ...component.state, ...component.derived].map((declaration) => [declaration.name, declaration.valueType])),
        visibleContracts,
        visibleComponents,
        diagnostics,
      );
    }
  }
  const ordered = sortProjectDiagnostics(diagnostics);
  return { diagnostics: ordered, valid: !ordered.some((diagnostic) => diagnostic.severity === "error") };
}

function visibleSymbols<T>(
  project: MyelinProject,
  modulePath: string,
  symbols: Map<string, T>,
): Map<string, T> {
  const visible = new Map<string, T>();
  const document = project.documents.get(modulePath);
  if (!document) return visible;
  for (const name of [
    ...document.capabilities.map((declaration) => declaration.name),
    ...document.components.map((declaration) => declaration.name),
  ]) {
    const symbol = symbols.get(symbolKey(modulePath, name));
    if (symbol) visible.set(name, symbol);
  }
  const record = project.graph.modules.find((candidate) => candidate.path === modulePath);
  for (const edge of record?.imports ?? []) {
    for (const item of edge.names) {
      const symbol = symbols.get(symbolKey(edge.resolvedPath, item.imported));
      if (symbol) visible.set(item.local, symbol);
    }
  }
  return visible;
}

function validateScope(
  document: MyelinDocument,
  requirements: CapabilityRequirement[],
  actions: ActionDeclaration[],
  structure: StructuralNode[],
  names: Map<string, TypeNode>,
  contracts: Map<string, ContractSymbol>,
  components: Map<string, ComponentSymbol>,
  diagnostics: Diagnostic[],
): void {
  const aliases = new Map<string, CapabilityDeclaration>();
  for (const requirement of requirements) {
    const contract = contracts.get(requirement.contract)?.declaration;
    if (!contract) {
      diagnostics.push(errorDiagnostic("MYL5001", `Unknown capability contract \`${requirement.contract}\`.`, requirement.span));
      continue;
    }
    aliases.set(requirement.alias, contract);
  }
  for (const action of actions) validateAction(action, aliases, names, diagnostics);
  validateOrdinaryCapabilityAccess(document, actions, structure, new Set(aliases.keys()), diagnostics);
  visitNodes(structure, (node) => {
    if (node.nodeKind !== "use") return;
    const component = components.get(node.component)?.declaration;
    if (!component) return;
    const expected = new Map(component.capabilityRequirements.map((requirement) => [requirement.alias, requirement]));
    const supplied = new Set<string>();
    for (const supply of node.capabilities) {
      if (supplied.has(supply.requirement)) {
        diagnostics.push(errorDiagnostic("MYL5003", `Capability requirement \`${supply.requirement}\` is supplied more than once.`, supply.span));
        continue;
      }
      supplied.add(supply.requirement);
      const requirement = expected.get(supply.requirement);
      if (!requirement) {
        diagnostics.push(errorDiagnostic("MYL5003", `Unknown capability requirement \`${supply.requirement}\` on component \`${node.component}\`.`, supply.span));
        continue;
      }
      const forwarded = aliases.get(supply.capability);
      if (!forwarded) {
        diagnostics.push(errorDiagnostic("MYL5016", `Capability \`${supply.capability}\` is not available in this component scope.`, supply.span));
      } else {
        const required = contracts.get(requirement.contract)?.declaration;
        if (required && required !== forwarded) {
          diagnostics.push(errorDiagnostic("MYL5003", `Capability \`${supply.capability}\` does not match nominal contract \`${requirement.contract}\`.`, supply.span));
        }
      }
    }
    for (const requirement of expected.values()) {
      if (!supplied.has(requirement.alias)) {
        diagnostics.push(errorDiagnostic("MYL5003", `Component \`${node.component}\` requires capability \`${requirement.alias}\`.`, node.span));
      }
    }
  });
}

function validateAction(
  action: ActionDeclaration,
  aliases: Map<string, CapabilityDeclaration>,
  scopeNames: Map<string, TypeNode>,
  diagnostics: Diagnostic[],
): void {
  const steps = allActionSteps(action.steps);
  const sites = new Map(steps.filter((step) => step.kind === "await").map((step) => [step.site, step]));
  for (const step of steps) {
    if (step.kind === "cancel") {
      if (step.action !== action.name || !sites.has(step.site)) {
        diagnostics.push(errorDiagnostic("MYL5015", `Cancellation target \`${step.action}.${step.site}\` is unknown or not owned by this action.`, step.span));
      }

      continue;
    }
    if (step.kind !== "await") continue;
    const contract = aliases.get(step.capability);
    if (!contract) {
      diagnostics.push(errorDiagnostic("MYL5016", `Capability \`${step.capability}\` is not declared in this scope.`, step.span));
      continue;
    }
    const effect = contract.effects.find((candidate) => candidate.name === step.operation);
    if (!effect) {
      diagnostics.push(errorDiagnostic("MYL5007", `Unknown effect operation \`${contract.name}.${step.operation}\`.`, step.span));
      continue;
    }
    const names = new Map(scopeNames);
    if (action.parameter) names.set(action.parameter.name, action.parameter.valueType);
    const inputType = checkExpression(step.input, { names, diagnostics }, effect.inputType);
    if (inputType && !assignable(inputType, effect.inputType)) {
      diagnostics.push(errorDiagnostic(
        "MYL5007",
        `Effect input has type ${typeName(inputType)}; expected ${typeName(effect.inputType)} for \`${contract.name}.${effect.name}\`.`,
        step.input.span,
      ));
    }
    if (step.policy?.kind === "all" && step.policy.key) {
      const keyType = checkExpression(step.policy.key, { names, diagnostics });
      if (keyType && (keyType.kind !== "scalar" || !["string", "number"].includes(keyType.name))) {
        diagnostics.push(errorDiagnostic("MYL5011", "`policy all` keys must be non-optional strings or finite numbers.", step.policy.key.span));
      }
    }
    if (!step.outcome) continue;
    const declared = new Map(effect.failures.map((failure) => [failure.name, failure]));
    const handled = new Set<string>();
    for (const branch of step.outcome.failure.cases) {
      const failure = declared.get(branch.name);
      if (!failure) {
        diagnostics.push(errorDiagnostic("MYL5010", `Failure case \`${branch.name}\` is not declared by \`${contract.name}.${effect.name}\`.`, branch.span));
        continue;
      }
      handled.add(branch.name);
      if (failure.payloadType && !branch.binding) diagnostics.push(errorDiagnostic("MYL5010", `Failure case \`${branch.name}\` requires a payload binding.`, branch.span));
      if (!failure.payloadType && branch.binding) diagnostics.push(errorDiagnostic("MYL5010", `Failure case \`${branch.name}\` has no payload to bind.`, branch.span));
    }
    if (!step.outcome.failure.otherwise) {
      const missing = effect.failures.filter((failure) => !handled.has(failure.name));
      if (missing.length) {
        diagnostics.push(errorDiagnostic("MYL5010", `Failure handling is not exhaustive; missing ${missing.map((failure) => `\`${failure.name}\``).join(", ")}.`, step.outcome.failure.span));
      }
    }
    if (step.retry?.kind === "bounded") {
      if (!effect.idempotent) diagnostics.push(errorDiagnostic("MYL5012", `Retries require \`${contract.name}.${effect.name}\` to be idempotent.`, step.retry.span));
      for (const failureName of step.retry.failures) {
        const failure = declared.get(failureName);
        if (!failure?.retryable) diagnostics.push(errorDiagnostic("MYL5012", `Failure \`${failureName}\` is not declared retryable.`, step.retry.span));
      }
    }
  }
}

function allActionSteps(steps: ActionStep[]): ActionStep[] {
  return steps.flatMap((step) => {
    if (step.kind !== "await" || !step.outcome) return [step];
    return [
      step,
      ...allActionSteps(step.outcome.success.steps),
      ...step.outcome.failure.cases.flatMap((branch) => allActionSteps(branch.steps)),
      ...(step.outcome.failure.otherwise ? allActionSteps(step.outcome.failure.otherwise.steps) : []),
      ...(step.outcome.failure.finally ? allActionSteps(step.outcome.failure.finally.steps) : []),
      ...allActionSteps(step.outcome.cancelled.steps),
    ];
  });
}

function validateOrdinaryCapabilityAccess(
  document: MyelinDocument,
  actions: ActionDeclaration[],
  structure: StructuralNode[],
  aliases: Set<string>,
  diagnostics: Diagnostic[],
): void {
  const expressions: Expression[] = [
    ...document.state.map((declaration) => declaration.initial),
    ...document.derived.map((declaration) => declaration.expression),
    ...actions.flatMap((action) => [
      ...(action.guard ? [action.guard.expression] : []),
      ...action.steps.flatMap((step) =>
        step.kind === "set" && step.value ? [step.value]
          : step.kind === "emit" && step.value ? [step.value]
            : []),
    ]),
  ];
  visitNodes(structure, (node) => {
    if (node.nodeKind === "use") expressions.push(...node.inputs.map((input) => input.value));
    if (node.nodeKind === "condition") expressions.push(node.expression);
    if (node.nodeKind === "for") expressions.push(node.source, node.key);
  });
  for (const expression of expressions) {
    for (const name of expressionNames(expression)) {
      if (aliases.has(name)) diagnostics.push(errorDiagnostic("MYL5004", `Capability \`${name}\` cannot be used as an ordinary value.`, expression.span));
    }
  }
}

function expressionNames(expression: Expression): string[] {
  const names: string[] = [];
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if ((value as Expression).kind === "name") names.push((value as Extract<Expression, { kind: "name" }>).name);
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (["span", "operatorSpan", "fieldSpan", "calleeSpan"].includes(key)) continue;
      if (Array.isArray(child)) child.forEach(visit);
      else visit(child);
    }
  };
  visit(expression);
  return names;
}

function visitNodes(nodes: StructuralNode[], visitor: (node: StructuralNode) => void): void {
  for (const node of nodes) {
    visitor(node);
    visitNodes(node.children, visitor);
  }
}

function symbolKey(modulePath: string, name: string): string {
  return `${modulePath}#${name}`;
}
