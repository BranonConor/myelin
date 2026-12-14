import type { TargetConfig } from "../config.js";
import type { ResolvedPromptScript } from "../types.js";

export interface GeneratedFile {
  path: string;
  content: string;
}

export interface TargetBackend<TConfig extends TargetConfig = TargetConfig> {
  readonly type: TConfig["type"];
  generate(program: ResolvedPromptScript, config: TConfig): GeneratedFile[];
}
