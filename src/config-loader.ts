import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import type { PromptScriptConfig, TargetConfig } from "./config.js";
import { PromptScriptError, errorDiagnostic } from "./diagnostics.js";

const configNames = [
  "promptscript.config.ts",
  "promptscript.config.mjs",
  "promptscript.config.js",
  "promptscript.config.json",
];

export async function findConfig(cwd: string): Promise<string | undefined> {
  for (const name of configNames) {
    const candidate = path.join(cwd, name);
    try {
      await readFile(candidate, "utf8");
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return undefined;
}

export async function loadConfig(configPath: string): Promise<PromptScriptConfig> {
  const absolute = path.resolve(configPath);
  let value: unknown;
  if (absolute.endsWith(".json")) {
    value = JSON.parse(await readFile(absolute, "utf8"));
  } else if (absolute.endsWith(".ts")) {
    const source = await readFile(absolute, "utf8");
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ES2022,
        verbatimModuleSyntax: true,
      },
      fileName: absolute,
      reportDiagnostics: true,
    });
    const errors = transpiled.diagnostics?.filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error) ?? [];
    if (errors.length > 0) {
      throw new PromptScriptError("Invalid TypeScript configuration.", errors.map((diagnostic) =>
        errorDiagnostic("PS3001", ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"))));
    }
    const url = `data:text/javascript;base64,${Buffer.from(transpiled.outputText).toString("base64")}`;
    value = (await import(url)).default;
  } else {
    value = (await import(`${pathToFileURL(absolute).href}?t=${Date.now()}`)).default;
  }
  return validateConfig(value, absolute);
}

function validateConfig(value: unknown, file: string): PromptScriptConfig {
  if (!isRecord(value)) {
    throw configError(file, "Configuration must export a default object.");
  }
  if (!Array.isArray(value.entries) || !value.entries.every((entry) => typeof entry === "string")) {
    throw configError(file, "`entries` must be an array of PromptScript file paths.");
  }
  if (!Array.isArray(value.targets) || !value.targets.every(isTarget)) {
    throw configError(file, "`targets` must contain valid vanilla or React target objects.");
  }
  if (!isRecord(value.resolution) || !isRecord(value.resolution.provider) || !isRecord(value.resolution.harness)) {
    throw configError(file, "`resolution` must declare provider and harness objects.");
  }
  if (typeof value.resolution.provider.adapter !== "string") {
    throw configError(file, "`resolution.provider.adapter` must be a string.");
  }
  if (!["cli", "ide", "external"].includes(String(value.resolution.harness.mode))) {
    throw configError(file, "`resolution.harness.mode` must be cli, ide, or external.");
  }
  return value as unknown as PromptScriptConfig;
}

function isTarget(value: unknown): value is TargetConfig {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.outDir === "string"
    && (value.type === "vanilla" || value.type === "react");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function configError(file: string, message: string): PromptScriptError {
  return new PromptScriptError("Invalid PromptScript configuration.", [
    errorDiagnostic("PS3000", `${file}: ${message}`),
  ]);
}
