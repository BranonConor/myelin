import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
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
import {
  createIntentDependencyGraph,
  createResolutionWorkspaceSnapshot,
  type ResolverImplementationIdentity,
  type ResolutionWorkspaceSnapshot,
} from "./context.js";
import { parseSchema } from "./schema.js";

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
  projectRoot: string;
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
  options: ProposalGenerationOptions,
): Promise<ResolutionProposalV2> {
  if (project.entry.languageVersion !== "0.5" || config.resolution.artifactVersion !== 2 || !config.resolution.projectId) {
    throw new ArtifactError("", "V2 proposal generation requires languageVersion 0.5 and artifactVersion 2.", "MYL2200");
  }
  const intents = createIntentInventory(project, config.resolution.projectId);
  const graph = createIntentDependencyGraph(intents, config.resolution.dependencies);
  const model = options.model ?? resolver.model;
  if (!resolver.deterministic && !model) {
    throw new ArtifactError("/provenance/model", "Real resolver adapters require an immutable model provenance contract.", "MYL2209");
  }
  const decisions = new Map<string, ResolutionDecisionV2>();
  const previous = validRetentionOrigin(options.previous, options.verifyRetentionOrigin);
  const previousDigest = previous ? resolutionDigest("proposal", previous) : undefined;
  const previousDecisions = new Map(previous?.decisions.map((decision) =>
    [decision.intentKey.authoredId, decision]) ?? []);
  const generated: ResolutionDecisionV2[] = [];
  const retained: Array<{ proposalDigest: string; invocationId: string; decisionDigest: string }> = [];

  for (const id of graph.order) {
    const intent = intents.find((candidate) => candidate.intentKey.authoredId === id)!;
    const currentSnapshot = await createResolutionWorkspaceSnapshot(project, config, options.projectRoot, intents, {
      resolver,
      decisions,
      allowMissingDecisions: true,
    });
    const binding = currentSnapshot.bindings.get(id)!;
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

  const snapshot = await createResolutionWorkspaceSnapshot(project, config, options.projectRoot, intents, {
    resolver,
    decisions,
  });
  const finalIntents = intents.map((intent) => {
    const binding = snapshot.bindings.get(intent.intentKey.authoredId)!;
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
    harness: snapshot.toolchain.compiler,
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
      publicConfigurationDigest: resolutionDigest("config", snapshot.publicResolutionConfig),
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
    policyDigests: snapshot.policyDigests,
    tools: [],
    sandboxProfile: { id: "myelin-resolver-sandbox/1", digest: rawDigest(Buffer.from("myelin-resolver-sandbox/1")) },
    redactionProfile: { id: "myelin-redaction/1", digest: snapshot.policyDigests.redaction },
    allowedDestinations: [],
    executionEnvironment: {
      profile: "myelin-execution-environment/1",
      runtime: snapshot.toolchain.runtime,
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
  const proposal: ResolutionProposalV2 = {
    kind: "myelin-resolution-proposal",
    artifactVersion: 2,
    projectId: config.resolution.projectId,
    entry: project.graph.entry,
    languageVersion: "0.5",
    contextProfile: "whole-source/1",
    sourceGraph: createSourceGraphV2(project.graph),
    catalog: { id: PRESENTATION_CATALOG.id, digest: CATALOG_DIGEST },
    intents: finalIntents,
    context: {
      nodes: snapshot.nodes,
      inputs: snapshot.inputs,
    },
    decisions: orderedDecisions,
    provenance: [provenance],
    policyDigests: snapshot.policyDigests,
    toolchain: snapshot.toolchain,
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

export async function loadConfiguredResolutionResolver(
  config: MyelinConfig,
  root: string,
): Promise<ResolutionResolverV2> {
  const provider = config.resolution.provider;
  if (provider.adapter === "mock") return new MockResolverV2();
  if (!provider.module) {
    throw new ArtifactError("/resolution/provider/module",
      "Real resolver adapter requires a configured module.", "MYL2209");
  }
  const absolute = path.resolve(root, provider.module);
  const expectedDigest = rawDigest(await readFile(absolute));
  const moduleUrl = new URL(pathToFileURL(absolute).href);
  moduleUrl.searchParams.set("integrity", expectedDigest);
  const loaded = await import(moduleUrl.href) as {
    createResolutionResolverV2?: (options?: Record<string, unknown>) =>
      Omit<ResolutionResolverV2, "contentDigest"> & { contentDigest?: string };
  };
  if (typeof loaded.createResolutionResolverV2 !== "function") {
    throw new ArtifactError("/resolution/provider/module",
      "V2 resolver modules must export createResolutionResolverV2(options).", "MYL2209");
  }
  const resolver = loaded.createResolutionResolverV2(provider.options);
  if (!resolver
    || resolver.id !== provider.adapter
    || typeof resolver.version !== "string"
    || typeof resolver.deterministic !== "boolean"
    || typeof resolver.resolve !== "function") {
    throw new ArtifactError("/resolution/provider/module",
      "Resolver identity must match the configured adapter and bounded resolve contract.", "MYL2209");
  }
  return { ...resolver, contentDigest: expectedDigest };
}

export async function reconstructConfiguredResolutionResolverIdentity(
  config: MyelinConfig,
  root: string,
  proposal: ResolutionProposalV2,
): Promise<ResolverImplementationIdentity> {
  const provider = config.resolution.provider;
  if (provider.adapter === "mock") {
    const resolver = new MockResolverV2();
    return {
      id: resolver.id,
      version: resolver.version,
      contentDigest: resolver.contentDigest,
    };
  }
  if (!provider.module) {
    throw new ArtifactError("/resolution/provider/module",
      "Real resolver adapter requires a configured module.", "MYL2209");
  }
  const dependency = proposal.toolchain.dependencies.find((candidate) =>
    candidate.name === `resolver-adapter/${provider.adapter}`);
  if (!dependency) {
    throw new ArtifactError("/toolchain/dependencies",
      "Proposal omits the configured resolver adapter identity.", "MYL2213");
  }
  return {
    id: provider.adapter,
    version: dependency.version,
    contentDigest: rawDigest(await readFile(path.resolve(root, provider.module))),
  };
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
