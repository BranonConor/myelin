import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getTargetConfigs, type MyelinConfig, type TargetConfig } from "./config.js";
import { MyelinError, errorDiagnostic } from "./diagnostics.js";
import { materializeResolvedDocument } from "./resolved.js";
import type { GeneratedFile } from "./targets/types.js";
import { VanillaBackend } from "./targets/vanilla.js";
import type { MyelinDocument, ResolutionLock } from "./types.js";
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
): Promise<BuildOutput[]> {
  document.languageVersion = config.languageVersion ?? "0.1";
  const validation = validateDocument(document, {
    resolution,
    allowUnresolved,
    languageVersion: document.languageVersion,
  });
  if (!validation.valid) throw new MyelinError("Myelin validation failed.", validation.diagnostics);
  const program = materializeResolvedDocument(document, resolution);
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
