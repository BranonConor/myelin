import type { MyelinConfig } from "../config.js";
import { errorDiagnostic, MyelinError } from "../diagnostics.js";
import { loadProject } from "../project.js";
import type { Diagnostic, MyelinDocument, MyelinProject, ProjectGraph, SourceSpan } from "../types.js";
import { ArtifactError, canonicalJson, compareUtf8, resolutionDigest } from "./canonical.js";
import {
  identityRegistrySchema, PRESENTATION_CATALOG, sourceGraphSchema, uuidSchema,
  type IdentityRegistry, type IntentKey, type IntentRecord, type SourceGraphV2,
} from "./contracts.js";
import { artifactDiagnostic, assertDigest, intentDigest, sortArtifactDiagnostics, validateSourceGraph } from "./artifact.js";
import { parseSchema } from "./schema.js";

export function validateAuthoredIntents(document: MyelinDocument): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const intent of document.softIntents) {
    if (document.languageVersion !== "0.5") {
      if (intent.authoredId !== undefined) diagnostics.push(errorDiagnostic("MYL3018",
        "Authored intent IDs require explicit languageVersion 0.5; legacy 0.1-0.4 resolution is unchanged.", intent.idSpan));
      continue;
    }
    if (!intent.authoredId) diagnostics.push(errorDiagnostic("MYL2201",
      "V2 requires an explicit authored intent ID; no structural or ordinal fallback is permitted.", intent.span,
      'Choose and commit a unique `id name` and active registry entry. Preserve the old v1 lock separately; it conveys no approval.'));
    else if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(intent.authoredId) || seen.has(intent.authoredId)) {
      diagnostics.push(errorDiagnostic("MYL2201", "Invalid or duplicate authored intent ID.", intent.idSpan ?? intent.span));
    }
    if (intent.authoredId) seen.add(intent.authoredId);
  }
  return diagnostics;
}

export function createSourceGraphV2(graph: ProjectGraph): SourceGraphV2 {
  const result = parseSchema(sourceGraphSchema, {
    profile: "myelin-source-graph/2", entry: graph.entry,
    modules: graph.modules.map((module) => ({
      path: module.path, sourceHash: `sha256:${module.sourceHash}`,
      imports: module.imports.map((edge) => ({
        specifier: edge.specifier, resolvedPath: edge.resolvedPath,
        names: edge.names.map((name) => ({ ...name })).sort((a, b) => compareUtf8(a.imported, b.imported) || compareUtf8(a.local, b.local)),
      })).sort((a, b) => compareUtf8(a.resolvedPath, b.resolvedPath) || compareUtf8(a.specifier, b.specifier)),
    })).sort((a, b) => compareUtf8(a.path, b.path)),
  });
  validateSourceGraph(result);
  return result;
}

export function createIntentInventory(project: MyelinProject, projectId: string): IntentRecord[] {
  parseSchema(uuidSchema, projectId);
  const diagnostics = [...project.diagnostics, ...validateAuthoredIntents(project.entry)];
  if (project.entry.languageVersion !== "0.5") diagnostics.push(errorDiagnostic("MYL2201", "V2 inventory requires languageVersion 0.5."));
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) throw new MyelinError("Cannot index invalid source.", diagnostics);
  createSourceGraphV2(project.graph);
  const records = project.entry.softIntents.map((intent): IntentRecord => {
    const catalog = PRESENTATION_CATALOG.schemas.find((schema) => schema.kind === intent.kind && schema.subject === (intent.subject ?? null));
    if (!catalog) throw new ArtifactError("/intents", "No v2 catalog schema authorizes this soft subject.", "MYL2203");
    if (!intent.authoredId || !intent.byteRange) throw new ArtifactError("/intents", "Missing authored identity or UTF-8 locator.", "MYL2201");
    const record: IntentRecord = {
      intentKey: { projectId, authoredId: intent.authoredId },
      ...(catalog.kind === "feel"
        ? { kind: "feel", subject: null, schema: "presentation.palette/1" } as const
        : { kind: "prefer", subject: "typography", schema: "presentation.typography/1" } as const),
      prompt: intent.prompt, schemaDigest: catalog.digest, authorizedTokens: [...catalog.authorizedTokens],
      intentDigest: "", locator: { path: project.graph.entry, ...intent.byteRange },
      contextRoots: [], contextClosure: [],
    };
    return { ...record, intentDigest: intentDigest(record, "0.5") };
  }).sort((a, b) => compareUtf8(a.intentKey.authoredId, b.intentKey.authoredId));
  const tokens = new Set<string>();
  for (const record of records) for (const token of record.authorizedTokens) {
    if (tokens.has(token)) throw new ArtifactError("/intents", "Duplicate catalog token owner.", "MYL2202");
    tokens.add(token);
  }
  return records;
}

export interface ProjectIntentIndex {
  profile: "myelin-intent-index/1";
  projectId: string;
  entries: Array<{ entry: string; entryKey: string; sourceGraphDigest: string; intents: IntentRecord[] }>;
  locations: Array<{ intentKey: IntentKey; entry: string; span: SourceSpan; idSpan: SourceSpan }>;
  diagnostics: Diagnostic[];
}

/** Index every configured entry, not just the entry currently being built. */
export async function loadIntentIndex(config: MyelinConfig, root: string, sources?: ReadonlyMap<string, string>): Promise<ProjectIntentIndex> {
  const diagnostics: Diagnostic[] = [];
  const projectId = config.resolution.projectId ?? "";
  const result: ProjectIntentIndex = { profile: "myelin-intent-index/1", projectId, entries: [], locations: [], diagnostics };
  let registry: IdentityRegistry;
  try {
    parseSchema(uuidSchema, projectId);
    registry = parseSchema(identityRegistrySchema, config.resolution.identityRegistry);
    if (registry.projectId !== projectId) throw new ArtifactError("/resolution/identityRegistry/projectId", "Registry belongs to a different project.", "MYL2201");
  } catch (error) {
    if (!(error instanceof ArtifactError)) throw error;
    diagnostics.push({ ...artifactDiagnostic(error), code: "MYL2201",
      hint: "Pin a project UUID and versioned identity registry in trusted project configuration; commit IDs explicitly." });
    return result;
  }
  const registryIds = new Map(registry.entries.map((entry) => [entry.authoredId, entry]));
  for (const entry of registry.entries) for (const predecessor of entry.predecessors) {
    if (predecessor === entry.authoredId || registryIds.get(predecessor)?.status !== "retired") {
      diagnostics.push(errorDiagnostic("MYL2201", "Registry predecessors must name distinct retired IDs."));
    }
  }
  const ids = new Set<string>();
  const paths = new Set<string>();
  const projects = await Promise.all(config.entries.map((entry) => loadProject(entry, root, "0.5", sources)));
  for (const project of projects.sort((a, b) => compareUtf8(a.graph.entry, b.graph.entry))) {
    if (paths.has(project.graph.entry)) {
      diagnostics.push(errorDiagnostic("MYL2201", "Configured entries resolve to the same canonical application.", project.entry.span));
      continue;
    }
    paths.add(project.graph.entry);
    diagnostics.push(...project.diagnostics);
    for (const intent of project.entry.softIntents) {
      if (!intent.authoredId) continue;
      if (ids.has(intent.authoredId) || registryIds.get(intent.authoredId)?.status !== "active") {
        diagnostics.push(errorDiagnostic("MYL2201", "Duplicate, retired, or unregistered authored intent ID.", intent.idSpan ?? intent.span));
      }
      ids.add(intent.authoredId);
      if (intent.idSpan) result.locations.push({
        intentKey: { projectId, authoredId: intent.authoredId }, entry: project.graph.entry,
        span: intent.span, idSpan: intent.idSpan,
      });
    }
    try {
      const intents = createIntentInventory(project, projectId);
      result.entries.push({
        entry: project.graph.entry,
        entryKey: resolutionDigest("entry", { projectId, entry: project.graph.entry }).slice(7),
        sourceGraphDigest: resolutionDigest("source-graph", createSourceGraphV2(project.graph)), intents,
      });
    } catch (error) {
      if (error instanceof ArtifactError) diagnostics.push(artifactDiagnostic(error));
      else if (error instanceof MyelinError) diagnostics.push(...error.diagnostics);
      else throw error;
    }
  }
  for (const entry of registry.entries) {
    if (entry.status === "active" && !ids.has(entry.authoredId)) diagnostics.push(errorDiagnostic("MYL2201",
      "Active registry ID has no declaration in the configured entries; retire removed IDs explicitly."));
  }
  result.locations.sort((a, b) => compareUtf8(a.intentKey.authoredId, b.intentKey.authoredId) || compareUtf8(a.entry, b.entry));
  sortArtifactDiagnostics(diagnostics);
  return result;
}

export function checkProposalSource(
  proposal: import("./contracts.js").ResolutionProposalV2,
  project: MyelinProject,
  projectId: string,
): void {
  assertDigest(resolutionDigest("source-graph", createSourceGraphV2(project.graph)),
    resolutionDigest("source-graph", proposal.sourceGraph), "/sourceGraph");
  const actual = createIntentInventory(project, projectId);
  const withoutContext = ({ contextRoots: _roots, contextClosure: _closure, ...record }: IntentRecord) => record;
  if (canonicalJson(actual.map(withoutContext)) !== canonicalJson(proposal.intents.map(withoutContext))) {
    throw new ArtifactError("/intents", "Authored declarations, UTF-8 locators or identity do not match current source.", "MYL2201");
  }
}
