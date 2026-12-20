import { errorDiagnostic } from "./diagnostics.js";
import { builtInBrowserAdapterForId } from "./browser-adapters.js";
import type {
  CapabilityBindingConfig,
  CapabilityGrantConfig,
  MyelinConfig,
  PublicConfigValue,
  TargetConfig,
} from "./config.js";
import { hashValue } from "./hash.js";
import { sortProjectDiagnostics } from "./project.js";
import { assignable, checkExpression, typeName } from "./semantic.js";
import type {
  ActionDeclaration,
  ActionStep,
  CapabilityDeclaration,
  CapabilityRequirement,
  ComponentDeclaration,
  Diagnostic,
  EffectDeclaration,
  Expression,
  Literal,
  MyelinDocument,
  MyelinProject,
  StructuralNode,
  TypeNode,
  ValidationResult,
} from "./types.js";

interface ContractSymbol {
  path: string;
  declaration: CapabilityDeclaration;
}

interface ComponentSymbol {
  path: string;
  declaration: ComponentDeclaration;
}

export function validateCapabilityProject(project: MyelinProject): ValidationResult {
  const diagnostics: Diagnostic[] = [];
  if (project.entry.languageVersion !== "0.4" && project.entry.languageVersion !== "0.5" && project.entry.languageVersion !== "0.6" && project.entry.languageVersion !== "0.7" && project.entry.languageVersion !== "0.8") return { diagnostics, valid: true };
  const contracts = new Map<string, ContractSymbol>();
  const components = new Map<string, ComponentSymbol>();
  for (const [modulePath, document] of project.documents) {
    for (const contract of document.capabilities) contracts.set(symbolKey(modulePath, contract.name), { path: modulePath, declaration: contract });
    for (const component of document.components) components.set(symbolKey(modulePath, component.name), { path: modulePath, declaration: component });
  }
  for (const [modulePath, document] of project.documents) {
    const visibleContracts = visibleSymbols(project, modulePath, contracts);
    const visibleComponents = visibleSymbols(project, modulePath, components);
    if (document.moduleKind === "app") {
      validateScope(
        document,
        document.capabilityRequirements,
        document.actions,
        document.structure,
        new Map([...document.state, ...document.derived].map((declaration) => [declaration.name, declaration.valueType])),
        visibleContracts,
        visibleComponents,
        diagnostics,
      );
    }
    for (const component of document.components) {
      validateScope(
        document,
        component.capabilityRequirements,
        component.actions,
        component.structure,
        new Map([...component.inputs, ...component.state, ...component.derived].map((declaration) => [declaration.name, declaration.valueType])),
        visibleContracts,
        visibleComponents,
        diagnostics,
      );
    }
  }
  const ordered = sortProjectDiagnostics(diagnostics);
  return { diagnostics: ordered, valid: !ordered.some((diagnostic) => diagnostic.severity === "error") };
}

  export interface CapabilityManifest {
    version: 1;
    projectGraphDigest: string;
    target: { id: string; type: string };
    capabilities: CapabilityManifestEntry[];
    connectivity: { connectSrc: string[] };
    digest: string;
  }

  export interface CapabilityManifestEntry {
    alias: string;
    status: "required" | "optional" | "denied";
    contract: {
      module: string;
      name: string;
      digest: string;
      effectClass: string;
    };
    operations: string[];
    adapter: {
      id: string;
      version: string;
      integrity: string;
      targets: string[];
      builtIn?: true;
      publicOptions?: Record<string, PublicConfigValue>;
    } | null;
    permissions: {
      requested: Record<string, PublicConfigValue[]>;
      effective: Record<string, PublicConfigValue[]>;
    };
    policies: {
      timeouts: string[];
      retries: string[];
    };
    sensitivity: {
      operations: Record<string, Array<"input" | "success" | "failure">>;
      redaction: "metadata-only" | "opaque";
    };
    integration?: import("./integration-lowering.js").IntegrationManifestMetadata;
  }

  export interface CapabilityPreflight {
    diagnostics: Diagnostic[];
    manifest?: CapabilityManifest;
  }

  interface ReachableRequirement {
    alias: string;
    requirement: CapabilityRequirement;
    contract: ContractSymbol;
    operations: Set<string>;
    timeouts: Set<string>;
    retries: Set<string>;
  }

  const permissionSchemas: Record<string, Set<string>> = {
    network: new Set(["origin", "method", "path", "operation", "credential", "requestBytes", "responseBytes"]),
    storage: new Set(["namespace", "key", "prefix", "operation", "persistence", "sensitivity", "quota"]),
    navigation: new Set(["route", "externalOrigin", "history", "replace"]),
    form: new Set(["form", "field", "validation"]),
    files: new Set(["operation", "accept", "count", "size"]),
    analytics: new Set(["operation", "event", "property", "purpose", "consent"]),
    authentication: new Set(["operation", "provider", "providerIntegrity", "origin", "redirectOrigin", "scope"]),
    payments: new Set(["operation", "currency", "amount", "provider", "providerIntegrity", "confirmation", "origin"]),
    custom: new Set(["class", "operation", "resource", "redaction"]),
  };

  export function capabilityContractDigest(modulePath: string, declaration: CapabilityDeclaration): string {
    return hashValue({
      module: modulePath,
      name: declaration.name,
      effectClass: declaration.effectClass,
      permissions: declaration.permissions
        .map(({ name, value }) => ({ name, value: value ?? null }))
        .sort(compareCanonical),
      effects: declaration.effects
        .map((effect) => ({
          name: effect.name,
          input: canonicalType(effect.inputType),
          success: canonicalType(effect.successType),
          failures: effect.failures
            .map((failure) => ({
              name: failure.name,
              payload: failure.payloadType ? canonicalType(failure.payloadType) : null,
              retryable: failure.retryable,
            }))
            .sort(compareCanonical),
          idempotent: effect.idempotent,
          sensitive: [...effect.sensitive].sort(),
        }))
        .sort(compareCanonical),
    });
  }

  export function validateCapabilityBindings(
    project: MyelinProject,
    config: MyelinConfig,
    target: TargetConfig,
    configFile = "myelin.config",
  ): CapabilityPreflight {
    if (project.entry.languageVersion !== "0.4" && project.entry.languageVersion !== "0.5" && project.entry.languageVersion !== "0.6" && project.entry.languageVersion !== "0.7" && project.entry.languageVersion !== "0.8") return { diagnostics: [] };
    const diagnostics: Diagnostic[] = [];
    const requirements = analyzeReachableRequirements(project, diagnostics);
    const configured = config.capabilities;
    const manifestEntries: CapabilityManifestEntry[] = [];

    for (const requirement of requirements.values()) {
      validateContractPermissions(requirement.contract.declaration, config, target, diagnostics);
      const binding = configured?.bindings[requirement.alias];
      const grant = configured?.grants[requirement.alias];
      const requested = normalizeSourcePermissions(requirement.contract.declaration);
      const expectedDigest = capabilityContractDigest(requirement.contract.path, requirement.contract.declaration);
      const reachable = requirement.operations.size > 0;
      const status: CapabilityManifestEntry["status"] = reachable
        ? "required"
        : binding || grant ? "optional" : "denied";

      if (!binding && reachable) {
        diagnostics.push(errorDiagnostic(
          "MYL5005",
          `Capability \`${requirement.alias}\` has no trusted adapter binding in ${configFile}.`,
          requirement.requirement.span,
        ));
      } else if (binding) {
        validateBindingIdentity(requirement, binding, expectedDigest, target, config, configFile, diagnostics);
      }
      if (!grant && reachable) {
        diagnostics.push(errorDiagnostic(
          "MYL5006",
          `Capability \`${requirement.alias}\` has no deny-by-default project grant in ${configFile}.`,
          requirement.requirement.span,
        ));
      } else {
        if (grant) validateGrant(requirement, grant, requested, configFile, diagnostics);
      }
      if (!reachable) {
        diagnostics.push({
          severity: "warning",
          code: "MYL5006",
          message: `Capability \`${requirement.alias}\` is unreachable in the project graph and remains ${status === "denied" ? "denied" : "optional"}.`,
          span: requirement.requirement.span,
        });
      }

      manifestEntries.push({
        alias: requirement.alias,
        status,
        contract: {
          module: requirement.contract.path,
          name: requirement.contract.declaration.name,
          digest: expectedDigest,
          effectClass: requirement.contract.declaration.effectClass,
        },
        operations: [...requirement.operations].sort(compareBytes),
        adapter: binding ? canonicalAdapter(binding) : null,
        permissions: {
          requested,
          effective: grant ? intersectPermissions(requested, normalizeGrantPermissions(grant)) : {},
        },
        policies: {
          timeouts: [...requirement.timeouts].sort(compareBytes),
          retries: [...requirement.retries].sort(compareBytes),
        },
        sensitivity: {
          operations: Object.fromEntries(requirement.contract.declaration.effects
            .filter((effect) => requirement.operations.has(effect.name))
            .sort((left, right) => compareBytes(left.name, right.name))
            .map((effect) => [effect.name, [...effect.sensitive].sort()])),
          redaction: requirement.contract.declaration.effectClass === "custom"
            && requirement.contract.declaration.permissions.some((permission) =>
              permission.name === "redaction" && permission.value === "opaque")
            ? "opaque"
            : "metadata-only",
        },
      });
    }

    for (const alias of Object.keys(configured?.bindings ?? {}).sort(compareBytes)) {
      if (!requirements.has(alias)) diagnostics.push(errorDiagnostic("MYL5005", `Configured binding \`${alias}\` is ambient authority not requested by source in ${configFile}.`));
    }
    for (const alias of Object.keys(configured?.grants ?? {}).sort(compareBytes)) {
      if (!requirements.has(alias)) diagnostics.push(errorDiagnostic("MYL5006", `Configured grant \`${alias}\` is ambient authority not requested by source in ${configFile}.`));
    }

    const ordered = sortProjectDiagnostics(diagnostics);
    if (ordered.some((diagnostic) => diagnostic.severity === "error")) return { diagnostics: ordered };
    const canonicalEntries = manifestEntries.sort((left, right) => compareBytes(left.alias, right.alias));
    const manifestBase = {
      version: 1 as const,
      projectGraphDigest: project.graph.hash,
      target: { id: target.id, type: target.type },
      capabilities: canonicalEntries,
      connectivity: {
        connectSrc: [...new Set(canonicalEntries.flatMap((entry) =>
          entry.contract.effectClass === "network"
            || entry.contract.effectClass === "authentication"
            || entry.contract.effectClass === "payments"
            ? [
                ...(entry.permissions.effective.origin ?? []),
                ...(entry.permissions.effective.redirectOrigin ?? []),
              ]
              .filter((value): value is string => typeof value === "string")
            : []))].sort(compareBytes),
      },
    };
    return { diagnostics: ordered, manifest: { ...manifestBase, digest: hashValue(manifestBase) } };
  }

  export function serializeCapabilityManifest(manifest: CapabilityManifest): string {
    return `${JSON.stringify(manifest, null, 2)}\n`;
  }

  function analyzeReachableRequirements(
    project: MyelinProject,
    diagnostics: Diagnostic[],
  ): Map<string, ReachableRequirement> {
    const contracts = new Map<string, ContractSymbol>();
    const components = new Map<string, ComponentSymbol>();
    for (const [modulePath, document] of project.documents) {
      for (const declaration of document.capabilities) contracts.set(symbolKey(modulePath, declaration.name), { path: modulePath, declaration });
      for (const declaration of document.components) components.set(symbolKey(modulePath, declaration.name), { path: modulePath, declaration });
    }
    const appContracts = visibleSymbols(project, project.graph.entry, contracts);
    const requirements = new Map<string, ReachableRequirement>();
    for (const requirement of project.entry.capabilityRequirements) {
      const contract = appContracts.get(requirement.contract);
      if (!contract) continue;
      requirements.set(requirement.alias, {
        alias: requirement.alias,
        requirement,
        contract,
        operations: new Set(),
        timeouts: new Set(),
        retries: new Set(),
      });
    }
    collectActionRequirements(project.entry.actions, new Map([...requirements.keys()].map((alias) => [alias, alias])), requirements);
    const active = new Set<string>();
    collectStructureRequirements(
      project,
      project.graph.entry,
      project.entry.structure,
      new Map([...requirements.keys()].map((alias) => [alias, alias])),
      components,
      requirements,
      active,
      diagnostics,
    );
    return requirements;
  }

  function collectStructureRequirements(
    project: MyelinProject,
    modulePath: string,
    nodes: StructuralNode[],
    scopeAliases: Map<string, string>,
    components: Map<string, ComponentSymbol>,
    requirements: Map<string, ReachableRequirement>,
    active: Set<string>,
    diagnostics: Diagnostic[],
  ): void {
    const visibleComponents = visibleSymbols(project, modulePath, components);
    for (const node of nodes) {
      if (node.nodeKind === "use") {
        const component = visibleComponents.get(node.component);
        if (component) {
          const forwarded = new Map<string, string>();
          for (const supply of node.capabilities) {
            const rootAlias = scopeAliases.get(supply.capability);
            if (rootAlias) forwarded.set(supply.requirement, rootAlias);
          }
          const activation = `${component.path}#${component.declaration.name}:${[...forwarded].sort().map(([key, value]) => `${key}=${value}`).join(",")}`;
          if (!active.has(activation)) {
            active.add(activation);
            collectActionRequirements(component.declaration.actions, forwarded, requirements);
            collectStructureRequirements(project, component.path, component.declaration.structure, forwarded, components, requirements, active, diagnostics);
            active.delete(activation);
          }
        }
      }
      collectStructureRequirements(project, modulePath, node.children, scopeAliases, components, requirements, active, diagnostics);
      if (node.nodeKind === "use") {
        for (const slot of node.slots) collectStructureRequirements(project, modulePath, slot.children, scopeAliases, components, requirements, active, diagnostics);
      }
    }
  }

  function collectActionRequirements(
    actions: ActionDeclaration[],
    scopeAliases: Map<string, string>,
    requirements: Map<string, ReachableRequirement>,
  ): void {
    for (const action of actions) {
      for (const step of allActionSteps(action.steps)) {
        if (step.kind !== "await") continue;
        if (step.product) continue;
        const rootAlias = scopeAliases.get(step.capability);
        const requirement = rootAlias ? requirements.get(rootAlias) : undefined;
        if (!requirement) continue;
        requirement.operations.add(step.operation);
        if (step.timeout) requirement.timeouts.add(`${step.timeout.value}${step.timeout.unit}`);
        if (step.retry?.kind === "bounded") {
          requirement.retries.add(`max=${step.retry.max};backoff=${step.retry.backoff?.value ?? 0}${step.retry.backoff?.unit ?? "ms"};on=${[...step.retry.failures].sort().join(",")}`);
        }
      }
    }
  }

  function validateBindingIdentity(
    requirement: ReachableRequirement,
    binding: CapabilityBindingConfig,
    digest: string,
    target: TargetConfig,
    config: MyelinConfig,
    configFile: string,
    diagnostics: Diagnostic[],
  ): void {
    const expected = requirement.contract;
    const builtIn = builtInBrowserAdapterForId(binding.adapter.id);
    if (binding.contract.module !== expected.path || binding.contract.name !== expected.declaration.name) {
      diagnostics.push(errorDiagnostic("MYL5005", `Binding \`${requirement.alias}\` names incompatible contract \`${binding.contract.module}#${binding.contract.name}\` in ${configFile}.`, requirement.requirement.span));
    }
    if (binding.contract.digest !== digest) {
      diagnostics.push(errorDiagnostic("MYL5019", `Binding \`${requirement.alias}\` has a stale contract digest; expected \`${digest}\` in ${configFile}.`, requirement.requirement.span));
    }
    if (!binding.adapter.targets.includes(target.type) && !binding.adapter.targets.includes(target.id)) {
      diagnostics.push(errorDiagnostic("MYL5018", `Adapter \`${binding.adapter.id}@${binding.adapter.version}\` cannot enforce target \`${target.type}:${target.id}\`.`, requirement.requirement.span));
    }
    if (builtIn) {
      const identity = builtIn.identity;
      if (builtIn.effectClass !== expected.declaration.effectClass
        || binding.adapter.version !== identity.version
        || binding.adapter.integrity !== identity.integrity
        || binding.adapter.targets.length !== identity.targets.length
        || binding.adapter.targets.some((entry) => !identity.targets.includes(entry))) {
        diagnostics.push(errorDiagnostic(
          "MYL5019",
          `Built-in adapter \`${binding.adapter.id}\` must use its trusted ${builtIn.effectClass} identity, version, digest, and targets.`,
          requirement.requirement.span,
        ));
      }
      if (binding.source) {
        diagnostics.push(errorDiagnostic("MYL5017", `Built-in adapter \`${binding.adapter.id}\` cannot load generated or project adapter source.`, requirement.requirement.span));
      }
      if (builtIn.effectClass === "network") {
        const names = new Set(expected.declaration.permissions.map((permission) => permission.name));
        const missing = ["path", "operation", "credential", "requestBytes", "responseBytes"].filter((name) => !names.has(name));
        if (missing.length > 0) {
          diagnostics.push(errorDiagnostic(
            "MYL5006",
            `Built-in network adapter \`${requirement.alias}\` requires exact ${missing.join(", ")} permission constraint(s).`,
            requirement.requirement.span,
          ));
        }
      }
      if (builtIn.effectClass === "authentication" || builtIn.effectClass === "payments") {
        const providers = expected.declaration.permissions.filter((permission) => permission.name === "provider").map((permission) => permission.value);
        const integrities = expected.declaration.permissions.filter((permission) => permission.name === "providerIntegrity").map((permission) => permission.value);
        const options = binding.publicOptions?.providers;
        const providerTable = options && typeof options === "object" && !Array.isArray(options)
          ? options as Record<string, PublicConfigValue>
          : {};
        if (providers.length !== 1 || integrities.length !== 1
          || typeof providers[0] !== "string" || typeof integrities[0] !== "string") {
          diagnostics.push(errorDiagnostic(
            "MYL5006",
            `Built-in ${builtIn.effectClass} adapter \`${requirement.alias}\` requires one exact provider and providerIntegrity constraint.`,
            requirement.requirement.span,
          ));
        } else {
          const provider = providerTable[providers[0]];
          const integrity = provider && typeof provider === "object" && !Array.isArray(provider)
            ? provider.integrity
            : undefined;
          if (integrity !== integrities[0]) {
            diagnostics.push(errorDiagnostic(
              "MYL5019",
              `Built-in ${builtIn.effectClass} adapter \`${requirement.alias}\` must declare matching public provider integrity metadata.`,
              requirement.requirement.span,
            ));
          }
        }
      }
      if (builtIn.effectClass === "files") {
        for (const name of ["count", "size"]) {
          if (expected.declaration.permissions.filter((permission) => permission.name === name).length !== 1) {
            diagnostics.push(errorDiagnostic(
              "MYL5006",
              `Built-in files adapter \`${requirement.alias}\` requires one exact ${name} limit.`,
              requirement.requirement.span,
            ));
          }
        }
      }
    } else if (expected.declaration.effectClass === "custom") {
      const classId = expected.declaration.permissions.find((permission) => permission.name === "class")?.value;
      const policy = typeof classId === "string" ? config.capabilities?.policy?.customClasses?.[classId] : undefined;
      const registered = policy?.adapters?.find((adapter) =>
        adapter.id === binding.adapter.id
        && adapter.version === binding.adapter.version
        && adapter.integrity === binding.adapter.integrity
        && adapter.targets.length === binding.adapter.targets.length
        && adapter.targets.every((entry) => binding.adapter.targets.includes(entry)));
      if (!registered) {
        diagnostics.push(errorDiagnostic(
          "MYL5019",
          `Custom adapter \`${binding.adapter.id}@${binding.adapter.version}\` is not registered with the exact integrity and targets for class \`${String(classId ?? "")}\`.`,
          requirement.requirement.span,
        ));
      }
    }
    if (!/^(?:sha256|sha384|sha512)-[A-Za-z0-9+/=]+$/u.test(binding.adapter.integrity)) {
      diagnostics.push(errorDiagnostic("MYL5019", `Adapter \`${binding.adapter.id}\` must use a pinned sha256/sha384/sha512 integrity identity in ${configFile}.`, requirement.requirement.span));
    }
    if (binding.source?.integrity && !/^(?:sha256|sha384|sha512)-[A-Za-z0-9+/=]+$/u.test(binding.source.integrity)) {
      diagnostics.push(errorDiagnostic("MYL5019", `Adapter source for \`${binding.adapter.id}\` must use a pinned sha256/sha384/sha512 integrity identity in ${configFile}.`, requirement.requirement.span));
    }
    const secretOption = findSecretOption(binding.publicOptions);
    if (secretOption) {
      diagnostics.push(errorDiagnostic("MYL5017", `Adapter \`${binding.adapter.id}\` public option \`${secretOption}\` is secret-shaped and cannot enter build artifacts.`, requirement.requirement.span));
    }
    if (binding.source?.module && (binding.source.module.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(binding.source.module))) {
      diagnostics.push(errorDiagnostic("MYL5017", `Adapter \`${binding.adapter.id}\` source module must not expose an absolute filesystem path.`, requirement.requirement.span));
    }
  }

  function validateGrant(
    requirement: ReachableRequirement,
    grant: CapabilityGrantConfig,
    requested: Record<string, PublicConfigValue[]>,
    configFile: string,
    diagnostics: Diagnostic[],
  ): void {
    const reachable = [...requirement.operations].sort(compareBytes);
    const granted = [...new Set(grant.operations)].sort(compareBytes);
    const missingOperations = reachable.filter((operation) => !granted.includes(operation));
    const excessOperations = granted.filter((operation) => !reachable.includes(operation));
    if (missingOperations.length > 0) {
      diagnostics.push(errorDiagnostic("MYL5006", `Grant \`${requirement.alias}\` is missing reachable operation(s): ${missingOperations.join(", ")} in ${configFile}.`, requirement.requirement.span));
    }
    if (excessOperations.length > 0) {
      diagnostics.push(errorDiagnostic("MYL5006", `Grant \`${requirement.alias}\` grants unreachable operation(s): ${excessOperations.join(", ")} in ${configFile}.`, requirement.requirement.span));
    }
    const effective = normalizeGrantPermissions(grant);
    for (const [name, values] of Object.entries(requested)) {
      if (reachable.length > 0) {
        const missing = values.filter((value) => !includesCanonical(effective[name] ?? [], value));
        if (missing.length > 0) diagnostics.push(errorDiagnostic("MYL5006", `Grant \`${requirement.alias}\` is missing requested permission \`${name}\` in ${configFile}.`, requirement.requirement.span));
      }
    }
    for (const [name, values] of Object.entries(effective)) {
      const excess = values.filter((value) => !includesCanonical(requested[name] ?? [], value));
      if (excess.length > 0) diagnostics.push(errorDiagnostic("MYL5006", `Grant \`${requirement.alias}\` broadens source permission \`${name}\` in ${configFile}.`, requirement.requirement.span));
    }
  }

  function validateContractPermissions(
    contract: CapabilityDeclaration,
    config: MyelinConfig,
    target: TargetConfig,
    diagnostics: Diagnostic[],
  ): void {
    const allowed = permissionSchemas[contract.effectClass];
    const names = new Set(contract.permissions.map((permission) => permission.name));
    for (const permission of contract.permissions) {
      if (!allowed?.has(permission.name)) {
        diagnostics.push(errorDiagnostic("MYL5006", `Permission \`${permission.name}\` is unsupported for ${contract.effectClass} capabilities.`, permission.span));
      }
      if (["origin", "externalOrigin", "redirectOrigin"].includes(permission.name)) {
        if (typeof permission.value !== "string" || !isAllowedOrigin(permission.value, config.capabilities?.policy?.allowLoopbackDevelopmentOrigins === true)) {
          diagnostics.push(errorDiagnostic("MYL5006", `Permission \`${permission.name}\` must be an exact HTTPS origin${config.capabilities?.policy?.allowLoopbackDevelopmentOrigins ? " or explicit loopback development origin" : ""}.`, permission.span));
        }
      }
      if (permission.name === "method" && (typeof permission.value !== "string" || !["DELETE", "GET", "HEAD", "PATCH", "POST", "PUT"].includes(permission.value))) {
        diagnostics.push(errorDiagnostic("MYL5006", "Network methods must be explicit standard HTTP methods.", permission.span));
      }
      if (["requestBytes", "responseBytes", "quota", "count", "size", "amount"].includes(permission.name)
        && (typeof permission.value !== "number" || !Number.isFinite(permission.value) || permission.value < 0)) {
        diagnostics.push(errorDiagnostic("MYL5006", `Permission \`${permission.name}\` must be a finite non-negative number.`, permission.span));
      }
    }
    const requireNames = (required: string[]): void => {
      const missing = required.filter((name) => !names.has(name));
      if (missing.length > 0) diagnostics.push(errorDiagnostic("MYL5006", `${contract.effectClass} capability \`${contract.name}\` is missing required permission constraint(s): ${missing.join(", ")}.`, contract.span));
    };
    switch (contract.effectClass) {
      case "network":
        requireNames(["origin", "method"]);
        break;
      case "storage":
        requireNames(["namespace", "operation", "persistence", "sensitivity", "quota"]);
        if (!names.has("key") && !names.has("prefix")) diagnostics.push(errorDiagnostic("MYL5006", `storage capability \`${contract.name}\` must constrain keys or prefixes.`, contract.span));
        break;
      case "navigation":
        requireNames(["history"]);
        if (!names.has("route") && !names.has("externalOrigin")) diagnostics.push(errorDiagnostic("MYL5006", `navigation capability \`${contract.name}\` must constrain routes or external origins.`, contract.span));
        break;
      case "form":
        requireNames(["form"]);
        break;
      case "files":
        requireNames(["operation", "accept", "count", "size"]);
        break;
      case "analytics":
        requireNames(["operation", "event", "property", "purpose", "consent"]);
        break;
      case "authentication":
        requireNames(["operation", "provider", "providerIntegrity", "redirectOrigin", "scope"]);
        break;
      case "payments":
        requireNames(["operation", "currency", "amount", "provider", "providerIntegrity", "confirmation"]);
        if (!contract.permissions.some((permission) => permission.name === "confirmation" && permission.value === true)) {
          diagnostics.push(errorDiagnostic("MYL5006", "Payment capabilities must require explicit user confirmation.", contract.span));
        }
        break;
      case "custom":
        requireNames(["class", "operation", "resource", "redaction"]);
        break;
    }
    if (contract.effectClass === "storage" && contract.permissions.some((permission) => permission.name === "sensitivity" && permission.value === "secret") && target.type === "vanilla") {
      diagnostics.push(errorDiagnostic("MYL5018", "Vanilla browser storage cannot enforce secret storage.", contract.span));
    }
    if (contract.effectClass === "storage") {
      for (const operation of contract.permissions.filter((permission) => permission.name === "operation")) {
        if (!["read", "write", "delete"].includes(String(operation.value))) {
          diagnostics.push(errorDiagnostic("MYL5006", "Storage operations must be read, write, or delete.", operation.span));
        }
      }
      for (const persistence of contract.permissions.filter((permission) => permission.name === "persistence")) {
        if (!["local", "session"].includes(String(persistence.value))) {
          diagnostics.push(errorDiagnostic("MYL5018", "Vanilla storage persistence must be local or session.", persistence.span));
        }
      }
      for (const sensitivity of contract.permissions.filter((permission) => permission.name === "sensitivity")) {
        if (!["public", "private"].includes(String(sensitivity.value))) {
          diagnostics.push(errorDiagnostic("MYL5018", "Vanilla browser storage supports public or private, but never secret, sensitivity.", sensitivity.span));
        }
      }
    }
    if (contract.effectClass === "navigation") {
      for (const history of contract.permissions.filter((permission) => permission.name === "history")) {
        if (!["push", "replace"].includes(String(history.value))) {
          diagnostics.push(errorDiagnostic("MYL5006", "Navigation history authority must be push or replace.", history.span));
        }
      }
    }
    if (contract.effectClass === "network") {
      for (const credential of contract.permissions.filter((permission) => permission.name === "credential")) {
        if (!["omit", "same-origin", "include"].includes(String(credential.value))) {
          diagnostics.push(errorDiagnostic("MYL5006", "Network credential mode must be omit, same-origin, or include.", credential.span));
        }
      }
      for (const pathPermission of contract.permissions.filter((permission) => permission.name === "path")) {
        if (typeof pathPermission.value !== "string"
          || !pathPermission.value.startsWith("/")
          || pathPermission.value.startsWith("//")
          || /(?:[?#]|\.\.)/u.test(pathPermission.value)) {
          diagnostics.push(errorDiagnostic("MYL5006", "Network paths must be root-relative templates without query, fragment, or traversal.", pathPermission.span));
        }
      }
    }
    if (contract.effectClass === "files" && contract.permissions.some((permission) => permission.name === "path")) {
      diagnostics.push(errorDiagnostic("MYL5018", "File capabilities must be user-mediated and cannot receive ambient filesystem paths.", contract.span));
    }
    validateHighRiskContract(contract, diagnostics);
    if (contract.effectClass === "custom") {
      const classId = contract.permissions.find((permission) => permission.name === "class")?.value;
      const policy = typeof classId === "string" ? config.capabilities?.policy?.customClasses?.[classId] : undefined;
      if (!policy || policy.enforcement !== "runtime" || (!policy.targets.includes(target.type) && !policy.targets.includes(target.id))) {
        diagnostics.push(errorDiagnostic("MYL5018", `Custom capability class \`${String(classId ?? "")}\` has no target-enforceable registered project policy.`, contract.span));
      } else {
        const operations = contract.permissions.filter((permission) => permission.name === "operation").map((permission) => String(permission.value));
        const resources = contract.permissions.filter((permission) => permission.name === "resource").map((permission) => String(permission.value));
        const redaction = contract.permissions.find((permission) => permission.name === "redaction")?.value;
        if (operations.some((operation) => !policy.operations.includes(operation))
          || resources.some((resource) => !policy.resources.includes(resource))
          || redaction !== policy.redaction) {
          diagnostics.push(errorDiagnostic("MYL5006", `Custom capability class \`${classId}\` exceeds its registered operation, resource, or redaction policy.`, contract.span));
        }
      }
    }
  }

  function validateHighRiskContract(
    contract: CapabilityDeclaration,
    diagnostics: Diagnostic[],
  ): void {
    const permissionValues = (name: string): Literal[] =>
      contract.permissions.filter((permission) => permission.name === name)
        .flatMap((permission) => permission.value === undefined ? [] : [permission.value]);
    const invalidPermission = (name: string, allowed: string[], message: string): void => {
      for (const permission of contract.permissions.filter((candidate) => candidate.name === name)) {
        if (typeof permission.value !== "string" || !allowed.includes(permission.value)) {
          diagnostics.push(errorDiagnostic("MYL5006", message, permission.span));
        }
      }
    };
    const requireSensitive = (effect: EffectDeclaration, fields: Array<"input" | "success" | "failure">): void => {
      const missing = fields.filter((field) => !effect.sensitive.includes(field));
      if (missing.length > 0) {
        diagnostics.push(errorDiagnostic(
          "MYL5017",
          `${contract.effectClass} effect \`${contract.name}.${effect.name}\` must redact ${missing.join(", ")} values.`,
          effect.span,
        ));
      }
    };
    if (contract.effectClass === "analytics") {
      invalidPermission("operation", ["record"], "Analytics operations must be explicitly enumerated as `record`.");
      invalidPermission("consent", ["required"], "Analytics consent policy must be `required`.");
      const events = new Set(permissionValues("event").map(String));
      const properties = new Set(permissionValues("property").map(String));
      for (const effect of contract.effects) {
        if (effect.name !== "record" || !permissionValues("operation").includes(effect.name)) {
          diagnostics.push(errorDiagnostic("MYL5006", "Analytics contracts may expose only the granted `record` operation.", effect.span));
        }
        requireRecordFields(effect.inputType, ["event", "purpose", "consent", "properties"], "Analytics input", effect.span, diagnostics);
        const propertyType = recordField(effect.inputType, "properties");
        if (propertyType?.kind !== "record") {
          diagnostics.push(errorDiagnostic("MYL5007", "Analytics `properties` must be a closed typed record.", effect.span));
        } else {
          for (const field of propertyType.fields) {
            if (!properties.has(field.name) || forbiddenTelemetryField(field.name)) {
              diagnostics.push(errorDiagnostic("MYL5017", `Analytics property \`${field.name}\` is not an explicitly granted safe property.`, field.span));
            }
          }
        }
        if (events.size === 0) diagnostics.push(errorDiagnostic("MYL5006", "Analytics must enumerate at least one event.", contract.span));
        requireSensitive(effect, ["input", "success", "failure"]);
      }
    }
    if (contract.effectClass === "authentication") {
      invalidPermission("operation", ["sign-in", "sign-out", "session"], "Authentication operations must be sign-in, sign-out, or session.");
      for (const effect of contract.effects) {
        if (!permissionValues("operation").includes(effect.name)) {
          diagnostics.push(errorDiagnostic("MYL5006", `Authentication effect \`${effect.name}\` is not an enumerated operation.`, effect.span));
        }
        rejectSecretFields(effect.inputType, "Authentication input", diagnostics);
        rejectSecretFields(effect.successType, "Authentication success", diagnostics);
        effect.failures.forEach((failure) => {
          if (failure.payloadType) rejectSecretFields(failure.payloadType, "Authentication failure", diagnostics);
        });
        requireSensitive(effect, ["input", "success", "failure"]);
      }
    }
    if (contract.effectClass === "payments") {
      invalidPermission("operation", ["create-intent", "confirm"], "Payment operations must be create-intent or confirm.");
      for (const permission of contract.permissions.filter((candidate) => candidate.name === "currency")) {
        if (typeof permission.value !== "string" || !/^[A-Z]{3}$/u.test(permission.value)) {
          diagnostics.push(errorDiagnostic("MYL5006", "Payment currencies must be explicit uppercase ISO-style three-letter codes.", permission.span));
        }
      }
      for (const permission of contract.permissions.filter((candidate) => candidate.name === "amount")) {
        if (typeof permission.value !== "number" || !Number.isSafeInteger(permission.value) || permission.value <= 0) {
          diagnostics.push(errorDiagnostic("MYL5006", "Payment amounts must be positive safe integers in minor units.", permission.span));
        }
      }
      for (const effect of contract.effects) {
        if (!permissionValues("operation").includes(effect.name)) {
          diagnostics.push(errorDiagnostic("MYL5006", `Payment effect \`${effect.name}\` is not an enumerated operation.`, effect.span));
        }
        if (effect.name === "confirm" && effect.idempotent) {
          diagnostics.push(errorDiagnostic("MYL5012", "Payment confirmation cannot be declared idempotent or retried.", effect.span));
        }
        if (effect.name === "create-intent" && !effect.idempotent) {
          diagnostics.push(errorDiagnostic("MYL5012", "Payment intent creation must be idempotent.", effect.span));
        }
        rejectSecretFields(effect.inputType, "Payment input", diagnostics);
        rejectSecretFields(effect.successType, "Payment success", diagnostics);
        effect.failures.forEach((failure) => {
          if (failure.payloadType) rejectSecretFields(failure.payloadType, "Payment failure", diagnostics);
        });
        requireSensitive(effect, ["input", "success", "failure"]);
      }
    }
    if (contract.effectClass === "files") {
      invalidPermission("operation", ["open", "save"], "File operations must be open or save.");
      for (const permission of contract.permissions.filter((candidate) => candidate.name === "accept")) {
        if (typeof permission.value !== "string"
          || !(/^[a-z0-9][a-z0-9.+-]*\/(?:[a-z0-9][a-z0-9.+-]*|\*)$/iu.test(permission.value)
            || /^\.[A-Za-z0-9]+$/u.test(permission.value))) {
          diagnostics.push(errorDiagnostic("MYL5006", "File accept constraints must be explicit media types or extensions.", permission.span));
        }
      }
      for (const permission of contract.permissions.filter((candidate) => ["count", "size"].includes(candidate.name))) {
        if (typeof permission.value !== "number" || !Number.isSafeInteger(permission.value) || permission.value <= 0) {
          diagnostics.push(errorDiagnostic("MYL5006", `File ${permission.name} limits must be positive safe integers.`, permission.span));
        }
      }
      for (const effect of contract.effects) {
        if (!permissionValues("operation").includes(effect.name)) {
          diagnostics.push(errorDiagnostic("MYL5006", `File effect \`${effect.name}\` is not an enumerated operation.`, effect.span));
        }
        rejectFields(effect.inputType, ["path", "directory", "directoryPath", "filePath"], "File inputs cannot contain ambient paths or directory scan requests.", diagnostics);
        rejectFields(effect.successType, ["path", "directory", "directoryPath", "filePath"], "File results must use opaque handles rather than filesystem paths.", diagnostics);
        requireSensitive(effect, ["input", "success", "failure"]);
      }
    }
  }

  function recordField(type: TypeNode, name: string): TypeNode | undefined {
    return type.kind === "record" ? type.fields.find((field) => field.name === name)?.type : undefined;
  }

  function requireRecordFields(
    type: TypeNode,
    names: string[],
    label: string,
    span: CapabilityDeclaration["span"],
    diagnostics: Diagnostic[],
  ): void {
    const fields = type.kind === "record" ? new Set(type.fields.map((field) => field.name)) : new Set<string>();
    const missing = names.filter((name) => !fields.has(name));
    if (type.kind !== "record" || missing.length > 0) {
      diagnostics.push(errorDiagnostic("MYL5007", `${label} must be a closed record containing ${names.join(", ")}.`, span));
    }
  }

  function forbiddenTelemetryField(name: string): boolean {
    return /(?:error|form|snapshot|state|token|cookie|claim|assertion|password|secret|card)/iu.test(name);
  }

  function rejectSecretFields(type: TypeNode, label: string, diagnostics: Diagnostic[]): void {
    rejectFields(type, [
      "token", "accessToken", "refreshToken", "cookie", "claims", "rawClaims",
      "rawAssertion", "password", "secret", "card", "cardNumber",
      "bankAccount", "paymentMethod", "providerMessage",
    ], `${label} contains a secret or provider-private field.`, diagnostics);
  }

  function rejectFields(
    type: TypeNode,
    forbidden: string[],
    message: string,
    diagnostics: Diagnostic[],
  ): void {
    if (type.kind === "optional") return rejectFields(type.inner, forbidden, message, diagnostics);
    if (type.kind === "list") return rejectFields(type.element, forbidden, message, diagnostics);
    if (type.kind !== "record") return;
    for (const field of type.fields) {
      if (forbidden.some((name) => name.toLowerCase() === field.name.toLowerCase())) {
        diagnostics.push(errorDiagnostic("MYL5017", `${message} Found \`${field.name}\`.`, field.span));
      }
      rejectFields(field.type, forbidden, message, diagnostics);
    }
  }

  function normalizeSourcePermissions(contract: CapabilityDeclaration): Record<string, PublicConfigValue[]> {
    const result: Record<string, PublicConfigValue[]> = {};
    for (const permission of contract.permissions) {
      const values = result[permission.name] ?? [];
      values.push((permission.value ?? true) as PublicConfigValue);
      result[permission.name] = values;
    }
    return canonicalPermissions(result);
  }

  function normalizeGrantPermissions(grant: CapabilityGrantConfig): Record<string, PublicConfigValue[]> {
    return canonicalPermissions(Object.fromEntries(Object.entries(grant.permissions).map(([name, value]) => [
      name,
      Array.isArray(value) ? value : [value],
    ])));
  }

  function canonicalPermissions(value: Record<string, PublicConfigValue[]>): Record<string, PublicConfigValue[]> {
    return Object.fromEntries(Object.entries(value)
      .sort(([left], [right]) => compareBytes(left, right))
      .map(([name, values]) => [name, [...values].sort(compareCanonical)]));
  }

  function intersectPermissions(
    requested: Record<string, PublicConfigValue[]>,
    granted: Record<string, PublicConfigValue[]>,
  ): Record<string, PublicConfigValue[]> {
    return canonicalPermissions(Object.fromEntries(Object.entries(granted)
      .map(([name, values]) => [name, values.filter((value) => includesCanonical(requested[name] ?? [], value))])
      .filter(([, values]) => values.length > 0)));
  }

  function canonicalAdapter(binding: CapabilityBindingConfig): CapabilityManifestEntry["adapter"] {
    const builtIn = builtInBrowserAdapterForId(binding.adapter.id);
    return {
      id: binding.adapter.id,
      version: binding.adapter.version,
      integrity: binding.adapter.integrity,
      targets: [...binding.adapter.targets].sort(compareBytes),
      ...(builtIn ? { builtIn: true as const, publicOptions: { ...(binding.publicOptions ?? {}) } } : {}),
    };
  }

  function canonicalType(type: TypeNode): unknown {
    switch (type.kind) {
      case "scalar": return { kind: type.kind, name: type.name };
      case "optional": return { kind: type.kind, inner: canonicalType(type.inner) };
      case "list": return { kind: type.kind, element: canonicalType(type.element) };
      case "record": return {
        kind: type.kind,
        fields: type.fields.map((field) => ({ name: field.name, type: canonicalType(field.type) })).sort(compareCanonical),
      };
    }
  }

  function isAllowedOrigin(value: string, allowLoopback: boolean): boolean {
    try {
      const parsed = new URL(value);
      if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return false;
      if (parsed.protocol === "https:") return !parsed.hostname.includes("*");
      return allowLoopback
        && parsed.protocol === "http:"
        && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)
        && !parsed.hostname.includes("*");
    } catch {
      return false;
    }
  }

  function includesCanonical(values: PublicConfigValue[], value: PublicConfigValue): boolean {
    const expected = JSON.stringify(value);
    return values.some((candidate) => JSON.stringify(candidate) === expected);
  }

  function findSecretOption(value: Record<string, PublicConfigValue> | undefined): string | undefined {
    if (!value) return undefined;
    const pattern = /^(?:api[-_]?key|auth|auth(?:orization)?[-_]?header|authorization|card|card[-_]?number|claim|claims|cookie|cookie[-_]?header|credential|headers?|password|payment[-_]?detail|private[-_]?key|provider[-_]?assertion|raw[-_]?assertion|refresh[-_]?token|secret|session|token|access[-_]?token)$/iu;
    const visit = (entry: PublicConfigValue, prefix: string): string | undefined => {
      if (Array.isArray(entry)) {
        for (let index = 0; index < entry.length; index += 1) {
          const found = visit(entry[index]!, `${prefix}[${index}]`);
          if (found) return found;
        }
        return undefined;
      }
      if (!entry || typeof entry !== "object") return undefined;
      for (const [key, child] of Object.entries(entry)) {
        const location = prefix ? `${prefix}.${key}` : key;
        if (pattern.test(key)) return location;
        const found = visit(child, location);
        if (found) return found;
      }
      return undefined;
    };
    return visit(value, "");
  }

  function compareCanonical(left: unknown, right: unknown): number {
    return compareBytes(JSON.stringify(left), JSON.stringify(right));
  }

  function compareBytes(left: string, right: string): number {
    return Buffer.from(left).compare(Buffer.from(right));
  }

function visibleSymbols<T>(
  project: MyelinProject,
  modulePath: string,
  symbols: Map<string, T>,
): Map<string, T> {
  const visible = new Map<string, T>();
  const document = project.documents.get(modulePath);
  if (!document) return visible;
  for (const name of [
    ...document.capabilities.map((declaration) => declaration.name),
    ...document.components.map((declaration) => declaration.name),
  ]) {
    const symbol = symbols.get(symbolKey(modulePath, name));
    if (symbol) visible.set(name, symbol);
  }
  const record = project.graph.modules.find((candidate) => candidate.path === modulePath);
  for (const edge of record?.imports ?? []) {
    for (const item of edge.names) {
      const symbol = symbols.get(symbolKey(edge.resolvedPath, item.imported));
      if (symbol) visible.set(item.local, symbol);
    }
  }
  return visible;
}

function validateScope(
  document: MyelinDocument,
  requirements: CapabilityRequirement[],
  actions: ActionDeclaration[],
  structure: StructuralNode[],
  names: Map<string, TypeNode>,
  contracts: Map<string, ContractSymbol>,
  components: Map<string, ComponentSymbol>,
  diagnostics: Diagnostic[],
): void {
  const aliases = new Map<string, CapabilityDeclaration>();
  for (const requirement of requirements) {
    const contract = contracts.get(requirement.contract)?.declaration;
    if (!contract) {
      diagnostics.push(errorDiagnostic("MYL5001", `Unknown capability contract \`${requirement.contract}\`.`, requirement.span));
      continue;
    }
    aliases.set(requirement.alias, contract);
  }
  const actionAwaitSites = new Map(actions.map((action) => [
    action.name,
    new Set(allActionSteps(action.steps)
      .filter((step) => step.kind === "await")
      .map((step) => step.site)),
  ]));
  for (const action of actions) validateAction(action, aliases, names, actionAwaitSites, diagnostics);
  validateOrdinaryCapabilityAccess(document, actions, structure, new Set(aliases.keys()), diagnostics);
  visitNodes(structure, (node) => {
    if (node.nodeKind !== "use") return;
    const component = components.get(node.component)?.declaration;
    if (!component) return;
    const expected = new Map(component.capabilityRequirements.map((requirement) => [requirement.alias, requirement]));
    const supplied = new Set<string>();
    for (const supply of node.capabilities) {
      if (supplied.has(supply.requirement)) {
        diagnostics.push(errorDiagnostic("MYL5003", `Capability requirement \`${supply.requirement}\` is supplied more than once.`, supply.span));
        continue;
      }
      supplied.add(supply.requirement);
      const requirement = expected.get(supply.requirement);
      if (!requirement) {
        diagnostics.push(errorDiagnostic("MYL5003", `Unknown capability requirement \`${supply.requirement}\` on component \`${node.component}\`.`, supply.span));
        continue;
      }
      const forwarded = aliases.get(supply.capability);
      if (!forwarded) {
        diagnostics.push(errorDiagnostic("MYL5016", `Capability \`${supply.capability}\` is not available in this component scope.`, supply.span));
      } else {
        const required = contracts.get(requirement.contract)?.declaration;
        if (required && required !== forwarded) {
          diagnostics.push(errorDiagnostic("MYL5003", `Capability \`${supply.capability}\` does not match nominal contract \`${requirement.contract}\`.`, supply.span));
        }
      }
    }
    for (const requirement of expected.values()) {
      if (!supplied.has(requirement.alias)) {
        diagnostics.push(errorDiagnostic("MYL5003", `Component \`${node.component}\` requires capability \`${requirement.alias}\`.`, node.span));
      }
    }
  });
}

function validateAction(
  action: ActionDeclaration,
  aliases: Map<string, CapabilityDeclaration>,
  scopeNames: Map<string, TypeNode>,
  actionAwaitSites: Map<string, Set<string>>,
  diagnostics: Diagnostic[],
): void {
  const steps = allActionSteps(action.steps);
  for (const step of steps) {
    if (step.kind === "cancel") {
      if (!actionAwaitSites.get(step.action)?.has(step.site)) {
        diagnostics.push(errorDiagnostic("MYL5015", `Cancellation target \`${step.action}.${step.site}\` is unknown or outside the current owner scope.`, step.span));
      }

      continue;
    }
    if (step.kind !== "await") continue;
    if (step.product) continue;
    const contract = aliases.get(step.capability);
    if (!contract) {
      diagnostics.push(errorDiagnostic("MYL5016", `Capability \`${step.capability}\` is not declared in this scope.`, step.span));
      continue;
    }
    const effect = contract.effects.find((candidate) => candidate.name === step.operation);
    if (!effect) {
      diagnostics.push(errorDiagnostic("MYL5007", `Unknown effect operation \`${contract.name}.${step.operation}\`.`, step.span));
      continue;
    }
    const names = new Map(scopeNames);
    if (action.parameter) names.set(action.parameter.name, action.parameter.valueType);
    const inputType = checkExpression(step.input, { names, diagnostics }, effect.inputType);
    if (inputType && !assignable(inputType, effect.inputType)) {
      diagnostics.push(errorDiagnostic(
        "MYL5007",
        `Effect input has type ${typeName(inputType)}; expected ${typeName(effect.inputType)} for \`${contract.name}.${effect.name}\`.`,
        step.input.span,
      ));
    }
    if (step.policy?.kind === "all" && step.policy.key) {
      const keyType = checkExpression(step.policy.key, { names, diagnostics });
      if (keyType && (keyType.kind !== "scalar" || !["string", "number"].includes(keyType.name))) {
        diagnostics.push(errorDiagnostic("MYL5011", "`policy all` keys must be non-optional strings or finite numbers.", step.policy.key.span));
      }
    }
    if (!step.outcome) continue;
    const declared = new Map(effect.failures.map((failure) => [failure.name, failure]));
    const handled = new Set<string>();
    for (const branch of step.outcome.failure.cases) {
      const failure = declared.get(branch.name);
      if (!failure) {
        diagnostics.push(errorDiagnostic("MYL5010", `Failure case \`${branch.name}\` is not declared by \`${contract.name}.${effect.name}\`.`, branch.span));
        continue;
      }
      handled.add(branch.name);
      if (failure.payloadType && !branch.binding) diagnostics.push(errorDiagnostic("MYL5010", `Failure case \`${branch.name}\` requires a payload binding.`, branch.span));
      if (!failure.payloadType && branch.binding) diagnostics.push(errorDiagnostic("MYL5010", `Failure case \`${branch.name}\` has no payload to bind.`, branch.span));
    }
    if (!step.outcome.failure.otherwise) {
      const missing = effect.failures.filter((failure) => !handled.has(failure.name));
      if (missing.length) {
        diagnostics.push(errorDiagnostic("MYL5010", `Failure handling is not exhaustive; missing ${missing.map((failure) => `\`${failure.name}\``).join(", ")}.`, step.outcome.failure.span));
      }
    }
    if (step.retry?.kind === "bounded") {
      if (contract.effectClass === "authentication" || contract.effectClass === "payments") {
        diagnostics.push(errorDiagnostic("MYL5012", `${contract.effectClass} operations cannot use automatic retry.`, step.retry.span));
      }
      if (!effect.idempotent) diagnostics.push(errorDiagnostic("MYL5012", `Retries require \`${contract.name}.${effect.name}\` to be idempotent.`, step.retry.span));
      for (const failureName of step.retry.failures) {
        const failure = declared.get(failureName);
        if (!failure?.retryable) diagnostics.push(errorDiagnostic("MYL5012", `Failure \`${failureName}\` is not declared retryable.`, step.retry.span));
      }
    }
  }
}

function allActionSteps(steps: ActionStep[]): ActionStep[] {
  return steps.flatMap((step) => {
    if (step.kind !== "await" || !step.outcome) return [step];
    return [
      step,
      ...allActionSteps(step.outcome.success.steps),
      ...step.outcome.failure.cases.flatMap((branch) => allActionSteps(branch.steps)),
      ...(step.outcome.failure.otherwise ? allActionSteps(step.outcome.failure.otherwise.steps) : []),
      ...(step.outcome.failure.finally ? allActionSteps(step.outcome.failure.finally.steps) : []),
      ...allActionSteps(step.outcome.cancelled.steps),
    ];
  });
}

function validateOrdinaryCapabilityAccess(
  document: MyelinDocument,
  actions: ActionDeclaration[],
  structure: StructuralNode[],
  aliases: Set<string>,
  diagnostics: Diagnostic[],
): void {
  const expressions: Expression[] = [
    ...document.state.map((declaration) => declaration.initial),
    ...document.derived.map((declaration) => declaration.expression),
    ...actions.flatMap((action) => [
      ...(action.guard ? [action.guard.expression] : []),
      ...action.steps.flatMap((step) =>
        step.kind === "set" && step.value ? [step.value]
          : step.kind === "emit" && step.value ? [step.value]
            : []),
    ]),
  ];
  visitNodes(structure, (node) => {
    if (node.nodeKind === "use") expressions.push(...node.inputs.map((input) => input.value));
    if (node.nodeKind === "condition") expressions.push(node.expression);
    if (node.nodeKind === "for") expressions.push(node.source, node.key);
  });
  for (const expression of expressions) {
    for (const name of expressionNames(expression)) {
      if (aliases.has(name)) diagnostics.push(errorDiagnostic("MYL5004", `Capability \`${name}\` cannot be used as an ordinary value.`, expression.span));
    }
  }
}

function expressionNames(expression: Expression): string[] {
  const names: string[] = [];
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if ((value as Expression).kind === "name") names.push((value as Extract<Expression, { kind: "name" }>).name);
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (["span", "operatorSpan", "fieldSpan", "calleeSpan"].includes(key)) continue;
      if (Array.isArray(child)) child.forEach(visit);
      else visit(child);
    }
  };
  visit(expression);
  return names;
}

function visitNodes(nodes: StructuralNode[], visitor: (node: StructuralNode) => void): void {
  for (const node of nodes) {
    visitor(node);
    visitNodes(node.children, visitor);
  }
}

function symbolKey(modulePath: string, name: string): string {
  return `${modulePath}#${name}`;
}
