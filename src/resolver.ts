import type {
  MyelinDocument,
  ProjectGraph,
  ProjectSourceIdentity,
  ResolutionDecision,
  ResolutionLock,
  SoftIntent,
} from "./types.js";
import { graphIdentity } from "./project.js";
import { refuseV2 } from "./resolution/artifact.js";

export interface ResolutionContext {
  projectRoot: string;
  targetIds: string[];
  metadata?: Record<string, string>;
}

export interface AgentResolver {
  readonly id: string;
  readonly version: string;
  resolve(document: MyelinDocument, context: ResolutionContext): Promise<ResolutionDecision[]>;
}

export async function createResolutionLock(
  document: MyelinDocument,
  resolver: AgentResolver,
  context: ResolutionContext,
): Promise<ResolutionLock> {
  if (document.languageVersion === "0.5" || document.softIntents.some((intent) => intent.authoredId !== undefined)) refuseV2("resolve");
  const decisions = await resolver.resolve(document, context);
  assertResolutionDecisions(document, decisions);
  return {
    lockVersion: 1,
    sourceFile: document.sourceFile,
    sourceHash: document.sourceHash,
    resolver: { id: resolver.id, version: resolver.version },
    decisions,
  };
}

const forbiddenDecisionTerms = /(?:^|\.)(?:capabilit(?:y|ies)|grant|adapter|origin|scope|event|payment|file|operation|effect|permission|policy|retry|timeout|cancel)(?:\.|$)/iu;

function assertResolutionDecisions(
  document: MyelinDocument,
  decisions: ResolutionDecision[],
): void {
  const intents = new Map(document.softIntents.map((intent) => [intent.id, intent]));
  const seen = new Set<string>();
  for (const decision of decisions) {
    const intent = intents.get(decision.softIntentId);
    if (!intent) throw new Error(`Resolver returned a decision for unknown soft intent \`${decision.softIntentId}\`.`);
    if (seen.has(decision.softIntentId)) throw new Error(`Resolver returned duplicate decision \`${decision.softIntentId}\`.`);
    seen.add(decision.softIntentId);
    if (decision.kind !== intent.kind || decision.prompt !== intent.prompt) {
      throw new Error(`Resolver changed the identity or prompt of soft intent \`${decision.softIntentId}\`.`);
    }
    for (const name of Object.keys(decision.values)) {
      if (forbiddenDecisionTerms.test(name)) {
        throw new Error(`Resolver decision \`${name}\` attempts to create or widen security-relevant authority.`);
      }
    }
  }
  for (const intent of document.softIntents) {
    if (!seen.has(intent.id)) throw new Error(`Resolver omitted soft intent \`${intent.id}\`.`);
  }
}

export function createResolutionGraphInput(graph: ProjectGraph): ProjectSourceIdentity {
  return graphIdentity(graph);
}

export class MockResolver implements AgentResolver {
  readonly id = "mock";
  readonly version = "1";

  async resolve(document: MyelinDocument): Promise<ResolutionDecision[]> {
    if (document.languageVersion === "0.5") refuseV2("resolve");
    return document.softIntents.map((intent) => this.resolveIntent(intent));
  }

  private resolveIntent(intent: SoftIntent): ResolutionDecision {
    const normalized = `${intent.subject ?? ""} ${intent.prompt}`.toLowerCase();
    if (intent.kind === "prefer" && intent.subject === "typography") {
      const serif = /serif|editorial|literary/.test(normalized);
      return {
        softIntentId: intent.id,
        kind: intent.kind,
        prompt: intent.prompt,
        values: {
          "font.body": serif ? "Georgia, serif" : "Inter, system-ui, sans-serif",
          "font.heading": serif ? "Georgia, serif" : "Inter, system-ui, sans-serif",
        },
        rationale: serif
          ? "The deterministic mock maps editorial typography language to a system serif stack."
          : "The deterministic mock maps general typography preferences to a system sans-serif stack.",
      };
    }

    const calm = /calm|quiet|trust|editorial/.test(normalized);
    return {
      softIntentId: intent.id,
      kind: intent.kind,
      prompt: intent.prompt,
      values: calm
        ? {
            "color.background": "#f5f2ea",
            "color.surface": "#fffdf8",
            "color.text": "#24312b",
            "color.accent": "#365f4b",
            "radius.control": "10px",
          }
        : {
            "color.background": "#f4f6fb",
            "color.surface": "#ffffff",
            "color.text": "#172033",
            "color.accent": "#3157d5",
            "radius.control": "8px",
          },
      rationale: calm
        ? "The deterministic mock selected its calm editorial preset."
        : "The deterministic mock selected its neutral product preset.",
    };
  }
}

export type ResolverFactory = (options?: Record<string, unknown>) => AgentResolver;
