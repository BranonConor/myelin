export interface BaseTargetConfig {
  id: string;
  outDir: string;
}

export interface VanillaTargetConfig extends BaseTargetConfig {
  type: "vanilla";
  styling?: "css-files" | "inline";
  script?: "module" | "classic";
}

export interface ReactTargetConfig extends BaseTargetConfig {
  type: "react";
  styling?: "css-modules" | "plain-css";
  componentFormat?: "tsx";
}

export type TargetConfig = VanillaTargetConfig | ReactTargetConfig;

export interface AgentProviderConfig {
  adapter: string;
  module?: string;
  options?: Record<string, unknown>;
}

export interface AgentHarnessConfig {
  mode: "cli" | "ide" | "external";
  command?: string;
}

export interface PromptScriptConfig {
  entries: string[];
  targets: TargetConfig[];
  resolution: {
    lockDirectory?: string;
    provider: AgentProviderConfig;
    harness: AgentHarnessConfig;
  };
}

export function defineConfig(config: PromptScriptConfig): PromptScriptConfig {
  return config;
}
