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

export type PublicConfigValue =
  | string
  | number
  | boolean
  | null
  | PublicConfigValue[]
  | { [key: string]: PublicConfigValue };

export interface CapabilityContractIdentity {
  module: string;
  name: string;
  digest: string;
}

export interface CapabilityAdapterIdentity {
  id: string;
  version: string;
  integrity: string;
  targets: string[];
}

export interface CapabilityBindingConfig {
  contract: CapabilityContractIdentity;
  adapter: CapabilityAdapterIdentity;
  publicOptions?: Record<string, PublicConfigValue>;
  source?: {
    module: string;
    export?: string;
    integrity?: string;
  };
}

export interface CapabilityGrantConfig {
  operations: string[];
  permissions: Record<string, PublicConfigValue | PublicConfigValue[]>;
}

export interface CustomCapabilityPolicy {
  operations: string[];
  resources: string[];
  redaction: "metadata-only" | "opaque";
  targets: string[];
  enforcement: "runtime";
  adapters: CapabilityAdapterIdentity[];
}

export interface CapabilityPolicyConfig {
  allowLoopbackDevelopmentOrigins?: boolean;
  customClasses?: Record<string, CustomCapabilityPolicy>;
}

export interface CapabilityConfig {
  bindings: Record<string, CapabilityBindingConfig>;
  grants: Record<string, CapabilityGrantConfig>;
  policy?: CapabilityPolicyConfig;
}

export interface AgentProviderConfig {
  adapter: string;
  module?: string;
  options?: Record<string, unknown>;
}

export interface AgentHarnessConfig {
  mode: "cli" | "ide" | "external";
  command?: string;
}

export interface ResolutionContextConfig {
  dependencies?: Record<string, string[]>;
  externalInputs?: Record<string, Array<{
    id: string;
    mediaType: string;
    storageId: string;
    encoding: "raw" | "jcs";
    digest: string;
  }>>;
  policy?: PublicConfigValue;
}

export interface MyelinConfig {
  languageVersion?: import("./types.js").LanguageVersion;
  entries: string[];
  targets?: TargetConfig[];
  resolution: {
    artifactVersion?: 1 | 2;
    projectId?: string;
    identityRegistry?: import("./resolution/contracts.js").IdentityRegistry;
    lockDirectory?: string;
    provider: AgentProviderConfig;
    harness: AgentHarnessConfig;
    context?: ResolutionContextConfig;
  };
  capabilities?: CapabilityConfig;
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
