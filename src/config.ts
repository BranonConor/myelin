export interface BaseTargetConfig {
  id: string;
  outDir: string;
}

export interface VanillaTargetConfig extends BaseTargetConfig {
  type: "vanilla";
  styling?: "css-files" | "inline";
  script?: "module" | "classic";
}

export type TargetConfig = VanillaTargetConfig;

export interface AgentProviderConfig {
  adapter: string;
  module?: string;
  options?: Record<string, unknown>;
}

export interface AgentHarnessConfig {
  mode: "cli" | "ide" | "external";
  command?: string;
}

export interface MyelinConfig {
  languageVersion?: "0.1" | "0.2" | "0.3" | "0.4";
  entries: string[];
  targets?: TargetConfig[];
  resolution: {
    lockDirectory?: string;
    provider: AgentProviderConfig;
    harness: AgentHarnessConfig;
  };
}

export function defineMyelinConfig(config: MyelinConfig): MyelinConfig {
  return config;
}

export function getTargetConfigs(config: MyelinConfig): TargetConfig[] {
  return config.targets ?? [{
    id: "web",
    type: "vanilla",
    outDir: "dist",
    styling: "css-files",
    script: "module",
  }];
}
