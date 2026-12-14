import type { MyelinConfig } from "../config.js";
import type { MyelinProject } from "../types.js";
import { ArtifactError, canonicalJson, compareUtf8, rawDigest, resolutionDigest } from "./canonical.js";
import {
  CATALOG_DIGEST,
  paletteValuesSchema,
  typographyValuesSchema,
  type IntentRecord,
  type ProvenanceV1,
  type ResolutionDecisionV2,
  type ResolutionProposalV2,
} from "./contracts.js";
import { decisionDigest, validateResolutionArtifact } from "./artifact.js";
import { createResolutionContextSnapshot, type IntentContextBinding } from "./context.js";
import { createIntentInventory, createSourceGraphV2 } from "./identity.js";
import { parseSchema } from "./schema.js";

export interface V2ResolverRequest {
  profile: "myelin-resolver-request/1";
  intent: Pick<IntentRecord, "intentKey" | "kind" | "subject" | "prompt" | "schema" | "authorizedTokens">;
  context: {
    directContextDigest: string;
    transitiveContextDigest: string;
    allowedReads: string[];
  };
}

export interface V2ResolverResponse {
  profile: "myelin-resolver-response/1";
  values: unknown;
  rationale: string;
}

export interface V2ResolverAdapter {
  readonly id: string;
  readonly version: string;
  readonly contentDigest: string;
  readonly model:
    | { kind: "not-applicable"; implementationDigest: string }
    | { kind: "model"; provider: string; modelId: string; revision: string; apiContractVersion: string };
  resolve(request: V2ResolverRequest): Promise<V2ResolverResponse>;
}

export interface ProposalGenerationResult {
  proposal: ResolutionProposalV2;
  plan: Array<{
    intentKey: IntentRecord["intentKey"];
    disposition: "retained" | "re-elaborated";
    reason: "unchanged-context" | "new-intent" | "intent-changed" | "context-changed" | "dependency-changed"
      | "toolchain-changed" | "policy-changed" | "authority-changed";
    dependencyPath: string[];
  }>;
}

export interface ProposalGenerationOptions {
  previous?: ResolutionProposalV2;
  initiatingActor?: string;
}

export async function generateResolutionProposal(
  project: MyelinProject,
  config: MyelinConfig,
  root: string,
  adapter: V2ResolverAdapter,
  options: ProposalGenerationOptions = {},
): Promise<ProposalGenerationResult> {
  const projectId = config.resolution.projectId;
  if (!projectId) throw new ArtifactError("/projectId", "V2 proposal generation requires a project identity.", "MYL2201");
  const intents = createIntentInventory(project, projectId);
  const previous = options.previous ? validateResolutionArtifact(options.previous) : undefined;
  if (previous && "lockVersion" in previous) throw new ArtifactError("", "Selective retention requires a v2 proposal.", "MYL2216");
  const previousProposal = previous as ResolutionProposalV2 | undefined;
  const previousIntents = new Map(previousProposal?.intents.map((intent) => [intent.intentKey.authoredId, intent]) ?? []);
  const previousDecisions = new Map(previousProposal?.decisions.map((decision) => [decision.intentKey.authoredId, decision]) ?? []);
  const previousDigest = previousProposal ? resolutionDigest("proposal", previousProposal) : null;

  const initialSnapshot = await createResolutionContextSnapshot(project, config, root, intents, {
    previousDecisions,
    allowMissingDecisions: true,
  });
  const bindings = new Map(initialSnapshot.bindings.map((binding) => [binding.intentKey.authoredId, binding]));
  const authorityChanged = previousProposal
    ? contextPayload(previousProposal, "authority:entry") !== initialSnapshot.authorityDigest
    : false;
  const toolchainChanged = previousProposal
    ? contextPayload(previousProposal, "toolchain:resolution")
      !== initialSnapshot.nodes.find((node) => node.key === "toolchain:resolution")?.payloadDigest
    : false;
  const policyChanged = previousProposal
    ? ["policy:resolution", "policy:context"].some((key) =>
      contextPayload(previousProposal, key) !== initialSnapshot.nodes.find((node) => node.key === key)?.payloadDigest)
    : false;
  const stale = new Map<string, ProposalGenerationResult["plan"][number]>();
  for (const intent of intents) {
    const id = intent.intentKey.authoredId;
    const oldIntent = previousIntents.get(id);
    const oldDecision = previousDecisions.get(id);
    const binding = bindings.get(id)!;
    let reason: ProposalGenerationResult["plan"][number]["reason"] | undefined;
    if (!oldIntent || !oldDecision) reason = "new-intent";
    else if (authorityChanged) reason = "authority-changed";
    else if (toolchainChanged) reason = "toolchain-changed";
    else if (policyChanged) reason = "policy-changed";
    else if (oldIntent.intentDigest !== intent.intentDigest || oldIntent.schemaDigest !== intent.schemaDigest) reason = "intent-changed";
    else if (oldDecision.directContextDigest !== binding.directContextDigest
      || oldDecision.transitiveContextDigest !== binding.transitiveContextDigest) reason = "context-changed";
    if (reason) stale.set(id, { intentKey: intent.intentKey, disposition: "re-elaborated", reason, dependencyPath: [id] });
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const binding of initialSnapshot.bindings) {
      const id = binding.intentKey.authoredId;
      if (stale.has(id)) continue;
      const dependency = binding.dependencyIntentIds.find((candidate) => stale.has(candidate));
      if (!dependency) continue;
      stale.set(id, {
        intentKey: binding.intentKey,
        disposition: "re-elaborated",
        reason: "dependency-changed",
        dependencyPath: [id, ...stale.get(dependency)!.dependencyPath],
      });
      changed = true;
    }
  }

  const generated = new Map<string, ResolutionDecisionV2>();
  const plan: ProposalGenerationResult["plan"] = [];
  const ordered = topologicalIntents(intents, initialSnapshot.bindings);
  for (const intent of ordered) {
    const id = intent.intentKey.authoredId;
    const currentSnapshot = await createResolutionContextSnapshot(project, config, root, intents, {
      previousDecisions,
      generatedDecisions: generated,
      allowMissingDecisions: true,
    });
    const binding = currentSnapshot.bindings.find((candidate) => candidate.intentKey.authoredId === id)!;
    const old = previousDecisions.get(id);
    const invalidation = stale.get(id);
    if (!invalidation && old && previousDigest) {
      const retained: ResolutionDecisionV2 = {
        ...old,
        lineage: [...old.lineage, {
          proposalDigest: previousDigest,
          decisionDigest: decisionDigest(old),
          reason: "retained" as const,
        }].sort((a, b) => compareUtf8(canonicalJson(a), canonicalJson(b))),
      };
      generated.set(id, retained);
      plan.push({ intentKey: intent.intentKey, disposition: "retained", reason: "unchanged-context", dependencyPath: [] });
      continue;
    }
    const response = await adapter.resolve({
      profile: "myelin-resolver-request/1",
      intent: {
        intentKey: intent.intentKey, kind: intent.kind, subject: intent.subject, prompt: intent.prompt,
        schema: intent.schema, authorizedTokens: intent.authorizedTokens,
      },
      context: {
        directContextDigest: binding.directContextDigest,
        transitiveContextDigest: binding.transitiveContextDigest,
        allowedReads: binding.closure,
      },
    });
    if (response.profile !== "myelin-resolver-response/1" || Buffer.byteLength(response.rationale) > 4096) {
      throw new ArtifactError("/resolver", "Resolver response is outside the bounded v2 contract.", "MYL2203");
    }
    const values = intent.schema === "presentation.palette/1"
      ? parseSchema(paletteValuesSchema, response.values)
      : parseSchema(typographyValuesSchema, response.values);
    const lineage = old && previousDigest ? [{
      proposalDigest: previousDigest,
      decisionDigest: decisionDigest(old),
      reason: "superseded" as const,
    }] : [];
    generated.set(id, {
      intentKey: intent.intentKey,
      intentDigest: intent.intentDigest,
      directContextDigest: binding.directContextDigest,
      transitiveContextDigest: binding.transitiveContextDigest,
      schema: intent.schema,
      schemaDigest: intent.schemaDigest,
      values,
      rationale: response.rationale,
      lineage,
    } as ResolutionDecisionV2);
    plan.push(invalidation ?? {
      intentKey: intent.intentKey, disposition: "re-elaborated", reason: "new-intent", dependencyPath: [id],
    });
  }

  let finalSnapshot = initialSnapshot;
  for (let pass = 0; pass <= intents.length; pass += 1) {
    finalSnapshot = await createResolutionContextSnapshot(project, config, root, intents, {
      previousDecisions,
      generatedDecisions: generated,
    });
    let updated = false;
    for (const binding of finalSnapshot.bindings) {
      const id = binding.intentKey.authoredId;
      if (!stale.has(id)) continue;
      const decision = generated.get(id)!;
      if (decision.directContextDigest !== binding.directContextDigest
        || decision.transitiveContextDigest !== binding.transitiveContextDigest) {
        generated.set(id, { ...decision, directContextDigest: binding.directContextDigest,
          transitiveContextDigest: binding.transitiveContextDigest } as ResolutionDecisionV2);
        updated = true;
      }
    }
    if (!updated) break;
    if (pass === intents.length) {
      throw new ArtifactError("/context", "Decision dependency digests did not converge.", "MYL2205");
    }
  }
  const finalBindings = new Map(finalSnapshot.bindings.map((binding) => [binding.intentKey.authoredId, binding]));
  const decisions = intents.map((intent) => {
    const decision = generated.get(intent.intentKey.authoredId)!;
    const binding = finalBindings.get(intent.intentKey.authoredId)!;
    if (plan.find((entry) => entry.intentKey.authoredId === intent.intentKey.authoredId)?.disposition === "retained") {
      return decision;
    }
    return { ...decision, directContextDigest: binding.directContextDigest,
      transitiveContextDigest: binding.transitiveContextDigest } as ResolutionDecisionV2;
  });
  const finalIntents = intents.map((intent) => {
    const binding = finalBindings.get(intent.intentKey.authoredId)!;
    return { ...intent, contextRoots: binding.roots, contextClosure: binding.closure };
  });
  const provenance = createProvenance(adapter, options.initiatingActor ?? "local-user", finalBindings, decisions,
    plan, finalSnapshot.policyDigests, previousProposal);
  const proposal: ResolutionProposalV2 = {
    kind: "myelin-resolution-proposal",
    artifactVersion: 2,
    projectId,
    entry: project.graph.entry,
    languageVersion: "0.5",
    contextProfile: "conservative/1",
    sourceGraph: createSourceGraphV2(project.graph),
    catalog: { id: "myelin.presentation/1", digest: CATALOG_DIGEST },
    intents: finalIntents,
    context: { nodes: finalSnapshot.nodes, inputs: finalSnapshot.inputs },
    decisions,
    provenance: [provenance],
    policyDigests: finalSnapshot.policyDigests,
    toolchain: finalSnapshot.toolchain,
    supersedes: previousDigest ? [previousDigest] : [],
  };
  validateResolutionArtifact(proposal);
  return { proposal, plan: plan.sort((a, b) => compareUtf8(a.intentKey.authoredId, b.intentKey.authoredId)) };
}

export async function inspectProposalRetention(
  project: MyelinProject,
  config: MyelinConfig,
  root: string,
  proposal: ResolutionProposalV2,
): Promise<ProposalGenerationResult["plan"]> {
  const projectId = config.resolution.projectId;
  if (!projectId) throw new ArtifactError("/projectId", "V2 retention inspection requires a project identity.", "MYL2201");
  const intents = createIntentInventory(project, projectId);
  const previousIntents = new Map(proposal.intents.map((intent) => [intent.intentKey.authoredId, intent]));
  const previousDecisions = new Map(proposal.decisions.map((decision) => [decision.intentKey.authoredId, decision]));
  const snapshot = await createResolutionContextSnapshot(project, config, root, intents, { previousDecisions });
  const previousAuthority = contextPayload(proposal, "authority:entry");
  const authorityChanged = previousAuthority !== snapshot.authorityDigest;
  const toolchainChanged = contextPayload(proposal, "toolchain:resolution")
    !== snapshot.nodes.find((node) => node.key === "toolchain:resolution")?.payloadDigest;
  const policyChanged = ["policy:resolution", "policy:context"].some((key) =>
    contextPayload(proposal, key) !== snapshot.nodes.find((node) => node.key === key)?.payloadDigest);
  const stale = new Map<string, ProposalGenerationResult["plan"][number]>();
  for (const intent of intents) {
    const id = intent.intentKey.authoredId;
    const oldIntent = previousIntents.get(id);
    const oldDecision = previousDecisions.get(id);
    const binding = snapshot.bindings.find((candidate) => candidate.intentKey.authoredId === id)!;
    let reason: ProposalGenerationResult["plan"][number]["reason"] | undefined;
    if (!oldIntent || !oldDecision) reason = "new-intent";
    else if (authorityChanged) reason = "authority-changed";
    else if (toolchainChanged) reason = "toolchain-changed";
    else if (policyChanged) reason = "policy-changed";
    else if (oldIntent.intentDigest !== intent.intentDigest || oldIntent.schemaDigest !== intent.schemaDigest) reason = "intent-changed";
    else if (oldDecision.directContextDigest !== binding.directContextDigest
      || oldDecision.transitiveContextDigest !== binding.transitiveContextDigest) reason = "context-changed";
    if (reason) stale.set(id, { intentKey: intent.intentKey, disposition: "re-elaborated", reason, dependencyPath: [id] });
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const binding of snapshot.bindings) {
      const id = binding.intentKey.authoredId;
      if (stale.has(id)) continue;
      const dependency = binding.dependencyIntentIds.find((candidate) => stale.has(candidate));
      if (!dependency) continue;
      stale.set(id, { intentKey: binding.intentKey, disposition: "re-elaborated", reason: "dependency-changed",
        dependencyPath: [id, ...stale.get(dependency)!.dependencyPath] });
      changed = true;
    }
  }
  return intents.map((intent) => stale.get(intent.intentKey.authoredId) ?? {
    intentKey: intent.intentKey,
    disposition: "retained" as const,
    reason: "unchanged-context" as const,
    dependencyPath: [],
  }).sort((a, b) => compareUtf8(a.intentKey.authoredId, b.intentKey.authoredId));
}

export class DeterministicV2MockResolver implements V2ResolverAdapter {
  readonly id = "myelin.mock-v2";
  readonly version = "1";
  readonly contentDigest = rawDigest(Buffer.from("myelin deterministic v2 mock resolver/1"));
  readonly model = { kind: "not-applicable" as const, implementationDigest: this.contentDigest };

  async resolve(request: V2ResolverRequest): Promise<V2ResolverResponse> {
    const normalized = `${request.intent.subject ?? ""} ${request.intent.prompt}`.toLowerCase();
    if (request.intent.schema === "presentation.typography/1") {
      const serif = /serif|editorial|literary/u.test(normalized);
      return {
        profile: "myelin-resolver-response/1",
        values: { "font.body": serif ? "system-serif" : "system-sans",
          "font.heading": serif ? "system-serif" : "system-sans" },
        rationale: serif ? "Deterministic editorial system-serif preset." : "Deterministic system-sans preset.",
      };
    }
    const calm = /calm|quiet|trust|editorial/u.test(normalized);
    return {
      profile: "myelin-resolver-response/1",
      values: calm ? {
        "color.background": "#f5f2ea", "color.surface": "#fffdf8", "color.text": "#24312b",
        "color.accent": "#365f4b", "radius.control": { unit: "px", value: 10 },
      } : {
        "color.background": "#f4f6fb", "color.surface": "#ffffff", "color.text": "#172033",
        "color.accent": "#3157d5", "radius.control": { unit: "px", value: 8 },
      },
      rationale: calm ? "Deterministic calm editorial palette preset." : "Deterministic neutral palette preset.",
    };
  }
}

function topologicalIntents(intents: IntentRecord[], bindings: IntentContextBinding[]): IntentRecord[] {
  const byId = new Map(intents.map((intent) => [intent.intentKey.authoredId, intent]));
  const dependencies = new Map(bindings.map((binding) => [binding.intentKey.authoredId, new Set(binding.dependencyIntentIds)]));
  const result: IntentRecord[] = [];
  while (result.length < intents.length) {
    const ready = [...byId.keys()].filter((id) => !result.some((intent) => intent.intentKey.authoredId === id)
      && [...dependencies.get(id) ?? []].every((dependency) => result.some((intent) => intent.intentKey.authoredId === dependency)))
      .sort(compareUtf8);
    if (!ready.length) throw new ArtifactError("/context", "Intent dependency graph is cyclic.", "MYL2205");
    result.push(...ready.map((id) => byId.get(id)!));
  }
  return result;
}

function contextPayload(proposal: ResolutionProposalV2, key: string): string | undefined {
  return proposal.context.nodes.find((node) => node.key === key)?.payloadDigest;
}

function createProvenance(
  adapter: V2ResolverAdapter,
  actor: string,
  bindings: ReadonlyMap<string, IntentContextBinding>,
  decisions: ResolutionDecisionV2[],
  plan: ProposalGenerationResult["plan"],
  policyDigests: ProvenanceV1["policyDigests"],
  previous?: ResolutionProposalV2,
): ProvenanceV1 {
  const seed = resolutionDigest("provenance", {
    adapter: { id: adapter.id, version: adapter.version, contentDigest: adapter.contentDigest },
    actor,
    bindings: [...bindings.values()],
    decisions: decisions.map(decisionDigest),
  });
  const hex = seed.slice(7, 39);
  const invocationId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  const hash = (label: string) => rawDigest(Buffer.from(`myelin slice 2:${label}`));
  const impl = (id: string, contentDigest = hash(id)) => ({ id, version: "1", contentDigest });
  const generated = new Set(plan.filter((entry) => entry.disposition === "re-elaborated").map((entry) => entry.intentKey.authoredId));
  const retained = new Set(plan.filter((entry) => entry.disposition === "retained").map((entry) => entry.intentKey.authoredId));
  return {
    profile: "myelin-provenance/1",
    invocationId,
    initiatingActor: actor,
    harness: impl("myelin.cli"),
    resolverAdapter: impl(adapter.id, adapter.contentDigest),
    producerPrincipal: "unapproved-local-producer",
    model: adapter.model,
    parameters: {
      profile: "myelin-generation-settings/1", seed: null, temperature: null, topP: null, topK: null,
      maxOutputTokens: null, stop: [], publicConfigurationDigest: hash("generation-settings"),
    },
    instructions: {
      system: hash("closed-catalog-system"), developer: hash("slice-2-developer"),
      user: resolutionDigest("provenance", [...bindings.values()]), templates: [],
      messages: [{ role: "user", digest: resolutionDigest("provenance", [...bindings.values()]) }],
    },
    intents: [...bindings.values()].map((binding) => ({
      intentKey: binding.intentKey,
      directContextDigest: binding.directContextDigest,
      transitiveContextDigest: binding.transitiveContextDigest,
    })).sort((a, b) => compareUtf8(a.intentKey.authoredId, b.intentKey.authoredId)),
    observations: [],
    allowedReads: [...new Set([...bindings.values()].flatMap((binding) => binding.closure))].sort(compareUtf8),
    policyDigests,
    tools: [],
    sandboxProfile: { id: "myelin.resolver-sandbox/1", digest: hash("sandbox") },
    redactionProfile: { id: "myelin.redaction/1", digest: hash("redaction") },
    allowedDestinations: [],
    executionEnvironment: {
      profile: "myelin-execution-environment/1",
      runtime: impl("node", resolutionDigest("toolchain", { major: Number(process.versions.node.split(".")[0]) })),
      inputs: [],
    },
    startedAt: "2000-01-01T00:00:00Z",
    endedAt: "2000-01-01T00:00:00Z",
    outputDecisionDigests: decisions.filter((decision) => generated.has(decision.intentKey.authoredId))
      .map(decisionDigest).sort(compareUtf8),
    attempt: 1,
    status: "succeeded",
    retainedOrigins: decisions.filter((decision) => retained.has(decision.intentKey.authoredId)).map((decision) => ({
      proposalDigest: resolutionDigest("proposal", previous!),
      invocationId: previous!.provenance.find((entry) =>
        entry.outputDecisionDigests.includes(decisionDigest(decision))
        || entry.retainedOrigins.some((origin) => origin.decisionDigest === decisionDigest(decision)))?.invocationId
        ?? previous!.provenance[0]!.invocationId,
      decisionDigest: decisionDigest(decision),
    })).sort((a, b) => compareUtf8(a.decisionDigest, b.decisionDigest)),
  };
}
