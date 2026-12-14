import type {
  MyelinDocument,
  ProjectGraph,
  ProjectSourceIdentity,
  ResolutionDecision,
  ResolutionLock,
  SoftIntent,
} from "./types.js";
import { graphIdentity } from "./project.js";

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
  const decisions = await resolver.resolve(document, context);
  return {
    lockVersion: 1,
    sourceFile: document.sourceFile,
    sourceHash: document.sourceHash,
    resolver: { id: resolver.id, version: resolver.version },
    decisions,
  };
}

export function createResolutionGraphInput(graph: ProjectGraph): ProjectSourceIdentity {
  return graphIdentity(graph);
}

export class MockResolver implements AgentResolver {
  readonly id = "mock";
  readonly version = "1";

  async resolve(document: MyelinDocument): Promise<ResolutionDecision[]> {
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
