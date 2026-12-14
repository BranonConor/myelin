import type {
  Literal,
  MyelinDocument,
  MyelinProject,
  ResolutionLock,
  ResolvedMyelin,
} from "./types.js";

export function materializeResolvedDocument(
  document: MyelinDocument,
  resolution?: ResolutionLock,
  project?: MyelinProject,
): ResolvedMyelin {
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
