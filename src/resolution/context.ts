import { readFile } from "node:fs/promises";
import path from "node:path";
import { validateCapabilityBindings } from "../capability-checker.js";
import { mergeCapabilityManifests, validateIntegrationBindings } from "../integration-lowering.js";
import {
  getTargetConfigs,
  type MyelinConfig,
  type PublicConfigValue,
  type ResolutionExternalInput,
} from "../config.js";
import type { MyelinDocument, MyelinProject, StructuralNode } from "../types.js";
import { decisionDigest } from "./artifact.js";
import { ArtifactError, canonicalJson, compareUtf8, rawDigest, resolutionDigest } from "./canonical.js";
import {
  CATALOG_DIGEST,
  PRESENTATION_CATALOG,
  RESOLUTION_SCHEMAS,
  buildInputSchema,
  type BuildInputV2,
  type ContextNodeV1,
  type IntentRecord,
  type PolicyDigests,
  type ResolutionDecisionV2,
  type ResolutionProposalV2,
  type ToolchainV2,
} from "./contracts.js";
import { createIntentInventory } from "./identity.js";
import { IMPLEMENTATION_MANIFEST } from "./implementation-manifest.js";
import { schemaDocument } from "./schema.js";
import { parseSchema } from "./schema.js";

export interface ResolverImplementationIdentity {
  id: string;
  version: string;
  contentDigest: string;
}

export interface ImplementationArtifact {
  path: string;
  bytes: Uint8Array;
}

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

export interface ResolutionWorkspaceSnapshot {
  profile: "myelin-resolution-workspace/1";
  contextProfile: "whole-source/1";
  sourceGraphDigest: string;
  configDigest: string;
  nodes: ContextNodeV1[];
  inputs: ResolutionProposalV2["context"]["inputs"];
  bindings: Map<string, IntentContextBinding>;
  dependencies: IntentDependencyGraph;
  policyDigests: PolicyDigests;
  toolchain: ToolchainV2;
  authorityDigest: string;
  publicResolutionConfig: PublicConfigValue;
}

export function createApprovalBuildInput(
  proposal: ResolutionProposalV2,
  project: MyelinProject,
  config: MyelinConfig,
  repositoryId: string,
  snapshot: ResolutionWorkspaceSnapshot,
  targetId?: string,
): BuildInputV2 {
  const targets = getTargetConfigs(config);
  const target = targetId
    ? targets.find((candidate) => candidate.id === targetId)
    : targets.length === 1 ? targets[0] : undefined;
  if (!target) {
    throw new ArtifactError("/target",
      targetId ? `Unknown configured approval target '${targetId}'.` : "Approval requires --target when multiple targets are configured.",
      "MYL2223");
  }
  const capability = validateCapabilityBindings(project, config, target);
  const integration = validateIntegrationBindings(project, config, target);
  const diagnostics = [...capability.diagnostics, ...integration.diagnostics];
  if (diagnostics.some((entry) => entry.severity === "error")) {
    throw new ArtifactError("/capabilityManifestDigest",
      "Approval build identity cannot be reconstructed while capability or integration validation fails.",
      "MYL2223");
  }
  const manifest = mergeCapabilityManifests(project, target, [capability.manifest, integration.manifest]);
  const targetOptions = {
    outDir: target.outDir,
    styling: target.styling ?? "css-files",
    script: target.script ?? "module",
  };
  return parseSchema(buildInputSchema, {
    profile: "myelin-build-input/2",
    projectId: proposal.projectId,
    repositoryId,
    entry: proposal.entry,
    languageVersion: proposal.languageVersion,
    sourceGraphDigest: resolutionDigest("source-graph", proposal.sourceGraph),
    proposalDigest: resolutionDigest("proposal", proposal),
    decisionSetDigest: resolutionDigest("decisions", proposal.decisions),
    configDigest: snapshot.configDigest,
    toolchainDigest: resolutionDigest("toolchain", proposal.toolchain),
    target: {
      id: target.id,
      type: target.type,
      contractVersion: "1",
      implementationDigest: proposal.toolchain.targetBackend.contentDigest,
      optionsDigest: resolutionDigest("config", targetOptions),
    },
    policyDigests: proposal.policyDigests,
    capabilityManifestDigest: resolutionDigest("capability", {
      version: manifest.version,
      projectGraphDigest: manifest.projectGraphDigest,
      target: manifest.target,
      capabilities: manifest.capabilities,
      connectivity: manifest.connectivity,
    }),
    authorityDigest: snapshot.authorityDigest,
    assets: Object.entries(config.resolution.externalInputs ?? {}).flatMap(([intent, inputs]) =>
      inputs.map((input) => ({
        path: `snapshot/${intent}/${input.id}`,
        encoding: "raw" as const,
        digest: input.digest,
      }))).sort((a, b) => compareUtf8(a.path, b.path)),
    environment: [],
  });
}

export interface DecisionStaleness {
  intentKey: IntentRecord["intentKey"];
  state: "current" | "retainable" | "stale";
  reasons: Array<
    "intent-changed"
    | "schema-changed"
    | "direct-context-changed"
    | "transitive-context-changed"
    | "dependency-stale"
    | "intent-removed"
  >;
  dependencyPath: string[];
  currentDirectContextDigest: string | null;
  currentTransitiveContextDigest: string | null;
}

export interface WorkspaceSnapshotOptions {
  resolver: ResolverImplementationIdentity;
  decisions?: ReadonlyMap<string, ResolutionDecisionV2>;
  allowMissingDecisions?: boolean;
}

export function createIntentDependencyGraph(
  intents: readonly IntentRecord[],
  configured: Readonly<Record<string, readonly string[]>> = {},
): IntentDependencyGraph {
  const ids = new Set(intents.map((intent) => intent.intentKey.authoredId));
  for (const id of Object.keys(configured)) {
    if (!ids.has(id)) {
      throw new ArtifactError(`/resolution/dependencies/${id}`,
        "Dependency owner is not a current intent.", "MYL2211", null, null, [id]);
    }
  }
  const dependencies = new Map<string, string[]>();
  for (const intent of intents) {
    const id = intent.intentKey.authoredId;
    const values = [...configured[id] ?? []].sort(compareUtf8);
    if (new Set(values).size !== values.length) {
      throw new ArtifactError(`/resolution/dependencies/${id}`, "Duplicate intent dependency.", "MYL2212");
    }
    for (const dependency of values) {
      if (!ids.has(dependency)) {
        throw new ArtifactError(`/resolution/dependencies/${id}`,
          "Unknown intent dependency.", "MYL2211", null, null, [id, dependency]);
      }
      if (dependency === id) {
        throw new ArtifactError(`/resolution/dependencies/${id}`,
          "Intent dependency cycle.", "MYL2212", null, null, [id, dependency]);
      }
    }
    dependencies.set(id, values);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const order: string[] = [];
  const visit = (id: string, chain: string[]): void => {
    if (visiting.has(id)) {
      throw new ArtifactError(`/resolution/dependencies/${id}`,
        `Intent dependency cycle: ${[...chain, id].join(" -> ")}.`,
        "MYL2212", null, null, [...chain, id]);
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of dependencies.get(id) ?? []) visit(dependency, [...chain, id]);
    visiting.delete(id);
    visited.add(id);
    order.push(id);
  };
  for (const id of [...ids].sort(compareUtf8)) visit(id, []);
  return { dependencies, order };
}

export async function createResolutionWorkspaceSnapshot(
  project: MyelinProject,
  config: MyelinConfig,
  root: string,
  intents: readonly IntentRecord[],
  options: WorkspaceSnapshotOptions,
): Promise<ResolutionWorkspaceSnapshot> {
  const graph = createIntentDependencyGraph(intents, config.resolution.dependencies);
  validateExternalInputOwners(config, new Set(intents.map((intent) => intent.intentKey.authoredId)));
  const publicResolutionConfig = createPublicResolutionConfig(config);
  const toolchain = await createWorkspaceToolchain(config, root, options.resolver);
  const policyDigests = createPolicyDigests(project, config, publicResolutionConfig);
  const nodes = new Map<string, ContextNodeV1>();
  const inputs = new Map<string, ResolutionProposalV2["context"]["inputs"][number]>();
  const addRaw = (
    key: string,
    kind: ContextNodeV1["kind"],
    bytes: Uint8Array,
    dependencies: string[] = [],
  ): void => {
    const digest = rawDigest(bytes);
    nodes.set(key, { key, kind, payloadDigest: digest, dependencies: [...dependencies].sort(compareUtf8) });
    inputs.set(key, { key, encoding: "raw", digest, mediaType: "text/plain", storageId: `snapshot:${key}` });
  };
  const addStructured = (
    key: string,
    kind: ContextNodeV1["kind"],
    value: unknown,
    dependencies: string[] = [],
  ): void => {
    const digest = resolutionDigest("context-node", value);
    nodes.set(key, { key, kind, payloadDigest: digest, dependencies: [...dependencies].sort(compareUtf8) });
    inputs.set(key, { key, encoding: "jcs", digest, mediaType: "application/json", storageId: `snapshot:${key}` });
  };

  const sourceRoots: string[] = [];
  for (const module of [...project.graph.modules].sort((a, b) => compareUtf8(a.path, b.path))) {
    const rawKey = module.path === project.graph.entry
      ? "source:entry"
      : `source:import:${rawDigest(Buffer.from(module.path)).slice("sha256:".length, "sha256:".length + 16)}`;
    const edgeKey = `${rawKey}:edges`;
    const bytes = await readFile(path.resolve(root, module.path));
    addRaw(rawKey, module.path === project.graph.entry ? "strict-source" : "imported-source", bytes);
    addStructured(edgeKey, "import-edge", {
      profile: "myelin-import-context/1",
      path: module.path,
      imports: module.imports,
    }, [rawKey]);
    sourceRoots.push(rawKey, edgeKey);
  }
  addStructured("catalog:presentation", "schema", PRESENTATION_CATALOG);
  const schemaRoots = new Map<string, string>();
  for (const schema of PRESENTATION_CATALOG.schemas) {
    const key = `schema:${schema.id.replaceAll("/", ":")}`;
    addStructured(key, "schema", schemaDocument(schema.id, RESOLUTION_SCHEMAS[schema.id]));
    schemaRoots.set(schema.id, key);
  }
  addStructured("policy:resolution", "policy", {
    profile: "myelin-resolution-policy/1",
    config: publicResolutionConfig,
  });
  addStructured("policy:context", "policy", {
    profile: "myelin-context-policy/1",
    dependencies: Object.fromEntries([...graph.dependencies].sort(([a], [b]) => compareUtf8(a, b))),
    policy: config.resolution.contextPolicy ?? null,
  });
  addStructured("toolchain:resolution", "toolchain", toolchain);
  const authority = authorityProjection(project, config);
  const authorityDigest = resolutionDigest("authority", authority);
  nodes.set("authority:entry", { key: "authority:entry", kind: "authority", payloadDigest: authorityDigest, dependencies: [] });
  inputs.set("authority:entry", {
    key: "authority:entry", encoding: "jcs", digest: authorityDigest,
    mediaType: "application/json", storageId: "snapshot:authority:entry",
  });

  const externalRoots = new Map<string, string[]>();
  for (const intent of intents) {
    const id = intent.intentKey.authoredId;
    const roots: string[] = [];
    for (const external of [...config.resolution.externalInputs?.[id] ?? []]
      .sort((a, b) => compareUtf8(a.id, b.id))) {
      const key = `external:${id}:${external.id}`;
      addStructured(key, "external-context", {
        profile: "myelin-external-context/1",
        contentDigest: external.digest,
        encoding: external.encoding,
        mediaType: external.mediaType,
        storageId: external.storageId,
      });
      roots.push(key);
    }
    externalRoots.set(id, roots);
  }

  const commonRoots = [
    ...sourceRoots,
    "catalog:presentation",
    "policy:resolution",
    "policy:context",
    "toolchain:resolution",
    "authority:entry",
  ].sort(compareUtf8);
  const bindings = new Map<string, IntentContextBinding>();
  for (const id of graph.order) {
    const intent = intents.find((candidate) => candidate.intentKey.authoredId === id)!;
    const decisionRoots = (graph.dependencies.get(id) ?? []).map((dependency) => {
      const decision = options.decisions?.get(dependency);
      const binding = bindings.get(dependency);
      if (!decision || !binding) {
        if (!options.allowMissingDecisions) {
          throw new ArtifactError(`/resolution/dependencies/${id}`,
            "Decision dependency has no bounded predecessor decision.", "MYL2211", null, null, [id, dependency]);
        }
        const key = `decision:${dependency}`;
        addStructured(key, "decision", {
          profile: "myelin-unresolved-decision-context/1",
          authoredId: dependency,
        });
        return key;
      }
      const key = `decision:${dependency}`;
      addStructured(key, "decision", {
        profile: "myelin-decision-context/1",
        intentKey: decision.intentKey,
        decisionDigest: decisionDigest(decision),
        transitiveContextDigest: binding.transitiveContextDigest,
      }, binding.closure);
      return key;
    });
    const roots = [
      ...commonRoots,
      schemaRoots.get(intent.schema)!,
      ...externalRoots.get(id) ?? [],
      ...decisionRoots,
    ].sort(compareUtf8);
    bindings.set(id, bindContext(roots, nodes));
  }
  const sourceGraphDigest = resolutionDigest("source-graph", {
    profile: "myelin-source-graph/2",
    entry: project.graph.entry,
    modules: project.graph.modules.map((module) => ({
      path: module.path,
      sourceHash: `sha256:${module.sourceHash}`,
      imports: module.imports,
    })).sort((a, b) => compareUtf8(a.path, b.path)),
  });
  const configDigest = resolutionDigest("config", {
    profile: "myelin-effective-build-config/2",
    languageVersion: config.languageVersion ?? null,
    entries: [...config.entries].sort(compareUtf8),
    identityRegistry: config.resolution.identityRegistry ?? null,
    targets: normalizedTargets(config),
    resolution: publicResolutionConfig,
    capabilities: config.capabilities ?? null,
    integrations: config.integrations ?? null,
  });
  return {
    profile: "myelin-resolution-workspace/1",
    contextProfile: "whole-source/1",
    sourceGraphDigest,
    configDigest,
    nodes: [...nodes.values()].sort((a, b) => compareUtf8(a.key, b.key)),
    inputs: [...inputs.values()].sort((a, b) => compareUtf8(a.key, b.key)),
    bindings,
    dependencies: graph,
    policyDigests,
    toolchain,
    authorityDigest,
    publicResolutionConfig,
  };
}

export async function verifyProposalContext(
  proposal: ResolutionProposalV2,
  project: MyelinProject,
  config: MyelinConfig,
  root: string,
  resolver: ResolverImplementationIdentity,
): Promise<ResolutionWorkspaceSnapshot> {
  if (proposal.contextProfile !== "whole-source/1") {
    throw new ArtifactError("/contextProfile",
      "Slice 2 verifies only the exact-byte whole-source/1 profile.", "MYL2213");
  }
  const currentIntents = createIntentInventory(project, proposal.projectId);
  const snapshot = await createResolutionWorkspaceSnapshot(project, config, root, currentIntents, {
    resolver,
    decisions: new Map(proposal.decisions.map((decision) => [decision.intentKey.authoredId, decision])),
  });
  assertWorkspaceMatchesProposal(snapshot, proposal);
  return snapshot;
}

export async function assessProposalStaleness(
  proposal: ResolutionProposalV2,
  project: MyelinProject,
  config: MyelinConfig,
  root: string,
  resolver: ResolverImplementationIdentity,
  sourceCurrent: boolean,
): Promise<DecisionStaleness[]> {
  const currentIntents = createIntentInventory(project, proposal.projectId);
  const currentById = new Map(currentIntents.map((intent) => [intent.intentKey.authoredId, intent]));
  const proposalById = new Map(proposal.intents.map((intent) => [intent.intentKey.authoredId, intent]));
  const decisions = new Map(proposal.decisions.map((decision) => [decision.intentKey.authoredId, decision]));
  const snapshot = await createResolutionWorkspaceSnapshot(project, config, root, currentIntents, {
    resolver,
    decisions,
    allowMissingDecisions: true,
  });
  const results = new Map<string, DecisionStaleness>();
  for (const id of snapshot.dependencies.order) {
    const oldIntent = proposalById.get(id);
    const currentIntent = currentById.get(id);
    const oldDecision = decisions.get(id);
    const binding = snapshot.bindings.get(id);
    if (!oldIntent || !oldDecision) continue;
    const reasons: DecisionStaleness["reasons"] = [];
    let dependencyPath: string[] = [];
    if (!currentIntent || !binding) {
      reasons.push("intent-removed");
    } else {
      if (currentIntent.intentDigest !== oldIntent.intentDigest) reasons.push("intent-changed");
      if (currentIntent.schema !== oldIntent.schema || currentIntent.schemaDigest !== oldIntent.schemaDigest) reasons.push("schema-changed");
      if (binding.directContextDigest !== oldDecision.directContextDigest) reasons.push("direct-context-changed");
      if (binding.transitiveContextDigest !== oldDecision.transitiveContextDigest) reasons.push("transitive-context-changed");
      for (const dependency of snapshot.dependencies.dependencies.get(id) ?? []) {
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
  return proposal.intents.map((intent) => results.get(intent.intentKey.authoredId) ?? {
    intentKey: intent.intentKey,
    state: "stale",
    reasons: ["intent-removed"],
    dependencyPath: [],
    currentDirectContextDigest: null,
    currentTransitiveContextDigest: null,
  });
}

export function createPublicResolutionConfig(config: MyelinConfig): PublicConfigValue {
  return {
    artifactVersion: config.resolution.artifactVersion ?? null,
    projectId: config.resolution.projectId ?? null,
    identityRegistry: config.resolution.identityRegistry as unknown as PublicConfigValue ?? null,
    dependencies: config.resolution.dependencies ?? {},
    contextPolicy: config.resolution.contextPolicy ?? null,
    provider: {
      adapter: config.resolution.provider.adapter,
      module: config.resolution.provider.module ?? null,
      options: clonePublicValue(config.resolution.provider.options ?? null),
    },
    harness: {
      mode: config.resolution.harness.mode,
      command: config.resolution.harness.command ?? null,
    },
  };
}

export function bindContext(
  roots: readonly string[],
  nodes: ReadonlyMap<string, ContextNodeV1>,
): IntentContextBinding {
  const closure = new Set<string>();
  const visit = (key: string, chain: string[]): void => {
    const node = nodes.get(key);
    if (!node) {
      throw new ArtifactError("/context/nodes", "Unknown context dependency.", "MYL2211",
        null, null, [...chain, key]);
    }
    if (chain.includes(key)) {
      throw new ArtifactError("/context/nodes", `Context dependency cycle: ${[...chain, key].join(" -> ")}.`,
        "MYL2212", null, null, [...chain, key]);
    }
    if (closure.has(key)) return;
    closure.add(key);
    for (const dependency of node.dependencies) visit(dependency, [...chain, key]);
  };
  for (const root of roots) visit(root, []);
  const sortedRoots = [...roots].sort(compareUtf8);
  const sortedClosure = [...closure].sort(compareUtf8);
  const digestBindings = (keys: readonly string[]) => keys.map((key) => ({
    key,
    nodeDigest: resolutionDigest("context-node", nodes.get(key)!),
  }));
  return {
    roots: sortedRoots,
    closure: sortedClosure,
    directContextDigest: resolutionDigest("context-direct", digestBindings(sortedRoots)),
    transitiveContextDigest: resolutionDigest("context-transitive", digestBindings(sortedClosure)),
  };
}

async function createWorkspaceToolchain(
  config: MyelinConfig,
  root: string,
  resolver: ResolverImplementationIdentity,
): Promise<ToolchainV2> {
  let packageLock = Buffer.alloc(0);
  try {
    packageLock = await readFile(path.resolve(root, "package-lock.json"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const packageLockDigest = rawDigest(packageLock);
  const packageDependencies = packageLock.length ? extractPackageDependencies(JSON.parse(packageLock.toString("utf8"))) : [];
  const implementations = readToolchainImplementationIdentities();
  const capabilityAdapters = collectCapabilityAdapters(config).map((adapter) => ({
    id: adapter.id,
    version: adapter.version,
    contentDigest: resolutionDigest("toolchain", adapter),
  }));
  return {
    profile: "myelin-toolchain/2",
    compiler: implementations.compiler,
    checker: implementations.checker,
    languageSupport: ["0.5"],
    schemas: Object.entries(RESOLUTION_SCHEMAS).map(([id, schema]) => ({
      id,
      digest: resolutionDigest("schema", schemaDocument(id, schema)),
    })).sort((a, b) => compareUtf8(a.id, b.id)),
    catalog: { id: PRESENTATION_CATALOG.id, digest: CATALOG_DIGEST },
    materializer: implementations.materializer,
    contextExtractor: implementations.contextExtractor,
    targetRuntime: implementations.targetRuntime,
    targetBackend: implementations.targetBackend,
    capabilityAdapters,
    packageLockDigest,
    dependencies: [
      ...packageDependencies,
      {
        name: `resolver-adapter/${resolver.id}`,
        version: resolver.version,
        integrity: resolver.contentDigest,
      },
    ].sort((a, b) => compareUtf8(a.name, b.name) || compareUtf8(a.version, b.version)),
    runtime: {
      id: process.release.name,
      version: process.versions.node,
      contentDigest: resolutionDigest("toolchain", {
        profile: "node-build/1",
        release: process.release,
        versions: Object.fromEntries(Object.entries(process.versions).sort(([a], [b]) => compareUtf8(a, b))),
      }),
    },
    conformanceProfile: {
      id: "myelin-rfc-0004-slice-2/1",
      digest: resolutionDigest("toolchain", { profile: "myelin-rfc-0004-slice-2/1" }),
    },
  };
}

export function implementationIdentityFromArtifacts(
  id: string,
  version: string,
  build: unknown,
  artifacts: readonly ImplementationArtifact[],
): ResolverImplementationIdentity {
  return {
    id,
    version,
    contentDigest: resolutionDigest("toolchain", {
      profile: "myelin-implementation-artifacts/1",
      build,
      artifacts: [...artifacts]
        .map((artifact) => ({ path: artifact.path, digest: rawDigest(artifact.bytes) }))
        .sort((a, b) => compareUtf8(a.path, b.path)),
    }),
  };
}

export const TOOLCHAIN_IMPLEMENTATION_MANIFEST = IMPLEMENTATION_MANIFEST;

function readToolchainImplementationIdentities(): {
  compiler: ResolverImplementationIdentity;
  checker: ResolverImplementationIdentity;
  materializer: ResolverImplementationIdentity;
  contextExtractor: ResolverImplementationIdentity;
  targetRuntime: ResolverImplementationIdentity;
  targetBackend: ResolverImplementationIdentity;
} {
  const load = (implementation: keyof typeof IMPLEMENTATION_MANIFEST.implementations): ResolverImplementationIdentity => {
    const manifest = IMPLEMENTATION_MANIFEST.implementations[implementation];
    return {
      id: manifest.id,
      version: IMPLEMENTATION_MANIFEST.version,
      contentDigest: resolutionDigest("toolchain", {
        profile: IMPLEMENTATION_MANIFEST.profile,
        build: IMPLEMENTATION_MANIFEST.build,
        artifacts: Object.entries(manifest.artifacts)
          .map(([artifactPath, digest]) => ({ path: artifactPath, digest }))
          .sort((a, b) => compareUtf8(a.path, b.path)),
      }),
    };
  };
  return {
    compiler: load("compiler"),
    checker: load("checker"),
    materializer: load("materializer"),
    contextExtractor: load("contextExtractor"),
    targetRuntime: load("targetRuntime"),
    targetBackend: load("targetBackend"),
  };
}

export function getResolutionToolchainImplementationIdentities(): {
  compiler: ResolverImplementationIdentity;
  checker: ResolverImplementationIdentity;
  materializer: ResolverImplementationIdentity;
  contextExtractor: ResolverImplementationIdentity;
  targetRuntime: ResolverImplementationIdentity;
  targetBackend: ResolverImplementationIdentity;
} {
  return readToolchainImplementationIdentities();
}

function assertWorkspaceMatchesProposal(
  snapshot: ResolutionWorkspaceSnapshot,
  proposal: ResolutionProposalV2,
): void {
  if (canonicalJson(snapshot.nodes) !== canonicalJson(proposal.context.nodes)
    || canonicalJson(snapshot.inputs) !== canonicalJson(proposal.context.inputs)) {
    throw new ArtifactError("/context", "Proposal context differs from the trusted workspace snapshot.", "MYL2213");
  }
  if (canonicalJson(snapshot.toolchain) !== canonicalJson(proposal.toolchain)) {
    throw new ArtifactError("/toolchain", "Proposal toolchain differs from the trusted workspace snapshot.", "MYL2213");
  }
  if (canonicalJson(snapshot.policyDigests) !== canonicalJson(proposal.policyDigests)) {
    throw new ArtifactError("/policyDigests", "Proposal policy digests differ from trusted configuration.", "MYL2213");
  }
  for (const intent of proposal.intents) {
    const binding = snapshot.bindings.get(intent.intentKey.authoredId);
    const decision = proposal.decisions.find((candidate) =>
      candidate.intentKey.authoredId === intent.intentKey.authoredId);
    if (!binding || !decision
      || canonicalJson(binding.roots) !== canonicalJson(intent.contextRoots)
      || canonicalJson(binding.closure) !== canonicalJson(intent.contextClosure)
      || binding.directContextDigest !== decision.directContextDigest
      || binding.transitiveContextDigest !== decision.transitiveContextDigest) {
      throw new ArtifactError("/intents", "Proposal omitted or substituted trusted context/dependency bindings.", "MYL2213");
    }
  }
}

function validateExternalInputOwners(config: MyelinConfig, ids: Set<string>): void {
  for (const id of Object.keys(config.resolution.externalInputs ?? {})) {
    if (!ids.has(id)) {
      throw new ArtifactError(`/resolution/externalInputs/${id}`,
        "External context owner is not a current intent.", "MYL2211");
    }
  }
}

function createPolicyDigests(
  project: MyelinProject,
  config: MyelinConfig,
  publicResolutionConfig: PublicConfigValue,
): PolicyDigests {
  return {
    resolution: resolutionDigest("policy", publicResolutionConfig),
    context: resolutionDigest("policy", {
      profile: "myelin-context-policy/1",
      contextProfile: "whole-source/1",
      dependencies: config.resolution.dependencies ?? {},
      policy: config.resolution.contextPolicy ?? null,
    }),
    approval: resolutionDigest("policy", {
      profile: "myelin-approval-policy/1",
      signatureProfile: "ed25519/myelin-attestation-v1",
      approvalPayload: "approval/1",
      principalCounting: "distinct-principals",
      producerIndependence: true,
      retainedDecisionsRequireFreshApproval: true,
      capabilitySensitiveRoles: ["design-reviewer", "release-reviewer", "security-reviewer"],
      exactBuildAcceptance: "slice-4-required",
    }),
    capability: resolutionDigest("capability", config.capabilities ?? null),
    redaction: resolutionDigest("policy", {
      profile: "myelin-redaction/1",
      publicConfigurationOnly: true,
      secretValuesExcluded: true,
    }),
    accessibility: resolutionDigest("policy", accessibilityProjection(project)),
    target: resolutionDigest("policy", normalizedTargets(config)),
  };
}

function authorityProjection(project: MyelinProject, config: MyelinConfig): unknown {
  const targets = normalizedTargets(config);
  const manifests = getTargetConfigs(config).map((target) => {
    const result = validateCapabilityBindings(project, config, target);
    return {
      target: { id: target.id, type: target.type },
      manifest: result.manifest ? {
        version: result.manifest.version,
        target: result.manifest.target,
        capabilities: result.manifest.capabilities,
        connectivity: result.manifest.connectivity,
      } : null,
      diagnosticCodes: result.diagnostics.map(({ code }) => code),
    };
  });
  const documentAuthority = (document: MyelinDocument) => ({
    moduleKind: document.moduleKind,
    name: document.name,
    capabilities: stripSourceMetadata(document.capabilities),
    capabilityRequirements: stripSourceMetadata(document.capabilityRequirements),
    actions: stripSourceMetadata(document.actions),
    accessibility: stripSourceMetadata(document.accessibility ?? null),
    structure: authorityStructureProjection(document.structure),
    components: document.components.map((component) => ({
      name: component.name,
      capabilityRequirements: stripSourceMetadata(component.capabilityRequirements),
      actions: stripSourceMetadata(component.actions),
      accessibility: stripSourceMetadata(component.accessibility ?? null),
      structure: authorityStructureProjection(component.structure),
    })),
  });
  return {
    profile: "myelin-authority/1",
    entry: documentAuthority(project.entry),
    reachableModules: [...project.documents.entries()]
      .filter(([modulePath]) => modulePath !== project.graph.entry)
      .sort(([a], [b]) => compareUtf8(a, b))
      .map(([modulePath, document]) => ({ modulePath, document: documentAuthority(document) })),
    capabilityConfiguration: config.capabilities ?? null,
    targets,
    manifests,
  };
}

function authorityStructureProjection(nodes: StructuralNode[]): unknown[] {
  return nodes.flatMap((node): unknown[] => {
    const children = authorityStructureProjection(node.children);
    if (node.nodeKind === "use") {
      return [{
        nodeKind: node.nodeKind,
        component: node.component,
        handlers: stripSourceMetadata(node.handlers),
        capabilities: stripSourceMetadata(node.capabilities),
        slots: node.slots.map((slot) => ({ name: slot.name, children: authorityStructureProjection(slot.children) })),
        children,
      }];
    }
    if (node.nodeKind === "condition" || node.nodeKind === "for") {
      return [{ nodeKind: node.nodeKind, semantic: stripSourceMetadata(node), children }];
    }
    if (node.nodeKind === "element") {
      const properties = node.properties.filter((property) =>
        /^(?:action|aria|consent|focus|href|label|navigation|role|route|target)$/iu.test(property.name));
      return properties.length || children.length
        ? [{ nodeKind: node.nodeKind, kind: node.kind, id: node.id, properties: stripSourceMetadata(properties), children }]
        : [];
    }
    return children.length ? [{ nodeKind: node.nodeKind, name: node.name, children }] : [];
  });
}

function accessibilityProjection(project: MyelinProject): unknown {
  return {
    entry: stripSourceMetadata(project.entry.accessibility ?? null),
    components: [...project.documents.entries()].sort(([a], [b]) => compareUtf8(a, b))
      .flatMap(([modulePath, document]) => document.components.map((component) => ({
        modulePath,
        name: component.name,
        accessibility: stripSourceMetadata(component.accessibility ?? null),
      }))),
  };
}

function stripSourceMetadata(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSourceMetadata);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key, child]) => child !== undefined
      && !["span", "idSpan", "byteRange", "operatorSpan", "fieldSpan", "calleeSpan", "expressionSpan"].includes(key))
    .map(([key, child]) => [key, stripSourceMetadata(child)]));
}

function normalizedTargets(config: MyelinConfig): PublicConfigValue[] {
  return getTargetConfigs(config).map((target) => clonePublicValue(target));
}

function clonePublicValue(value: unknown): PublicConfigValue {
  canonicalJson(value);
  return JSON.parse(JSON.stringify(value)) as PublicConfigValue;
}

function collectCapabilityAdapters(config: MyelinConfig): Array<{
  id: string;
  version: string;
  integrity: string;
  targets: string[];
}> {
  const adapters = [
    ...Object.values(config.capabilities?.bindings ?? {}).map((binding) => binding.adapter),
    ...Object.values(config.capabilities?.policy?.customClasses ?? {}).flatMap((policy) => policy.adapters),
  ];
  const unique = new Map(adapters.map((adapter) =>
    [`${adapter.id}\0${adapter.version}\0${adapter.integrity}`, adapter]));
  return [...unique.values()].sort((a, b) =>
    compareUtf8(a.id, b.id) || compareUtf8(a.version, b.version) || compareUtf8(a.integrity, b.integrity));
}

function extractPackageDependencies(value: unknown): ToolchainV2["dependencies"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const packages = (value as Record<string, unknown>).packages;
  if (!packages || typeof packages !== "object" || Array.isArray(packages)) return [];
  return Object.entries(packages as Record<string, unknown>).flatMap(([packagePath, entry]) => {
    if (!packagePath || !entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const record = entry as Record<string, unknown>;
    if (typeof record.version !== "string") return [];
    return [{
      name: packagePath,
      version: record.version,
      integrity: resolutionDigest("toolchain", {
        packagePath,
        version: record.version,
        integrity: typeof record.integrity === "string" ? record.integrity : null,
        resolved: typeof record.resolved === "string" ? record.resolved : null,
      }),
    }];
  }).sort((a, b) => compareUtf8(a.name, b.name) || compareUtf8(a.version, b.version));
}
