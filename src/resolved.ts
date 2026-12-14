import type {
  Literal,
  MyelinDocument,
  ResolutionLock,
  ResolvedMyelin,
} from "./types.js";

export function materializeResolvedDocument(
  document: MyelinDocument,
  resolution?: ResolutionLock,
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
    resolution,
    tokens,
  };
}
