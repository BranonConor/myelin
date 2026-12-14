import type { TargetConfig } from "../config.js";
import type { ResolvedMyelin } from "../types.js";

export interface GeneratedFile {
  path: string;
  content: string;
}

export interface TargetBackend<TConfig extends TargetConfig = TargetConfig> {
  readonly type: TConfig["type"];
  generate(program: ResolvedMyelin, config: TConfig): GeneratedFile[];
}
