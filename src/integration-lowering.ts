import { errorDiagnostic } from "./diagnostics.js";
import {
  capabilityContractDigest,
  validateCapabilityBindings,
  type CapabilityManifest,
  type CapabilityManifestEntry,
  type CapabilityPreflight,
} from "./capability-checker.js";
import type {
  IntegrationBindingConfig,
  IntegrationSchemaTypeConfig,
  MyelinConfig,
  PublicConfigValue,
  TargetConfig,
} from "./config.js";
import { hashValue } from "./hash.js";
import { sortProjectDiagnostics } from "./project.js";
import type {
  AwaitOperation,
  CapabilityDeclaration,
  CapabilityPermission,
  Diagnostic,
  IntegrationDeclaration,
  MyelinDocument,
  MyelinProject,
  TypeNode,
} from "./types.js";

export interface IntegrationManifestMetadata {
  authorityProfile: string;
  verbOperations: Array<{ verb: string; operation: string }>;
  implementation: {
    module: string;
    export?: string;
    integrity: string;
  };
  credentialSource: {
    id: string;
  };
  schemas: Array<{ alias: string; module: string; name: string }>;
}

export interface LoweredIntegrationContract {
  module: string;
  declaration: IntegrationDeclaration;
  contract?: CapabilityDeclaration;
  digest?: string;
  schemas: string[];
  diagnostics: Diagnostic[];
}

export function lowerIntegrationDeclaration(
  modulePath: string,
  declaration: IntegrationDeclaration,
  config: MyelinConfig,
  configFile = "myelin.config",
): LoweredIntegrationContract {
  const diagnostics: Diagnostic[] = [];
  const schemas = new Set<string>();
  const profile = config.integrations?.authorityProfiles[declaration.authorityProfile];
  if (!profile) {
    diagnostics.push(errorDiagnostic(
      "MYL6017",
      `Integration \`${declaration.name}\` requires missing trusted authority profile \`${declaration.authorityProfile}\` in ${configFile}.`,
      declaration.authoritySpan,
    ));
    return { module: modulePath, declaration, schemas: [], diagnostics };
  }
  if (profile.effectClass !== declaration.effectClass) {
    diagnostics.push(errorDiagnostic(
      "MYL6018",
      `Authority profile \`${declaration.authorityProfile}\` is ${profile.effectClass}, not the explicitly authored ${declaration.effectClass} class.`,
      declaration.classSpan,
    ));
    return { module: modulePath, declaration, schemas: [], diagnostics };
  }
  const contract = lowerIntegrationContract(declaration, profile.permissions, config, schemas, diagnostics);
  return {
    module: modulePath,
    declaration,
    contract,
    digest: contract ? capabilityContractDigest(modulePath, contract) : undefined,
    schemas: [...schemas].sort(compareBytes),
    diagnostics: sortProjectDiagnostics(diagnostics),
  };
}

export function validateIntegrationBindings(
  project: MyelinProject,
  config: MyelinConfig,
  target: TargetConfig,
  configFile = "myelin.config",
): CapabilityPreflight {
  if (project.entry.languageVersion !== "0.6") return { diagnostics: [] };
  const diagnostics: Diagnostic[] = [];
  const declarations = [...project.documents.entries()].flatMap(([modulePath, document]) =>
    document.integrations.map((declaration) => ({ modulePath, declaration })));
  const names = new Map<string, string>();
  const entries: CapabilityManifestEntry[] = [];

  for (const { modulePath, declaration } of declarations) {
    const previous = names.get(declaration.name);
    if (previous && previous !== modulePath) {
      diagnostics.push(errorDiagnostic(
        "MYL6016",
        `Integration name \`${declaration.name}\` collides across \`${previous}\` and \`${modulePath}\`; integration bindings require a unique nominal project identity.`,
        declaration.nameSpan,
      ));
      continue;
    }
    names.set(declaration.name, modulePath);
    const binding = config.integrations?.bindings[declaration.name];
    const lowered = lowerIntegrationDeclaration(modulePath, declaration, config, configFile);
    diagnostics.push(...lowered.diagnostics);
    if (!lowered.contract || !lowered.digest) continue;
    if (!binding) {
      diagnostics.push(errorDiagnostic(
        "MYL6019",
        `Integration \`${declaration.name}\` has no trusted integration binding in ${configFile}.`,
        declaration.span,
      ));
      continue;
    }
    if (binding.authorityProfile !== declaration.authorityProfile) {
      diagnostics.push(errorDiagnostic(
        "MYL6018",
        `Integration binding \`${declaration.name}\` names authority profile \`${binding.authorityProfile}\`, not \`${declaration.authorityProfile}\`.`,
        declaration.authoritySpan,
      ));
      continue;
    }

    const contract = lowered.contract;
    const digest = lowered.digest;
    const preflight = validateCapabilityBindings(
      singleIntegrationProject(project, modulePath, declaration, contract),
      integrationCapabilityConfig(config, declaration, binding),
      target,
      configFile,
    );
    diagnostics.push(...preflight.diagnostics);
    const entry = preflight.manifest?.capabilities[0];
    if (!entry || preflight.diagnostics.some((diagnostic) => diagnostic.severity === "error")) continue;
    if (binding.contract.module !== modulePath
      || binding.contract.name !== declaration.name
      || binding.contract.digest !== digest) {
      continue;
    }
    entries.push({
      ...entry,
      integration: {
        authorityProfile: declaration.authorityProfile,
        verbOperations: declaration.operations
          .map(({ verb, name }) => ({ verb, operation: name }))
          .sort((left, right) => compareBytes(left.operation, right.operation)),
        implementation: {
          module: binding.implementation.module,
          ...(binding.implementation.export ? { export: binding.implementation.export } : {}),
          integrity: binding.implementation.integrity,
        },
        credentialSource: { id: binding.credentialSource.id },
        schemas: lowered.schemas.map((alias) => {
          const schema = config.integrations!.schemas![alias]!;
          return { alias, module: schema.module, name: schema.name };
        }),
      },
    });
  }

  for (const name of Object.keys(config.integrations?.bindings ?? {}).sort(compareBytes)) {
    if (!names.has(name)) {
      diagnostics.push(errorDiagnostic("MYL6019", `Configured integration binding \`${name}\` is ambient authority not requested by source in ${configFile}.`));
    }
  }
  const ordered = sortProjectDiagnostics(diagnostics);
  if (ordered.some((diagnostic) => diagnostic.severity === "error")) return { diagnostics: ordered };
  const manifestBase = {
    version: 1 as const,
    projectGraphDigest: project.graph.hash,
    target: { id: target.id, type: target.type },
    capabilities: entries.sort((left, right) => compareBytes(left.alias, right.alias)),
    connectivity: {
      connectSrc: [...new Set(entries.flatMap((entry) =>
        ["network", "authentication", "payments"].includes(entry.contract.effectClass)
          ? [...(entry.permissions.effective.origin ?? []), ...(entry.permissions.effective.redirectOrigin ?? [])]
            .filter((value): value is string => typeof value === "string")
          : []))].sort(compareBytes),
    },
  };
  return { diagnostics: ordered, manifest: { ...manifestBase, digest: hashValue(manifestBase) } };
}

export function mergeCapabilityManifests(
  project: MyelinProject,
  target: TargetConfig,
  manifests: Array<CapabilityManifest | undefined>,
): CapabilityManifest {
  const capabilities = manifests.flatMap((manifest) => manifest?.capabilities ?? [])
    .sort((left, right) => compareBytes(left.alias, right.alias));
  const base = {
    version: 1 as const,
    projectGraphDigest: project.graph.hash,
    target: { id: target.id, type: target.type },
    capabilities,
    connectivity: {
      connectSrc: [...new Set(manifests.flatMap((manifest) => manifest?.connectivity.connectSrc ?? []))].sort(compareBytes),
    },
  };
  return { ...base, digest: hashValue(base) };
}

function lowerIntegrationContract(
  declaration: IntegrationDeclaration,
  permissions: Record<string, PublicConfigValue | PublicConfigValue[]>,
  config: MyelinConfig,
  schemas: Set<string>,
  diagnostics: Diagnostic[],
): CapabilityDeclaration | undefined {
  const effects: CapabilityDeclaration["effects"] = [];
  for (const operation of declaration.operations) {
    const inputType = expandType(operation.inputType, config, schemas, diagnostics);
    const successType = expandType(operation.resultType, config, schemas, diagnostics);
    const failures: CapabilityDeclaration["effects"][number]["failures"] = [];
    for (const failure of operation.failures) {
      const payloadType = failure.payloadType
        ? expandType(failure.payloadType, config, schemas, diagnostics)
        : undefined;
      if (failure.payloadType && !payloadType) return undefined;
      failures.push({
        name: failure.name,
        ...(payloadType ? { payloadType } : {}),
        retryable: failure.retryable,
        span: failure.span,
      });
    }
    if (!inputType || !successType) return undefined;
    effects.push({
      name: operation.name,
      inputType,
      successType,
      failures,
      idempotent: operation.safeToRetry,
      sensitive: ["analytics", "authentication", "payments", "files"].includes(declaration.effectClass)
        ? ["input", "success", "failure"]
        : [],
      span: operation.span,
    });
  }
  const expandedPermissions: CapabilityPermission[] = [];
  for (const [name, value] of Object.entries(permissions).sort(([left], [right]) => compareBytes(left, right))) {
    const values = Array.isArray(value) ? value : [value];
    if (values.length === 0 || values.some((entry) => !["string", "number", "boolean"].includes(typeof entry))) {
      diagnostics.push(errorDiagnostic(
        "MYL6020",
        `Authority profile permission \`${name}\` is not representable as a closed 0.4 literal permission.`,
        declaration.authoritySpan,
      ));
      return undefined;
    }
    expandedPermissions.push(...values.map((entry) => ({
      name,
      value: entry as CapabilityPermission["value"],
      span: declaration.authoritySpan,
    })));
  }
  return {
    name: declaration.name,
    exported: true,
    effectClass: declaration.effectClass,
    permissions: expandedPermissions,
    effects,
    span: declaration.span,
  };
}

function expandType(
  type: TypeNode,
  config: MyelinConfig,
  schemas: Set<string>,
  diagnostics: Diagnostic[],
): TypeNode | undefined {
  if (type.kind === "scalar" && ["string", "number", "boolean"].includes(type.name)) return type;
  if (type.kind === "scalar") {
    const schema = config.integrations?.schemas?.[type.name];
    if (!schema) {
      diagnostics.push(errorDiagnostic(
        "MYL6020",
        `Integration schema alias \`${type.name}\` is not a trusted imported closed structural schema.`,
        type.span,
      ));
      return undefined;
    }
    const authorityField = findAuthorityBearingSchemaField(schema.type);
    if (authorityField) {
      diagnostics.push(errorDiagnostic(
        "MYL6020",
        `Integration schema alias \`${type.name}\` hides authority-bearing field \`${authorityField}\`; authority must remain in the named profile and trusted binding.`,
        type.span,
      ));
      return undefined;
    }
    schemas.add(type.name);
    return configTypeToType(schema.type, type.span);
  }

  function findAuthorityBearingSchemaField(type: IntegrationSchemaTypeConfig): string | undefined {
    if (typeof type === "string") return undefined;
    if ("list" in type) return findAuthorityBearingSchemaField(type.list);
    if ("optional" in type) return findAuthorityBearingSchemaField(type.optional);
    for (const [name, fieldType] of Object.entries(type.record)) {
      if (/^(?:adapter|authorization|credential|header|implementation|namespace|origin|permission|provider|route|secret|token|url)$/iu.test(name)) {
        return name;
      }
      const nested = findAuthorityBearingSchemaField(fieldType);
      if (nested) return nested;
    }
    return undefined;
  }
  if (type.kind === "list") {
    const element = expandType(type.element, config, schemas, diagnostics);
    return element ? { ...type, element } : undefined;
  }
  if (type.kind === "optional") {
    const inner = expandType(type.inner, config, schemas, diagnostics);
    return inner ? { ...type, inner } : undefined;
  }
  const fields = type.fields.map((field) => ({
    ...field,
    type: expandType(field.type, config, schemas, diagnostics),
  }));
  if (fields.some((field) => !field.type)) return undefined;
  return {
    ...type,
    fields: fields.map((field) => ({ ...field, type: field.type! })),
  };
}

function configTypeToType(type: IntegrationSchemaTypeConfig, span: TypeNode["span"]): TypeNode {
  if (typeof type === "string") return { kind: "scalar", name: type, span };
  if ("list" in type) return { kind: "list", element: configTypeToType(type.list, span), span };
  if ("optional" in type) return { kind: "optional", inner: configTypeToType(type.optional, span), span };
  return {
    kind: "record",
    fields: Object.entries(type.record).sort(([left], [right]) => compareBytes(left, right))
      .map(([name, fieldType]) => ({ name, type: configTypeToType(fieldType, span), span })),
    span,
  };
}

function singleIntegrationProject(
  project: MyelinProject,
  modulePath: string,
  declaration: IntegrationDeclaration,
  contract: CapabilityDeclaration,
): MyelinProject {
  const awaitSteps: AwaitOperation[] = declaration.operations.map((operation) => ({
    kind: "await",
    site: `integration_${operation.name}`,
    capability: declaration.name,
    operation: operation.name,
    input: { kind: "record", fields: [], span: operation.inputSpan },
    span: operation.span,
  }));
  const document: MyelinDocument = {
    ...project.documents.get(modulePath)!,
    moduleKind: "app",
    capabilities: [contract],
    capabilityRequirements: [{
      mode: "use",
      alias: declaration.name,
      contract: declaration.name,
      span: declaration.span,
    }],
    actions: [{
      name: "$integration-lowering",
      operations: [],
      emissions: [],
      steps: awaitSteps,
      span: declaration.span,
    }],
    components: [],
    structure: [],
  };
  return {
    entry: document,
    documents: new Map([[modulePath, document]]),
    graph: {
      entry: modulePath,
      modules: [{ path: modulePath, sourceHash: document.sourceHash, imports: [] }],
      order: [modulePath],
      hash: project.graph.hash,
    },
    diagnostics: [],
  };
}

function integrationCapabilityConfig(
  config: MyelinConfig,
  declaration: IntegrationDeclaration,
  binding: IntegrationBindingConfig,
): MyelinConfig {
  return {
    ...config,
    integrations: undefined,
    capabilities: {
      bindings: {
        [declaration.name]: {
          contract: binding.contract,
          adapter: binding.adapter,
          publicOptions: binding.publicOptions,
          source: binding.implementation,
        },
      },
      grants: { [declaration.name]: binding.grant },
      policy: config.capabilities?.policy,
    },
  };
}

function compareBytes(left: string, right: string): number {
  return Buffer.from(left).compare(Buffer.from(right));
}
