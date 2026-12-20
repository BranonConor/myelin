import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getTargetConfigs, type MyelinConfig, type TargetConfig } from "./config.js";
import { validateCapabilityBindings, type CapabilityManifest } from "./capability-checker.js";
import { mergeCapabilityManifests, validateIntegrationBindings } from "./integration-lowering.js";
import { lowerProductProject, validateProductOperations } from "./product-lowering.js";
import { validateProject } from "./component-checker.js";
import { MyelinError, errorDiagnostic } from "./diagnostics.js";
import { materializeResolvedDocument } from "./resolved.js";
import { validateNeutralConfig } from "./neutral-presentation.js";
import type { GeneratedFile } from "./targets/types.js";
import { VanillaBackend } from "./targets/vanilla.js";
import type { MyelinDocument, MyelinProject, ResolutionLock } from "./types.js";
import { validateDocument } from "./validate.js";
import { refuseV2, validateResolutionArtifact, type ResolutionArtifact } from "./resolution/artifact.js";
import { validateTraceEquivalence } from "./trace-equivalence.js";
import {
  preparePresentationAttachments,
  type PreparedPresentationAttachments,
} from "./presentation-attachments.js";
import { applyAssetManifest, prepareAssets, type PreparedAssets } from "./assets.js";

export interface BuildOutput {
  targetId: string;
  files: string[];
}

export async function buildDocument(
  document: MyelinDocument,
  resolution: ResolutionArtifact | undefined,
  config: MyelinConfig,
  root: string,
  allowUnresolved = false,
  project?: MyelinProject,
): Promise<BuildOutput[]> {
  if (resolution) resolution = validateResolutionArtifact(resolution);
  if (document.languageVersion === "0.5" || config.languageVersion === "0.5"
    || config.resolution.artifactVersion === 2 || (resolution && "artifactVersion" in resolution)) refuseV2("build");
  const legacy: ResolutionLock | undefined = resolution && "lockVersion" in resolution ? resolution : undefined;
  document.languageVersion = config.languageVersion ?? "0.1";
  const validation = validateDocument(document, {
    resolution: legacy,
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
  const diagnostics = [...validation.diagnostics, ...projectDiagnostics, ...validateNeutralConfig(document, config)];
  if (project && (document.languageVersion === "0.6" || document.languageVersion === "0.7" || document.languageVersion === "0.8")) diagnostics.push(...validateProductOperations(project));
  const capabilityManifests = new Map<string, CapabilityManifest>();
  if ((document.languageVersion === "0.4" || document.languageVersion === "0.6" || document.languageVersion === "0.7" || document.languageVersion === "0.8") && project) {
    for (const target of getTargetConfigs(config)) {
      const preflight = validateCapabilityBindings(project, config, target);
      const integrationPreflight = validateIntegrationBindings(project, config, target);
      diagnostics.push(...preflight.diagnostics);
      diagnostics.push(...integrationPreflight.diagnostics);
      if (preflight.manifest || integrationPreflight.manifest) {
        capabilityManifests.set(target.id, mergeCapabilityManifests(project, target, [
          preflight.manifest,
          integrationPreflight.manifest,
        ]));
      }
    }
  }
  if (document.languageVersion === "0.4" || document.languageVersion === "0.6" || document.languageVersion === "0.7" || document.languageVersion === "0.8") {
    if (!project) {
      diagnostics.push(errorDiagnostic(
        "MYL5005",
        "Myelin 0.4 executable builds require the loaded project graph and checker-approved capability manifest.",
        document.span,
      ));
    }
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
  const productLowering = project && (document.languageVersion === "0.6" || document.languageVersion === "0.7" || document.languageVersion === "0.8")
    ? lowerProductProject(project, config)
    : { project, diagnostics: [] };
  if (productLowering.diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new MyelinError("Myelin product lowering failed.", productLowering.diagnostics);
  }
  const loweredProject = productLowering.project;
  const loweredDocument = loweredProject?.entry ?? document;
  const program = materializeResolvedDocument(loweredDocument, legacy, loweredProject);
  const outputs: BuildOutput[] = [];
  const attachmentPreflights = new Map<string, PreparedPresentationAttachments>();
  const assetPreflights = new Map<string, PreparedAssets>();
  if (project) {
    for (const target of getTargetConfigs(config)) {
      const assets = await prepareAssets(project, config, target, root);
      diagnostics.push(...assets.diagnostics);
      assetPreflights.set(target.id, assets);
      if (document.languageVersion === "0.7") {
        const preflight = await preparePresentationAttachments(project, config, target, root);
        diagnostics.push(...preflight.diagnostics);
        attachmentPreflights.set(target.id, preflight);
      }
    }
  }
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new MyelinError("Myelin presentation and asset validation failed.", diagnostics);
  }
  applyAssetManifest(program, assetPreflights.values().next().value?.manifest);
  const prepared = getTargetConfigs(config).map((target) => {
    const attachments = attachmentPreflights.get(target.id);
    const assets = assetPreflights.get(target.id);
    return {
      target,
      files: [
        ...generateTarget(program, target, capabilityManifests.get(target.id), attachments?.manifest, assets?.manifest),
        ...(attachments?.files ?? []),
        ...(assets?.files ?? []),
      ],
    };
  });

  for (const { target, files } of prepared) {
    if (project && loweredProject && (document.languageVersion === "0.6" || document.languageVersion === "0.7" || document.languageVersion === "0.8")) {
      const sourceMapFile = files.find((file) => file.path === "myelin.sources.json");
      let generated: unknown;
      try {
        generated = sourceMapFile ? JSON.parse(sourceMapFile.content) : undefined;
      } catch {
        generated = undefined;
      }
      const trace = validateTraceEquivalence(project, loweredProject, generated);
      if (!trace.valid) throw new MyelinError("Myelin trace equivalence failed.", trace.diagnostics);
    }
  }

  for (const { target, files } of prepared) {
    const outDir = path.resolve(root, target.outDir);
    await mkdir(outDir, { recursive: true });
    for (const file of files) {
      const destination = path.join(outDir, file.path);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, file.bytes ?? file.content);
    }

    outputs.push({ targetId: target.id, files: files.map((file) => path.join(outDir, file.path)) });
  }
  return outputs;
}

function generateTarget(
  program: ReturnType<typeof materializeResolvedDocument>,
  target: TargetConfig,
  capabilityManifest?: CapabilityManifest,
  presentationManifest?: import("./presentation-attachments.js").PresentationAttachmentManifest,
  assetManifest?: import("./assets.js").AssetManifest,
): GeneratedFile[] {
  switch (target.type) {
    case "vanilla":
      return new VanillaBackend().generate(program, target, capabilityManifest, presentationManifest, assetManifest);
    default:
      throw new MyelinError("Unknown compiler target.", [
        errorDiagnostic("MYL4000", `Unknown target type: ${(target as TargetConfig).type}`),
      ]);
  }
}
