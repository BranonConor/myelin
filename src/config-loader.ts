import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import type { MyelinConfig, TargetConfig } from "./config.js";
import { MyelinError, errorDiagnostic } from "./diagnostics.js";
import { ArtifactError, parseStrictJson } from "./resolution/canonical.js";
import { identityRegistrySchema, uuidSchema } from "./resolution/contracts.js";
import { parseSchema } from "./resolution/schema.js";
import { artifactDiagnostic } from "./resolution/artifact.js";

const configNames = [
  "myelin.config.ts",
  "myelin.config.mjs",
  "myelin.config.js",
  "myelin.config.json",
];

export async function findConfig(cwd: string): Promise<string | undefined> {
  for (const name of configNames) {
    const candidate = path.join(cwd, name);
    try {
      await readFile(candidate, "utf8");
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return undefined;
}

export async function loadConfig(configPath: string): Promise<MyelinConfig> {
  const absolute = path.resolve(configPath);
  const source = await readFile(absolute, "utf8");
  const value = absolute.endsWith(".json")
    ? parseStrictJson(source)
    : parseDeclarativeConfigModule(source, absolute);
  return validateConfig(value, absolute);
}

function parseDeclarativeConfigModule(source: string, file: string): unknown {
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      verbatimModuleSyntax: true,
    },
    fileName: file,
    reportDiagnostics: true,
  });
  const errors = transpiled.diagnostics?.filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error) ?? [];
  if (errors.length > 0) {
    throw new MyelinError("Invalid TypeScript configuration.", errors.map((diagnostic) =>
      errorDiagnostic("MYL3001", ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"))));
  }
  const scriptKind = file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const module = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true, scriptKind);
  const bindings = new Map<string, unknown>();
  let exported: unknown;
  let hasExport = false;
  for (const statement of module.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const typeOnly = clause?.isTypeOnly
        || (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)
          && clause.namedBindings.elements.every((element) => element.isTypeOnly));
      if (!typeOnly) throw declarativeConfigError(file);
      continue;
    }
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)
      || ts.isEmptyStatement(statement)) {
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      if (!(statement.declarationList.flags & ts.NodeFlags.Const)) throw declarativeConfigError(file);
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) throw declarativeConfigError(file);
        bindings.set(declaration.name.text, evaluateConfigExpression(declaration.initializer, bindings, file));
      }
      continue;
    }
    if (ts.isExportAssignment(statement) && !statement.isExportEquals && !hasExport) {
      exported = evaluateConfigExpression(statement.expression, bindings, file);
      hasExport = true;
      continue;
    }
    throw declarativeConfigError(file);
  }
  if (!hasExport) throw configError(file, "Configuration must export a default object.");
  return exported;
}

function evaluateConfigExpression(
  expression: ts.Expression,
  bindings: ReadonlyMap<string, unknown>,
  file: string,
): unknown {
  if (ts.isParenthesizedExpression(expression)
    || ts.isAsExpression(expression)
    || ts.isTypeAssertionExpression(expression)
    || ts.isSatisfiesExpression(expression)
    || ts.isNonNullExpression(expression)) {
    return evaluateConfigExpression(expression.expression, bindings, file);
  }
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return expression.text;
  if (ts.isNumericLiteral(expression)) return Number(expression.text);
  if (expression.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (expression.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (expression.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isPrefixUnaryExpression(expression)
    && expression.operator === ts.SyntaxKind.MinusToken
    && ts.isNumericLiteral(expression.operand)) {
    return -Number(expression.operand.text);
  }
  if (ts.isIdentifier(expression)) {
    if (!bindings.has(expression.text)) throw declarativeConfigError(file);
    return structuredClone(bindings.get(expression.text));
  }
  if (ts.isArrayLiteralExpression(expression)) {
    const result: unknown[] = [];
    for (const element of expression.elements) {
      if (ts.isOmittedExpression(element)) throw declarativeConfigError(file);
      if (ts.isSpreadElement(element)) {
        const spread = evaluateConfigExpression(element.expression, bindings, file);
        if (!Array.isArray(spread)) throw declarativeConfigError(file);
        result.push(...spread);
      } else {
        result.push(evaluateConfigExpression(element, bindings, file));
      }
    }
    return result;
  }
  if (ts.isObjectLiteralExpression(expression)) {
    const result: Record<string, unknown> = {};
    for (const property of expression.properties) {
      if (ts.isSpreadAssignment(property)) {
        const spread = evaluateConfigExpression(property.expression, bindings, file);
        if (!isRecord(spread)) throw declarativeConfigError(file);
        for (const [key, value] of Object.entries(spread)) setConfigProperty(result, key, value, file);
        continue;
      }
      if (ts.isShorthandPropertyAssignment(property)) {
        if (!bindings.has(property.name.text)) throw declarativeConfigError(file);
        setConfigProperty(result, property.name.text, structuredClone(bindings.get(property.name.text)), file);
        continue;
      }
      if (!ts.isPropertyAssignment(property)) throw declarativeConfigError(file);
      const name = configPropertyName(property.name, file);
      setConfigProperty(result, name, evaluateConfigExpression(property.initializer, bindings, file), file);
    }
    return result;
  }
  throw declarativeConfigError(file);
}

function configPropertyName(name: ts.PropertyName, file: string): string {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  throw declarativeConfigError(file);
}

function setConfigProperty(result: Record<string, unknown>, key: string, value: unknown, file: string): void {
  if (["__proto__", "constructor", "prototype"].includes(key)
    || Object.prototype.hasOwnProperty.call(result, key)) {
    throw declarativeConfigError(file);
  }
  result[key] = value;
}

function declarativeConfigError(file: string): MyelinError {
  return configError(
    file,
    "Configuration must be closed declarative data; imports, calls, computed values, accessors, and executable code are forbidden.",
  );
}

function validateConfig(value: unknown, file: string): MyelinConfig {
  if (!isRecord(value)) {
    throw configError(file, "Configuration must export a default object.");
  }
  if (!Array.isArray(value.entries) || !value.entries.every((entry) => typeof entry === "string")) {
    throw configError(file, "`entries` must be an array of Myelin file paths.");
  }
  if (value.languageVersion !== undefined && !["0.1", "0.2", "0.3", "0.4", "0.5", "0.6", "0.7", "0.8"].includes(String(value.languageVersion))) {
    throw new MyelinError("Invalid Myelin configuration.", [
      errorDiagnostic("MYL3019", `${file}: \`languageVersion\` must be \"0.1\", \"0.2\", \"0.3\", \"0.4\", \"0.5\", \"0.6\", \"0.7\", or \"0.8\".`),
    ]);
  }
  if (value.targets !== undefined && (!Array.isArray(value.targets) || value.targets.length === 0)) {
    throw configError(file, "`targets`, when provided, must be a non-empty array.");
  }
  if (Array.isArray(value.targets)) {
    for (const target of value.targets) {
      if (isRecord(target) && target.type !== "vanilla") {
        throw configError(
          file,
          `Unsupported target type ${JSON.stringify(target.type)}. Myelin currently supports only the deterministic \`vanilla\` target.`,
        );
      }
      if (!isTarget(target)) {
        throw configError(file, "`targets` must contain valid vanilla target objects.");
      }
    }
  }
  if (!isRecord(value.resolution) || !isRecord(value.resolution.provider) || !isRecord(value.resolution.harness)) {
    throw configError(file, "`resolution` must declare provider and harness objects.");
  }
  if (typeof value.resolution.provider.adapter !== "string") {
    throw configError(file, "`resolution.provider.adapter` must be a string.");
  }
  if (value.resolution.provider.module !== undefined
    && (typeof value.resolution.provider.module !== "string"
      || path.isAbsolute(value.resolution.provider.module)
      || value.resolution.provider.module.includes("\\")
      || value.resolution.provider.module.split("/").includes(".."))) {
    throw configError(file, "`resolution.provider.module` must be a portable project-relative module path.");
  }
  if (value.resolution.provider.options !== undefined) {
    assertPublicConfig(value.resolution.provider.options, file, "resolution.provider.options");
  }
  if (!["cli", "ide", "external"].includes(String(value.resolution.harness.mode))) {
    throw configError(file, "`resolution.harness.mode` must be cli, ide, or external.");
  }
  if (value.resolution.harness.command !== undefined) {
    if (typeof value.resolution.harness.command !== "string"
      || secretValuePattern.test(value.resolution.harness.command)) {
      throw configError(file, "`resolution.harness.command` must be a public command without inline credentials.");
    }
  }
  if (value.resolution.artifactVersion !== undefined && value.resolution.artifactVersion !== 1 && value.resolution.artifactVersion !== 2) {
    throw configError(file, "`resolution.artifactVersion` must be 1 or 2.");
  }
  if (value.resolution.artifactVersion === 2 || value.languageVersion === "0.5") {
    if (value.resolution.artifactVersion !== 2 || value.languageVersion !== "0.5") {
      throw configError(file, 'Resolution v2 requires both languageVersion "0.5" and resolution.artifactVersion 2; no legacy fallback.');
    }
    try {
      parseSchema(uuidSchema, value.resolution.projectId);
      const registry = parseSchema(identityRegistrySchema, value.resolution.identityRegistry);
      if (registry.projectId !== value.resolution.projectId) throw new ArtifactError("/resolution/identityRegistry/projectId", "Registry project mismatch.");
    } catch (error) {
      if (!(error instanceof ArtifactError)) throw error;
      throw new MyelinError("Invalid v2 project identity.", [artifactDiagnostic(error)]);
    }
    if (value.resolution.dependencies !== undefined) {
      if (!isRecord(value.resolution.dependencies)) {
        throw configError(file, "`resolution.dependencies` must map authored IDs to arrays of authored IDs.");
      }
      for (const [owner, dependencies] of Object.entries(value.resolution.dependencies)) {
        if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(owner)
          || !Array.isArray(dependencies)
          || new Set(dependencies).size !== dependencies.length
          || dependencies.some((dependency) =>
            typeof dependency !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(dependency))) {
          throw configError(file, "`resolution.dependencies` contains an invalid authored ID or dependency list.");
        }
      }
    }
    if (value.resolution.externalInputs !== undefined) {
      if (!isRecord(value.resolution.externalInputs)) {
        throw configError(file, "`resolution.externalInputs` must map authored IDs to pinned snapshot descriptors.");
      }
      for (const [intent, inputs] of Object.entries(value.resolution.externalInputs)) {
        if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(intent) || !Array.isArray(inputs)) {
          throw configError(file, "`resolution.externalInputs` contains an invalid authored ID or input list.");
        }
        for (const input of inputs) {
          if (!isRecord(input)
            || typeof input.id !== "string"
            || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(input.id)
            || typeof input.mediaType !== "string"
            || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/u.test(input.mediaType)
            || typeof input.storageId !== "string"
            || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(input.storageId)
            || (input.encoding !== "raw" && input.encoding !== "jcs")
            || typeof input.digest !== "string"
            || !/^sha256:[0-9a-f]{64}$/u.test(input.digest)) {
            throw configError(file, `External inputs for \`${intent}\` must be pinned non-secret snapshot descriptors.`);
          }
        }
      }
    }
    if (value.resolution.contextPolicy !== undefined) {
      assertPublicConfig(value.resolution.contextPolicy, file, "resolution.contextPolicy");
    }
    if (value.resolution.trust !== undefined) {
      if (!isRecord(value.resolution.trust)
        || Object.keys(value.resolution.trust).some((key) =>
          !["producerAttestations", "approvals", "retainedOrigins"].includes(key))
        || !isPortableConfigPathArray(value.resolution.trust.producerAttestations)
        || !isPortableConfigPathArray(value.resolution.trust.approvals)
        || !isRetainedOriginPaths(value.resolution.trust.retainedOrigins)) {
        throw configError(file, "`resolution.trust` may contain only candidate evidence paths; trust roots and verification context must be protected caller inputs.");
      }
    }
  }
  if (value.capabilities !== undefined && value.languageVersion !== "0.4" && value.languageVersion !== "0.5" && value.languageVersion !== "0.6" && value.languageVersion !== "0.7" && value.languageVersion !== "0.8") {
    throw new MyelinError("Invalid Myelin configuration.", [
      errorDiagnostic("MYL3018", `${file}: trusted capability bindings require languageVersion 0.4 or a compatible later version.`),
    ]);
  }
  validateCapabilities(value.capabilities, file);
  validateIntegrations(value.integrations, file);
  validatePresentation(value.presentation, value.languageVersion, file);
  validateAssets(value.assets, file);
  return value as unknown as MyelinConfig;
}

function validateAssets(value: unknown, file: string): void {
  if (value === undefined) return;
  if (!isRecord(value) || !isRecord(value.bindings)
    || Object.keys(value).some((key) => !["bindings", "favicon"].includes(key))
    || (value.favicon !== undefined && typeof value.favicon !== "string")) {
    throw configError(file, "`assets` must declare closed bindings and may name one favicon binding.");
  }
  for (const [name, binding] of Object.entries(value.bindings)) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(name)
      || !isRecord(binding)
      || Object.keys(binding).some((key) => !["source", "roles", "fit", "variants"].includes(key))
      || !Array.isArray(binding.roles)
      || binding.roles.length === 0
      || new Set(binding.roles).size !== binding.roles.length
      || binding.roles.some((role) => !["decorative", "content"].includes(String(role)))
      || !["fill", "contain", "cover", "none", "scale-down"].includes(String(binding.fit))
      || !isAssetSource(binding.source)
      || (binding.variants !== undefined && (!isRecord(binding.variants)
        || Object.entries(binding.variants).some(([variant, source]) =>
          !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/u.test(variant) || !isAssetSource(source))))) {
      throw configError(file, `Asset binding \`${name}\` must pin safe bytes, media type, dimensions, roles, fit, and variants.`);
    }
  }
  if (value.favicon !== undefined && !Object.hasOwn(value.bindings, value.favicon)) {
    throw configError(file, "`assets.favicon` must name a declared asset binding.");
  }
}

function isAssetSource(value: unknown): boolean {
  return isRecord(value)
    && Object.keys(value).sort().join(",") === ["authority", "dimensions", "integrity", "mediaType", "path"].sort().join(",")
    && (value.authority === "project" || value.authority === "package")
    && typeof value.path === "string"
    && isPortableConfigPath(value.path)
    && typeof value.integrity === "string"
    && /^sha256-[A-Za-z0-9+/]{43}=$/u.test(value.integrity)
    && (value.mediaType === "image/svg+xml" || value.mediaType === "image/png")
    && isRecord(value.dimensions)
    && Object.keys(value.dimensions).sort().join(",") === "height,width"
    && Number.isInteger(value.dimensions.width)
    && Number(value.dimensions.width) > 0
    && Number.isInteger(value.dimensions.height)
    && Number(value.dimensions.height) > 0;
}

function validatePresentation(value: unknown, languageVersion: unknown, file: string): void {
  if (value === undefined) return;
  if (languageVersion === "0.8") throw new MyelinError("Invalid Myelin configuration.", [
    errorDiagnostic("MYL8004", `${file}: 0.8 does not accept legacy presentation bindings; retain the exact 0.7 compiler until typed attachment migration.`),
  ]);
  if (languageVersion !== "0.7") throw configError(file, "Trusted presentation attachments require languageVersion 0.7.");
  if (!isRecord(value) || !isRecord(value.profiles) || !isRecord(value.limits)
    || !isRecord(value.resources) || !isRecord(value.bindings)) {
    throw configError(file, "`presentation` must declare profiles, limits, resources, and bindings objects.");
  }
  const inputs = new Set(["viewport", "pointer", "time", "visibility", "motion", "data-saving", "capability"]);
  const lifecycle = new Set(["initialize", "resize", "render", "pause", "resume", "destroy"]);
  const fallback = new Set(["webgpu", "webgl", "css", "static"]);
  for (const [name, profile] of Object.entries(value.profiles)) {
    if (!isRecord(profile)
      || profile.kind !== "decorative-canvas"
      || !Array.isArray(profile.inputs) || profile.inputs.length === 0 || !profile.inputs.every((entry) => inputs.has(String(entry)))
      || !Array.isArray(profile.lifecycle) || profile.lifecycle.length === 0 || !profile.lifecycle.every((entry) => lifecycle.has(String(entry)))
      || !Array.isArray(profile.fallback) || profile.fallback.length === 0 || !profile.fallback.every((entry) => fallback.has(String(entry)))
      || typeof profile.limitsProfile !== "string"
      || profile.accessibility !== "hidden"
      || typeof profile.resourceProfile !== "string"
      || (profile.statusLabels !== undefined && (
        !isRecord(profile.statusLabels)
        || Object.keys(profile.statusLabels).sort().join(",") !== ["css", "reducedMotion", "static", "webgl", "webgpu"].sort().join(",")
        || Object.values(profile.statusLabels).some((entry) => typeof entry !== "string" || entry.trim().length === 0)
      ))) {
      throw configError(file, `Presentation profile \`${name}\` must be a closed decorative-canvas contract.`);
    }
  }
  for (const [name, limits] of Object.entries(value.limits)) {
    if (!isRecord(limits) || Object.keys(limits).sort().join(",") !== [
      "initializationTimeoutMs", "maxCssPixels", "maxDprDesktop", "maxDprMobile", "maxFpsDesktop",
      "maxFpsMobile", "maxMessageBytes", "maxMessagesPerSecond", "renderTimeoutMs",
    ].sort().join(",") || Object.values(limits).some((entry) => typeof entry !== "number" || !Number.isFinite(entry))) {
      throw configError(file, `Presentation limits \`${name}\` must declare every closed numeric budget.`);
    }
  }
  for (const [name, resources] of Object.entries(value.resources)) {
    if (!isRecord(resources) || !Array.isArray(resources.allowed)
      || resources.allowed.some((entry) => !["webgpu", "webgl", "offscreen-canvas", "animation-frame"].includes(String(entry)))) {
      throw configError(file, `Presentation resource profile \`${name}\` contains an unknown resource.`);
    }
  }
  for (const [name, binding] of Object.entries(value.bindings)) {
    if (!isRecord(binding) || typeof binding.profile !== "string" || !isRecord(binding.contract)
      || !isRecord(binding.implementation) || !isRecord(binding.implementation.toolchain)) {
      throw configError(file, `Presentation binding \`${name}\` must declare profile, contract, implementation, and toolchain identities.`);
    }
    for (const entry of [
      binding.contract.module, binding.contract.name, binding.contract.digest,
      binding.implementation.module, binding.implementation.export, binding.implementation.integrity,
      binding.implementation.toolchain.id, binding.implementation.toolchain.version,
      binding.implementation.toolchain.buildDigest,
    ]) if (typeof entry !== "string" || entry.length === 0) {
      throw configError(file, `Presentation binding \`${name}\` contains an empty identity field.`);
    }
    if (!isPortableConfigPath(String(binding.implementation.module))
      || !/^(?:sha256|sha384|sha512)-[A-Za-z0-9+/=]+$/u.test(String(binding.implementation.integrity))
      || !/^sha256:[0-9a-f]{64}$/u.test(String(binding.implementation.toolchain.buildDigest))) {
      throw configError(file, `Presentation binding \`${name}\` must pin a project-relative module, SRI bytes, and toolchain build digest.`);
    }
  }
}

function validateIntegrations(value: unknown, file: string): void {
  if (value === undefined) return;
  if (!isRecord(value) || !isRecord(value.authorityProfiles) || !isRecord(value.bindings)) {
    throw configError(file, "`integrations` must declare `authorityProfiles` and `bindings` objects.");
  }
  for (const [name, profile] of Object.entries(value.authorityProfiles)) {
    if (!isRecord(profile)
      || !["network", "storage", "navigation", "form", "files", "analytics", "authentication", "payments", "custom"].includes(String(profile.effectClass))
      || !isRecord(profile.permissions)) {
      throw configError(file, `Integration authority profile \`${name}\` must declare an effectClass and permissions object.`);
    }
    assertPermissionMap(profile.permissions, file, `integrations.authorityProfiles.${name}.permissions`);
  }

  function assertPermissionMap(value: Record<string, unknown>, file: string, location: string): void {
    for (const [name, permission] of Object.entries(value)) {
      const values = Array.isArray(permission) ? permission : [permission];
      if (values.length === 0 || values.some((entry) => !["string", "number", "boolean"].includes(typeof entry))) {
        throw configError(file, `\`${location}.${name}\` must be a literal or non-empty literal array representable by a 0.4 capability permission.`);
      }
    }
    assertPublicConfig(value, file, location);
  }
  for (const [name, binding] of Object.entries(value.bindings)) {
    if (!isRecord(binding)
      || !isRecord(binding.contract)
      || typeof binding.authorityProfile !== "string"
      || !isRecord(binding.adapter)
      || !isRecord(binding.implementation)
      || !isRecord(binding.credentialSource)
      || !isRecord(binding.grant)) {
      throw configError(file, `Integration binding \`${name}\` must declare contract, authorityProfile, adapter, implementation, credentialSource, and grant.`);
    }
    for (const [field, fieldValue] of Object.entries({
      "contract.module": binding.contract.module,
      "contract.name": binding.contract.name,
      "contract.digest": binding.contract.digest,
      "adapter.id": binding.adapter.id,
      "adapter.version": binding.adapter.version,
      "adapter.integrity": binding.adapter.integrity,
      "implementation.module": binding.implementation.module,
      "implementation.integrity": binding.implementation.integrity,
      "credentialSource.id": binding.credentialSource.id,
    })) {
      if (typeof fieldValue !== "string" || fieldValue.length === 0) {
        throw configError(file, `Integration binding \`${name}\` must declare a non-empty ${field}.`);
      }
    }
    if (!Array.isArray(binding.adapter.targets)
      || binding.adapter.targets.length === 0
      || !binding.adapter.targets.every((target) => typeof target === "string" && target.length > 0)) {
      throw configError(file, `Integration binding \`${name}\` adapter targets must be non-empty strings.`);
    }
    if (!/^(?:sha256|sha384|sha512)-[A-Za-z0-9+/=]+$/u.test(String(binding.adapter.integrity))
      || !/^(?:sha256|sha384|sha512)-[A-Za-z0-9+/=]+$/u.test(String(binding.implementation.integrity))) {
      throw configError(file, `Integration binding \`${name}\` adapter and implementation identities must use pinned integrity digests.`);
    }
    if (path.isAbsolute(String(binding.implementation.module))
      || String(binding.implementation.module).includes("\\")
      || String(binding.implementation.module).split("/").includes("..")) {
      throw configError(file, `Integration binding \`${name}\` implementation module must be a portable project-relative or package path.`);
    }
    if (!Array.isArray(binding.grant.operations)
      || !binding.grant.operations.every((operation) => typeof operation === "string")
      || !isRecord(binding.grant.permissions)) {
      throw configError(file, `Integration binding \`${name}\` grant must declare operation and permission objects.`);
    }
    assertPublicConfig(binding.grant.permissions, file, `integrations.bindings.${name}.grant.permissions`);
    if (binding.publicOptions !== undefined) {
      assertPublicConfig(binding.publicOptions, file, `integrations.bindings.${name}.publicOptions`);
    }
    if (secretValuePattern.test(String(binding.credentialSource.id))) {
      throw new MyelinError("Invalid Myelin configuration.", [
        errorDiagnostic("MYL5017", `${file}: integration credentialSource IDs must be non-secret references.`),
      ]);
    }
  }
  if (value.schemas !== undefined) {
    if (!isRecord(value.schemas)) throw configError(file, "`integrations.schemas` must be an object.");
    for (const [alias, schema] of Object.entries(value.schemas)) {
      if (!isRecord(schema) || typeof schema.module !== "string" || typeof schema.name !== "string") {
        throw configError(file, `Integration schema alias \`${alias}\` must declare module, name, and a closed structural type.`);
      }
      validateIntegrationSchemaType(schema.type, file, `integrations.schemas.${alias}.type`, new Set());
    }
  }
}

function validateIntegrationSchemaType(value: unknown, file: string, location: string, active: Set<unknown>): void {
  if (value === "string" || value === "number" || value === "boolean") return;
  if (!isRecord(value) || active.has(value)) {
    throw configError(file, `\`${location}\` must be a finite closed structural type.`);
  }
  active.add(value);
  const keys = Object.keys(value);
  if (keys.length !== 1) throw configError(file, `\`${location}\` must have exactly one structural type constructor.`);
  if ("list" in value) validateIntegrationSchemaType(value.list, file, `${location}.list`, active);
  else if ("optional" in value) validateIntegrationSchemaType(value.optional, file, `${location}.optional`, active);
  else if ("record" in value && isRecord(value.record)) {
    for (const [field, type] of Object.entries(value.record)) {
      if (!/^[A-Za-z][A-Za-z0-9_]*$/u.test(field)) throw configError(file, `\`${location}\` has an invalid record field name.`);
      if (/^(?:adapter|authorization|credential|header|implementation|namespace|origin|permission|provider|route|secret|token|url)$/iu.test(field)) {
        throw configError(file, `\`${location}\` cannot hide authority-bearing field \`${field}\`; authority belongs in a trusted profile and binding.`);
      }
      validateIntegrationSchemaType(type, file, `${location}.record.${field}`, active);
    }
  } else {
    throw configError(file, `\`${location}\` contains an unsupported or open schema constructor.`);
  }
  active.delete(value);
}

function validateCapabilities(value: unknown, file: string): void {
  if (value === undefined) return;
  if (!isRecord(value) || !isRecord(value.bindings) || !isRecord(value.grants)) {
    throw configError(file, "`capabilities` must declare `bindings` and `grants` objects.");
  }
  for (const [alias, binding] of Object.entries(value.bindings)) {
    if (!isRecord(binding) || !isRecord(binding.contract) || !isRecord(binding.adapter)) {
      throw configError(file, `Capability binding \`${alias}\` must declare contract and adapter identities.`);
    }
    for (const [field, fieldValue] of Object.entries({
      "contract.module": binding.contract.module,
      "contract.name": binding.contract.name,
      "contract.digest": binding.contract.digest,
      "adapter.id": binding.adapter.id,
      "adapter.version": binding.adapter.version,
      "adapter.integrity": binding.adapter.integrity,
    })) {
      if (typeof fieldValue !== "string" || fieldValue.length === 0) {
        throw configError(file, `Capability binding \`${alias}\` must declare a non-empty ${field}.`);
      }
    }
    if (!Array.isArray(binding.adapter.targets) || !binding.adapter.targets.every((target) => typeof target === "string")) {
      throw configError(file, `Capability binding \`${alias}\` adapter targets must be strings.`);
    }
    if (binding.publicOptions !== undefined) assertPublicConfig(binding.publicOptions, file, `capabilities.bindings.${alias}.publicOptions`);
    if (binding.source !== undefined && (!isRecord(binding.source) || typeof binding.source.module !== "string")) {
      throw configError(file, `Capability binding \`${alias}\` source must declare a module.`);
    }
  }
  for (const [alias, grant] of Object.entries(value.grants)) {
    if (!isRecord(grant) || !Array.isArray(grant.operations) || !grant.operations.every((operation) => typeof operation === "string") || !isRecord(grant.permissions)) {
      throw configError(file, `Capability grant \`${alias}\` must declare operation and permission objects.`);
    }
    assertPublicConfig(grant.permissions, file, `capabilities.grants.${alias}.permissions`);
  }
  if (value.policy !== undefined && !isRecord(value.policy)) {
    throw configError(file, "`capabilities.policy` must be an object.");
  }
  if (isRecord(value.policy) && value.policy.customClasses !== undefined) {
    if (!isRecord(value.policy.customClasses)) {
      throw configError(file, "`capabilities.policy.customClasses` must be an object.");
    }
    for (const [classId, policy] of Object.entries(value.policy.customClasses)) {
      if (!isRecord(policy)
        || !Array.isArray(policy.operations)
        || !policy.operations.every((operation) => typeof operation === "string")
        || !Array.isArray(policy.resources)
        || !policy.resources.every((resource) => typeof resource === "string")
        || !["metadata-only", "opaque"].includes(String(policy.redaction))
        || !Array.isArray(policy.targets)
        || !policy.targets.every((target) => typeof target === "string")
        || policy.enforcement !== "runtime"
        || !Array.isArray(policy.adapters)
        || policy.adapters.length === 0) {
        throw configError(file, `Custom capability class \`${classId}\` must declare operations, resources, redaction, targets, runtime enforcement, and registered adapters.`);
      }
      for (const adapter of policy.adapters) {
        if (!isRecord(adapter)
          || typeof adapter.id !== "string"
          || typeof adapter.version !== "string"
          || typeof adapter.integrity !== "string"
          || !/^(?:sha256|sha384|sha512)-[A-Za-z0-9+/=]+$/u.test(adapter.integrity)
          || !Array.isArray(adapter.targets)
          || adapter.targets.length === 0
          || !adapter.targets.every((target) => typeof target === "string" && target.length > 0)) {
          throw configError(file, `Custom capability class \`${classId}\` has an invalid registered adapter identity.`);
        }
      }
    }
  }
}

const secretKeys = new Set([
  "apikey", "auth", "authheader", "authorization", "authorizationheader", "card", "cardnumber",
  "claim", "claims", "cookie", "cookieheader", "credential", "header", "headers", "password",
  "paymentdetail", "privatekey", "providerassertion", "rawassertion", "refreshtoken", "secret",
  "session", "token", "accesstoken",
]);
const secretValuePattern = /(?:bearer\s+[A-Za-z0-9._~-]+|(?:api[-_]?key|password|private[-_]?key|secret|token)\s*[:=])/iu;

function assertPublicConfig(value: unknown, file: string, location: string): void {
  const isSecretKey = (key: string): boolean => {
    const separated = key.replace(/([a-z0-9])([A-Z])/gu, "$1_$2").toLowerCase();
    const normalized = separated.replace(/[-_]/gu, "");
    return secretKeys.has(normalized)
      || separated.split(/[-_]/gu).some((part) =>
        ["auth", "authorization", "credential", "password", "secret", "session", "token"].includes(part));
  };
  const visit = (entry: unknown, path: string): void => {
    if (entry === null || ["string", "number", "boolean"].includes(typeof entry)) return;
    if (Array.isArray(entry)) {
      entry.forEach((item, index) => visit(item, `${path}[${index}]`));
      return;
    }
    if (!isRecord(entry)) throw configError(file, `\`${path}\` must contain only environment-safe JSON values.`);
    for (const [key, child] of Object.entries(entry)) {
      if (isSecretKey(key)) {
        throw new MyelinError("Invalid Myelin configuration.", [
          errorDiagnostic("MYL5017", `${file}: \`${path}.${key}\` is secret-shaped and cannot enter public configuration.`),
        ]);
      }
      visit(child, `${path}.${key}`);
    }
  };
  visit(value, location);
}

function isTarget(value: unknown): value is TargetConfig {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.outDir === "string"
    && value.type === "vanilla";
}

function isPortableConfigPath(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && !path.isAbsolute(value)
    && !value.includes("\\")
    && !value.split("/").includes("..");
}

function isPortableConfigPathArray(value: unknown): value is string[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every(isPortableConfigPath)
    && new Set(value).size === value.length);
}

function isRetainedOriginPaths(
  value: unknown,
): value is Array<{ proposal: string; producerAttestations: string[] }> | undefined {
  return value === undefined || (Array.isArray(value) && value.every((entry) =>
    isRecord(entry)
    && isPortableConfigPath(entry.proposal)
    && isPortableConfigPathArray(entry.producerAttestations)
    && Array.isArray(entry.producerAttestations)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function configError(file: string, message: string): MyelinError {
  return new MyelinError("Invalid Myelin configuration.", [
    errorDiagnostic("MYL3000", `${file}: ${message}`),
  ]);
}
