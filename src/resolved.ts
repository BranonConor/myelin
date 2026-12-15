import type {
  Literal,
  MyelinDocument,
  MyelinProject,
  ResolutionLock,
  ResolvedMyelin,
} from "./types.js";
import type { ResolutionProposalV2 } from "./resolution/contracts.js";
import { materializeResolutionV2 } from "./resolution/generation.js";
import { refuseV2 } from "./resolution/artifact.js";

export function materializeResolvedDocument(
  document: MyelinDocument,
  resolution?: ResolutionLock,
  project?: MyelinProject,
): ResolvedMyelin {
  if (document.languageVersion === "0.5") refuseV2("materialization");
  const tokens: Record<string, Literal> = {};
  for (const decision of resolution?.decisions ?? []) {
    Object.assign(tokens, decision.values);
  }
  for (const token of document.designTokens) {
    tokens[token.name] = token.value;
  }
  return {
    kind: "ResolvedMyelin",
    document,
    project,
    resolution,
    tokens,
  };
}

export function materializeAcceptedResolutionV2(
  document: MyelinDocument,
  resolution: ResolutionProposalV2,
  project: MyelinProject,
): ResolvedMyelin {
  const materialized = materializeResolutionV2(project, resolution);
  return {
    kind: "ResolvedMyelin",
    document,
    project,
    resolution,
    tokens: materialized.tokens,
  };
}
