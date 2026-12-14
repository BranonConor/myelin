import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getTargetConfigs, type MyelinConfig, type TargetConfig } from "./config.js";
import { validateCapabilityBindings } from "./capability-checker.js";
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
  if (document.languageVersion === "0.4" && project) {
    for (const target of getTargetConfigs(config)) {
      diagnostics.push(...validateCapabilityBindings(project, config, target).diagnostics);
    }
  }
  if (document.languageVersion === "0.4" && !diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    diagnostics.push(errorDiagnostic(
      "MYL5005",
      "Myelin 0.4 capability preflight passed, but async effect execution is unavailable until runtime slice 3.",
      document.span,
      "Bindings, grants, target enforceability, and the canonical permission manifest are valid; no executable target files were generated.",
    ));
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
    const files = generateTarget(program, target);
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
): GeneratedFile[] {
  switch (target.type) {
    case "vanilla":
      return new VanillaBackend().generate(program, target);
    default:
      throw new MyelinError("Unknown compiler target.", [
        errorDiagnostic("MYL4000", `Unknown target type: ${(target as TargetConfig).type}`),
      ]);
  }
}
