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
import {
  artifactDiagnostic, decisionDigest, readResolutionArtifact, sortArtifactDiagnostics,
  type ArtifactDiagnostic,
} from "./artifact.js";
import { checkProposalSource, createIntentInventory, loadIntentIndex } from "./identity.js";
import type {
  IntentKey, IntentRecord, ResolutionDecisionV2, TrustPolicy, VerificationContextV1, VerificationReceipt,
} from "./contracts.js";
import {
  assessProposalStaleness,
  createApprovalBuildInput,
  createIntentDependencyGraph,
  verifyProposalContext,
  type DecisionStaleness,
} from "./context.js";
import {
  materializeResolutionV2,
  reconstructConfiguredResolutionResolverIdentity,
} from "./generation.js";
import {
  authorizeResolution,
  readAttestation,
  type ResolutionAuthorization,
} from "./trust.js";

export interface ProtectedResolutionVerification {
  trustPolicy: TrustPolicy;
  verificationContext: VerificationContextV1;
  baselineReceipt: VerificationReceipt | null;
}

export interface ResolutionStatusDiagnostic extends Diagnostic {
  reason: string;
  phase: "schema" | "source" | "trust" | "acceptance";
  intentKey: IntentKey | null;
  sourceSpan: Diagnostic["span"] | null;
  artifactPointer: string | null;
  expectedDigest: string | null;
  actualDigest: string | null;
  dependencyPath: string[];
  remediation: string;
  disposition: "invalid" | "unapproved";
}

export interface ResolutionInspection {
  profile: "myelin-resolution-status/1";
  artifactVersion: 1 | 2 | null;
  disposition: "legacy-unverified" | "unapproved" | "approved-current" | "invalid";
  stages: {
    current: boolean;
    approved: boolean;
    buildable: boolean;
    materialized: boolean;
    previewed: boolean;
    built: boolean;
  };
  schemaValid: boolean | null;
  proposalDigest: string | null;
  contextValid: boolean | null;
  authorization: ResolutionAuthorization | null;
  intents: IntentRecord[];
  decisions: Array<{
    intentKey: IntentKey;
    schema: ResolutionDecisionV2["schema"];
    directContextDigest: string;
    transitiveContextDigest: string;
    dependencies: string[];
    values: Record<string, unknown>;
    effectiveValues: Record<string, unknown>;
    overrides: string[];
    retention: "generated" | "retained" | "superseded";
    staleness: "current" | "retainable" | "stale";
    invalidationReasons: string[];
    dependencyPath: string[];
    lineage: ResolutionDecisionV2["lineage"];
    provenance: string[];
  }>;
  diagnostics: ResolutionStatusDiagnostic[];
}

/** Read-only foundation status. This is not a context, provenance, or approval verifier. */
export async function inspectResolution(
  file: string,
  config: MyelinConfig | undefined,
  root: string,
  artifactFile?: string,
  protectedVerification?: ProtectedResolutionVerification,
): Promise<ResolutionInspection> {
  const result: Omit<ResolutionInspection, "diagnostics"> & { diagnostics: Diagnostic[] } = {
    profile: "myelin-resolution-status/1", artifactVersion: null, disposition: "unapproved",
    stages: { current: false, approved: false, buildable: false, materialized: false, previewed: false, built: false },
    schemaValid: null, proposalDigest: null, contextValid: null, authorization: null,
    intents: [], decisions: [], diagnostics: [],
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
        let sourceCurrent = true;
        try {
          checkProposalSource(artifact, project, config?.resolution.projectId ?? "");
        } catch (error) {
          if (!(error instanceof ArtifactError)) throw error;
          sourceCurrent = false;
          result.diagnostics.push(artifactDiagnostic(error));
        }
        let staleness = new Map<string, DecisionStaleness>();
        let trustedDependencies = new Map<string, readonly string[]>();
        let currentAuthorityDigest: string | null = null;
        let currentInputDigest: string | null = null;
        if (artifact.contextProfile === "whole-source/1" && config) {
          const resolver = await reconstructConfiguredResolutionResolverIdentity(config, root, artifact);
          const assessed = await assessProposalStaleness(artifact, project, config, root, resolver, sourceCurrent);
          staleness = new Map(assessed
            .map((entry) => [entry.intentKey.authoredId, entry]));
          trustedDependencies = createIntentDependencyGraph(result.intents, config.resolution.dependencies).dependencies;
          result.contextValid = assessed.every((entry) => entry.state === "current");
          result.stages.current = sourceCurrent && result.contextValid;
          if (result.contextValid) {
            const snapshot = await verifyProposalContext(artifact, project, config, root, resolver);
            currentAuthorityDigest = snapshot.authorityDigest;
            if (protectedVerification) {
              currentInputDigest = resolutionDigest("build-input", createApprovalBuildInput(
                artifact,
                project,
                config,
                protectedVerification.verificationContext.repositoryId,
                snapshot,
              ));
            }
          } else if (sourceCurrent) {
            result.diagnostics.push(artifactDiagnostic(new ArtifactError(
              "/context",
              "Current policy, authority, or toolchain context differs from the proposal.",
              "MYL2213",
            )));
          }
        }
        const materialized = materializeResolutionV2(project, artifact);
        result.decisions = artifact.decisions.map((decision) => {
          const effective = materialized.decisions.filter((value) =>
            value.intentKey.authoredId === decision.intentKey.authoredId);
          const intent = artifact.intents.find((candidate) =>
            candidate.intentKey.authoredId === decision.intentKey.authoredId)!;
          const digest = decisionDigest(decision);
          const origins = artifact.provenance.filter((entry) =>
            entry.outputDecisionDigests.includes(digest)
            || entry.retainedOrigins.some((origin) => origin.decisionDigest === digest));
          const retained = decision.lineage.some((lineage) => lineage.reason === "retained");
          const superseded = decision.lineage.some((lineage) => lineage.reason === "superseded");
          const stale = staleness.get(decision.intentKey.authoredId);
          return {
            intentKey: decision.intentKey,
            schema: decision.schema,
            directContextDigest: decision.directContextDigest,
            transitiveContextDigest: decision.transitiveContextDigest,
            dependencies: [...(trustedDependencies.get(decision.intentKey.authoredId) ?? [])],
            values: decision.values,
            effectiveValues: Object.fromEntries(effective.map((value) => [value.token, value.effective])),
            overrides: effective.filter((value) => value.overridden).map((value) => value.token),
            retention: retained ? "retained" as const : superseded ? "superseded" as const : "generated" as const,
            staleness: stale?.state ?? (sourceCurrent ? "current" as const : "stale" as const),
            invalidationReasons: stale?.reasons ?? (sourceCurrent ? [] : ["source-graph-changed"]),
            dependencyPath: stale?.dependencyPath ?? [],
            lineage: decision.lineage,
            provenance: origins.map((entry) => entry.invocationId),
          };
        });
        if (protectedVerification && currentAuthorityDigest !== null) {
          const trust = config?.resolution.trust;
          const [producerAttestations, approvals, retainedOrigins] = await Promise.all([
            Promise.all((trust?.producerAttestations ?? []).map((file) => readAttestation(path.resolve(root, file)))),
            Promise.all((trust?.approvals ?? []).map((file) => readAttestation(path.resolve(root, file)))),
            Promise.all((trust?.retainedOrigins ?? []).map(async (origin) => {
              const proposal = await readResolutionArtifact(path.resolve(root, origin.proposal));
              if ("lockVersion" in proposal) throw new ArtifactError("", "Retained origin must be a v2 proposal.", "MYL2216");
              return {
                proposal,
                producerAttestations: await Promise.all(origin.producerAttestations
                  .map((file) => readAttestation(path.resolve(root, file)))),
              };
            })),
          ]);
          result.authorization = authorizeResolution({
            proposal: artifact,
            producerAttestations,
            approvals,
            trustPolicy: protectedVerification.trustPolicy,
            verificationContext: protectedVerification.verificationContext,
            baselineReceipt: protectedVerification.baselineReceipt,
            currentAuthorityDigest,
            currentInputDigest: currentInputDigest ?? undefined,
            retainedOrigins,
          });
          for (const diagnostic of result.authorization.diagnostics) {
            const rendered = errorDiagnostic(
              diagnostic.code,
              diagnostic.message,
              undefined,
              "Correct the trust policy, attestation, scope, role, revocation, quorum, or exact input evidence.",
            );
            result.diagnostics.push(
              diagnostic.reason === "baseline-unverified" || diagnostic.reason === "authority-changed"
                ? { ...rendered, severity: "warning" }
                : rendered,
            );
          }
        } else if (config?.resolution.trust) {
          result.diagnostics.push({
            severity: "warning",
            code: "MYL2221",
            message: "Candidate trust evidence is present but no protected trust root, minimum epoch, repository identity, evaluation context, or baseline was supplied.",
            hint: "Run verification with out-of-band protected inputs; candidate configuration cannot establish authorization.",
          });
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
  const blocking = result.diagnostics.some((diagnostic) =>
    diagnostic.severity === "error" && diagnostic.code !== "MYL2210");
  if (blocking) result.disposition = "invalid";
  else if (result.authorization?.disposition === "authorized" && result.stages.current) {
    result.disposition = "approved-current";
    result.stages.approved = true;
    result.stages.buildable = true;
  }
  sortArtifactDiagnostics(result.diagnostics);
  return { ...result, diagnostics: result.diagnostics.map((diagnostic) => {
    const schema = diagnostic as Partial<ArtifactDiagnostic>;
    const intent = project.entry.softIntents.find((intent) => intent.authoredId
      && diagnostic.span?.start.file === intent.span.start.file
      && diagnostic.span.start.offset >= intent.span.start.offset
      && diagnostic.span.end.offset <= intent.span.end.offset);
    return {
      ...diagnostic,
      reason: schema.reason ?? (diagnostic.code === "MYL2201" ? "intent-identity"
        : diagnostic.code === "MYL2210" ? "approval-missing"
            : diagnostic.code === "MYL2221" ? "protected-trust-missing"
              : diagnostic.code === "MYL2226" ? "capability-sensitive"
                : diagnostic.code === "MYL2216" ? "legacy-artifact" : "source-invalid"),
      phase: schema.phase ?? (diagnostic.code === "MYL2210"
        ? "acceptance"
        : /^MYL222[0-6]$/u.test(diagnostic.code) ? "trust" : "source"),
      intentKey: intent?.authoredId && config?.resolution.projectId
        ? { projectId: config.resolution.projectId, authoredId: intent.authoredId } : null,
      sourceSpan: diagnostic.span ?? null, artifactPointer: schema.artifactPointer ?? null,
      expectedDigest: schema.expectedDigest ?? null, actualDigest: schema.actualDigest ?? null,
      dependencyPath: schema.dependencyPath ?? [],
      remediation: diagnostic.hint ?? "Correct the indicated source or artifact; v2 approval/build acceptance remains fail-closed.",
      disposition: diagnostic.severity === "warning"
        || diagnostic.code === "MYL2210"
        ? "unapproved" : "invalid",
    };
  }) };
}
