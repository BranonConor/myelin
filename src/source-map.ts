import type {
  ActionDeclaration,
  ActionStep,
  ComponentDeclaration,
  MyelinDocument,
  MyelinProject,
  ProjectSourceIdentity,
  SourceSpan,
  StructuralNode,
} from "./types.js";
import { hashValue } from "./hash.js";
import { resolveProductOperation } from "./product-lowering.js";
import { createSourceGraphV2 } from "./resolution/identity.js";
import { resolutionDigest } from "./resolution/canonical.js";

export interface ProjectSourceMap {
  version: 3 | 4 | 5 | 6 | 7 | 8 | 9;
  languageVersion: "0.3" | "0.4" | "0.5" | "0.6" | "0.7" | "0.8";
  project: ProjectSourceIdentity;
  resolution?: { artifactVersion: 2; sourceGraphProfile: "myelin-source-graph/2"; sourceGraphDigest: string };
  modules: ProjectSourceMapModule[];
}

export interface ProjectSourceMapModule {
  path: string;
  sourceHash: string;
  root: SourceSpan;
  intents?: Array<{ authoredId: string; span: SourceSpan; idSpan: SourceSpan; locator: { path: string; startOffset: number; endOffset: number } }>;
  imports: Array<{
    specifier: string;
    span: SourceSpan;
    specifierSpan: SourceSpan;
    names: Array<{ imported: string; local: string; span: SourceSpan }>;
  }>;
  capabilities: Array<{
    name: string;
    effectClass: string;
    span: SourceSpan;
    permissions: Array<{ name: string; span: SourceSpan }>;
    effects: Array<{
      name: string;
      span: SourceSpan;
      failures: Array<{ name: string; retryable: boolean; span: SourceSpan }>;
    }>;
  }>;
  integrations: Array<{
    name: string;
    effectClass: string;
    authorityProfile: string;
    span: SourceSpan;
    classSpan: SourceSpan;
    authoritySpan: SourceSpan;
    operations: Array<{
      verb: string;
      name: string;
      safeToRetry: boolean;
      span: SourceSpan;
      inputSpan: SourceSpan;
      resultSpan: SourceSpan;
      failures: Array<{ name: string; retryable: boolean; span: SourceSpan }>;
    }>;
    presentationAttachments: Array<{
      name: string;
      kind: string;
      region: string;
      status?: string;
      profile: string;
      inputs: string[];
      lifecycle: string[];
      fallback: string[];
      limitsProfile: string;
      accessibility: string;
      resourceProfile: string;
      span: SourceSpan;
    }>;
  }>;
  information: Array<{
    name: string;
    category: string;
    statusType?: string;
    cases?: Array<{ name: string; span: SourceSpan }>;
    span: SourceSpan;
  }>;
  capabilityRequirements: Array<{ alias: string; contract: string; span: SourceSpan }>;
  actions: ProjectSourceMapAction[];
  invariants: Array<{ id: string; action?: string; phase?: string; span: SourceSpan; expressionSpan: SourceSpan }>;
  rules: Array<{
    id: string;
    kind: string;
    action?: string;
    phase?: string;
    loweredInvariantId?: string;
    span: SourceSpan;
    targetSpan?: SourceSpan;
    conditionSpan?: SourceSpan;
    assertionSpans: SourceSpan[];
  }>;
  components: ProjectSourceMapComponent[];
  structure: ProjectSourceMapNode[];
}

export interface ProjectSourceMapComponent {
  name: string;
  exported: boolean;
  span: SourceSpan;
  inputs: Array<{ name: string; span: SourceSpan }>;
  slots: Array<{ name: string; span: SourceSpan }>;
  events: Array<{ name: string; span: SourceSpan }>;
  capabilityRequirements: Array<{ alias: string; contract: string; span: SourceSpan }>;
  information: ProjectSourceMapModule["information"];
  state: Array<{ name: string; span: SourceSpan }>;
  derived: Array<{ name: string; span: SourceSpan }>;
  actions: ProjectSourceMapAction[];
  invariants: Array<{ id: string; action?: string; phase?: string; span: SourceSpan; expressionSpan: SourceSpan }>;
  rules: ProjectSourceMapModule["rules"];
  structure: ProjectSourceMapNode[];
}

export interface ProjectSourceMapAction {
  name: string;
  span: SourceSpan;
  awaits: Array<{
    site: string;
    capability: string;
    operation: string;
    operationEntityId: string;
    taskEntityId: string;
    phaseEntityIds: {
      start: string;
      success: string;
      failure: string;
      cancelled: string;
      next: string;
    };
    span: SourceSpan;
    inputSpan: SourceSpan;
    policySpan?: SourceSpan;
    timeoutSpan?: SourceSpan;
    retrySpan?: SourceSpan;
    outcomeSpan?: SourceSpan;
    successSpan?: SourceSpan;
    failureSpan?: SourceSpan;
    cancelledSpan?: SourceSpan;
    product?: {
      verb: string;
      integration: string;
      operation: string;
      successWord: string;
      callSpan: SourceSpan;
      verbSpan: SourceSpan;
      integrationSpan: SourceSpan;
      operationSpan: SourceSpan;
      inputSpan: SourceSpan;
      waitingSpan?: SourceSpan;
      policySpan: SourceSpan;
      timeoutSpan?: SourceSpan;
      successSpan: SourceSpan;
      successBindingSpan?: SourceSpan;
      failures: Array<{
        name: string;
        branchSpan: SourceSpan;
        bindingSpan?: SourceSpan;
        retrySpan?: SourceSpan;
        retryMax?: number;
        retryBackoff?: { value: number; unit: "ms" | "s"; span: SourceSpan };
      }>;
      cancelledSpan: SourceSpan;
    };
  }>;
  cancellations: Array<{ action: string; site: string; span: SourceSpan }>;
}

export interface ProjectSourceMapNode {
  kind: StructuralNode["nodeKind"];
  identity?: string;
  generatedEntityId: string;
  instancePathTemplate?: string;
  span: SourceSpan;
  motionProperties?: Array<{ name: string; span: SourceSpan; value: unknown }>;
  feedbackProperties?: Array<{ name: string; span: SourceSpan; value: unknown }>;
  keySpan?: SourceSpan;
  inputs?: Array<{ name: string; span: SourceSpan }>;
  handlers?: Array<{ event: string; action: string; span: SourceSpan }>;
  capabilities?: Array<{ requirement: string; capability: string; span: SourceSpan }>;
  slots?: Array<{ name: string; span: SourceSpan; children: ProjectSourceMapNode[] }>;
  children: ProjectSourceMapNode[];
}

export function createProjectSourceMap(project: MyelinProject): ProjectSourceMap {
  const identity = project.entry.project;
  if (!identity) throw new Error("Project source identity is unavailable.");
  return {
    version: project.entry.languageVersion === "0.8" ? 9 : project.entry.languageVersion === "0.7" ? 8 : project.entry.languageVersion === "0.6" ? 6 : project.entry.languageVersion === "0.5" ? 5 : project.entry.languageVersion === "0.4" ? 4 : 3,
    languageVersion: project.entry.languageVersion === "0.8" ? "0.8" : project.entry.languageVersion === "0.7" ? "0.7" : project.entry.languageVersion === "0.6" ? "0.6" : project.entry.languageVersion === "0.5" ? "0.5" : project.entry.languageVersion === "0.4" ? "0.4" : "0.3",
    project: identity,
    ...(project.entry.languageVersion === "0.5" ? {
      resolution: {
        artifactVersion: 2 as const, sourceGraphProfile: "myelin-source-graph/2" as const,
        sourceGraphDigest: resolutionDigest("source-graph", createSourceGraphV2(project.graph)),
      },
    } : {}),
    modules: project.graph.modules.map((record) => {
      const document = project.documents.get(record.path);
      if (!document) throw new Error(`Missing parsed document for ${record.path}.`);
      return {
        path: record.path,
        sourceHash: record.sourceHash,
        root: document.span,
        ...(document.languageVersion === "0.5" ? { intents: document.softIntents.flatMap((intent) =>
          intent.authoredId && intent.idSpan && intent.byteRange ? [{
            authoredId: intent.authoredId, span: intent.span, idSpan: intent.idSpan,
            locator: { path: record.path, ...intent.byteRange },
          }] : []) } : {}),
        imports: document.imports.map((declaration) => ({
          specifier: declaration.specifier,
          span: declaration.span,
          specifierSpan: declaration.specifierSpan,
          names: declaration.items.map((item) => ({
            imported: item.imported,
            local: item.local,
            span: item.span,
          })),
        })),
        capabilities: document.capabilities.map((capability) => ({
          name: capability.name,
          effectClass: capability.effectClass,
          span: capability.span,
          permissions: capability.permissions.map(({ name, span }) => ({ name, span })),
          effects: capability.effects.map((effect) => ({
            name: effect.name,
            span: effect.span,
            failures: effect.failures.map(({ name, retryable, span }) => ({ name, retryable, span })),
          })),
        })),
        integrations: document.integrations.map((integration) => ({
          name: integration.name,
          effectClass: integration.effectClass,
          authorityProfile: integration.authorityProfile,
          span: integration.span,
          classSpan: integration.classSpan,
          authoritySpan: integration.authoritySpan,
          operations: integration.operations.map((operation) => ({
            verb: operation.verb,
            name: operation.name,
            safeToRetry: operation.safeToRetry,
            span: operation.span,
            inputSpan: operation.inputSpan,
            resultSpan: operation.resultSpan,
            failures: operation.failures.map(({ name, retryable, span }) => ({ name, retryable, span })),
          })),
          presentationAttachments: document.presentationAttachments.map((attachment) => ({
            name: attachment.name,
            kind: attachment.kind,
            region: attachment.region,
            ...(attachment.status ? { status: attachment.status } : {}),
            profile: attachment.profile,
            inputs: attachment.inputs,
            lifecycle: attachment.lifecycle,
            fallback: attachment.fallback,
            limitsProfile: attachment.limitsProfile,
            accessibility: attachment.accessibility,
            resourceProfile: attachment.resourceProfile,
            span: attachment.span,
          })),
        })),
        information: mapInformation(document.information),
        capabilityRequirements: document.capabilityRequirements.map(({ alias, contract, span }) => ({ alias, contract, span })),
        actions: document.actions.map((action) =>
          mapAction(action, `${record.path}#$app`, project, record.path, document)),
        invariants: document.invariants.map(({ id, action, phase, span, expressionSpan }) => ({ id, action, phase, span, expressionSpan })),
        rules: mapRules(document.rules),
        components: document.components.map((component) =>
          mapComponent(component, record.path, project, document)),
        structure: document.structure.map((node) => mapNode(node, record.path, "$app")),
      };
    }),
  };
}

function mapComponent(
  component: ComponentDeclaration,
  modulePath: string,
  project: MyelinProject,
  document: MyelinDocument,
): ProjectSourceMapComponent {
  return {
    name: component.name,
    exported: component.exported,
    span: component.span,
    inputs: component.inputs.map(({ name, span }) => ({ name, span })),
    slots: component.slots.map(({ name, span }) => ({ name, span })),
    events: component.events.map(({ name, span }) => ({ name, span })),
    capabilityRequirements: component.capabilityRequirements.map(({ alias, contract, span }) => ({ alias, contract, span })),
    information: mapInformation(component.information),
    state: component.state.map(({ name, span }) => ({ name, span })),
    derived: component.derived.map(({ name, span }) => ({ name, span })),
    actions: component.actions.map((action) =>
      mapAction(action, `${modulePath}#${component.name}`, project, modulePath, document)),
    invariants: component.invariants.map(({ id, action, phase, span, expressionSpan }) => ({ id, action, phase, span, expressionSpan })),
    rules: mapRules(component.rules),
    structure: component.structure.map((node) => mapNode(node, modulePath, `component:${component.name}`)),
  };
}

function mapAction(
  action: ActionDeclaration,
  owner: string,
  project: MyelinProject,
  modulePath: string,
  document: MyelinDocument,
): ProjectSourceMapAction {
  const steps = allActionSteps(action.steps);
  return {
    name: action.name,
    span: action.span,
    awaits: steps.filter((step) => step.kind === "await").map((step) => {
      const resolved = step.product
        ? resolveProductOperation(project, modulePath, document, step)
        : undefined;
      const capability = resolved?.symbol.declaration.name ?? step.capability;
      const operation = resolved?.operation.name ?? step.operation;
      return {
        site: step.site,
        capability,
        operation,
        operationEntityId: hashValue({
          kind: "effect-operation",
          owner,
          action: action.name,
          site: step.site,
          capability,
          operation,
          offset: step.span.start.offset,
        }),
        taskEntityId: hashValue({
          kind: "runtime-task",
          owner,
          action: action.name,
          site: step.site,
          offset: step.span.start.offset,
        }),
        phaseEntityIds: Object.fromEntries(["start", "success", "failure", "cancelled", "next"].map((phase) => [
          phase,
          hashValue({
            kind: "async-phase",
            owner,
            action: action.name,
            site: step.site,
            phase,
            offset: step.span.start.offset,
          }),
        ])) as ProjectSourceMapAction["awaits"][number]["phaseEntityIds"],
        span: step.span,
        inputSpan: step.input.span,
        policySpan: step.policy?.span,
        timeoutSpan: step.timeout?.span,
        retrySpan: step.retry?.span,
        outcomeSpan: step.outcome?.span,
        successSpan: step.outcome?.success.span,
        failureSpan: step.outcome?.failure.span,
        cancelledSpan: step.outcome?.cancelled.span,
        product: step.product ? {
          verb: step.product.verb,
          integration: step.product.integration,
          operation: step.product.operation,
          successWord: step.product.successWord,
          callSpan: step.product.callSpan,
          verbSpan: step.product.verbSpan,
          integrationSpan: step.product.integrationSpan,
          operationSpan: step.product.operationSpan,
          inputSpan: step.product.inputSpan,
          waitingSpan: step.product.waiting?.span,
          policySpan: step.product.policySpan,
          timeoutSpan: step.product.timeoutSpan,
          successSpan: step.product.successSpan,
          successBindingSpan: step.product.successBindingSpan,
          failures: step.product.failureSpans.map((failure) => ({ ...failure })),
          cancelledSpan: step.product.cancelledSpan,
        } : undefined,
      };
    }),
    cancellations: steps.filter((step) => step.kind === "cancel").map((step) => ({
      action: step.action,
      site: step.site,
      span: step.span,
    })),
  };
}

function mapRules(rules: import("./types.js").ProductRuleDeclaration[]): ProjectSourceMapModule["rules"] {
  return rules.map(({ id, kind, action, phase, loweredInvariantId, span, targetSpan, conditionSpan, assertionSpans }) => ({
    id,
    kind,
    action,
    phase,
    loweredInvariantId,
    span,
    targetSpan,
    conditionSpan,
    assertionSpans,
  }));
}

function mapInformation(
  declarations: import("./types.js").InformationDeclaration[],
): ProjectSourceMapModule["information"] {
  return declarations.map((declaration) => declaration.kind === "status"
    ? {
        name: declaration.name,
        category: "status",
        statusType: declaration.statusType,
        cases: declaration.cases.map(({ name, span }) => ({ name, span })),
        span: declaration.span,
      }
    : {
        name: declaration.name,
        category: declaration.category,
        span: declaration.span,
      });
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

function mapNode(node: StructuralNode, modulePath: string, parentTemplate: string): ProjectSourceMapNode {
  const generatedEntityId = sourceIdentity(node, modulePath);
  const instancePathTemplate = node.nodeKind === "use"
    ? `${parentTemplate}/${generatedEntityId}`
    : node.nodeKind === "for"
      ? `${parentTemplate}/${generatedEntityId}/{opaque-key}`
    : undefined;
  const base = {
    kind: node.nodeKind,
    span: node.span,
    generatedEntityId,
    ...(instancePathTemplate ? { instancePathTemplate } : {}),
    children: node.children.map((child) =>
      mapNode(child, modulePath, instancePathTemplate ?? parentTemplate)),
  };
  switch (node.nodeKind) {
    case "element":
      return { ...base, identity: node.id,
        ...(node.properties.some((property) => property.name === "feedback" && property.value === "clipboard-status")
          ? { feedbackProperties: node.properties.filter((property) => property.name.startsWith("feedback")).map(({ name, span, value }) => ({ name, span, value })) }
          : {}),
        ...(node.properties.some((property) => property.name === "motionStatus" || property.value === "user-pause")
          ? { motionProperties: node.properties.filter((property) => property.name.startsWith("motion")).map(({ name, span, value }) => ({ name, span, value })) }
          : {}),
      };
    case "condition":
      return base;
    case "slot":
      return { ...base, identity: node.name };
    case "for":
      return { ...base, identity: node.item, keySpan: node.key.span };
    case "use":
      return {
        ...base,
        identity: node.id,
        inputs: node.inputs.map(({ name, span }) => ({ name, span })),
        handlers: node.handlers.map(({ event, action, span }) => ({ event, action, span })),
        capabilities: node.capabilities.map(({ requirement, capability, span }) => ({ requirement, capability, span })),
        slots: node.slots.map(({ name, span, children }) => ({
          name,
          span,
          children: children.map((child) =>
            mapNode(child, modulePath, instancePathTemplate ?? parentTemplate)),
        })),
      };
  }
}

export function sourceIdentity(node: StructuralNode, modulePath: string): string {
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
