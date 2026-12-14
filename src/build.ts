import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getTargetConfigs, type MyelinConfig, type TargetConfig } from "./config.js";
import { validateCapabilityBindings, type CapabilityManifest } from "./capability-checker.js";
import { validateProject } from "./component-checker.js";
import { MyelinError, errorDiagnostic } from "./diagnostics.js";
import { materializeResolvedDocument } from "./resolved.js";
import type { GeneratedFile } from "./targets/types.js";
import { VanillaBackend } from "./targets/vanilla.js";
import type { MyelinDocument, MyelinProject, ResolutionLock } from "./types.js";
import { validateDocument } from "./validate.js";

export interface BuildOutput {
  targetId: string;
  files: string[];
}

export async function buildDocument(
  document: MyelinDocument,
  resolution: ResolutionLock | undefined,
  config: MyelinConfig,
  root: string,
  allowUnresolved = false,
  project?: MyelinProject,
): Promise<BuildOutput[]> {
  document.languageVersion = config.languageVersion ?? "0.1";
  const validation = validateDocument(document, {
    resolution,
    allowUnresolved,
    languageVersion: document.languageVersion,
  });
  const projectDiagnostics = project
    ? [
        ...project.diagnostics,
        ...[...project.documents.values()].filter((projectDocument) => projectDocument !== document).flatMap((projectDocument) =>
          validateDocument(projectDocument, {
            resolution: undefined,
            allowUnresolved,
            languageVersion: projectDocument.languageVersion,
          }).diagnostics),
        ...validateProject(project).diagnostics,
      ]
    : [];
  const diagnostics = [...validation.diagnostics, ...projectDiagnostics];
  const capabilityManifests = new Map<string, CapabilityManifest>();
  if (document.languageVersion === "0.4" && project) {
    for (const target of getTargetConfigs(config)) {
      const preflight = validateCapabilityBindings(project, config, target);
      diagnostics.push(...preflight.diagnostics);
      if (preflight.manifest) capabilityManifests.set(target.id, preflight.manifest);
    }
  }
  if (document.languageVersion === "0.4") {
    if (!project) {
      diagnostics.push(errorDiagnostic(
        "MYL5005",
        "Myelin 0.4 executable builds require the loaded project graph and checker-approved capability manifest.",
        document.span,
      ));
    }
    diagnostics.push(...validateAsyncRuntimeSlice(project ?? {
      entry: document,
      documents: new Map([[document.sourceFile, document]]),
    }));
  }
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new MyelinError("Myelin validation failed.", diagnostics);
  }
  if (document.languageVersion === "0.3" && document.imports.length > 0 && !project) {
    throw new MyelinError("Myelin 0.3 project graph is required.", [
      errorDiagnostic(
        "MYL4090",
        "Building an imported 0.3 component requires the loaded deterministic project graph.",
        document.imports[0]?.span,
        "Use the CLI build command or pass the `MyelinProject` returned by `loadProject`.",
      ),
    ]);
  }
  const program = materializeResolvedDocument(document, resolution, project);
  const outputs: BuildOutput[] = [];

  for (const target of getTargetConfigs(config)) {
    const files = generateTarget(program, target, capabilityManifests.get(target.id));
    const outDir = path.resolve(root, target.outDir);
    await mkdir(outDir, { recursive: true });
    for (const file of files) {
      const destination = path.join(outDir, file.path);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, file.content, "utf8");
    }

    outputs.push({ targetId: target.id, files: files.map((file) => path.join(outDir, file.path)) });
  }
  return outputs;
}

function generateTarget(
  program: ReturnType<typeof materializeResolvedDocument>,
  target: TargetConfig,
  capabilityManifest?: CapabilityManifest,
): GeneratedFile[] {
  switch (target.type) {
    case "vanilla":
      return new VanillaBackend().generate(program, target, capabilityManifest);
    default:
      throw new MyelinError("Unknown compiler target.", [
        errorDiagnostic("MYL4000", `Unknown target type: ${(target as TargetConfig).type}`),
      ]);
  }
}

function validateAsyncRuntimeSlice(
  project: Pick<MyelinProject, "entry" | "documents">,
): ReturnType<typeof errorDiagnostic>[] {
  const diagnostics: ReturnType<typeof errorDiagnostic>[] = [];
  const visit = (steps: import("./types.js").ActionStep[]): void => {
    for (const step of steps) {
      if (step.kind === "cancel") {
        diagnostics.push(errorDiagnostic(
          "MYL5015",
          `Explicit cancellation \`${step.action}.${step.site}\` requires structured-concurrency runtime slice 4.`,
          step.span,
          "Slice 3 routes adapter cancellation outcomes but does not approximate explicit task-slot cancellation.",
        ));
        continue;
      }
      if (step.kind !== "await") continue;
      if (step.policy?.kind === "all") {
        diagnostics.push(errorDiagnostic(
          "MYL5011",
          "Keyed `all` concurrency requires structured-concurrency runtime slice 4.",
          step.policy.span,
          "Slice 3 accepts one active `latest` holder per owner/action/await site and fails closed on overlap; it does not implement supersession.",
        ));
      }
      if (step.timeout) {
        diagnostics.push(errorDiagnostic(
          "MYL5012",
          "Timeout execution requires structured-concurrency runtime slice 4.",
          step.timeout.span,
        ));
      }
      if (step.retry?.kind === "bounded") {
        diagnostics.push(errorDiagnostic(
          "MYL5012",
          "Retry execution requires structured-concurrency runtime slice 4.",
          step.retry.span,
        ));
      }
      if (!step.outcome) continue;
      visit(step.outcome.success.steps);
      for (const branch of step.outcome.failure.cases) visit(branch.steps);
      if (step.outcome.failure.otherwise) visit(step.outcome.failure.otherwise.steps);
      if (step.outcome.failure.finally) visit(step.outcome.failure.finally.steps);
      visit(step.outcome.cancelled.steps);
    }
  };
  for (const document of project.documents.values()) {
    for (const action of document.actions) visit(action.steps);
    for (const component of document.components) {
      for (const action of component.actions) visit(action.steps);
    }
  }
  return diagnostics;
}
