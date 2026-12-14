import type { MyelinConfig } from "../config.js";
import type { Literal, MyelinProject } from "../types.js";
import { ArtifactError, canonicalJson, compareUtf8, rawDigest, resolutionDigest } from "./canonical.js";
import {
  CATALOG_DIGEST,
  PRESENTATION_CATALOG,
  RESOLUTION_SCHEMAS,
  decisionSchema,
  type IntentRecord,
  type ProvenanceV1,
  type ResolutionDecisionV2,
  type ResolutionProposalV2,
  type ToolchainV2,
} from "./contracts.js";
import { decisionDigest, validateResolutionArtifact } from "./artifact.js";
import { createIntentInventory, createSourceGraphV2 } from "./identity.js";
import { bindContext, createContextState, type ContextBuildOptions } from "./context.js";
import { parseSchema, schemaDocument } from "./schema.js";

type PaletteDecision = Extract<ResolutionDecisionV2, { schema: "presentation.palette/1" }>;
type TypographyDecision = Extract<ResolutionDecisionV2, { schema: "presentation.typography/1" }>;
export type ResolutionCandidateV2 =
  | { schema: PaletteDecision["schema"]; values: PaletteDecision["values"]; rationale: string }
  | { schema: TypographyDecision["schema"]; values: TypographyDecision["values"]; rationale: string };

export interface ResolutionRequestV2 {
  profile: "myelin-resolution-request/2";
  intent: IntentRecord;
  directContextDigest: string;
  transitiveContextDigest: string;
  allowedReads: string[];
}

export interface ResolutionResolverV2 {
  readonly id: string;
  readonly version: string;
  readonly contentDigest: string;
  readonly deterministic: boolean;
  readonly model?: ModelProvenance;
  readonly timestamps?: { startedAt: string; endedAt: string };
  resolve(request: ResolutionRequestV2): Promise<ResolutionCandidateV2>;
}

export interface ModelProvenance {
  provider: string;
  modelId: string;
  revision: string;
  apiContractVersion: string;
}

export interface ProposalGenerationOptions {
  dependencies?: ContextBuildOptions["dependencies"];
  policyInputs?: ContextBuildOptions["policyInputs"];
  toolchain?: ToolchainV2;
  previous?: ResolutionProposalV2;
  verifyRetentionOrigin?: (proposal: ResolutionProposalV2) => boolean;
  initiatingActor?: string;
  producerPrincipal?: string;
  model?: ModelProvenance;
  timestamps?: { startedAt: string; endedAt: string };
  sensitiveValues?: readonly string[];
}

export interface MaterializedDecisionValue {
  token: string;
  proposed: Literal;
  effective: Literal;
  overridden: boolean;
  intentKey: ResolutionDecisionV2["intentKey"];
}

export interface MaterializedResolutionV2 {
  tokens: Record<string, Literal>;
  decisions: MaterializedDecisionValue[];
}

export async function generateResolutionProposalV2(
  project: MyelinProject,
  config: MyelinConfig,
  resolver: ResolutionResolverV2,
  options: ProposalGenerationOptions = {},
): Promise<ResolutionProposalV2> {
  if (project.entry.languageVersion !== "0.5" || config.resolution.artifactVersion !== 2 || !config.resolution.projectId) {
    throw new ArtifactError("", "V2 proposal generation requires languageVersion 0.5 and artifactVersion 2.", "MYL2200");
  }
  const intents = createIntentInventory(project, config.resolution.projectId);
  const toolchain = options.toolchain ?? createDefaultToolchain(resolver);
  const model = options.model ?? resolver.model;
  if (!resolver.deterministic && !model) {
    throw new ArtifactError("/provenance/model", "Real resolver adapters require an immutable model provenance contract.", "MYL2209");
  }
  const context = createContextState(project, config, intents, {
    dependencies: options.dependencies,
    policyInputs: options.policyInputs,
    toolchain,
  });
  const decisions = new Map<string, ResolutionDecisionV2>();
  const previous = validRetentionOrigin(options.previous, options.verifyRetentionOrigin);
  const previousDigest = previous ? resolutionDigest("proposal", previous) : undefined;
  const previousDecisions = new Map(previous?.decisions.map((decision) =>
    [decision.intentKey.authoredId, decision]) ?? []);
  const generated: ResolutionDecisionV2[] = [];
  const retained: Array<{ proposalDigest: string; invocationId: string; decisionDigest: string }> = [];

  for (const id of context.graph.order) {
    const intent = intents.find((candidate) => candidate.intentKey.authoredId === id)!;
    const dependencyRoots = (context.graph.dependencies.get(id) ?? []).map((dependency) => {
      const decision = decisions.get(dependency);
      const binding = context.bindings.get(dependency);
      if (!decision || !binding) throw new ArtifactError(`/dependencies/${id}`, "Dependency decision is unavailable.", "MYL2211");
      const key = `decision:${dependency}`;
      context.nodes.set(key, {
        key,
        kind: "decision",
        payloadDigest: resolutionDigest("decision", {
          intentKey: decision.intentKey,
          decisionDigest: decisionDigest(decision),
          transitiveContextDigest: binding.transitiveContextDigest,
        }),
        dependencies: binding.closure,
      });
      return key;
    });
    const roots = [...context.commonRoots, context.schemaRoots.get(intent.schema)!, ...dependencyRoots].sort(compareUtf8);
    const binding = bindContext(roots, context.nodes);
    context.bindings.set(id, binding);
    const old = previousDecisions.get(id);
    let decision: ResolutionDecisionV2;
    if (previous && previousDigest && old
      && old.intentDigest === intent.intentDigest
      && old.schema === intent.schema
      && old.schemaDigest === intent.schemaDigest
      && old.directContextDigest === binding.directContextDigest
      && old.transitiveContextDigest === binding.transitiveContextDigest) {
      decision = parseSchema(decisionSchema, {
        ...old,
        lineage: [...old.lineage, {
          proposalDigest: previousDigest,
          decisionDigest: decisionDigest(old),
          reason: "retained" as const,
        }].sort((a, b) => compareUtf8(canonicalJson(a), canonicalJson(b))),
      });
      const origin = previous.provenance.find((entry) =>
        entry.outputDecisionDigests.includes(decisionDigest(old))
        || entry.retainedOrigins.some((candidate) => candidate.decisionDigest === decisionDigest(old)));
      if (!origin) throw new ArtifactError("/provenance", "Retained decision has no origin invocation.", "MYL2209");
      retained.push({ proposalDigest: previousDigest, invocationId: origin.invocationId, decisionDigest: decisionDigest(decision) });
    } else {
      const candidate = await resolver.resolve({
        profile: "myelin-resolution-request/2",
        intent: { ...intent, contextRoots: binding.roots, contextClosure: binding.closure },
        directContextDigest: binding.directContextDigest,
        transitiveContextDigest: binding.transitiveContextDigest,
        allowedReads: binding.closure,
      });
      if (candidate.schema !== intent.schema) {
        throw new ArtifactError(`/decisions/${id}/schema`, "Resolver returned a schema not authorized by the intent.", "MYL2203");
      }
      rejectSensitiveRationale(candidate.rationale, options.sensitiveValues);
      decision = parseSchema(decisionSchema, {
        intentKey: intent.intentKey,
        intentDigest: intent.intentDigest,
        directContextDigest: binding.directContextDigest,
        transitiveContextDigest: binding.transitiveContextDigest,
        schema: candidate.schema,
        schemaDigest: intent.schemaDigest,
        values: candidate.values,
        rationale: candidate.rationale,
        lineage: old && previousDigest ? [{
          proposalDigest: previousDigest,
          decisionDigest: decisionDigest(old),
          reason: "superseded" as const,
        }] : [],
      });
      generated.push(decision);
    }
    decisions.set(id, decision);
  }

  const finalIntents = intents.map((intent) => {
    const binding = context.bindings.get(intent.intentKey.authoredId)!;
    return { ...intent, contextRoots: binding.roots, contextClosure: binding.closure };
  });
  const orderedDecisions = finalIntents.map((intent) => decisions.get(intent.intentKey.authoredId)!);
  const generatedIds = new Set(generated.map((decision) => decision.intentKey.authoredId));
  const generatedIntents = finalIntents.filter((intent) => generatedIds.has(intent.intentKey.authoredId));
  const invocationId = deterministicUuid(resolutionDigest("provenance", {
    entry: project.graph.entry,
    resolver: { id: resolver.id, version: resolver.version, contentDigest: resolver.contentDigest },
    intents: finalIntents.map((intent) => ({
      intentKey: intent.intentKey,
      directContextDigest: decisions.get(intent.intentKey.authoredId)!.directContextDigest,
      transitiveContextDigest: decisions.get(intent.intentKey.authoredId)!.transitiveContextDigest,
    })),
    retained,
  }));
  const timestamps = options.timestamps ?? resolver.timestamps ?? {
    startedAt: resolver.deterministic ? "1970-01-01T00:00:00Z" : "",
    endedAt: resolver.deterministic ? "1970-01-01T00:00:00Z" : "",
  };
  if (!timestamps.startedAt || !timestamps.endedAt) {
    throw new ArtifactError("/provenance", "Real resolver adapters must supply observed start/end timestamps.", "MYL2209");
  }
  const provenance: ProvenanceV1 = {
    profile: "myelin-provenance/1",
    invocationId,
    initiatingActor: options.initiatingActor ?? "local-user",
    harness: toolchain.compiler,
    resolverAdapter: { id: resolver.id, version: resolver.version, contentDigest: resolver.contentDigest },
    producerPrincipal: options.producerPrincipal ?? "local-unattested-producer",
    model: resolver.deterministic
      ? { kind: "not-applicable", implementationDigest: resolver.contentDigest }
      : { kind: "model", ...model! },
    parameters: {
      profile: "myelin-generation-settings/1",
      seed: null,
      temperature: null,
      topP: null,
      topK: null,
      maxOutputTokens: null,
      stop: [],
      publicConfigurationDigest: resolutionDigest("config", {
        adapter: config.resolution.provider.adapter,
        mode: config.resolution.harness.mode,
      }),
    },
    instructions: {
      system: rawDigest(Buffer.from("myelin-resolution-v2-system/1")),
      developer: rawDigest(Buffer.from("myelin-resolution-v2-developer/1")),
      user: resolutionDigest("intent", generatedIntents.map(({ intentKey, prompt }) => ({ intentKey, prompt }))),
      templates: [],
      messages: generatedIntents.map(({ prompt }) => ({ role: "user" as const, digest: rawDigest(Buffer.from(prompt)) })),
    },
    intents: generatedIntents.map((intent) => {
      const decision = decisions.get(intent.intentKey.authoredId)!;
      return {
        intentKey: intent.intentKey,
        directContextDigest: decision.directContextDigest,
        transitiveContextDigest: decision.transitiveContextDigest,
      };
    }),
    observations: [],
    allowedReads: [...new Set(generatedIntents.flatMap((intent) => intent.contextClosure))].sort(compareUtf8),
    policyDigests: context.policyDigests,
    tools: [],
    sandboxProfile: { id: "myelin-resolver-sandbox/1", digest: rawDigest(Buffer.from("myelin-resolver-sandbox/1")) },
    redactionProfile: { id: "myelin-redaction/1", digest: context.policyDigests.redaction },
    allowedDestinations: [],
    executionEnvironment: {
      profile: "myelin-execution-environment/1",
      runtime: toolchain.runtime,
      inputs: [],
    },
    startedAt: timestamps.startedAt,
    endedAt: timestamps.endedAt,
    outputDecisionDigests: generated.map(decisionDigest).sort(compareUtf8),
    attempt: 1,
    status: "succeeded",
    retainedOrigins: retained.sort((a, b) =>
      compareUtf8(a.proposalDigest, b.proposalDigest)
      || compareUtf8(a.invocationId, b.invocationId)
      || compareUtf8(a.decisionDigest, b.decisionDigest)),
  };
  const nodes = [...context.nodes.values()].sort((a, b) => compareUtf8(a.key, b.key));
  const proposal: ResolutionProposalV2 = {
    kind: "myelin-resolution-proposal",
    artifactVersion: 2,
    projectId: config.resolution.projectId,
    entry: project.graph.entry,
    languageVersion: "0.5",
    contextProfile: "conservative/1",
    sourceGraph: createSourceGraphV2(project.graph),
    catalog: { id: PRESENTATION_CATALOG.id, digest: CATALOG_DIGEST },
    intents: finalIntents,
    context: {
      nodes,
      inputs: nodes.map((node) => ({
        key: node.key,
        encoding: node.kind === "imported-source" ? "raw" as const : "jcs" as const,
        digest: node.payloadDigest,
        mediaType: node.kind === "imported-source" ? "text/plain" : "application/json",
        storageId: `snapshot:${node.key}`,
      })),
    },
    decisions: orderedDecisions,
    provenance: [provenance],
    policyDigests: context.policyDigests,
    toolchain,
    supersedes: previousDigest ? [previousDigest] : [],
  };
  return validateResolutionArtifact(proposal) as ResolutionProposalV2;
}

export function materializeResolutionV2(
  project: MyelinProject,
  proposal: ResolutionProposalV2,
): MaterializedResolutionV2 {
  const strict = new Map(project.entry.designTokens.map((token) => [token.name, token.value]));
  const tokens: Record<string, Literal> = {};
  const details: MaterializedDecisionValue[] = [];
  for (const decision of proposal.decisions) {
    const values: Record<string, Literal> = decision.schema === "presentation.palette/1"
      ? {
          "color.background": decision.values["color.background"],
          "color.surface": decision.values["color.surface"],
          "color.text": decision.values["color.text"],
          "color.accent": decision.values["color.accent"],
          "radius.control": `${decision.values["radius.control"].value}px`,
        }
      : {
          "font.body": decision.values["font.body"] === "system-serif" ? "Georgia, serif" : "system-ui, sans-serif",
          "font.heading": decision.values["font.heading"] === "system-serif" ? "Georgia, serif" : "system-ui, sans-serif",
        };
    for (const [token, proposed] of Object.entries(values).sort(([a], [b]) => compareUtf8(a, b))) {
      const effective = strict.get(token) ?? proposed;
      tokens[token] = effective;
      details.push({ token, proposed, effective, overridden: strict.has(token), intentKey: decision.intentKey });
    }
  }
  for (const [token, value] of strict) tokens[token] = value;
  return { tokens, decisions: details };
}

export function createDefaultToolchain(
  resolver: ResolutionResolverV2,
  packageLockDigest = resolutionDigest("toolchain", { packageLock: "missing" }),
): ToolchainV2 {
  const implementation = (id: string, version = "1") => ({
    id,
    version,
    contentDigest: rawDigest(Buffer.from(`${id}@${version}`)),
  });
  return {
    profile: "myelin-toolchain/2",
    compiler: implementation("myelin-compiler", "0.1.0"),
    checker: implementation("myelin-checker", "0.1.0"),
    languageSupport: ["0.5"],
    schemas: Object.entries(RESOLUTION_SCHEMAS).map(([id, schema]) => ({
      id,
      digest: resolutionDigest("schema", schemaDocument(id, schema)),
    })).sort((a, b) => compareUtf8(a.id, b.id)),
    catalog: { id: PRESENTATION_CATALOG.id, digest: CATALOG_DIGEST },
    materializer: implementation("myelin-presentation-materializer"),
    contextExtractor: implementation("myelin-conservative-context"),
    targetRuntime: implementation("myelin-runtime"),
    targetBackend: implementation("myelin-vanilla"),
    capabilityAdapters: [],
    packageLockDigest,
    dependencies: [],
    runtime: implementation("node", process.versions.node),
    conformanceProfile: {
      id: "myelin-rfc-0004-slice-2/1",
      digest: rawDigest(Buffer.from("myelin-rfc-0004-slice-2/1")),
    },
  };
}

export class MockResolverV2 implements ResolutionResolverV2 {
  readonly id = "mock";
  readonly version = "2";
  readonly contentDigest = rawDigest(Buffer.from("myelin-mock-resolver-v2"));
  readonly deterministic = true;

  async resolve(request: ResolutionRequestV2): Promise<ResolutionCandidateV2> {
    const normalized = `${request.intent.subject ?? ""} ${request.intent.prompt}`.toLowerCase();
    if (request.intent.schema === "presentation.typography/1") {
      const serif = /serif|editorial|literary|book/.test(normalized);
      return {
        schema: "presentation.typography/1",
        values: {
          "font.body": serif ? "system-serif" : "system-sans",
          "font.heading": serif ? "system-serif" : "system-sans",
        },
        rationale: serif
          ? "Deterministic mock selected the bounded system serif category."
          : "Deterministic mock selected the bounded system sans category.",
      };
    }
    const calm = /calm|quiet|trust|editorial/.test(normalized);
    return {
      schema: "presentation.palette/1",
      values: calm
        ? {
            "color.background": "#f5f2ea",
            "color.surface": "#fffdf8",
            "color.text": "#24312b",
            "color.accent": "#365f4b",
            "radius.control": { unit: "px", value: 10 },
          }
        : {
            "color.background": "#f4f6fb",
            "color.surface": "#ffffff",
            "color.text": "#172033",
            "color.accent": "#3157d5",
            "radius.control": { unit: "px", value: 8 },
          },
      rationale: calm
        ? "Deterministic mock selected the bounded calm palette category."
        : "Deterministic mock selected the bounded neutral palette category.",
    };
  }
}

function validRetentionOrigin(
  proposal: ResolutionProposalV2 | undefined,
  verify: ProposalGenerationOptions["verifyRetentionOrigin"],
): ResolutionProposalV2 | undefined {
  if (!proposal) return undefined;
  validateResolutionArtifact(proposal);
  if (!verify || !verify(proposal)) {
    throw new ArtifactError("/retention", "Selective retention requires an explicitly verified producer origin.", "MYL2209");
  }
  return proposal;
}

function deterministicUuid(digest: string): string {
  const value = digest.slice("sha256:".length);
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20, 32)}`;
}

function rejectSensitiveRationale(value: string, sensitiveValues: readonly string[] = []): void {
  if (sensitiveValues.some((sensitive) => sensitive.length > 0 && value.includes(sensitive))
    || /(?:api[_-]?key|password|credential|bearer|private[_-]?key|secret)\s*[:=]/iu.test(value)) {
    throw new ArtifactError("/decisions/rationale", "Resolver rationale contains prohibited sensitive material.", "MYL2203");
  }
}
