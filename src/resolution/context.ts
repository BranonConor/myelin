import { readFile } from "node:fs/promises";
import path from "node:path";
import { validateCapabilityBindings } from "../capability-checker.js";
import { getTargetConfigs, type MyelinConfig, type PublicConfigValue } from "../config.js";
import type { MyelinDocument, MyelinProject } from "../types.js";
import { ArtifactError, canonicalJson, compareUtf8, rawDigest, resolutionDigest } from "./canonical.js";
import {
  CATALOG_DIGEST,
  PRESENTATION_CATALOG,
  type ContextNodeV1,
  type IntentRecord,
  type ResolutionDecisionV2,
  type ToolchainV2,
} from "./contracts.js";
import { decisionDigest } from "./artifact.js";

export interface ContextInputV1 {
  key: string;
  encoding: "raw" | "jcs";
  digest: string;
  mediaType: string;
  storageId: string;
}

export interface IntentContextBinding {
  intentKey: IntentRecord["intentKey"];
  roots: string[];
  closure: string[];
  directContextDigest: string;
  transitiveContextDigest: string;
  dependencyIntentIds: string[];
}

export interface ResolutionContextSnapshot {
  profile: "conservative/1";
  nodes: ContextNodeV1[];
  inputs: ContextInputV1[];
  bindings: IntentContextBinding[];
  policyDigests: {
    resolution: string;
    context: string;
    approval: string;
    capability: string;
    redaction: string;
    accessibility: string;
    target: string;
  };
  toolchain: ToolchainV2;
  authorityDigest: string;
}

export interface ContextSnapshotOptions {
  previousDecisions?: ReadonlyMap<string, ResolutionDecisionV2>;
  generatedDecisions?: ReadonlyMap<string, ResolutionDecisionV2>;
  allowMissingDecisions?: boolean;
}

const CONTEXT_EXTRACTOR_VERSION = "2";
const IMPLEMENTATION_VERSION = "0.1.0";

export async function createResolutionContextSnapshot(
  project: MyelinProject,
  config: MyelinConfig,
  root: string,
  intents: IntentRecord[],
  options: ContextSnapshotOptions = {},
): Promise<ResolutionContextSnapshot> {
  const projectId = config.resolution.projectId;
  if (!projectId) throw new ArtifactError("/projectId", "V2 context requires a project identity.", "MYL2201");
  const intentIds = new Set(intents.map((intent) => intent.intentKey.authoredId));
  const dependencies = normalizeDependencies(config, intentIds);
  const policyDigests = createPolicyDigests(project, config);
  const toolchain = await createToolchain(config, root);
  const nodes = new Map<string, ContextNodeV1>();
  const inputs = new Map<string, ContextInputV1>();

  const addStructured = (key: string, kind: ContextNodeV1["kind"], value: unknown, nodeDependencies: string[] = []): void => {
    const digest = resolutionDigest("context-node", value);
    nodes.set(key, { key, kind, payloadDigest: digest, dependencies: [...nodeDependencies].sort(compareUtf8) });
    inputs.set(key, { key, encoding: "jcs", digest, mediaType: "application/json", storageId: `snapshot:${key}` });
  };
  const addRaw = (key: string, kind: ContextNodeV1["kind"], bytes: Uint8Array, nodeDependencies: string[] = []): void => {
    const digest = rawDigest(bytes);
    nodes.set(key, { key, kind, payloadDigest: digest, dependencies: [...nodeDependencies].sort(compareUtf8) });
    inputs.set(key, { key, encoding: "raw", digest, mediaType: "text/plain", storageId: `snapshot:${key}` });
  };

  addStructured("strict:entry", "strict-source", {
    profile: "myelin-strict-ast/1",
    document: strictDocumentProjection(project.entry),
  });
  const importedKeys: string[] = [];
  for (const module of project.graph.modules) {
    if (module.path === project.graph.entry) continue;
    const key = `import:${rawDigest(Buffer.from(module.path)).slice(7, 23)}`;
    importedKeys.push(key);
    const bytes = await readFile(path.resolve(root, module.path));
    addRaw(key, "imported-source", bytes);
    addStructured(`${key}:edge`, "imported-source", {
      profile: "myelin-import-context/1",
      module,
    }, [key]);
    importedKeys.push(`${key}:edge`);
  }
  addStructured("catalog:presentation", "schema", PRESENTATION_CATALOG);
  for (const schema of PRESENTATION_CATALOG.schemas) {
    addStructured(`schema:${schema.id.replaceAll("/", ":")}`, "schema", schema);
  }
  addStructured("policy:resolution", "policy", {
    profile: "myelin-resolution-policy/1",
    resolution: publicResolutionConfig(config),
  });
  addStructured("policy:context", "policy", {
    profile: "myelin-context-policy/1",
    policy: config.resolution.context?.policy ?? null,
    dependencies: Object.fromEntries([...dependencies].sort(([a], [b]) => compareUtf8(a, b))),
  });
  addStructured("toolchain:resolution", "toolchain", toolchain);
  const authority = authorityProjection(project, config);
  const authorityDigest = resolutionDigest("authority", authority);
  nodes.set("authority:entry", {
    key: "authority:entry", kind: "authority", payloadDigest: authorityDigest, dependencies: [],
  });
  inputs.set("authority:entry", {
    key: "authority:entry", encoding: "jcs", digest: authorityDigest,
    mediaType: "application/json", storageId: "snapshot:authority:entry",
  });

  for (const intent of intents) {
    for (const external of config.resolution.context?.externalInputs?.[intent.intentKey.authoredId] ?? []) {
      if (!/^sha256:[0-9a-f]{64}$/u.test(external.digest)) {
        throw new ArtifactError("/resolution/context/externalInputs", "External context must use a pinned sha256 digest.", "MYL2215");
      }
      const key = `external:${intent.intentKey.authoredId}:${external.id}`;
      nodes.set(key, { key, kind: "external-context", payloadDigest: external.digest, dependencies: [] });
      inputs.set(key, { key, encoding: external.encoding, digest: external.digest,
        mediaType: external.mediaType, storageId: external.storageId });
    }
  }

  const decisionNodeKey = (authoredId: string): string => `decision:${authoredId}`;
  for (const intent of intents) {
    const authoredId = intent.intentKey.authoredId;
    for (const dependencyId of dependencies.get(authoredId) ?? []) {
      const decision = options.generatedDecisions?.get(dependencyId) ?? options.previousDecisions?.get(dependencyId);
      if (!decision) {
        if (!options.allowMissingDecisions) {
          throw new ArtifactError(`/resolution/context/dependencies/${authoredId}`,
            "Decision dependency has no bounded predecessor decision.", "MYL2215");
        }
        addStructured(decisionNodeKey(dependencyId), "decision", {
          profile: "myelin-unresolved-decision-context/1",
          authoredId: dependencyId,
        });
        continue;
      }
      addStructured(decisionNodeKey(dependencyId), "decision", {
        profile: "myelin-decision-context/1",
        intentKey: decision.intentKey,
        decisionDigest: decisionDigest(decision),
        transitiveContextDigest: decision.transitiveContextDigest,
      });
    }
  }

  validateContextGraph([...nodes.values()]);
  const bindings = intents.map((intent): IntentContextBinding => {
    const authoredId = intent.intentKey.authoredId;
    const roots = [
      "strict:entry",
      ...importedKeys,
      "catalog:presentation",
      `schema:${intent.schema.replaceAll("/", ":")}`,
      "policy:resolution",
      "policy:context",
      "toolchain:resolution",
      "authority:entry",
      ...(config.resolution.context?.externalInputs?.[authoredId] ?? []).map((input) => `external:${authoredId}:${input.id}`),
      ...(dependencies.get(authoredId) ?? []).map(decisionNodeKey),
    ].sort(compareUtf8);
    const closure = contextClosure(roots, nodes);
    return {
      intentKey: intent.intentKey,
      roots,
      closure,
      directContextDigest: contextDigest("context-direct", roots, nodes),
      transitiveContextDigest: contextDigest("context-transitive", closure, nodes),
      dependencyIntentIds: [...dependencies.get(authoredId) ?? []],
    };
  });
  return {
    profile: "conservative/1",
    nodes: [...nodes.values()].sort((a, b) => compareUtf8(a.key, b.key)),
    inputs: [...inputs.values()].sort((a, b) => compareUtf8(a.key, b.key)),
    bindings,
    policyDigests,
    toolchain,
    authorityDigest,
  };
}

export function validateContextGraph(nodes: ContextNodeV1[]): void {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  if (byKey.size !== nodes.length) throw new ArtifactError("/context/nodes", "Duplicate context node key.", "MYL2202");
  const state = new Map<string, "visiting" | "done">();
  const visit = (key: string, path: string[]): void => {
    const node = byKey.get(key);
    if (!node) throw new ArtifactError("/context/nodes", `Unknown context dependency in ${path.join(" -> ")}.`, "MYL2205");
    if (state.get(key) === "done") return;
    if (state.get(key) === "visiting") {
      throw new ArtifactError("/context/nodes", `Context dependency cycle: ${[...path, key].join(" -> ")}.`, "MYL2205");
    }
    state.set(key, "visiting");
    for (const dependency of node.dependencies) visit(dependency, [...path, key]);
    state.set(key, "done");
  };
  for (const key of [...byKey.keys()].sort(compareUtf8)) visit(key, []);
}

export function contextNodeDigest(node: ContextNodeV1): string {
  return resolutionDigest("context-node", node);
}

function contextDigest(
  domain: "context-direct" | "context-transitive",
  keys: string[],
  nodes: ReadonlyMap<string, ContextNodeV1>,
): string {
  return resolutionDigest(domain, keys.map((key) => ({ key, nodeDigest: contextNodeDigest(nodes.get(key)!) })));
}

function contextClosure(roots: string[], nodes: ReadonlyMap<string, ContextNodeV1>): string[] {
  const closure = new Set<string>();
  const visit = (key: string): void => {
    if (closure.has(key)) return;
    const node = nodes.get(key);
    if (!node) throw new ArtifactError("/context/nodes", "Unknown context dependency.", "MYL2205");
    closure.add(key);
    for (const dependency of node.dependencies) visit(dependency);
  };
  for (const root of roots) visit(root);
  return [...closure].sort(compareUtf8);
}

function normalizeDependencies(config: MyelinConfig, intentIds: Set<string>): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const [intentId, values] of Object.entries(config.resolution.context?.dependencies ?? {}).sort(([a], [b]) => compareUtf8(a, b))) {
    if (!intentIds.has(intentId)) {
      throw new ArtifactError(`/resolution/context/dependencies/${intentId}`, "Unknown dependent intent ID.", "MYL2205");
    }
    const unique = [...new Set(values)].sort(compareUtf8);
    if (unique.length !== values.length || unique.some((value) => !intentIds.has(value) || value === intentId)) {
      throw new ArtifactError(`/resolution/context/dependencies/${intentId}`, "Decision dependencies must be unique known distinct intent IDs.", "MYL2205");
    }
    result.set(intentId, unique);
  }
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (id: string, chain: string[]): void => {
    if (done.has(id)) return;
    if (visiting.has(id)) throw new ArtifactError(`/resolution/context/dependencies/${id}`,
      `Intent dependency cycle: ${[...chain, id].join(" -> ")}.`, "MYL2205");
    visiting.add(id);
    for (const dependency of result.get(id) ?? []) visit(dependency, [...chain, id]);
    visiting.delete(id);
    done.add(id);
  };
  for (const id of [...intentIds].sort(compareUtf8)) visit(id, []);
  return result;
}

function strictDocumentProjection(document: MyelinDocument): unknown {
  const {
    softIntents: _softIntents,
    sourceHash: _sourceHash,
    sourceFile: _sourceFile,
    project: _project,
    span: _span,
    imports: _imports,
    ...strict
  } = document;
  return stripSourceMetadata(strict);
}

function stripSourceMetadata(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSourceMetadata);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key, child]) => child !== undefined
      && !["span", "idSpan", "byteRange", "operatorSpan", "fieldSpan", "calleeSpan", "expressionSpan"].includes(key))
    .map(([key, child]) => [key, stripSourceMetadata(child)]));
}

function authorityProjection(project: MyelinProject, config: MyelinConfig): unknown {
  const targets = getTargetConfigs(config).map(({ outDir: _outDir, ...target }) => target);
  const manifests = targets.map((target) => {
    const result = validateCapabilityBindings(project, config, { ...target, outDir: "." });
    return { target: { id: target.id, type: target.type }, manifest: result.manifest ? {
      version: result.manifest.version,
      target: result.manifest.target,
      capabilities: result.manifest.capabilities,
      connectivity: result.manifest.connectivity,
    } : null,
      diagnosticCodes: result.diagnostics.map(({ code }) => code) };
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
    semantic: documentAuthority(project.entry),
    reachableModules: [...project.documents.entries()]
      .filter(([modulePath]) => modulePath !== project.graph.entry)
      .sort(([a], [b]) => compareUtf8(a, b))
      .map(([modulePath, document]) => ({ modulePath, document: documentAuthority(document) })),
    capabilityConfiguration: config.capabilities ?? null,
    targets,
    manifests,
  };
}

function authorityStructureProjection(nodes: MyelinDocument["structure"]): unknown[] {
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
      const sensitiveProperties = node.properties.filter((property) =>
        /^(?:action|aria|consent|focus|href|label|navigation|role|route|target)$/iu.test(property.name));
      if (sensitiveProperties.length || children.length) {
        return [{ nodeKind: node.nodeKind, kind: node.kind, id: node.id,
          properties: stripSourceMetadata(sensitiveProperties), children }];
      }
      return [];
    }
    return children.length ? [{ nodeKind: node.nodeKind, name: node.name, children }] : [];
  });
}

function createPolicyDigests(project: MyelinProject, config: MyelinConfig): ResolutionContextSnapshot["policyDigests"] {
  return {
    resolution: resolutionDigest("policy", publicResolutionConfig(config)),
    context: resolutionDigest("policy", config.resolution.context ?? null),
    approval: resolutionDigest("policy", { profile: "slice-2-unapproved/1" }),
    capability: resolutionDigest("capability", config.capabilities ?? null),
    redaction: resolutionDigest("policy", {
      profile: "myelin-redaction/1",
      secretValuesExcluded: true,
      capabilityPolicy: config.capabilities?.policy ?? null,
    }),
    accessibility: resolutionDigest("policy", {
      entry: stripSourceMetadata(project.entry.accessibility ?? null),
      components: project.entry.components.map((component) => ({
        name: component.name,
        accessibility: stripSourceMetadata(component.accessibility ?? null),
      })),
    }),
    target: resolutionDigest("policy", getTargetConfigs(config).map(({ outDir: _outDir, ...target }) => target)),
  };
}

function publicResolutionConfig(config: MyelinConfig): PublicConfigValue {
  return {
    artifactVersion: config.resolution.artifactVersion ?? null,
    projectId: config.resolution.projectId ?? null,
    identityRegistry: config.resolution.identityRegistry as unknown as PublicConfigValue ?? null,
    provider: {
      adapter: config.resolution.provider.adapter,
      module: config.resolution.provider.module ?? null,
      options: sanitizePublicValue(config.resolution.provider.options ?? null),
    },
    harness: { mode: config.resolution.harness.mode, command: config.resolution.harness.command ?? null },
  };
}

function sanitizePublicValue(value: unknown): PublicConfigValue {
  canonicalJson(value);
  return value as PublicConfigValue;
}

async function createToolchain(config: MyelinConfig, root: string): Promise<ToolchainV2> {
  let packageLockDigest = rawDigest(Buffer.from(""));
  try { packageLockDigest = rawDigest(await readFile(path.resolve(root, "package-lock.json"))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const impl = (id: string, content: unknown) => ({
    id,
    version: IMPLEMENTATION_VERSION,
    contentDigest: resolutionDigest("toolchain", content),
  });
  return {
    profile: "myelin-toolchain/2",
    compiler: impl("myelin.compiler", { version: IMPLEMENTATION_VERSION }),
    checker: impl("myelin.checker", { version: IMPLEMENTATION_VERSION }),
    languageSupport: ["0.5"],
    schemas: PRESENTATION_CATALOG.schemas.map((schema) => ({ id: schema.id, digest: schema.digest })),
    catalog: { id: PRESENTATION_CATALOG.id, digest: CATALOG_DIGEST },
    materializer: impl("myelin.presentation-materializer", PRESENTATION_CATALOG),
    contextExtractor: impl("myelin.context-extractor", { profile: "conservative/1", version: CONTEXT_EXTRACTOR_VERSION }),
    targetRuntime: impl("myelin.runtime", { target: "vanilla" }),
    targetBackend: impl("myelin.vanilla", getTargetConfigs(config).map(({ outDir: _outDir, ...target }) => target)),
    capabilityAdapters: Object.values(config.capabilities?.bindings ?? {})
      .map((binding) => impl(binding.adapter.id, binding.adapter))
      .sort((a, b) => compareUtf8(a.id, b.id)),
    packageLockDigest,
    dependencies: [],
    runtime: impl("node", { major: Number(process.versions.node.split(".")[0]) }),
    conformanceProfile: {
      id: "resolution-slice-2/1",
      digest: resolutionDigest("toolchain", { profile: "resolution-slice-2/1" }),
    },
  };
}
