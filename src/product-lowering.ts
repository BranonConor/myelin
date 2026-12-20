import { errorDiagnostic } from "./diagnostics.js";
import { lowerIntegrationDeclaration } from "./integration-lowering.js";
import { assignable, checkExpression, scalarType, typeName } from "./semantic.js";
import type { MyelinConfig } from "./config.js";
import type {
  ActionDeclaration,
  ActionStep,
  CapabilityDeclaration,
  CapabilityRequirement,
  ComponentDeclaration,
  Diagnostic,
  Expression,
  IntegrationDeclaration,
  IntegrationOperationDeclaration,
  MyelinDocument,
  MyelinProject,
  ProductRuleDeclaration,
  SourceSpan,
  StructuralNode,
  TypeNode,
} from "./types.js";

export interface IntegrationSymbol {
  modulePath: string;
  declaration: IntegrationDeclaration;
}

export interface ResolvedProductOperation {
  symbol: IntegrationSymbol;
  operation: IntegrationOperationDeclaration;
}

export function validateProductOperations(project: MyelinProject): Diagnostic[] {
  if (project.entry.languageVersion !== "0.6" && project.entry.languageVersion !== "0.7" && project.entry.languageVersion !== "0.8") return [];
  const diagnostics: Diagnostic[] = [];
  for (const [modulePath, document] of project.documents) {
    validateStatusCaseCollisions(document, diagnostics);
    validateActions(
      document.actions,
      modulePath,
      document,
      project,
      scopeTypes(document),
      statusCases(document),
      diagnostics,
    );
    validateRules(document, modulePath, diagnostics);
    for (const component of document.components) {
      validateStatusCaseCollisions(component, diagnostics);
      validateActions(
        component.actions,
        modulePath,
        document,
        project,
        scopeTypes(component),
        statusCases(component),
        diagnostics,
      );
      validateRules(component, modulePath, diagnostics);
    }
  }
  return diagnostics.sort(compareDiagnostics);
}

export function lowerProductProject(
  project: MyelinProject,
  config: MyelinConfig,
): { project: MyelinProject; diagnostics: Diagnostic[] } {
  if (project.entry.languageVersion !== "0.6" && project.entry.languageVersion !== "0.7" && project.entry.languageVersion !== "0.8") return { project, diagnostics: [] };
  const diagnostics = validateProductOperations(project);
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) return { project, diagnostics };

  const documents = new Map<string, MyelinDocument>(
    [...project.documents].map(([modulePath, document]) => [modulePath, structuredClone(document)]),
  );
  const graph = structuredClone(project.graph);
  const lowered: MyelinProject = {
    entry: documents.get(project.graph.entry)!,
    documents,
    graph,
    diagnostics: [...project.diagnostics],
  };

  for (const [modulePath, original] of project.documents) {
    const document = documents.get(modulePath)!;
    lowerInformation(document);
    for (const integration of original.integrations) {
      const contract = lowerIntegrationDeclaration(modulePath, integration, config).contract;
      if (contract && !document.capabilities.some((candidate) => candidate.name === contract.name)) {
        document.capabilities.push({ ...structuredClone(contract), exported: original.moduleKind === "module" });
      }
    }
  }

  const componentRequirements = new Map<string, Set<string>>();
  const componentSymbols = new Map<string, { modulePath: string; component: ComponentDeclaration }>();
  for (const [modulePath, document] of documents) {
    for (const component of document.components) {
      const key = `${modulePath}#${component.name}`;
      componentSymbols.set(key, { modulePath, component });
      componentRequirements.set(key, directProductRequirements(component.actions, modulePath, project));
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const [key, symbol] of componentSymbols) {
      const requirements = componentRequirements.get(key)!;
      for (const use of allUses(symbol.component.structure)) {
        const child = resolveComponent(project, symbol.modulePath, use.component);
        if (!child) continue;
        for (const requirement of componentRequirements.get(`${child.modulePath}#${child.component.name}`) ?? []) {
          if (!requirements.has(requirement)) {
            requirements.add(requirement);
            changed = true;
          }
        }
      }
    }
  }

  const appRequirements = directProductRequirements(lowered.entry.actions, project.graph.entry, project);
  for (const use of allUses(lowered.entry.structure)) {
    const child = resolveComponent(project, project.graph.entry, use.component);
    if (!child) continue;
    for (const requirement of componentRequirements.get(`${child.modulePath}#${child.component.name}`) ?? []) {
      appRequirements.add(requirement);
    }
  }

  for (const [modulePath, document] of documents) {
    lowerRules(document);
    document.actions = lowerActions(document.actions, modulePath, project);
    if (modulePath === project.graph.entry) {
      addRequirements(document.capabilityRequirements, appRequirements, "use", document.span);
    }
    for (const component of document.components) {
      lowerRules(component);
      component.actions = lowerActions(component.actions, modulePath, project);
      const requirements = componentRequirements.get(`${modulePath}#${component.name}`) ?? new Set<string>();
      addRequirements(component.capabilityRequirements, requirements, "require", component.span);
      wireUses(component.structure, modulePath, project, componentRequirements);
    }
    wireUses(document.structure, modulePath, project, componentRequirements);
  }

  for (const [modulePath, document] of project.documents) {
    const record = graph.modules.find((candidate) => candidate.path === modulePath);
    if (!record) continue;
    for (const action of [
      ...document.actions,
      ...document.components.flatMap((component) => component.actions),
    ]) {
      for (const step of allActionSteps(action.steps)) {
        if (step.kind !== "await" || !step.product) continue;
        const resolved = resolveProductOperation(project, modulePath, document, step);
        if (!resolved || resolved.symbol.modulePath === modulePath) continue;
        const edge = record.imports.find((candidate) => candidate.resolvedPath === resolved.symbol.modulePath);
        if (edge && !edge.names.some((name) => name.local === resolved.symbol.declaration.name)) {
          edge.names.push({
            imported: resolved.symbol.declaration.name,
            local: resolved.symbol.declaration.name,
          });
          edge.names.sort((left, right) => compareBytes(left.local, right.local));
        }
      }
    }
  }

  return { project: lowered, diagnostics };
}

function validateActions(
  actions: ActionDeclaration[],
  modulePath: string,
  document: MyelinDocument,
  project: MyelinProject,
  names: Map<string, TypeNode>,
  statuses: Map<string, Set<string>>,
  diagnostics: Diagnostic[],
): void {
  const allStatusCases = new Set([...statuses.values()].flatMap((cases) => [...cases]));
  for (const action of actions) {
    const actionNames = new Map(names);
    if (action.parameter) {
      if (allStatusCases.has(action.parameter.name)) {
        diagnostics.push(errorDiagnostic(
          "MYL6005",
          `Action parameter \`${action.parameter.name}\` collides with a closed status case.`,
          action.parameter.span,
        ));
      }
      actionNames.set(action.parameter.name, action.parameter.valueType);
    }
    const stepScopes = new Map<ActionStep, Map<string, TypeNode>>();
    collectActionStepScopes(action.steps, actionNames, modulePath, document, project, stepScopes, diagnostics);
    for (const step of allActionSteps(action.steps)) {
      if (step.kind === "set" && step.value && statuses.has(step.state)) {
        validateStatusAssignment(
          step.value,
          step.state,
          statuses,
          stepScopes.get(step) ?? actionNames,
          diagnostics,
        );
      }
      if (step.kind !== "await") continue;
      const stepNames = stepScopes.get(step) ?? actionNames;
      if (step.outcome) {
        for (const binding of [
          step.outcome.success.binding,
          ...step.outcome.failure.cases.map((branch) => branch.binding),
        ]) {
          if (binding && allStatusCases.has(binding)) {
            diagnostics.push(errorDiagnostic(
              "MYL6005",
              `Outcome binding \`${binding}\` collides with a closed status case.`,
              step.span,
            ));
          }
          if (binding && stepNames.has(binding)) {
            diagnostics.push(errorDiagnostic(
              "MYL6038",
              `Outcome binding \`${binding}\` cannot shadow an input, information, state, derived value, action parameter, or enclosing outcome binding.`,
              step.span,
            ));
          }
          if (binding && isAuthorityName(binding)) {
            diagnostics.push(errorDiagnostic(
              "MYL6030",
              `Outcome binding \`${binding}\` cannot use an authority- or implementation-bearing name.`,
              step.span,
            ));
          }
        }
      }
      if (!step.product) continue;
      const resolved = resolveProductOperation(project, modulePath, document, step);
      if (!resolved) {
        diagnostics.push(errorDiagnostic(
          "MYL6028",
          `Product call cannot resolve one trusted integration operation for \`${step.product.verb} ${step.product.operation}\`.`,
          step.product.callSpan,
        ));
        continue;
      }
      const { declaration } = resolved.symbol;
      const operation = resolved.operation;
      const declarationDocument = project.documents.get(resolved.symbol.modulePath);
      if (declarationDocument?.capabilities.some((capability) => capability.name === declaration.name)) {
        diagnostics.push(errorDiagnostic(
          "MYL6028",
          `Integration \`${declaration.name}\` collides with a capability of the same name; product lowering requires an unambiguous nominal identity.`,
          step.product.integrationSpan,
        ));
      }
      if (operation.verb !== step.product.verb) {
        diagnostics.push(errorDiagnostic(
          "MYL6028",
          `Integration \`${declaration.name}.${operation.name}\` is declared as \`${operation.verb}\`, not \`${step.product.verb}\`.`,
          step.product.verbSpan,
        ));
      }
      if (!step.policy) {
        diagnostics.push(errorDiagnostic("MYL6023", "Every product call requires exactly one `keep only newest` or `keep each by` policy.", step.span));
      }
      if (step.policy?.kind === "all" && step.policy.key) {
        const keyType = checkExpression(step.policy.key, { names: stepNames, diagnostics });
        if (keyType && (keyType.kind !== "scalar" || !["string", "number"].includes(keyType.name))) {
          diagnostics.push(errorDiagnostic(
            "MYL6023",
            "`keep each by` keys must be non-optional strings or finite numbers.",
            step.policy.key.span,
          ));
        }
      }
      const inputType = checkExpression(step.input, { names: stepNames, diagnostics }, operation.inputType);
      if (inputType && !assignable(inputType, operation.inputType)) {
        diagnostics.push(errorDiagnostic(
          "MYL6029",
          `Product call input has type ${typeName(inputType)}; expected ${typeName(operation.inputType)} for \`${declaration.name}.${operation.name}\`.`,
          step.product.inputSpan,
        ));
      }
      const authorityField = authorityBearingExpressionField(step.input);
      if (authorityField) {
        diagnostics.push(errorDiagnostic(
          "MYL6030",
          `Product source cannot supply authority or implementation field \`${authorityField}\`.`,
          step.product.inputSpan,
        ));
      }
      if (!step.outcome) {
        diagnostics.push(errorDiagnostic("MYL6025", "Product calls require exhaustive success, declared failure, and cancellation branches.", step.span));
        continue;
      }
      if (!step.outcome.success.binding && !isEmptyRecord(operation.resultType)) {
        diagnostics.push(errorDiagnostic(
          "MYL6025",
          `Success \`${step.product.successWord}\` requires a typed payload binding.`,
          step.product.successSpan,
        ));
      }
      if (step.outcome.success.binding && isEmptyRecord(operation.resultType)) {
        diagnostics.push(errorDiagnostic(
          "MYL6025",
          `Success \`${step.product.successWord}\` has no payload to bind.`,
          step.product.successSpan,
        ));
      }
      const declared = new Map(operation.failures.map((failure) => [failure.name, failure]));
      const handled = new Set<string>();
      for (const branch of step.outcome.failure.cases) {
        if (handled.has(branch.name)) {
          diagnostics.push(errorDiagnostic("MYL6025", `Failure \`${branch.name}\` is handled more than once.`, branch.span));
          continue;
        }
        handled.add(branch.name);
        const failure = declared.get(branch.name);
        if (!failure) {
          diagnostics.push(errorDiagnostic(
            "MYL6025",
            `Failure \`${branch.name}\` is not declared by \`${declaration.name}.${operation.name}\`.`,
            branch.span,
          ));
          continue;
        }
        if (failure.payloadType && !branch.binding) {
          diagnostics.push(errorDiagnostic("MYL6025", `Failure \`${branch.name}\` requires a typed payload binding.`, branch.span));
        }
        if (!failure.payloadType && branch.binding) {
          diagnostics.push(errorDiagnostic("MYL6025", `Failure \`${branch.name}\` has no payload to bind.`, branch.span));
        }
      }

      const missing = operation.failures.filter((failure) => !handled.has(failure.name));
      if (missing.length) {
        diagnostics.push(errorDiagnostic(
          "MYL6025",
          `Product failure handling is incomplete; missing ${missing.map((failure) => `\`${failure.name}\``).join(", ")}.`,
          step.outcome.failure.span,
        ));
      }
      if (step.product.cancelledSpan === step.product.callSpan || step.outcome.cancelled.steps.length === 0
        && step.product.cancelledSpan.start.offset === step.product.callSpan.start.offset) {
        diagnostics.push(errorDiagnostic("MYL6025", "Product calls require exactly one `when cancelled` branch.", step.span));
      }
      if (step.retry?.kind === "bounded") {
        if (!operation.safeToRetry) {
          diagnostics.push(errorDiagnostic(
            "MYL6027",
            `Retry requires \`${declaration.name}.${operation.name}\` to be declared \`safe to retry\`.`,
            step.retry.span,
          ));
        }
        const policies = step.product.failureSpans
          .filter((branch) => branch.retrySpan)
          .map((branch) => `${branch.retryMax}:${branch.retryBackoff?.value}${branch.retryBackoff?.unit}`);
        if (new Set(policies).size > 1) {
          diagnostics.push(errorDiagnostic(
            "MYL6027",
            "All retried failures at one product call must use the same deterministic bound and backoff.",
            step.retry.span,
          ));
        }
        for (const failureName of step.retry.failures) {
          if (!declared.get(failureName)?.retryable) {
            diagnostics.push(errorDiagnostic("MYL6027", `Failure \`${failureName}\` is not declared retryable.`, step.retry.span));
          }
        }

      }
    }
  }
}

function validateRules(
  scope: MyelinDocument | ComponentDeclaration,
  _modulePath: string,
  diagnostics: Diagnostic[],
): void {
  const actions = new Map(scope.actions.map((action) => [action.name, action]));
  const names = scopeTypes(scope);
  const cases = new Set([...statusCases(scope).values()].flatMap((values) => [...values]));
  const seen = new Set<string>();
  const guarded = new Set(scope.actions.filter((action) => action.guard).map((action) => action.name));
  for (const rule of scope.rules) {
    const key = `${rule.kind}:${rule.action ?? ""}:${rule.phase ?? ""}:${JSON.stringify(stripRuleSpans(rule.condition))}:${JSON.stringify(rule.assertions.map(stripRuleSpans))}`;
    if (seen.has(key)) {
      diagnostics.push(errorDiagnostic("MYL6040", "Duplicate product rule.", rule.span));
      continue;
    }
    seen.add(key);
    const action = rule.action ? actions.get(rule.action) : undefined;
    if ((rule.kind === "after" || rule.kind === "cannot") && !action) {
      diagnostics.push(errorDiagnostic("MYL6034", `Product rule targets unknown action \`${rule.action ?? ""}\`.`, rule.targetSpan ?? rule.span));
      continue;
    }
    if (rule.kind === "cannot") {
      if (guarded.has(action!.name)) {
        diagnostics.push(errorDiagnostic("MYL6036", `Action \`${action!.name}\` already has an entry guard; product guard rules cannot combine or override guards.`, rule.span));
      }
      guarded.add(action!.name);
    }
    if (rule.kind === "after") {
      const awaits = allActionSteps(action!.steps).filter((step) => step.kind === "await");
      if (awaits.length && !rule.phase) {
        diagnostics.push(errorDiagnostic("MYL6035", `Async action \`${action!.name}\` has no whole-action postcondition; target one explicit named phase.`, rule.span));
      } else if (!awaits.length && rule.phase) {
        diagnostics.push(errorDiagnostic("MYL6035", `Synchronous action \`${action!.name}\` has no async phase \`${rule.phase}\`.`, rule.targetSpan ?? rule.span));
      } else if (rule.phase) {
        const phase = resolveProductRulePhase(action!, rule.phase);
        if (!phase || !actionPhaseExists(action!, phase)) {
          diagnostics.push(errorDiagnostic(
            "MYL6035",
            `Phase target \`${rule.phase}\` is missing, ambiguous, or unreachable in action \`${action!.name}\`.`,
            rule.targetSpan ?? rule.span,
          ));
        }
      }
    }
    const condition = rule.condition ? expandProductRuleAliases(rule.condition, scope.structure, diagnostics) : undefined;
    const assertions = rule.assertions.map((assertion) => expandProductRuleAliases(assertion, scope.structure, diagnostics));
    if (rule.kind === "after") {
      const snapshot: TypeNode = {
        kind: "record",
        fields: [...names].filter(([name]) => !cases.has(name)).map(([name, type]) => ({ name, type, span: type.span })),
        span: rule.span,
      };
      for (const assertion of assertions) {
        const normalized = snapshotProductRule(replaceStatusCases(assertion, cases), names, cases);
        const type = checkExpression(normalized, {
          names: new Map([["before", snapshot], ["after", snapshot]]),
          diagnostics,
          allowChanged: true,
          stateNames: new Set([...names.keys()].filter((name) => !cases.has(name))),
        });
        if (type?.kind !== "scalar" || type.name !== "boolean") {
          diagnostics.push(errorDiagnostic("MYL6037", "Product rule assertions must be boolean.", assertion.span));
        }
      }
      continue;
    }
    const expressionNames = new Map(names);
    if (rule.kind === "cannot" && action?.parameter) expressionNames.set(action.parameter.name, action.parameter.valueType);
    for (const expression of [...(condition ? [condition] : []), ...assertions]) {
      const type = checkExpression(replaceStatusCases(expression, cases), { names: expressionNames, diagnostics });
      if (type?.kind !== "scalar" || type.name !== "boolean") {
        diagnostics.push(errorDiagnostic("MYL6037", "Product rule conditions and assertions must be boolean.", expression.span));
      }
    }
  }
}

function lowerRules(scope: MyelinDocument | ComponentDeclaration): void {
  const names = scopeTypes(scope);
  const cases = new Set([...statusCases(scope).values()].flatMap((values) => [...values]));
  const actions = new Map(scope.actions.map((action) => [action.name, action]));
  for (const rule of scope.rules) {
    const condition = rule.condition
      ? replaceStatusCases(expandProductRuleAliases(rule.condition, scope.structure, []), cases)
      : undefined;
    const assertions = rule.assertions.map((assertion) =>
      replaceStatusCases(expandProductRuleAliases(assertion, scope.structure, []), cases));
    if (rule.kind === "cannot") {
      const action = actions.get(rule.action ?? "");
      if (action && condition) action.guard = { mode: "when", expression: condition, span: rule.span };
      continue;
    }
    const expression = rule.kind === "while"
      ? productBinary("or", productUnary(condition!), productConjunction(assertions, rule.span), rule.span)
      : productConjunction(assertions.map((assertion) => snapshotProductRule(assertion, names, cases)), rule.span);
    const phase = rule.phase && rule.action ? resolveProductRulePhase(actions.get(rule.action)!, rule.phase) : undefined;
    rule.loweredInvariantId = `product-${rule.id}`;
    scope.invariants.push({
      id: rule.loweredInvariantId,
      description: rule.kind === "while" ? "Product rule while condition" : `Product rule after ${rule.action}${phase ? ` phase ${phase}` : ""}`,
      class: rule.kind === "while" ? "always" : "after",
      action: rule.action,
      phase,
      expression,
      expressionSpan: expression.span,
      span: rule.span,
    });
  }
}

function resolveProductRulePhase(action: ActionDeclaration, authored: string): string | undefined {
  const dot = authored.lastIndexOf(".");
  if (dot < 1) return undefined;
  const target = authored.slice(0, dot);
  const outcome = authored.slice(dot + 1);
  if (!["start", "success", "failure", "cancelled", "next"].includes(outcome)) return undefined;
  const awaits = allActionSteps(action.steps).filter((step) => step.kind === "await");
  const exact = awaits.filter((step) => step.site === target);
  if (exact.length === 1) return `${exact[0]!.site}.${outcome}`;
  const aliases = awaits.filter((step) => step.product?.operation === target);
  return aliases.length === 1 ? `${aliases[0]!.site}.${outcome}` : undefined;
}

function actionPhaseExists(action: ActionDeclaration, phase: string): boolean {
  const dot = phase.lastIndexOf(".");
  if (dot < 1) return false;
  const site = phase.slice(0, dot);
  const outcome = phase.slice(dot + 1);
  const step = allActionSteps(action.steps).find((candidate) =>
    candidate.kind === "await" && candidate.site === site);
  if (!step || step.kind !== "await" || !step.outcome) return false;
  if (outcome === "start") return true;

  const reachesNext = (steps: ActionStep[]): boolean => steps.some((candidate) => candidate.kind === "await");
  if (outcome === "success") return !reachesNext(step.outcome.success.steps);
  if (outcome === "cancelled") return !reachesNext(step.outcome.cancelled.steps);

  const finallySteps = step.outcome.failure.finally?.steps ?? [];
  const failureBranches = [
    ...step.outcome.failure.cases.map((branch) => [...branch.steps, ...finallySteps]),
    ...(step.outcome.failure.otherwise
      ? [[...step.outcome.failure.otherwise.steps, ...finallySteps]]
      : []),
  ];
  if (outcome === "failure") return failureBranches.some((steps) => !reachesNext(steps));
  if (outcome === "next") {
    return [
      step.outcome.success.steps,
      ...failureBranches,
      step.outcome.cancelled.steps,
    ].some(reachesNext);
  }
  return false;
}

function expandProductRuleAliases(expression: Expression, structure: StructuralNode[], diagnostics: Diagnostic[]): Expression {
  return mapProductRuleExpression(structuredClone(expression), (candidate) => {
    if (candidate.kind !== "call" || candidate.callee !== "__product_disabled") return candidate;
    const id = candidate.args[0]?.kind === "name" ? candidate.args[0].name : undefined;
    const elements = productRuleElements(structure).filter((element) => element.id === id);
    const bindings = elements.flatMap((element) => element.properties.filter((property) => property.name === "disabled" && property.expression));
    if (!id || elements.length !== 1 || bindings.length !== 1 || !bindings[0]!.expression) {
      diagnostics.push(errorDiagnostic("MYL6039", `\`${id ?? "unknown"} is disabled\` requires exactly one element with one boolean \`disabled = <expression>\` binding in the same scope.`, candidate.span));
      return { kind: "literal", value: false, span: candidate.span };
    }
    return structuredClone(bindings[0]!.expression);
  });
}

function snapshotProductRule(expression: Expression, names: Map<string, TypeNode>, cases: Set<string>): Expression {
  return mapProductRuleExpression(structuredClone(expression), (candidate) =>
    candidate.kind === "name" && names.has(candidate.name) && !cases.has(candidate.name)
      ? {
          kind: "member",
          object: { kind: "name", name: "after", span: candidate.span },
          field: candidate.name,
          safe: false,
          fieldSpan: candidate.span,
          span: candidate.span,
        }
      : candidate);
}

function mapProductRuleExpression(expression: Expression, map: (expression: Expression) => Expression): Expression {
  const descend = (candidate: Expression): Expression => {
    const mapped = map(candidate);
    if (mapped !== candidate) return mapped;
    switch (candidate.kind) {
      case "list": return { ...candidate, items: candidate.items.map(descend) };
      case "record": return { ...candidate, fields: candidate.fields.map((field) => ({ ...field, value: descend(field.value) })) };
      case "interpolation": return { ...candidate, parts: candidate.parts.map((part) => typeof part === "string" ? part : descend(part)) };
      case "unary": return { ...candidate, operand: descend(candidate.operand) };
      case "binary": return { ...candidate, left: descend(candidate.left), right: descend(candidate.right) };
      case "conditional": return { ...candidate, condition: descend(candidate.condition), then: descend(candidate.then), else: descend(candidate.else) };
      case "is-none": return { ...candidate, value: descend(candidate.value) };
      case "member": return { ...candidate, object: descend(candidate.object) };
      case "index": return { ...candidate, object: descend(candidate.object), index: descend(candidate.index) };
      case "call": return { ...candidate, args: candidate.args.map(descend) };
      default: return candidate;
    }
  };
  return descend(expression);
}

function productConjunction(expressions: Expression[], span: SourceSpan): Expression {
  return expressions.reduce((left, right) => productBinary("and", left, right, span));
}

function productUnary(operand: Expression): Expression {
  return { kind: "unary", operator: "not", operand, operatorSpan: operand.span, span: operand.span };
}

function productBinary(operator: "and" | "or", left: Expression, right: Expression, span: SourceSpan): Expression {
  return { kind: "binary", operator, left, right, operatorSpan: span, span };
}

function productRuleElements(nodes: StructuralNode[]): Array<Extract<StructuralNode, { nodeKind: "element" }>> {
  return nodes.flatMap((node): Array<Extract<StructuralNode, { nodeKind: "element" }>> => [
    ...(node.nodeKind === "element" ? [node] : []),
    ...productRuleElements(node.children),
  ]);
}

function stripRuleSpans(expression: Expression | undefined): unknown {
  return expression && JSON.parse(JSON.stringify(expression, (key, value) =>
    ["span", "operatorSpan", "fieldSpan", "calleeSpan"].includes(key) ? undefined : value));
}

function collectActionStepScopes(
  steps: ActionStep[],
  names: Map<string, TypeNode>,
  modulePath: string,
  document: MyelinDocument,
  project: MyelinProject,
  scopes: Map<ActionStep, Map<string, TypeNode>>,
  diagnostics: Diagnostic[],
): void {
  for (const step of steps) {
    scopes.set(step, names);
    if (step.kind !== "await" || !step.outcome) continue;
    if (step.product?.waiting) {
      if (allActionSteps(step.product.waiting.steps).some((waitingStep) => waitingStep.kind === "await")) {
        diagnostics.push(errorDiagnostic(
          "MYL6031",
          "`while waiting` is a synchronous pre-dispatch phase and cannot contain another operation call.",
          step.product.waiting.span,
        ));
      }
      collectActionStepScopes(step.product.waiting.steps, names, modulePath, document, project, scopes, diagnostics);
    }

    const resolved = step.product ? resolveProductOperation(project, modulePath, document, step) : undefined;
    const successNames = new Map(names);
    if (resolved && step.outcome.success.binding) {
      successNames.set(step.outcome.success.binding, resolved.operation.resultType);
    }
    collectActionStepScopes(
      step.outcome.success.steps,
      successNames,
      modulePath,
      document,
      project,
      scopes,
      diagnostics,
    );

    for (const branch of step.outcome.failure.cases) {
      const branchNames = new Map(names);
      const failure = resolved?.operation.failures.find((candidate) => candidate.name === branch.name);
      if (branch.binding && failure?.payloadType) branchNames.set(branch.binding, failure.payloadType);
      collectActionStepScopes(branch.steps, branchNames, modulePath, document, project, scopes, diagnostics);
    }
    if (step.outcome.failure.otherwise) {
      collectActionStepScopes(
        step.outcome.failure.otherwise.steps,
        names,
        modulePath,
        document,
        project,
        scopes,
        diagnostics,
      );
    }
    if (step.outcome.failure.finally) {
      collectActionStepScopes(
        step.outcome.failure.finally.steps,
        names,
        modulePath,
        document,
        project,
        scopes,
        diagnostics,
      );
    }
    collectActionStepScopes(
      step.outcome.cancelled.steps,
      names,
      modulePath,
      document,
      project,
      scopes,
      diagnostics,
    );
  }
}

function lowerInformation(document: MyelinDocument): void {
  const lowerScope = (
    declarations: MyelinDocument["information"],
    state: MyelinDocument["state"],
    derived: MyelinDocument["derived"],
    actions: ActionDeclaration[],
  ): void => {
    const statusCases = new Set(declarations.flatMap((declaration) =>
      declaration.kind === "status" ? declaration.cases.map((statusCase) => statusCase.name) : []));
    for (const declaration of declarations) {
      if (declaration.kind === "status") {
        state.push({
          name: declaration.name,
          valueType: scalarType("string", declaration.span),
          initial: { kind: "literal", value: declaration.initialCase, span: declaration.span },
          span: declaration.span,
        });
      } else if (declaration.category === "derived") {
        derived.push({
          name: declaration.name,
          valueType: declaration.valueType,
          expression: replaceStatusCases(declaration.value, statusCases),
          span: declaration.span,
        });
      } else {
        state.push({
          name: declaration.name,
          valueType: declaration.valueType,
          initial: replaceStatusCases(declaration.value, statusCases),
          span: declaration.span,
        });
      }
    }
    for (const action of actions) action.steps = replaceActionStatusCases(action.steps, statusCases);
  };

  lowerScope(document.information, document.state, document.derived, document.actions);
  for (const component of document.components) {
    lowerScope(component.information, component.state, component.derived, component.actions);
  }
}

function lowerActions(
  actions: ActionDeclaration[],
  modulePath: string,
  project: MyelinProject,
): ActionDeclaration[] {
  return actions.map((action) => ({
    ...action,
    steps: lowerSteps(action.steps, modulePath, project),
  }));
}

function lowerSteps(steps: ActionStep[], modulePath: string, project: MyelinProject): ActionStep[] {
  return steps.flatMap((step): ActionStep[] => {
    if (step.kind !== "await") return [step];
    const document = project.documents.get(modulePath)!;
    const resolved = step.product ? resolveProductOperation(project, modulePath, document, step) : undefined;
    const lowered: ActionStep = {
      ...step,
      ...(resolved ? {
        capability: resolved.symbol.declaration.name,
        operation: resolved.operation.name,
      } : {}),
      outcome: step.outcome ? {
        ...step.outcome,
        success: { ...step.outcome.success, steps: lowerSteps(step.outcome.success.steps, modulePath, project) },
        failure: {
          ...step.outcome.failure,
          cases: step.outcome.failure.cases.map((branch) => ({
            ...branch,
            steps: lowerSteps(branch.steps, modulePath, project),
          })),
          otherwise: step.outcome.failure.otherwise
            ? { ...step.outcome.failure.otherwise, steps: lowerSteps(step.outcome.failure.otherwise.steps, modulePath, project) }
            : undefined,
          finally: step.outcome.failure.finally
            ? { ...step.outcome.failure.finally, steps: lowerSteps(step.outcome.failure.finally.steps, modulePath, project) }
            : undefined,
        },
        cancelled: { ...step.outcome.cancelled, steps: lowerSteps(step.outcome.cancelled.steps, modulePath, project) },
      } : undefined,
    };
    const waiting = step.product?.waiting
      ? lowerSteps(step.product.waiting.steps, modulePath, project)
      : [];
    return [...waiting, lowered];
  });
}

function directProductRequirements(
  actions: ActionDeclaration[],
  modulePath: string,
  project: MyelinProject,
): Set<string> {
  const document = project.documents.get(modulePath)!;
  return new Set(actions.flatMap((action) =>
    allActionSteps(action.steps).flatMap((step) => {
      if (step.kind !== "await" || !step.product) return [];
      const resolved = resolveProductOperation(project, modulePath, document, step);
      return resolved ? [resolved.symbol.declaration.name] : [];
    })));
}

function addRequirements(
  requirements: CapabilityRequirement[],
  names: Set<string>,
  mode: CapabilityRequirement["mode"],
  span: SourceSpan,
): void {
  for (const name of [...names].sort(compareBytes)) {
    if (!requirements.some((requirement) => requirement.alias === name)) {
      requirements.push({ mode, alias: name, contract: name, span });
    }
  }
}

function wireUses(
  nodes: StructuralNode[],
  modulePath: string,
  project: MyelinProject,
  componentRequirements: Map<string, Set<string>>,
): void {
  for (const use of allUses(nodes)) {
    const child = resolveComponent(project, modulePath, use.component);
    if (!child) continue;
    const requirements = componentRequirements.get(`${child.modulePath}#${child.component.name}`) ?? new Set<string>();
    for (const name of [...requirements].sort(compareBytes)) {
      if (!use.capabilities.some((supply) => supply.requirement === name)) {
        use.capabilities.push({ requirement: name, capability: name, span: use.span });
      }
    }
  }
}

export function resolveProductOperation(
  project: MyelinProject,
  modulePath: string,
  document: MyelinDocument,
  step: Extract<ActionStep, { kind: "await" }>,
): ResolvedProductOperation | undefined {
  if (!step.product) return undefined;
  let symbol = resolveIntegration(project, modulePath, document, step.product.integration);
  if (!symbol && step.product.verb === "record analytics") {
    const candidates = [...project.documents].flatMap(([path, candidate]) =>
      candidate.integrations
        .filter((integration) => integration.operations.some((operation) =>
          operation.verb === step.product!.verb && operation.name === step.product!.operation))
        .map((declaration) => ({ modulePath: path, declaration })));
    if (candidates.length === 1) symbol = candidates[0];
  }
  if (!symbol) return undefined;
  const named = symbol.declaration.operations.find((operation) =>
    operation.verb === step.product!.verb && operation.name === step.product!.operation);
  const sameVerb = symbol.declaration.operations.filter((operation) => operation.verb === step.product!.verb);
  const namesOperation = ["load", "save", "record analytics"].includes(step.product.verb);
  const operation = named ?? (!namesOperation && sameVerb.length === 1 ? sameVerb[0] : undefined);
  return operation ? { symbol, operation } : undefined;
}

function resolveIntegration(
  project: MyelinProject,
  modulePath: string,
  document: MyelinDocument,
  localName: string,
): IntegrationSymbol | undefined {
  const local = document.integrations.find((integration) => integration.name === localName);
  if (local) return { modulePath, declaration: local };
  const edge = project.graph.modules.find((record) => record.path === modulePath)?.imports
    .flatMap((record) => record.names.map((name) => ({ ...name, modulePath: record.resolvedPath })))
    .find((name) => name.local === localName);
  if (!edge) return undefined;
  const declaration = project.documents.get(edge.modulePath)?.integrations.find((integration) =>
    integration.name === edge.imported);
  return declaration ? { modulePath: edge.modulePath, declaration } : undefined;
}

function resolveComponent(
  project: MyelinProject,
  modulePath: string,
  localName: string,
): { modulePath: string; component: ComponentDeclaration } | undefined {
  const document = project.documents.get(modulePath);
  const local = document?.components.find((component) => component.name === localName);
  if (local) return { modulePath, component: local };
  const edge = project.graph.modules.find((record) => record.path === modulePath)?.imports
    .flatMap((record) => record.names.map((name) => ({ ...name, modulePath: record.resolvedPath })))
    .find((name) => name.local === localName);
  const component = edge
    ? project.documents.get(edge.modulePath)?.components.find((candidate) => candidate.name === edge.imported)
    : undefined;
  return component && edge ? { modulePath: edge.modulePath, component } : undefined;
}

function scopeTypes(scope: MyelinDocument | ComponentDeclaration): Map<string, TypeNode> {
  const entries: Array<[string, TypeNode]> = [];
  if ("inputs" in scope) entries.push(...scope.inputs.map((input) => [input.name, input.valueType] as [string, TypeNode]));
  entries.push(...scope.state.map((declaration) =>
    [declaration.name, declaration.valueType] as [string, TypeNode]));
  entries.push(...scope.derived.map((declaration) =>
    [declaration.name, declaration.valueType] as [string, TypeNode]));
  for (const declaration of scope.information) {
    entries.push([
      declaration.name,
      declaration.kind === "status" ? scalarType("string", declaration.span) : declaration.valueType,
    ]);
    if (declaration.kind === "status") {
      for (const statusCase of declaration.cases) {
        if (!entries.some(([name]) => name === statusCase.name)) {
          entries.push([statusCase.name, scalarType("string", statusCase.span)]);
        }
      }
    }
  }
  return new Map(entries);
}

function statusCases(scope: MyelinDocument | ComponentDeclaration): Map<string, Set<string>> {
  return new Map(scope.information.flatMap((declaration) =>
    declaration.kind === "status"
      ? [[declaration.name, new Set(declaration.cases.map((statusCase) => statusCase.name))] as const]
      : []));
}

function validateStatusCaseCollisions(
  scope: MyelinDocument | ComponentDeclaration,
  diagnostics: Diagnostic[],
): void {
  const valueNames = new Set([
    ...("inputs" in scope ? scope.inputs.map((input) => input.name) : []),
    ...scope.state.map((declaration) => declaration.name),
    ...scope.derived.map((declaration) => declaration.name),
    ...scope.information.map((declaration) => declaration.name),
  ]);
  for (const declaration of scope.information) {
    if (declaration.kind !== "status") continue;
    for (const statusCase of declaration.cases) {
      if (valueNames.has(statusCase.name)) {
        diagnostics.push(errorDiagnostic(
          "MYL6005",
          `Status case \`${statusCase.name}\` collides with an input, state, derived, or information value.`,
          statusCase.span,
        ));
      }
    }
  }
}

function validateStatusAssignment(
  expression: Expression,
  state: string,
  statuses: Map<string, Set<string>>,
  names: Map<string, TypeNode>,
  diagnostics: Diagnostic[],
): void {
  const allowed = statuses.get(state)!;
  const valid = (candidate: Expression): boolean => {
    if (candidate.kind === "literal") return typeof candidate.value === "string" && allowed.has(candidate.value);
    if (candidate.kind === "name") {
      if (allowed.has(candidate.name)) return true;
      const sourceCases = statuses.get(candidate.name);
      return Boolean(sourceCases && [...sourceCases].every((statusCase) => allowed.has(statusCase)));
    }
    if (candidate.kind === "conditional") return valid(candidate.then) && valid(candidate.else);
    return false;
  };
  checkExpression(expression, { names, diagnostics }, scalarType("string", expression.span));
  if (!valid(expression)) {
    diagnostics.push(errorDiagnostic(
      "MYL6032",
      `Status \`${state}\` may only be assigned one of ${[...allowed].map((statusCase) => `\`${statusCase}\``).join(", ")}.`,
      expression.span,
    ));
  }
}

function replaceActionStatusCases(steps: ActionStep[], cases: Set<string>): ActionStep[] {
  return steps.map((step) => {
    if (step.kind === "set") return { ...step, value: step.value ? replaceStatusCases(step.value, cases) : undefined };
    if (step.kind === "emit") return { ...step, value: step.value ? replaceStatusCases(step.value, cases) : undefined };
    if (step.kind === "cancel" || step.kind === "toggle") return step;
    if (step.kind !== "await") return step;
    return {
      ...step,
      input: replaceStatusCases(step.input, cases),
      policy: step.policy?.key
        ? { ...step.policy, key: replaceStatusCases(step.policy.key, cases) }
        : step.policy,
      product: step.product?.waiting
        ? {
            ...step.product,
            waiting: {
              ...step.product.waiting,
              steps: replaceActionStatusCases(step.product.waiting.steps, cases),
            },
          }
        : step.product,
      outcome: step.outcome ? {
        ...step.outcome,
        success: { ...step.outcome.success, steps: replaceActionStatusCases(step.outcome.success.steps, cases) },
        failure: {
          ...step.outcome.failure,
          cases: step.outcome.failure.cases.map((branch) => ({
            ...branch,
            steps: replaceActionStatusCases(branch.steps, cases),
          })),
          otherwise: step.outcome.failure.otherwise
            ? {
                ...step.outcome.failure.otherwise,
                steps: replaceActionStatusCases(step.outcome.failure.otherwise.steps, cases),
              }
            : undefined,
          finally: step.outcome.failure.finally
            ? {
                ...step.outcome.failure.finally,
                steps: replaceActionStatusCases(step.outcome.failure.finally.steps, cases),
              }
            : undefined,
        },
        cancelled: { ...step.outcome.cancelled, steps: replaceActionStatusCases(step.outcome.cancelled.steps, cases) },
      } : undefined,
    };
  });
}

function replaceStatusCases(expression: Expression, cases: Set<string>): Expression {
  if (expression.kind === "name" && cases.has(expression.name)) {
    return { kind: "literal", value: expression.name, span: expression.span };
  }
  const value = structuredClone(expression);
  const visit = (candidate: unknown): void => {
    if (!candidate || typeof candidate !== "object") return;
    const record = candidate as Record<string, unknown>;
    for (const [key, child] of Object.entries(record)) {
      if (["span", "operatorSpan", "fieldSpan", "calleeSpan"].includes(key)) continue;
      if (child && typeof child === "object" && (child as Expression).kind === "name"
        && cases.has((child as Extract<Expression, { kind: "name" }>).name)) {
        record[key] = {
          kind: "literal",
          value: (child as Extract<Expression, { kind: "name" }>).name,
          span: (child as Expression).span,
        };
      } else if (Array.isArray(child)) {
        child.forEach(visit);
      } else {
        visit(child);
      }
    }
  };
  visit(value);
  return value;
}

function authorityBearingExpressionField(expression: Expression): string | undefined {
  if (expression.kind === "record") {
    for (const field of expression.fields) {
      if (isAuthorityName(field.name)) return field.name;
      const nested = authorityBearingExpressionField(field.value);
      if (nested) return nested;
    }
  }
  if (expression.kind === "list") {
    for (const item of expression.items) {
      const nested = authorityBearingExpressionField(item);
      if (nested) return nested;
    }
  }
  return undefined;
}

function isAuthorityName(name: string): boolean {
  const words = name.replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .split(/[^A-Za-z0-9]+/u)
    .map((word) => word.toLowerCase());
  return words.some((word) => [
    "adapter", "authorization", "credential", "endpoint", "header", "host",
    "implementation", "namespace", "origin", "permission", "provider", "route",
    "secret", "token", "uri", "url",
  ].includes(word));
}

function isEmptyRecord(type: TypeNode): boolean {
  return type.kind === "record" && type.fields.length === 0;
}

function allActionSteps(steps: ActionStep[]): ActionStep[] {
  return steps.flatMap((step) => {
    if (step.kind !== "await" || !step.outcome) return [step];
    return [
      step,
      ...(step.product?.waiting ? allActionSteps(step.product.waiting.steps) : []),
      ...allActionSteps(step.outcome.success.steps),
      ...step.outcome.failure.cases.flatMap((branch) => allActionSteps(branch.steps)),
      ...(step.outcome.failure.otherwise ? allActionSteps(step.outcome.failure.otherwise.steps) : []),
      ...(step.outcome.failure.finally ? allActionSteps(step.outcome.failure.finally.steps) : []),
      ...allActionSteps(step.outcome.cancelled.steps),
    ];
  });
}

function allUses(nodes: StructuralNode[]): Array<Extract<StructuralNode, { nodeKind: "use" }>> {
  return nodes.flatMap((node): Array<Extract<StructuralNode, { nodeKind: "use" }>> => [
    ...(node.nodeKind === "use" ? [node] : []),
    ...allUses(node.children),
  ]);
}

function compareBytes(left: string, right: string): number {
  return Buffer.from(left).compare(Buffer.from(right));
}

function compareDiagnostics(left: Diagnostic, right: Diagnostic): number {
  const leftSpan = left.span?.start;
  const rightSpan = right.span?.start;
  return compareBytes(leftSpan?.file ?? "", rightSpan?.file ?? "")
    || (leftSpan?.offset ?? 0) - (rightSpan?.offset ?? 0)
    || compareBytes(left.code, right.code)
    || compareBytes(left.message, right.message);
}
