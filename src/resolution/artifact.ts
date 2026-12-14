import { errorDiagnostic, MyelinError } from "../diagnostics.js";
import { open } from "node:fs/promises";
import type { Diagnostic, ResolutionLock } from "../types.js";
import {
  ArtifactError, canonicalJson, compareUtf8, MAX_ENVELOPE_BYTES, parseStrictJson, resolutionDigest,
  type DigestDomain,
} from "./canonical.js";
import {
  CATALOG_DIGEST, PRESENTATION_CATALOG, proposalSchema, wireArtifactSchema,
  type IntentRecord, type ResolutionDecisionV2, type ResolutionProposalV2, type WireArtifact,
  type SourceGraphV2,
} from "./contracts.js";
import { parseSchema } from "./schema.js";

export type ResolutionArtifact = ResolutionLock | ResolutionProposalV2;
export interface ArtifactDiagnostic extends Diagnostic {
  reason: "artifact-schema" | "intent-identity" | "decision-coverage" | "decision-forbidden"
    | "unverifiable-provenance" | "digest-mismatch" | "legacy-artifact" | "context-unknown"
    | "context-cycle" | "signature-invalid" | "trust-boundary" | "producer-untrusted"
    | "approval-untrusted" | "quorum-insufficient" | "trust-transition-invalid" | "slice-4-required";
  phase: "schema";
  artifactPointer: string;
  expectedDigest: string | null;
  actualDigest: string | null;
  disposition: "invalid";
  dependencyPath: string[];
}

export function artifactDiagnostic(error: ArtifactError): ArtifactDiagnostic {
  const reason = error.code === "MYL2213" ? "digest-mismatch"
    : error.code === "MYL2201" ? "intent-identity"
    : error.code === "MYL2202" ? "decision-coverage"
    : error.code === "MYL2203" ? "decision-forbidden"
    : error.code === "MYL2209" ? "unverifiable-provenance"
    : error.code === "MYL2220" ? "signature-invalid"
    : error.code === "MYL2221" ? "trust-boundary"
    : error.code === "MYL2222" ? "producer-untrusted"
    : error.code === "MYL2223" ? "approval-untrusted"
    : error.code === "MYL2224" ? "quorum-insufficient"
    : error.code === "MYL2225" ? "trust-transition-invalid"
    : error.code === "MYL2229" ? "slice-4-required"
    : error.code === "MYL2211" ? "context-unknown"
    : error.code === "MYL2212" ? "context-cycle"
    : error.code === "MYL2216" ? "legacy-artifact" : "artifact-schema";
  return {
    ...errorDiagnostic(error.code, error.message), reason, phase: "schema",
    artifactPointer: error.pointer, expectedDigest: error.expectedDigest, actualDigest: error.actualDigest,
    disposition: "invalid", dependencyPath: error.dependencyPath,
  };
}

export function v2Unavailable(operation: string): Diagnostic {
  return errorDiagnostic("MYL2210",
    `Resolution artifact v2 ${operation} is unavailable at the slice-3 acceptance boundary; valid producer trust and approval quorum are not exact build acceptance.`,
    undefined, "RFC 0004 slice 4 must recompute and bind the exact BuildInput, preview, output inventory, and receipt. Do not downgrade to v1.");
}

export function refuseV2(operation: string): never {
  throw new MyelinError(`V2 ${operation} is fail-closed.`, [v2Unavailable(operation)]);
}

export function parseResolutionArtifact(input: string | Uint8Array): ResolutionArtifact {
  return validateResolutionArtifact(parseStrictJson(input));
}

export async function readResolutionArtifact(file: string): Promise<ResolutionArtifact> {
  const handle = await open(file, "r");
  try {
    if ((await handle.stat()).size > MAX_ENVELOPE_BYTES) throw new ArtifactError("", "JSON envelope exceeds 16 MiB.");
    const chunks: Buffer[] = [];
    let size = 0;
    for (;;) {
      const buffer = Buffer.alloc(65536);
      const { bytesRead } = await handle.read(buffer);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > MAX_ENVELOPE_BYTES) throw new ArtifactError("", "JSON envelope exceeds 16 MiB.");
      chunks.push(buffer.subarray(0, bytesRead));
    }
    return parseResolutionArtifact(Buffer.concat(chunks, size));
  } finally { await handle.close(); }
}

export function validateResolutionArtifact(value: unknown): ResolutionArtifact {
  canonicalJson(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ArtifactError("", "Expected artifact object.");
  if ("lockVersion" in value) {
    if ("kind" in value || "artifactVersion" in value || "attestationVersion" in value) {
      throw new ArtifactError("", "Mixed legacy and v2 discriminants.");
    }
    if (value.lockVersion !== 1) {
      throw new ArtifactError("/lockVersion", "Unknown legacy lock version; graph-only lockVersion 2 is not a v2 proposal.");
    }
    return validateLegacy(value);
  }
  const proposal = parseSchema(proposalSchema, value);
  validateProposalBindings(proposal);
  return proposal;
}

export function parseWireArtifact(input: string | Uint8Array): WireArtifact {
  const artifact = parseSchema(wireArtifactSchema, parseStrictJson(input));
  if (artifact.kind === "myelin-resolution-proposal") validateProposalBindings(artifact);
  return artifact;
}

export function serializeWireArtifact(value: WireArtifact): string {
  const artifact = parseWireArtifact(canonicalJson(value));
  return canonicalJson(artifact);
}

export function intentDigest(intent: IntentRecord, languageVersion: "0.5"): string {
  const { intentKey, kind, subject, prompt, schema, schemaDigest, authorizedTokens } = intent;
  return resolutionDigest("intent", {
    intentKey, languageVersion, kind, subject, prompt,
    catalog: { id: PRESENTATION_CATALOG.id, digest: CATALOG_DIGEST },
    schema, schemaDigest, authorizedTokens,
  });
}

export function decisionDigest(decision: ResolutionDecisionV2): string {
  const { rationale: _rationale, lineage: _lineage, ...binding } = decision;
  return resolutionDigest("decision", binding);
}

export function assertDigest(expected: string, actual: string, pointer: string): void {
  if (expected !== actual) throw new ArtifactError(pointer, "Digest mismatch.", "MYL2213", expected, actual);
}

export function assertArtifactDigest(domain: DigestDomain, artifact: unknown, expected: string): void {
  assertDigest(expected, resolutionDigest(domain, artifact), "");
}

export function validateSourceGraph(graph: SourceGraphV2): void {
  const modules = new Map(graph.modules.map((module) => [module.path, module]));
  const casePaths = new Set<string>();
  let edges = 0;
  for (const [i, module] of graph.modules.entries()) {
    if (casePaths.has(module.path.toLowerCase())) throw new ArtifactError(`/sourceGraph/modules/${i}/path`, "Case-colliding module paths.");
    casePaths.add(module.path.toLowerCase());
    edges += module.imports.length;
    if (edges > 1000000) throw new ArtifactError("/sourceGraph/modules", "Graph edge limit exceeded.");
    for (const edge of module.imports) {
      if (!modules.has(edge.resolvedPath)) throw new ArtifactError(`/sourceGraph/modules/${i}/imports`, "Missing imported module.");
    }
  }
  const state = new Map<string, "visiting" | "done">();
  const stack: Array<{ path: string; exit: boolean }> = [{ path: graph.entry, exit: false }];
  while (stack.length) {
    const item = stack.pop()!;
    if (item.exit) { state.set(item.path, "done"); continue; }
    if (state.get(item.path) === "done") continue;
    if (state.get(item.path) === "visiting") throw new ArtifactError("/sourceGraph", "Cyclic source graph.");
    const module = modules.get(item.path);
    if (!module) throw new ArtifactError("/sourceGraph/entry", "Entry missing from source graph.");
    state.set(item.path, "visiting");
    stack.push({ path: item.path, exit: true });
    for (const edge of [...module.imports].reverse()) stack.push({ path: edge.resolvedPath, exit: false });
  }
  if (state.size !== modules.size) throw new ArtifactError("/sourceGraph/modules", "Unreachable source module.");
}

function validateProposalBindings(proposal: ResolutionProposalV2): void {
  validateSourceGraph(proposal.sourceGraph);
  if (proposal.entry !== proposal.sourceGraph.entry) throw new ArtifactError("/entry", "Entry differs from source graph.");
  assertDigest(CATALOG_DIGEST, proposal.catalog.digest, "/catalog/digest");
  const ids = new Set<string>();
  const tokens = new Set<string>();
  for (const [index, intent] of proposal.intents.entries()) {
    const pointer = `/intents/${index}`;
    if (intent.intentKey.projectId !== proposal.projectId || ids.has(intent.intentKey.authoredId)) {
      throw new ArtifactError(`${pointer}/intentKey`, "Duplicate or foreign intent identity.", "MYL2201");
    }
    ids.add(intent.intentKey.authoredId);
    if (intent.locator.path !== proposal.entry || intent.locator.endOffset < intent.locator.startOffset) {
      throw new ArtifactError(`${pointer}/locator`, "Intent locator must belong to the entry and have ordered byte offsets.");
    }
    const schema = PRESENTATION_CATALOG.schemas.find((schema) => schema.id === intent.schema)!;
    if (schema.kind !== intent.kind || schema.subject !== intent.subject
      || canonicalJson(schema.authorizedTokens) !== canonicalJson(intent.authorizedTokens)) {
      throw new ArtifactError(pointer, "Intent authorization differs from its catalog schema.", "MYL2203");
    }
    assertDigest(schema.digest, intent.schemaDigest, `${pointer}/schemaDigest`);
    assertDigest(intentDigest(intent, proposal.languageVersion), intent.intentDigest, `${pointer}/intentDigest`);
    for (const token of intent.authorizedTokens) {
      if (tokens.has(token)) throw new ArtifactError(`${pointer}/authorizedTokens`, "Duplicate token owner.", "MYL2202");
      tokens.add(token);
    }
  }
  if (proposal.decisions.length !== proposal.intents.length) throw new ArtifactError("/decisions", "Incomplete decision coverage.", "MYL2202");
  for (const [index, decision] of proposal.decisions.entries()) {
    const intent = proposal.intents[index]!;
    const pointer = `/decisions/${index}`;
    if (canonicalJson(decision.intentKey) !== canonicalJson(intent.intentKey)) throw new ArtifactError(`${pointer}/intentKey`, "Decision does not cover the expected intent.", "MYL2202");
    assertDigest(intent.intentDigest, decision.intentDigest, `${pointer}/intentDigest`);
    assertDigest(intent.schemaDigest, decision.schemaDigest, `${pointer}/schemaDigest`);
    if (decision.schema !== intent.schema) throw new ArtifactError(`${pointer}/schema`, "Decision schema differs from intent.");
    if (Buffer.byteLength(decision.rationale) > 4096) throw new ArtifactError(`${pointer}/rationale`, "Rationale exceeds 4096 UTF-8 bytes.");
  }
  let edges = 0;
  const contextNodes = new Map(proposal.context.nodes.map((node) => [node.key, node]));
  for (const [index, node] of proposal.context.nodes.entries()) {
    edges += node.dependencies.length;
    if (edges > 1000000) throw new ArtifactError("/context/nodes", "Context edge limit exceeded.");
    for (const dependency of node.dependencies) {
      if (!contextNodes.has(dependency)) {
        throw new ArtifactError(`/context/nodes/${index}/dependencies`, "Unknown context dependency.", "MYL2211",
          null, null, [node.key, dependency]);
      }
    }
  }
  const inputKeys = proposal.context.inputs.map((input) => input.key);
  const nodeKeys = proposal.context.nodes.map((node) => node.key);
  if (canonicalJson(inputKeys) !== canonicalJson(nodeKeys)
    || proposal.context.inputs.some((input, index) => input.digest !== proposal.context.nodes[index]!.payloadDigest)) {
    throw new ArtifactError("/context/inputs", "Context payload inventory must exactly cover node payload digests.", "MYL2213");
  }
  const contextBinding = (roots: string[], pointer: string) => {
    const closure = new Set<string>();
    const visit = (key: string, path: string[]): void => {
      const node = contextNodes.get(key);
      if (!node) throw new ArtifactError(pointer, "Unknown context root.", "MYL2211", null, null, [...path, key]);
      if (path.includes(key)) throw new ArtifactError(pointer, `Context dependency cycle: ${[...path, key].join(" -> ")}.`, "MYL2212",
        null, null, [...path, key]);
      if (closure.has(key)) return;
      closure.add(key);
      for (const dependency of node.dependencies) visit(dependency, [...path, key]);
    };
    for (const root of roots) visit(root, []);
    const sortedClosure = [...closure].sort(compareUtf8);
    const bindings = (keys: string[]) => keys.map((key) => ({
      key, nodeDigest: resolutionDigest("context-node", contextNodes.get(key)!),
    }));
    return {
      closure: sortedClosure,
      direct: resolutionDigest("context-direct", bindings(roots)),
      transitive: resolutionDigest("context-transitive", bindings(sortedClosure)),
    };
  };
  for (const [index, intent] of proposal.intents.entries()) {
    const binding = contextBinding(intent.contextRoots, `/intents/${index}/contextRoots`);
    if (canonicalJson(binding.closure) !== canonicalJson(intent.contextClosure)) {
      throw new ArtifactError(`/intents/${index}/contextClosure`, "Context closure does not match the dependency graph.", "MYL2213");
    }
    assertDigest(binding.direct, proposal.decisions[index]!.directContextDigest, `/decisions/${index}/directContextDigest`);
    assertDigest(binding.transitive, proposal.decisions[index]!.transitiveContextDigest, `/decisions/${index}/transitiveContextDigest`);
  }
  const decisions = new Map(proposal.decisions.map((decision) => [decisionDigest(decision), decision]));
  const produced = new Set<string>();
  for (const [index, invocation] of proposal.provenance.entries()) {
    for (const digest of invocation.outputDecisionDigests) {
      if (!decisions.has(digest)) throw new ArtifactError(`/provenance/${index}/outputDecisionDigests`,
        "Output decision digest does not match an embedded decision.", "MYL2213");
      if (produced.has(digest)) throw new ArtifactError(`/provenance/${index}/outputDecisionDigests`, "Decision has multiple producing invocations.", "MYL2202");
      produced.add(digest);
    }
    for (const origin of invocation.retainedOrigins) {
      if (!decisions.has(origin.decisionDigest)) throw new ArtifactError(`/provenance/${index}/retainedOrigins`,
        "Retained decision digest does not match an embedded decision.", "MYL2213");
      produced.add(origin.decisionDigest);
    }
  }
  if ([...decisions.keys()].some((digest) => !produced.has(digest))) {
    throw new ArtifactError("/provenance", "Missing producing invocation or retained-origin reference.", "MYL2209");
  }
  // Context equivalence, observed provenance and trust are deliberately not asserted here.
}

function validateLegacy(value: object): ResolutionLock {
  const record = value as Record<string, unknown>;
  const closed = (input: Record<string, unknown>, fields: string[], pointer: string): void => {
    for (const key of Object.keys(input)) if (!fields.includes(key)) throw new ArtifactError(`${pointer}/${key}`, "Unknown legacy field.");
  };
  closed(record, ["lockVersion", "sourceFile", "sourceHash", "resolver", "decisions"], "");
  const resolver = record.resolver;
  if (typeof record.sourceFile !== "string" || typeof record.sourceHash !== "string"
    || !resolver || typeof resolver !== "object" || Array.isArray(resolver)
    || !("id" in resolver) || typeof resolver.id !== "string"
    || !("version" in resolver) || typeof resolver.version !== "string" || !Array.isArray(record.decisions)) {
    throw new ArtifactError("", "Malformed v1 resolution lock.");
  }
  closed(resolver as Record<string, unknown>, ["id", "version"], "/resolver");
  const ids = new Set<string>();
  const decisions = record.decisions.map((input: unknown, index): ResolutionLock["decisions"][number] => {
    const pointer = `/decisions/${index}`;
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new ArtifactError(pointer, "Malformed v1 decision.");
    const decision = input as Record<string, unknown>;
    closed(decision, ["softIntentId", "kind", "prompt", "values", "rationale"], pointer);
    if (typeof decision.softIntentId !== "string" || (decision.kind !== "feel" && decision.kind !== "prefer")
      || typeof decision.prompt !== "string" || !decision.values || typeof decision.values !== "object" || Array.isArray(decision.values)
      || (decision.rationale !== undefined && typeof decision.rationale !== "string")) {
      throw new ArtifactError(pointer, "Malformed v1 decision.");
    }
    if (ids.has(decision.softIntentId)) throw new ArtifactError(`${pointer}/softIntentId`, "Duplicate legacy decision.", "MYL2202");
    ids.add(decision.softIntentId);
    const values: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(decision.values)) {
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        throw new ArtifactError(`${pointer}/values`, "Expected v1 literal value.");
      }
      Object.defineProperty(values, key, { value, enumerable: true, writable: true });
    }
    return { softIntentId: decision.softIntentId, kind: decision.kind, prompt: decision.prompt, values,
      ...(typeof decision.rationale === "string" ? { rationale: decision.rationale } : {}) };
  });
  return { lockVersion: 1, sourceFile: record.sourceFile, sourceHash: record.sourceHash,
    resolver: { id: resolver.id, version: resolver.version }, decisions };
}

export function sortArtifactDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  return diagnostics.sort((a, b) => compareUtf8(a.span?.start.file ?? "", b.span?.start.file ?? "")
    || (a.span?.start.offset ?? 0) - (b.span?.start.offset ?? 0) || compareUtf8(a.code, b.code)
    || compareUtf8(a.message, b.message));
}
