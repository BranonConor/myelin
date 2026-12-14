import type { ReactTargetConfig } from "../config.js";
import { PromptScriptError, errorDiagnostic } from "../diagnostics.js";
import type { ResolvedPromptScript } from "../types.js";
import type { GeneratedFile, TargetBackend } from "./types.js";

export class ReactBackend implements TargetBackend<ReactTargetConfig> {
  readonly type = "react" as const;

  generate(_program: ResolvedPromptScript, _config: ReactTargetConfig): GeneratedFile[] {
    throw new PromptScriptError("React target is not implemented in the MVP.", [
      errorDiagnostic(
        "PS4001",
        "The React target is a typed architectural adapter only in v0.1. Use a vanilla target for deterministic generation.",
      ),
    ]);
  }
}
