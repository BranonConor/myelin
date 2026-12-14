import path from "node:path";
import type { MyelinConfig } from "../config.js";
import { validateCapabilityBindings } from "../capability-checker.js";
import { validateProject } from "../component-checker.js";
import { getTargetConfigs } from "../config.js";
import { errorDiagnostic, MyelinError } from "../diagnostics.js";
import { loadProject } from "../project.js";
import { validateDocument } from "../validate.js";
import type { Diagnostic } from "../types.js";
import { ArtifactError, resolutionDigest } from "./canonical.js";
import { artifactDiagnostic, readResolutionArtifact, sortArtifactDiagnostics, v2Unavailable, type ArtifactDiagnostic } from "./artifact.js";
import { checkProposalSource, createIntentInventory, loadIntentIndex } from "./identity.js";
import type { IntentKey, IntentRecord } from "./contracts.js";
import type { ResolutionDecisionV2, ProvenanceV1 } from "./contracts.js";
import { effectivePresentationValues } from "../resolved.js";
import { inspectProposalRetention, type ProposalGenerationResult } from "./proposal.js";

export interface ResolutionStatusDiagnostic extends Diagnostic {
  reason: string;
  phase: "schema" | "source" | "context" | "acceptance";
  intentKey: IntentKey | null;
  sourceSpan: Diagnostic["span"] | null;
  artifactPointer: string | null;
  expectedDigest: string | null;
  actualDigest: string | null;
  dependencyPath: string[];
  remediation: string;
  disposition: "invalid" | "stale" | "unapproved";
}

export interface ResolutionInspection {
  profile: "myelin-resolution-status/1";
  artifactVersion: 1 | 2 | null;
  disposition: "legacy-unverified" | "unapproved" | "stale" | "invalid";
  schemaValid: boolean | null;
  proposalDigest: string | null;
  intents: IntentRecord[];
  contextGraph: Array<{ key: string; kind: string; payloadDigest: string; dependencies: string[] }>;
  decisions: ResolutionDecisionV2[];
  effectiveValues: ReturnType<typeof effectivePresentationValues>;
  retentionPlan: ProposalGenerationResult["plan"];
  provenance: ProvenanceV1[];
  diagnostics: ResolutionStatusDiagnostic[];
}

/** Read-only foundation status. This is not a context, provenance, or approval verifier. */
export async function inspectResolution(
  file: string,
  config: MyelinConfig | undefined,
  root: string,
  artifactFile?: string,
): Promise<ResolutionInspection> {
  const result: Omit<ResolutionInspection, "diagnostics"> & { diagnostics: Diagnostic[] } = {
    profile: "myelin-resolution-status/1", artifactVersion: null, disposition: "unapproved",
    schemaValid: null, proposalDigest: null, intents: [], contextGraph: [], decisions: [],
    effectiveValues: [], retentionPlan: [], provenance: [], diagnostics: [],
  };
  const project = await loadProject(file, root, config?.languageVersion ?? "0.5");
  result.diagnostics.push(...project.diagnostics,
    ...[...project.documents.values()].flatMap((document) => validateDocument(document, { allowUnresolved: true }).diagnostics),
    ...validateProject(project).diagnostics);
  if (config?.languageVersion === "0.5") {
    const index = await loadIntentIndex(config, root);
    result.diagnostics.push(...index.diagnostics);
    if (!index.entries.some((entry) => entry.entry === project.graph.entry)) {
      result.diagnostics.push(errorDiagnostic("MYL2201", "Requested application is not in the valid configured entry index."));
    }
    for (const target of getTargetConfigs(config)) {
      result.diagnostics.push(...validateCapabilityBindings(project, config, target).diagnostics);
    }
    try { result.intents = createIntentInventory(project, index.projectId); }
    catch (error) {
      if (error instanceof ArtifactError) result.diagnostics.push(artifactDiagnostic(error));
      else if (error instanceof MyelinError) result.diagnostics.push(...error.diagnostics);
      else throw error;
    }
  } else {
    result.diagnostics.push(errorDiagnostic("MYL2201",
      "V2 requires explicit languageVersion 0.5, project identity and a committed authored-ID registry."));
  }
  if (artifactFile) {
    try {
      const artifact = await readResolutionArtifact(path.resolve(root, artifactFile));
      result.schemaValid = true;
      if ("lockVersion" in artifact) {
        result.artifactVersion = 1;
        result.disposition = "legacy-unverified";
        result.diagnostics.push(errorDiagnostic("MYL2216", "Legacy v1 artifact is not a v2 proposal or approval. Explicit source-ID migration is required."));
      } else {
        result.artifactVersion = 2;
        result.proposalDigest = resolutionDigest("proposal", artifact);
        checkProposalSource(artifact, project, config?.resolution.projectId ?? "");
        result.contextGraph = artifact.context.nodes;
        result.decisions = artifact.decisions;
        result.effectiveValues = effectivePresentationValues(project.entry, artifact.decisions);
        result.provenance = artifact.provenance;
        if (config && artifact.contextProfile === "conservative/1") {
          result.retentionPlan = await inspectProposalRetention(project, config, root, artifact);
          for (const entry of result.retentionPlan.filter((item) => item.disposition === "re-elaborated")) {
            const code = entry.reason === "authority-changed" ? "MYL2212"
              : entry.reason === "intent-changed" ? "MYL2204"
              : entry.reason === "toolchain-changed" ? "MYL2207"
              : entry.reason === "policy-changed" ? "MYL2208"
              : "MYL2205";
            result.diagnostics.push(errorDiagnostic(code,
              `Decision \`${entry.intentKey.authoredId}\` is stale: ${entry.reason}.`,
              undefined,
              entry.reason === "authority-changed"
                ? "Review the complete strict authority change; every entry decision requires re-elaboration."
                : "Re-elaborate this intent and its reverse dependencies before seeking fresh approval."));
          }
        }
      }
    } catch (error) {
      if (error instanceof ArtifactError) {
        result.schemaValid = false;
        result.diagnostics.push(artifactDiagnostic(error));
      } else if (error instanceof MyelinError) result.diagnostics.push(...error.diagnostics);
      else if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        result.diagnostics.push(errorDiagnostic("MYL2200", "Selected artifact does not exist."));
      } else throw error;
    }
  }
  const staleCodes = new Set(["MYL2204", "MYL2205", "MYL2207", "MYL2208", "MYL2212"]);
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  if (errors.some((diagnostic) => !staleCodes.has(diagnostic.code))) result.disposition = "invalid";
  else if (errors.some((diagnostic) => staleCodes.has(diagnostic.code))) result.disposition = "stale";
  result.diagnostics.push(v2Unavailable("acceptance"));
  sortArtifactDiagnostics(result.diagnostics);
  return { ...result, diagnostics: result.diagnostics.map((diagnostic) => {
    const schema = diagnostic as Partial<ArtifactDiagnostic>;
    const stale = result.retentionPlan.find((entry) =>
      diagnostic.message.includes(`\`${entry.intentKey.authoredId}\``));
    const intent = project.entry.softIntents.find((intent) => intent.authoredId
      && diagnostic.span?.start.file === intent.span.start.file
      && diagnostic.span.start.offset >= intent.span.start.offset
      && diagnostic.span.end.offset <= intent.span.end.offset);
    return {
      ...diagnostic,
      reason: schema.reason ?? stale?.reason ?? (diagnostic.code === "MYL2201" ? "intent-identity"
        : diagnostic.code === "MYL2210" ? "approval-missing" : diagnostic.code === "MYL2216" ? "legacy-artifact" : "source-invalid"),
      phase: schema.phase ?? (diagnostic.code === "MYL2210" ? "acceptance" : stale ? "context" : "source"),
      intentKey: stale?.intentKey ?? (intent?.authoredId && config?.resolution.projectId
        ? { projectId: config.resolution.projectId, authoredId: intent.authoredId } : null),
      sourceSpan: diagnostic.span ?? null, artifactPointer: schema.artifactPointer ?? null,
      expectedDigest: schema.expectedDigest ?? null, actualDigest: schema.actualDigest ?? null,
      dependencyPath: stale?.dependencyPath ?? [],
      remediation: diagnostic.hint ?? "Correct the indicated source or artifact; no v2 acceptance is available in slice 2.",
      disposition: diagnostic.code === "MYL2210" ? "unapproved" : stale ? "stale" : "invalid",
    };
  }) };
}
