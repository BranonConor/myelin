import type {
  Literal,
  MyelinDocument,
  MyelinProject,
  ResolutionLock,
  ResolvedMyelin,
} from "./types.js";
import { refuseV2 } from "./resolution/artifact.js";

export function materializeResolvedDocument(
  document: MyelinDocument,
  resolution?: ResolutionLock,
  project?: MyelinProject,
): ResolvedMyelin {
  if (document.languageVersion === "0.5" || (resolution && "artifactVersion" in resolution)) refuseV2("materialization");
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
