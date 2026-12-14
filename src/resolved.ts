import type {
  Literal,
  MyelinDocument,
  MyelinProject,
  ResolutionLock,
  ResolvedMyelin,
} from "./types.js";
import { refuseV2 } from "./resolution/artifact.js";
import type { ResolutionDecisionV2 } from "./resolution/contracts.js";

export function materializePresentationDecision(decision: ResolutionDecisionV2): Record<string, Literal> {
  if (decision.schema === "presentation.palette/1") {
    return {
      "color.background": decision.values["color.background"],
      "color.surface": decision.values["color.surface"],
      "color.text": decision.values["color.text"],
      "color.accent": decision.values["color.accent"],
      "radius.control": `${decision.values["radius.control"].value}px`,
    };
  }
  const font = (value: "system-sans" | "system-serif"): string =>
    value === "system-serif" ? "Georgia, serif" : "system-ui, sans-serif";
  return {
    "font.body": font(decision.values["font.body"]),
    "font.heading": font(decision.values["font.heading"]),
  };
}

export function effectivePresentationValues(
  document: MyelinDocument,
  decisions: ResolutionDecisionV2[],
): Array<{ token: string; proposed: Literal; effective: Literal; strictOverride: boolean }> {
  const proposed = Object.assign({}, ...decisions.map(materializePresentationDecision)) as Record<string, Literal>;
  const strict = new Map(document.designTokens.map((token) => [token.name, token.value]));
  return Object.entries(proposed).sort(([a], [b]) => Buffer.from(a).compare(Buffer.from(b))).map(([token, value]) => ({
    token,
    proposed: value,
    effective: strict.get(token) ?? value,
    strictOverride: strict.has(token),
  }));
}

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
