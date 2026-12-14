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

export interface IntegrationAuthorityProfileConfig {
  effectClass: import("./types.js").EffectClass;
  permissions: Record<string, PublicConfigValue | PublicConfigValue[]>;
}

export type IntegrationSchemaTypeConfig =
  | "string"
  | "number"
  | "boolean"
  | { list: IntegrationSchemaTypeConfig }
  | { optional: IntegrationSchemaTypeConfig }
  | { record: Record<string, IntegrationSchemaTypeConfig> };

export interface IntegrationSchemaAliasConfig {
  module: string;
  name: string;
  type: IntegrationSchemaTypeConfig;
}

export interface IntegrationBindingConfig {
  contract: CapabilityContractIdentity;
  authorityProfile: string;
  adapter: CapabilityAdapterIdentity;
  implementation: {
    module: string;
    export?: string;
    integrity: string;
  };
  credentialSource: {
    id: string;
  };
  grant: CapabilityGrantConfig;
  publicOptions?: Record<string, PublicConfigValue>;
}

export interface IntegrationConfig {
  authorityProfiles: Record<string, IntegrationAuthorityProfileConfig>;
  bindings: Record<string, IntegrationBindingConfig>;
  schemas?: Record<string, IntegrationSchemaAliasConfig>;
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

export interface ResolutionExternalInput {
  id: string;
  mediaType: string;
  storageId: string;
  encoding: "raw" | "jcs";
  digest: string;
}

export interface ResolutionTrustConfig {
  repositoryId: string;
  policy: string;
  verificationContext: string;
  producerAttestations?: string[];
  approvals?: string[];
  retainedOrigins?: Array<{
    proposal: string;
    producerAttestations: string[];
  }>;
}

export interface MyelinConfig {
  languageVersion?: import("./types.js").LanguageVersion;
  entries: string[];
  targets?: TargetConfig[];
  resolution: {
    artifactVersion?: 1 | 2;
    projectId?: string;
    identityRegistry?: import("./resolution/contracts.js").IdentityRegistry;
    dependencies?: Record<string, string[]>;
    externalInputs?: Record<string, ResolutionExternalInput[]>;
    contextPolicy?: PublicConfigValue;
    trust?: ResolutionTrustConfig;
    lockDirectory?: string;
    provider: AgentProviderConfig;
    harness: AgentHarnessConfig;
  };
  capabilities?: CapabilityConfig;
  integrations?: IntegrationConfig;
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
