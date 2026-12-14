import { getTargetConfigs, type MyelinConfig } from "../config.js";
import { validateCapabilityBindings } from "../capability-checker.js";
import type { MyelinDocument, MyelinProject } from "../types.js";
import { ArtifactError, canonicalJson, compareUtf8, resolutionDigest } from "./canonical.js";
import {
  type ContextNodeV1,
  type IntentRecord,
  type PolicyDigests,
  type ResolutionDecisionV2,
  type ResolutionProposalV2,
  type ToolchainV2,
} from "./contracts.js";
import { decisionDigest } from "./artifact.js";
import { createIntentInventory } from "./identity.js";

export interface IntentDependencyGraph {
  dependencies: Map<string, string[]>;
  order: string[];
}

export interface IntentContextBinding {
  roots: string[];
  closure: string[];
  directContextDigest: string;
  transitiveContextDigest: string;
}

export interface ResolutionContextSnapshot {
  profile: "myelin-resolution-context/1";
  contextProfile: "conservative/1";
  nodes: ContextNodeV1[];
  bindings: Map<string, IntentContextBinding>;
  dependencies: IntentDependencyGraph;
  policyDigests: PolicyDigests;
  authorityDigest: string;
}

export interface DecisionStaleness {
  intentKey: IntentRecord["intentKey"];
  state: "current" | "retainable" | "stale";
  reasons: Array<"intent-changed" | "schema-changed" | "direct-context-changed" | "transitive-context-changed" | "dependency-stale" | "intent-removed">;
  dependencyPath: string[];
  currentDirectContextDigest: string | null;
  currentTransitiveContextDigest: string | null;
}

export interface ContextBuildOptions {
  dependencies?: Readonly<Record<string, readonly string[]>>;
  toolchain: ToolchainV2;
  policyInputs?: Partial<Record<keyof PolicyDigests, unknown>>;
}

export interface ContextState {
  nodes: Map<string, ContextNodeV1>;
  bindings: Map<string, IntentContextBinding>;
  graph: IntentDependencyGraph;
  commonRoots: string[];
  schemaRoots: Map<string, string>;
  policyDigests: PolicyDigests;
  authorityDigest: string;
}

export function createIntentDependencyGraph(
  intents: readonly IntentRecord[],
  configured: Readonly<Record<string, readonly string[]>> = {},
): IntentDependencyGraph {
  const ids = new Set(intents.map((intent) => intent.intentKey.authoredId));
  for (const id of Object.keys(configured)) {
    if (!ids.has(id)) {
      throw new ArtifactError(`/dependencies/${id}`, "Dependency owner is not a current intent.", "MYL2212", null, null, [id]);
    }
  }
  const dependencies = new Map<string, string[]>();
  for (const intent of intents) {
    const id = intent.intentKey.authoredId;
    const values = [...configured[id] ?? []].sort(compareUtf8);
    if (new Set(values).size !== values.length) {
      throw new ArtifactError(`/dependencies/${id}`, "Duplicate intent dependency.", "MYL2212");
    }
    for (const dependency of values) {
      if (!ids.has(dependency)) {
        throw new ArtifactError(`/dependencies/${id}`, "Unknown intent dependency.", "MYL2211", null, null, [id, dependency]);
      }
      if (dependency === id) throw new ArtifactError(`/dependencies/${id}`, "Intent dependency cycle.", "MYL2212");
    }
    dependencies.set(id, values);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const order: string[] = [];
  const visit = (id: string, path: string[]): void => {
    if (visiting.has(id)) {
      throw new ArtifactError(`/dependencies/${id}`, `Intent dependency cycle: ${[...path, id].join(" -> ")}.`, "MYL2212",
        null, null, [...path, id]);
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of dependencies.get(id) ?? []) visit(dependency, [...path, id]);
    visiting.delete(id);
    visited.add(id);
    order.push(id);
  };
  for (const id of [...ids].sort(compareUtf8)) visit(id, []);
  return { dependencies, order };
}

export function buildResolutionContext(
  project: MyelinProject,
  config: MyelinConfig,
  intents: readonly IntentRecord[],
  decisions: ReadonlyMap<string, ResolutionDecisionV2>,
  options: ContextBuildOptions,
): ResolutionContextSnapshot {
  const state = createContextState(project, config, intents, options);
  for (const id of state.graph.order) {
    const intent = intents.find((candidate) => candidate.intentKey.authoredId === id)!;
    const dependencyRoots = (state.graph.dependencies.get(id) ?? []).map((dependency) => {
      const decision = decisions.get(dependency);
      const binding = state.bindings.get(dependency);
      if (!decision || !binding) {
        throw new ArtifactError(`/dependencies/${id}`, "Dependency decision is unavailable.", "MYL2211");
      }

      const key = `decision:${dependency}`;
      const node: ContextNodeV1 = {
        key,
        kind: "decision",
        payloadDigest: resolutionDigest("decision", {
          intentKey: decision.intentKey,
          decisionDigest: decisionDigest(decision),
          transitiveContextDigest: binding.transitiveContextDigest,
        }),
        dependencies: binding.closure,
      };
      state.nodes.set(key, node);
      return key;
    });
    const roots = [...state.commonRoots, state.schemaRoots.get(intent.schema)!, ...dependencyRoots].sort(compareUtf8);
    const binding = bindContext(roots, state.nodes);
    state.bindings.set(id, binding);
  }
  return {
    profile: "myelin-resolution-context/1",
    contextProfile: "conservative/1",
    nodes: [...state.nodes.values()].sort((a, b) => compareUtf8(a.key, b.key)),
    bindings: state.bindings,
    dependencies: state.graph,
    policyDigests: state.policyDigests,
    authorityDigest: state.authorityDigest,
  };
}

export function verifyProposalContext(
  proposal: ResolutionProposalV2,
  project: MyelinProject,
  config: MyelinConfig,
  toolchain: ToolchainV2 = proposal.toolchain,
): ResolutionContextSnapshot {
  if (proposal.contextProfile !== "conservative/1") {
    throw new ArtifactError("/contextProfile", "Only conservative/1 context can be recomputed by slice 2.", "MYL2213");
  }
  const dependencies = Object.fromEntries(proposal.intents.map((intent) => [
    intent.intentKey.authoredId,
    intent.contextRoots.filter((key) => key.startsWith("decision:")).map((key) => key.slice("decision:".length)),
  ]));
  const snapshot = buildResolutionContext(
    project,
    config,
    proposal.intents.map((intent) => ({ ...intent, contextRoots: [], contextClosure: [] })),
    new Map(proposal.decisions.map((decision) => [decision.intentKey.authoredId, decision])),
    { dependencies, toolchain },
  );
  const expectedNodes = canonicalJson(snapshot.nodes);
  const actualNodes = canonicalJson(proposal.context.nodes);
  if (expectedNodes !== actualNodes) {
    throw new ArtifactError("/context/nodes", "Context graph differs from the trusted extractor recomputation.", "MYL2213",
      resolutionDigest("context-node", snapshot.nodes), resolutionDigest("context-node", proposal.context.nodes));
  }
  if (canonicalJson(snapshot.policyDigests) !== canonicalJson(proposal.policyDigests)) {
    throw new ArtifactError("/policyDigests", "Policy digests differ from trusted inputs.", "MYL2213");
  }
  for (const intent of proposal.intents) {
    const binding = snapshot.bindings.get(intent.intentKey.authoredId)!;
    if (canonicalJson(binding.roots) !== canonicalJson(intent.contextRoots)
      || canonicalJson(binding.closure) !== canonicalJson(intent.contextClosure)) {
      throw new ArtifactError("/intents", "Intent context roots or closure differ from trusted recomputation.", "MYL2213");
    }
  }
  return snapshot;
}

export function assessProposalStaleness(
  proposal: ResolutionProposalV2,
  project: MyelinProject,
  config: MyelinConfig,
  sourceCurrent: boolean,
  toolchain: ToolchainV2 = proposal.toolchain,
): DecisionStaleness[] {
  const dependencies = Object.fromEntries(proposal.intents.map((intent) => [
    intent.intentKey.authoredId,
    intent.contextRoots.filter((key) => key.startsWith("decision:")).map((key) => key.slice("decision:".length)),
  ]));
  const currentIntents = createIntentInventory(project, proposal.projectId);
  const currentById = new Map(currentIntents.map((intent) => [intent.intentKey.authoredId, intent]));
  const proposalById = new Map(proposal.intents.map((intent) => [intent.intentKey.authoredId, intent]));
  const decisions = new Map(proposal.decisions.map((decision) => [decision.intentKey.authoredId, decision]));
  const presentDependencies = Object.fromEntries(Object.entries(dependencies)
    .filter(([id, values]) => currentById.has(id) && values.every((dependency) => currentById.has(dependency))));
  const snapshot = buildResolutionContext(project, config, currentIntents, decisions, {
    dependencies: presentDependencies,
    toolchain,
  });
  const results = new Map<string, DecisionStaleness>();
  const proposalOrder = createIntentDependencyGraph(proposal.intents, dependencies).order;
  for (const id of proposalOrder) {
    const oldIntent = proposalById.get(id)!;
    const currentIntent = currentById.get(id);
    const oldDecision = decisions.get(id)!;
    const binding = snapshot.bindings.get(id);
    const reasons: DecisionStaleness["reasons"] = [];
    let dependencyPath: string[] = [];
    if (!currentIntent || !binding) {
      reasons.push("intent-removed");
    } else {
      if (currentIntent.intentDigest !== oldIntent.intentDigest) reasons.push("intent-changed");
      if (currentIntent.schema !== oldIntent.schema || currentIntent.schemaDigest !== oldIntent.schemaDigest) reasons.push("schema-changed");
      if (binding.directContextDigest !== oldDecision.directContextDigest) reasons.push("direct-context-changed");
      if (binding.transitiveContextDigest !== oldDecision.transitiveContextDigest) reasons.push("transitive-context-changed");
      for (const dependency of dependencies[id] ?? []) {
        const stale = results.get(dependency);
        if (stale?.state === "stale") {
          reasons.push("dependency-stale");
          dependencyPath = [id, ...(stale.dependencyPath.length ? stale.dependencyPath : [dependency])];
          break;
        }
      }
    }
    results.set(id, {
      intentKey: oldIntent.intentKey,
      state: reasons.length ? "stale" : sourceCurrent ? "current" : "retainable",
      reasons,
      dependencyPath,
      currentDirectContextDigest: binding?.directContextDigest ?? null,
      currentTransitiveContextDigest: binding?.transitiveContextDigest ?? null,
    });
  }
  return proposal.intents.map((intent) => results.get(intent.intentKey.authoredId)!);
}

export function createContextState(
  project: MyelinProject,
  config: MyelinConfig,
  intents: readonly IntentRecord[],
  options: ContextBuildOptions,
): ContextState {
  const graph = createIntentDependencyGraph(intents, options.dependencies ?? config.resolution.dependencies);
  const nodes = new Map<string, ContextNodeV1>();
  const add = (node: ContextNodeV1): string => {
    if (nodes.has(node.key)) throw new ArtifactError("/context/nodes", "Duplicate context node key.");
    nodes.set(node.key, node);
    return node.key;
  };
  const strictKey = add({
    key: "strict:entry",
    kind: "strict-source",
    payloadDigest: resolutionDigest("context-node", strictDocumentProjection(project.entry)),
    dependencies: [],
  });
  const importedRoots = project.graph.modules
    .filter((module) => module.path !== project.graph.entry)
    .sort((a, b) => compareUtf8(a.path, b.path))
    .map((module) => add({
      key: `source:${resolutionDigest("context-node", module.path).slice("sha256:".length)}`,
      kind: "imported-source",
      payloadDigest: module.sourceHash.startsWith("sha256:") ? module.sourceHash : `sha256:${module.sourceHash}`,
      dependencies: [],
    }));
  const policyDigests = createPolicyDigests(project, config, options.policyInputs);
  const policyRoots = (Object.keys(policyDigests) as Array<keyof PolicyDigests>).sort(compareUtf8).map((name) => add({
    key: `policy:${name}`,
    kind: "policy",
    payloadDigest: policyDigests[name],
    dependencies: [],
  }));
  const toolchainKey = add({
    key: "toolchain:resolution",
    kind: "toolchain",
    payloadDigest: resolutionDigest("toolchain", options.toolchain),
    dependencies: [],
  });
  const capabilityManifests = getTargetConfigs(config).map((target) => {
    const result = validateCapabilityBindings(project, config, target);
    if (result.diagnostics.some((diagnostic) => diagnostic.severity === "error") || !result.manifest) {
      throw new ArtifactError("/context/authority", "Capability authority cannot be projected from invalid bindings.", "MYL2203");
    }
    return {
      version: result.manifest.version,
      target: result.manifest.target,
      capabilities: result.manifest.capabilities,
      connectivity: result.manifest.connectivity,
    };
  });
  const authorityDigest = resolutionDigest("authority", {
    profile: "myelin-authority-context/1",
    capabilities: capabilityManifests,
    accessibility: project.entry.accessibility
      ? { standard: project.entry.accessibility.standard ?? null, requirements: project.entry.accessibility.requirements }
      : null,
    targets: getTargetConfigs(config),
  });
  const authorityKey = add({
    key: "authority:entry",
    kind: "authority",
    payloadDigest: authorityDigest,
    dependencies: [...policyRoots, toolchainKey].sort(compareUtf8),
  });
  const schemaRoots = new Map<string, string>();
  for (const intent of intents) {
    if (schemaRoots.has(intent.schema)) continue;
    schemaRoots.set(intent.schema, add({
      key: `schema:${intent.schema.replace("/", ":")}`,
      kind: "schema",
      payloadDigest: intent.schemaDigest,
      dependencies: [],
    }));
  }
  return {
    nodes,
    bindings: new Map(),
    graph,
    commonRoots: [strictKey, ...importedRoots, ...policyRoots, toolchainKey, authorityKey].sort(compareUtf8),
    schemaRoots,
    policyDigests,
    authorityDigest,
  };
}

export function bindContext(roots: readonly string[], nodes: ReadonlyMap<string, ContextNodeV1>): IntentContextBinding {
  const closure = new Set<string>();
  const visit = (key: string, path: string[]): void => {
    const node = nodes.get(key);
    if (!node) throw new ArtifactError("/context/nodes", `Unknown context dependency: ${[...path, key].join(" -> ")}.`, "MYL2211",
      null, null, [...path, key]);
    if (path.includes(key)) throw new ArtifactError("/context/nodes", `Context dependency cycle: ${[...path, key].join(" -> ")}.`, "MYL2212",
      null, null, [...path, key]);
    if (closure.has(key)) return;
    closure.add(key);
    for (const dependency of node.dependencies) visit(dependency, [...path, key]);
  };
  for (const root of roots) visit(root, []);
  const sortedRoots = [...roots].sort(compareUtf8);
  const sortedClosure = [...closure].sort(compareUtf8);
  const bindings = (keys: readonly string[]) => keys.map((key) => ({
    key,
    nodeDigest: resolutionDigest("context-node", nodes.get(key)!),
  }));
  return {
    roots: sortedRoots,
    closure: sortedClosure,
    directContextDigest: resolutionDigest("context-direct", bindings(sortedRoots)),
    transitiveContextDigest: resolutionDigest("context-transitive", bindings(sortedClosure)),
  };
}

function createPolicyDigests(
  project: MyelinProject,
  config: MyelinConfig,
  inputs: ContextBuildOptions["policyInputs"] = {},
): PolicyDigests {
  const defaults: Record<keyof PolicyDigests, unknown> = {
    resolution: {
      profile: "myelin-resolution-policy/1",
      artifactVersion: config.resolution.artifactVersion,
      provider: config.resolution.provider.adapter,
      harness: config.resolution.harness.mode,
      dependencies: config.resolution.dependencies ?? {},
    },
    context: { profile: "myelin-context-policy/1", extractor: "conservative/1" },
    approval: { profile: "myelin-approval-policy/1", status: "unavailable-slice-2" },
    capability: { profile: "myelin-capability-policy/1", configuration: config.capabilities ?? null },
    redaction: { profile: "myelin-redaction-policy/1", secrets: "reject-before-dispatch" },
    accessibility: {
      profile: "myelin-accessibility-policy/1",
      declaration: project.entry.accessibility
        ? { standard: project.entry.accessibility.standard ?? null, requirements: project.entry.accessibility.requirements }
        : null,
    },
    target: { profile: "myelin-target-policy/1", targets: getTargetConfigs(config) },
  };
  return Object.fromEntries((Object.keys(defaults) as Array<keyof PolicyDigests>).map((name) =>
    [name, resolutionDigest("policy", inputs[name] ?? defaults[name])])) as unknown as PolicyDigests;
}

function strictDocumentProjection(document: MyelinDocument): unknown {
  const strip = (value: unknown, key?: string): unknown => {
    if (key === "span" || key === "idSpan" || key === "byteRange" || key === "sourceHash"
      || key === "sourceFile" || key === "project" || key === "softIntents") return undefined;
    if (Array.isArray(value)) return value.map((entry) => strip(entry)).filter((entry) => entry !== undefined);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).flatMap(([name, entry]) => {
      const projected = strip(entry, name);
      return projected === undefined ? [] : [[name, projected]];
    }));
  };
  const projection = strip(document);
  canonicalJson(projection);
  return projection;
}
