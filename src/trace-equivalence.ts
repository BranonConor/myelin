import { errorDiagnostic } from "./diagnostics.js";
import { createProjectSourceMap, type ProjectSourceMap, type ProjectSourceMapAction, type ProjectSourceMapModule } from "./source-map.js";
import type { Diagnostic, MyelinProject, SourceSpan } from "./types.js";

export interface TraceEquivalenceResult {
  valid: boolean;
  diagnostics: Diagnostic[];
}

export function validateTraceEquivalence(
  authored: MyelinProject,
  lowered: MyelinProject,
  generated: unknown,
): TraceEquivalenceResult {
  const authoredMap = createProjectSourceMap(authored);
  const loweredMap = createProjectSourceMap(lowered);
  const diagnostics = [
    ...validateMapShape(loweredMap),
    ...compareProductMeaning(authoredMap, loweredMap),
  ];
  if (!isProjectSourceMap(generated)) {
    diagnostics.push(errorDiagnostic(
      "MYL6050",
      "Generated trace artifact is missing the project source-map identity required for Myelin 0.6.",
      authored.entry.span,
    ));
  } else {
    diagnostics.push(...validateMapShape(generated), ...compareGenerated(loweredMap, generated, authored.entry.span));
  }
  return { valid: diagnostics.length === 0, diagnostics };
}

function validateMapShape(map: ProjectSourceMap): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const modulePaths = new Set<string>();
  const entityIds = new Map<string, SourceSpan>();
  for (const module of map.modules) {
    if (modulePaths.has(module.path)) {
      diagnostics.push(errorDiagnostic("MYL6051", `Trace artifact contains duplicate module owner \`${module.path}\`.`, module.root));
    }
    modulePaths.add(module.path);
    validateSpanOwner(module.root, module.path, diagnostics, "module root");
    for (const information of module.information) validateSpanOwner(information.span, module.path, diagnostics, `information \`${information.name}\``, module.root);
    for (const integration of module.integrations) {
      validateSpanOwner(integration.span, module.path, diagnostics, `integration \`${integration.name}\``, module.root);
      for (const operation of integration.operations) {
        validateSpanOwner(operation.span, module.path, diagnostics, `integration operation \`${integration.name}.${operation.name}\``, module.root);
      }
    }
    validateActions(module.actions, module, entityIds, diagnostics);
    for (const component of module.components) validateActions(component.actions, module, entityIds, diagnostics);
    for (const rule of [...module.rules, ...module.components.flatMap((component) => component.rules)]) {
      validateSpanOwner(rule.span, module.path, diagnostics, `product rule \`${rule.id}\``, module.root);
      if (rule.loweredInvariantId && ![
        ...module.invariants,
        ...module.components.flatMap((component) => component.invariants),
      ].some((invariant) => invariant.id === rule.loweredInvariantId)) {
        diagnostics.push(errorDiagnostic(
          "MYL6054",
          `Product rule \`${rule.id}\` traces to missing lowered invariant \`${rule.loweredInvariantId}\`.`,
          rule.span,
        ));
      }
    }
  }
  return diagnostics;
}

function validateActions(
  actions: ProjectSourceMapAction[],
  module: ProjectSourceMapModule,
  entityIds: Map<string, SourceSpan>,
  diagnostics: Diagnostic[],
): void {
  for (const action of actions) {
    validateSpanOwner(action.span, module.path, diagnostics, `action \`${action.name}\``, module.root);
    for (const entry of action.awaits) {
      validateSpanOwner(entry.span, module.path, diagnostics, `task site \`${action.name}.${entry.site}\``, module.root);
      for (const [kind, id] of [
        ["operation", entry.operationEntityId],
        ["task", entry.taskEntityId],
        ...Object.entries(entry.phaseEntityIds).map(([phase, id]) => [`phase ${phase}`, id]),
      ]) {
        const previous = entityIds.get(id);
        if (previous) {
          diagnostics.push(errorDiagnostic(
            "MYL6052",
            `Trace entity \`${id}\` is duplicated for ${kind}; every runtime/source identity must be unique.`,
            entry.span,
          ));
        } else {
          entityIds.set(id, entry.span);
        }
      }
      if (entry.product) {
        for (const span of [
          entry.product.callSpan,
          entry.product.verbSpan,
          entry.product.integrationSpan,
          entry.product.operationSpan,
          entry.product.inputSpan,
          entry.product.policySpan,
          entry.product.successSpan,
          entry.product.cancelledSpan,
          ...entry.product.failures.flatMap((failure) => [
            failure.branchSpan,
            ...(failure.bindingSpan ? [failure.bindingSpan] : []),
            ...(failure.retrySpan ? [failure.retrySpan] : []),
          ]),
        ]) validateSpanOwner(span, module.path, diagnostics, `product task \`${action.name}.${entry.site}\``, module.root);
      }
    }
  }
}

function validateSpanOwner(
  span: SourceSpan,
  modulePath: string,
  diagnostics: Diagnostic[],
  entity: string,
  root?: SourceSpan,
): void {
  const file = portable(span.start.file);
  if (file !== portable(modulePath) || portable(span.end.file) !== portable(modulePath)) {
    diagnostics.push(errorDiagnostic(
      "MYL6053",
      `Trace for ${entity} has wrong owner \`${span.start.file}\`; expected \`${modulePath}\`.`,
      span,
    ));
  }
  if (span.start.offset < 0 || span.end.offset < span.start.offset) {
    diagnostics.push(errorDiagnostic("MYL6053", `Trace for ${entity} has an invalid or reversed source span.`, span));
  }
  if (root && (span.start.offset < root.start.offset || span.end.offset > root.end.offset)) {
    diagnostics.push(errorDiagnostic("MYL6053", `Trace for ${entity} falls outside its owning module span.`, span));
  }
}

function compareProductMeaning(authored: ProjectSourceMap, lowered: ProjectSourceMap): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const loweredModules = new Map(lowered.modules.map((module) => [module.path, module]));
  const authoredPaths = authored.modules.map((module) => module.path).sort();
  const loweredPaths = lowered.modules.map((module) => module.path).sort();
  if (JSON.stringify(authoredPaths) !== JSON.stringify(loweredPaths)) {
    diagnostics.push(errorDiagnostic(
      "MYL6055",
      "Lowering changed the checked source graph instead of preserving every authored module exactly.",
      authored.modules[0]?.root,
    ));
  }
  for (const before of authored.modules) {
    const after = loweredModules.get(before.path);
    if (!after) {
      diagnostics.push(errorDiagnostic("MYL6055", `Lowering dropped imported module \`${before.path}\` from trace output.`, before.root));
      continue;
    }
    compareSemanticEntries(before.information, after.information, before.root, `information in ${before.path}`, diagnostics);
    compareSemanticEntries(before.integrations, after.integrations, before.root, `integrations in ${before.path}`, diagnostics);
    compareSemanticEntries(
      before.rules.map(productRuleIdentity),
      after.rules.map(productRuleIdentity),
      before.root,
      `product rules in ${before.path}`,
      diagnostics,
    );
    compareProductActions(before.actions, after.actions, before.root, diagnostics);
    const beforeComponents = before.components.map((component) => component.name).sort();
    const afterComponents = after.components.map((component) => component.name).sort();
    if (JSON.stringify(beforeComponents) !== JSON.stringify(afterComponents)) {
      diagnostics.push(errorDiagnostic("MYL6055", `Lowering changed component ownership in \`${before.path}\`.`, before.root));
    }
    for (const component of before.components) {
      const loweredComponent = after.components.find((candidate) => candidate.name === component.name);
      if (!loweredComponent) {
        diagnostics.push(errorDiagnostic("MYL6055", `Lowering dropped component \`${component.name}\` from trace output.`, component.span));
        continue;
      }
      compareSemanticEntries(component.information, loweredComponent.information, component.span, `information in ${component.name}`, diagnostics);
      compareSemanticEntries(
        component.rules.map(productRuleIdentity),
        loweredComponent.rules.map(productRuleIdentity),
        component.span,
        `product rules in ${component.name}`,
        diagnostics,
      );
      compareProductActions(component.actions, loweredComponent.actions, component.span, diagnostics);
    }
  }
  return diagnostics;
}

function compareProductActions(
  before: ProjectSourceMapAction[],
  after: ProjectSourceMapAction[],
  span: SourceSpan,
  diagnostics: Diagnostic[],
): void {
  for (const action of before) {
    const lowered = after.find((candidate) => candidate.name === action.name);
    if (!lowered) {
      diagnostics.push(errorDiagnostic("MYL6055", `Lowering dropped action \`${action.name}\` from trace output.`, action.span));
      continue;
    }
    const expected = action.awaits.filter((entry) => entry.product).map(productIdentity).sort();
    const actual = lowered.awaits.filter((entry) => entry.product).map(productIdentity).sort();
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      diagnostics.push(errorDiagnostic(
        "MYL6056",
        `Lowered trace for action \`${action.name}\` does not exactly preserve its product operations, outcomes, policies, and source spans.`,
        span,
      ));
    }
    const expectedAll = before.flatMap((action) =>
      action.awaits.filter((entry) => entry.product).map((entry) => `${action.name}:${JSON.stringify(productIdentity(entry))}`)).sort();
    const actualAll = after.flatMap((action) =>
      action.awaits.filter((entry) => entry.product).map((entry) => `${action.name}:${JSON.stringify(productIdentity(entry))}`)).sort();
    if (JSON.stringify(expectedAll) !== JSON.stringify(actualAll)) {
      diagnostics.push(errorDiagnostic(
        "MYL6056",
        "Lowering added, removed, or reassigned a product operation outside its authored action owner.",
        span,
      ));
    }
  }
}

function productIdentity(entry: ProjectSourceMapAction["awaits"][number]): unknown {
  return entry.product && {
    site: entry.site,
    capability: entry.capability,
    operation: entry.operation,
    operationEntityId: entry.operationEntityId,
    product: entry.product,
  };
}

function compareSemanticEntries(
  before: unknown[],
  after: unknown[],
  span: SourceSpan,
  label: string,
  diagnostics: Diagnostic[],
): void {
  const expected = before.map(stableIdentity).sort();
  const actual = after.map(stableIdentity).sort();
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    diagnostics.push(errorDiagnostic("MYL6055", `Lowered trace does not preserve ${label}.`, span));
  }
}

function productRuleIdentity(rule: ProjectSourceMapModule["rules"][number]): unknown {
  const { loweredInvariantId: _loweredInvariantId, ...meaning } = rule;
  return meaning;
}

function stableIdentity(value: unknown): string {
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return `[${value.map(stableIdentity).join(",")}]`;
  if (!value || typeof value !== "object") return JSON.stringify(value);
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => `${JSON.stringify(key)}:${stableIdentity(child)}`)
    .join(",")}}`;
}

function compareGenerated(expected: ProjectSourceMap, generated: ProjectSourceMap, span: SourceSpan): Diagnostic[] {
  const generatedCore: ProjectSourceMap = {
    version: expected.version,
    languageVersion: generated.languageVersion,
    project: generated.project,
    ...(generated.resolution ? { resolution: generated.resolution } : {}),
    modules: generated.modules,
  };
  if (JSON.stringify(expected) === JSON.stringify(generatedCore)) return [];
  return [errorDiagnostic(
    "MYL6057",
    "Generated source-map trace is stale or does not exactly match the checked lowered project.",
    span,
  )];
}

function isProjectSourceMap(value: unknown): value is ProjectSourceMap {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ProjectSourceMap>;
  return ((candidate.languageVersion === "0.6" && (candidate.version === 6 || candidate.version === 7))
      || (candidate.languageVersion === "0.7" && candidate.version === 8)
      || (candidate.languageVersion === "0.8" && candidate.version === 9))
    && Array.isArray(candidate.modules);
}

function portable(file: string): string {
  return file.replaceAll("\\", "/").replace(/^\.\//u, "");
}
