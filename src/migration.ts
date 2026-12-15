import { errorDiagnostic } from "./diagnostics.js";
import type { Diagnostic, MyelinProject, SourceSpan } from "./types.js";

export type MigrationDisposition = "candidate" | "unsupported" | "already-product";

export interface MigrationCandidate {
  id: string;
  file: string;
  span: SourceSpan;
  construct: string;
  disposition: MigrationDisposition;
  productOptions: string[];
  reason: string;
  automatic: false;
}

export interface MigrationReport {
  version: 1;
  sourceLanguageVersion: string;
  targetLanguageVersion: "0.6";
  projectHash: string;
  applicable: boolean;
  mutationsApplied: false;
  summary: {
    candidates: number;
    unsupported: number;
    alreadyProduct: number;
  };
  candidates: MigrationCandidate[];
  diagnostics: Diagnostic[];
  workflow: string[];
}

export function analyzeProductMigration(project: MyelinProject): MigrationReport {
  const candidates: MigrationCandidate[] = [];
  const diagnostics: Diagnostic[] = [];
  if (project.entry.languageVersion !== "0.4") {
    diagnostics.push(errorDiagnostic(
      "MYL6060",
      `Product migration analysis accepts explicit language version 0.4; received ${project.entry.languageVersion}.`,
      project.entry.span,
    ));
  }
  for (const [modulePath, document] of project.documents) {
    for (const state of document.state) {
      candidates.push({
        id: `${modulePath}:state:${state.name}`,
        file: modulePath,
        span: state.span,
        construct: `state ${state.name}`,
        disposition: "candidate",
        productOptions: [
          `${state.name}: information <same-type> = <same-expression>`,
          `${state.name}: temporary <same-type> = <same-expression>`,
          `${state.name}: remembered <same-type> = <same-expression>`,
        ],
        reason: "Runtime storage can be preserved, but application, temporary, or remembered product intent cannot be inferred.",
        automatic: false,
      });
    }
    for (const derived of document.derived) {
      candidates.push({
        id: `${modulePath}:derived:${derived.name}`,
        file: modulePath,
        span: derived.span,
        construct: `derived ${derived.name}`,
        disposition: "candidate",
        productOptions: [`${derived.name}: derived <same-type> = <same-expression>`],
        reason: "The derived category is exact, but moving declarations into an information block is emitted only after explicit review of the surrounding source diff.",
        automatic: false,
      });
    }
    for (const capability of document.capabilities) {
      candidates.push({
        id: `${modulePath}:capability:${capability.name}`,
        file: modulePath,
        span: capability.span,
        construct: `capability ${capability.name}`,
        disposition: "unsupported",
        productOptions: [],
        reason: "An integration name, product verb, authority profile, and trusted binding cannot be inferred from a capability contract.",
        automatic: false,
      });
    }
    for (const action of [
      ...document.actions,
      ...document.components.flatMap((component) => component.actions),
    ]) {
      for (const step of allSteps(action.steps)) {
        if (step.kind !== "await") continue;
        candidates.push({
          id: `${modulePath}:await:${action.name}:${step.site}`,
          file: modulePath,
          span: step.span,
          construct: `await ${action.name}.${step.site}`,
          disposition: "unsupported",
          productOptions: [],
          reason: "Product operation, integration, waiting language, outcome words, retry wording, and phase names are authored intent and cannot be inferred from strict task mechanics.",
          automatic: false,
        });
      }
    }
  }
  const summary = {
    candidates: candidates.filter((candidate) => candidate.disposition === "candidate").length,
    unsupported: candidates.filter((candidate) => candidate.disposition === "unsupported").length,
    alreadyProduct: candidates.filter((candidate) => candidate.disposition === "already-product").length,
  };
  return {
    version: 1,
    sourceLanguageVersion: project.entry.languageVersion,
    targetLanguageVersion: "0.6",
    projectHash: project.graph.hash,
    applicable: diagnostics.length === 0,
    mutationsApplied: false,
    summary,
    candidates,
    diagnostics,
    workflow: [
      "Keep the original 0.4 project and trusted configuration unchanged.",
      "Review every candidate and choose product vocabulary explicitly; do not infer authority, integrations, phase targets, or product intent.",
      "Author the 0.6 result in a separate output tree or branch.",
      "Run check, semantic before/after review, trace equivalence, deterministic build, and runtime conformance.",
      "Replace the original only after independent review; reverting means discarding the separate 0.6 output.",
    ],
  };
}

function allSteps(steps: import("./types.js").ActionStep[]): import("./types.js").ActionStep[] {
  return steps.flatMap((step) => step.kind === "await" && step.outcome
    ? [
        step,
        ...allSteps(step.outcome.success.steps),
        ...step.outcome.failure.cases.flatMap((branch) => allSteps(branch.steps)),
        ...(step.outcome.failure.otherwise ? allSteps(step.outcome.failure.otherwise.steps) : []),
        ...(step.outcome.failure.finally ? allSteps(step.outcome.failure.finally.steps) : []),
        ...allSteps(step.outcome.cancelled.steps),
      ]
    : [step]);
}
