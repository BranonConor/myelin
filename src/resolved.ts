import type {
  Literal,
  PromptScriptDocument,
  ResolutionLock,
  ResolvedPromptScript,
} from "./types.js";

export function materializeResolvedDocument(
  document: PromptScriptDocument,
  resolution?: ResolutionLock,
): ResolvedPromptScript {
  const tokens: Record<string, Literal> = {};
  for (const decision of resolution?.decisions ?? []) {
    Object.assign(tokens, decision.values);
  }
  for (const token of document.designTokens) {
    tokens[token.name] = token.value;
  }
  return {
    kind: "ResolvedPromptScript",
    document,
    resolution,
    tokens,
  };
}
