import type { ReactTargetConfig } from "../config.js";
import { MyelinError, errorDiagnostic } from "../diagnostics.js";
import type { ResolvedMyelin } from "../types.js";
import type { GeneratedFile, TargetBackend } from "./types.js";

export class ReactBackend implements TargetBackend<ReactTargetConfig> {
  readonly type = "react" as const;

  generate(_program: ResolvedMyelin, _config: ReactTargetConfig): GeneratedFile[] {
    throw new MyelinError("React target is not implemented in the MVP.", [
      errorDiagnostic(
        "MYL4001",
        "The React target is a typed architectural adapter only in v0.1. Use a vanilla target for deterministic generation.",
      ),
    ]);
  }
}
