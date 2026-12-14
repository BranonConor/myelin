import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PromptScriptConfig, TargetConfig } from "./config.js";
import { PromptScriptError, errorDiagnostic } from "./diagnostics.js";
import { materializeResolvedDocument } from "./resolved.js";
import { ReactBackend } from "./targets/react.js";
import type { GeneratedFile } from "./targets/types.js";
import { VanillaBackend } from "./targets/vanilla.js";
import type { PromptScriptDocument, ResolutionLock } from "./types.js";
import { validateDocument } from "./validate.js";

export interface BuildOutput {
  targetId: string;
  files: string[];
}

export async function buildDocument(
  document: PromptScriptDocument,
  resolution: ResolutionLock | undefined,
  config: PromptScriptConfig,
  root: string,
  allowUnresolved = false,
): Promise<BuildOutput[]> {
  const validation = validateDocument(document, { resolution, allowUnresolved });
  if (!validation.valid) throw new PromptScriptError("PromptScript validation failed.", validation.diagnostics);
  const program = materializeResolvedDocument(document, resolution);
  const outputs: BuildOutput[] = [];

  for (const target of config.targets) {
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
    case "react":
      return new ReactBackend().generate(program, target);
    default:
      throw new PromptScriptError("Unknown compiler target.", [
        errorDiagnostic("PS4000", `Unknown target type: ${(target as TargetConfig).type}`),
      ]);
  }
}
