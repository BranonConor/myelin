import {
  validateProject,
  findMyelinConstruct,
  formatMyelin,
  getTargetConfigs,
  loadProject,
  loadIntentIndex,
  createIntentDependencyGraph,
  createIntentInventory,
  MYELIN_CONSTRUCTS,
  parseMyelin,
  sortProjectDiagnostics,
  typeName,
  validateDocument,
  validateIntegrationBindings,
  validateProductOperations,
  type Diagnostic as MyelinDiagnostic,
  type LanguageVersion,
  type MyelinConfig,
  type SourceSpan,
} from "myelin";
import {
  CompletionItemKind,
  DiagnosticSeverity,
  InsertTextFormat,
  MarkupKind,
  type CompletionItem,
  type CodeLens,
  type Diagnostic,
  type Hover,
  type Location,
  type Position,
  type Range,
  type TextEdit,
} from "vscode-languageserver";
import type { TextDocument } from "vscode-languageserver-textdocument";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function getDiagnostics(document: TextDocument, languageVersion: LanguageVersion = "0.1"): Diagnostic[] {
  const parsed = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion);
  const diagnostics = [...parsed.diagnostics];
  if (parsed.document) {
    diagnostics.push(...validateDocument(parsed.document, { allowUnresolved: true, languageVersion }).diagnostics);
  }
  return diagnostics.map(toLspDiagnostic);
}

export async function getProjectDiagnostics(
  entryFile: string,
  projectRoot: string,
  languageVersion: LanguageVersion = "0.3",
  config?: MyelinConfig,
  sources?: ReadonlyMap<string, string>,
): Promise<Map<string, Diagnostic[]>> {
  const project = await loadProject(entryFile, projectRoot, languageVersion, sources);
  const index = languageVersion === "0.5" && config ? await loadIntentIndex(config, projectRoot, sources) : undefined;
  const diagnostics = sortProjectDiagnostics([
    ...index?.diagnostics ?? [],
    ...project.diagnostics,
    ...[...project.documents.values()].flatMap((document) =>
      validateDocument(document, { allowUnresolved: true, languageVersion }).diagnostics),
    ...validateProject(project).diagnostics,
    ...(languageVersion === "0.6" ? validateProductOperations(project) : []),
    ...(config && languageVersion === "0.6"
      ? getTargetConfigs(config).flatMap((target) =>
        validateIntegrationBindings(project, config, target).diagnostics)
      : []),
  ]);
  const byFile = new Map<string, Diagnostic[]>();
  for (const diagnostic of diagnostics) {
    const file = diagnostic.span?.start.file ?? project.graph.entry;
    const entries = byFile.get(file) ?? [];
    entries.push(toLspDiagnostic(diagnostic));
    byFile.set(file, entries);
  }

  return byFile;
}

export async function getResolutionCodeLenses(
  entryFile: string,
  projectRoot: string,
  config: MyelinConfig,
): Promise<CodeLens[]> {
  if (config.languageVersion !== "0.5" || config.resolution.artifactVersion !== 2 || !config.resolution.projectId) return [];
  const project = await loadProject(entryFile, projectRoot, "0.5");
  const intents = createIntentInventory(project, config.resolution.projectId);
  const graph = createIntentDependencyGraph(intents, config.resolution.dependencies);
  return intents.map((intent) => {
    const source = project.entry.softIntents.find((candidate) =>
      candidate.authoredId === intent.intentKey.authoredId)!;
    const dependencies = graph.dependencies.get(intent.intentKey.authoredId) ?? [];
    return {
      range: spanToRange(source.idSpan ?? source.span),
      command: {
        title: `Resolution v2: ${intent.schema} · ${dependencies.length ? `depends on ${dependencies.join(", ")}` : "independent"} · unapproved`,
        command: "myelin.showResolutionStatus",
        arguments: [{
          intentKey: intent.intentKey,
          schema: intent.schema,
          intentDigest: intent.intentDigest,
          dependencies,
          approval: "unavailable-fail-closed",
        }],
      },
    };
  });
}

export async function getProjectCompletions(
    document: TextDocument,
    position: Position,
    entryFile: string,
    projectRoot: string,
    languageVersion: LanguageVersion = "0.4",
  ): Promise<CompletionItem[]> {
    const project = await loadProject(entryFile, projectRoot, languageVersion);
    const local = getCompletions(document, position, languageVersion);
    const projectSymbols = [...project.documents.entries()].flatMap(([modulePath, source]) => [
      ...source.capabilities.filter((capability) => capability.exported || source === project.entry).map((capability) => ({
        label: capability.name,
        kind: CompletionItemKind.Interface,
        detail: `${capability.effectClass} capability from ${modulePath}`,
        documentation: { kind: MarkupKind.Markdown, value: capabilityContractMarkdown(capability) },
        insertText: capability.name,
        insertTextFormat: InsertTextFormat.PlainText,
      })),
      ...source.integrations.map((integration) => ({
        label: integration.name,
        kind: CompletionItemKind.Interface,
        detail: `${integration.effectClass} integration from ${modulePath}`,
        documentation: { kind: MarkupKind.Markdown, value: integrationContractMarkdown(integration) },
        insertText: integration.name,
        insertTextFormat: InsertTextFormat.PlainText,
      })),
      ...source.components.filter((component) => component.exported || source === project.entry).map((component) => ({
        label: component.name,
        kind: CompletionItemKind.Class,
        detail: `Component from ${modulePath}`,
        documentation: { kind: MarkupKind.Markdown, value: componentContractMarkdown(component) },
        insertText: component.name,
        insertTextFormat: InsertTextFormat.PlainText,
      })),
    ]);
    return dedupeCompletions([...local, ...projectSymbols]);
}

export async function getDefinition(
    document: TextDocument,
    position: Position,
    entryFile: string,
    projectRoot: string,
    languageVersion: LanguageVersion = "0.4",
  ): Promise<Location[]> {
    const token = tokenTextAt(document, position);
    if (!token) return [];
    if (languageVersion === "0.5") {
      const current = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion).document;
      const intent = current?.softIntents.find((intent) => intent.authoredId === token && intent.idSpan
        && intent.idSpan.start.offset <= document.offsetAt(position) && document.offsetAt(position) <= intent.idSpan.end.offset);
      if (intent?.idSpan) return [{ uri: document.uri, range: spanToRange(intent.idSpan) }];
    }
    const project = await loadProject(entryFile, projectRoot, languageVersion);
    const currentFile = path.relative(projectRoot, uriToFile(document.uri)).replaceAll(path.sep, "/");
    const current = project.documents.get(currentFile);
    const imported = current?.imports.flatMap((declaration) => declaration.items)
      .find((item) => item.local === token);
    const declarationName = imported?.imported ?? token;
    const declaration = [...project.documents.entries()].flatMap(([modulePath, source]) => [
      ...source.capabilities.filter((capability) => capability.name === declarationName).map((capability) => ({ modulePath, span: capability.span })),
      ...source.integrations.filter((integration) => integration.name === declarationName).map((integration) => ({ modulePath, span: integration.span })),
      ...source.components.filter((component) => component.name === declarationName).map((component) => ({ modulePath, span: component.span })),
    ]);
    return declaration.map(({ modulePath, span }) => spanLocation(projectRoot, modulePath, span));
}

export async function getReferences(
    document: TextDocument,
    position: Position,
    entryFile: string,
    projectRoot: string,
    languageVersion: LanguageVersion = "0.4",
  ): Promise<Location[]> {
    const definitions = await getDefinition(document, position, entryFile, projectRoot, languageVersion);
    const token = tokenTextAt(document, position);
    if (!token) return definitions;
    const project = await loadProject(entryFile, projectRoot, languageVersion);
    const locations = [...definitions];
    for (const [modulePath, source] of project.documents) {
      for (const declaration of source.imports) {
        for (const item of declaration.items) {
          if (item.imported === token || item.local === token) locations.push(spanLocation(projectRoot, modulePath, item.span));
        }
      }
      for (const requirement of [
        ...source.capabilityRequirements,
        ...source.components.flatMap((component) => component.capabilityRequirements),
      ]) {
        if (requirement.contract === token) locations.push(spanLocation(projectRoot, modulePath, requirement.span));
      }
    }
    return dedupeLocations(locations);
}

export function getCompletions(
  document?: TextDocument,
  position?: Position,
  languageVersion: LanguageVersion = "0.1",
): CompletionItem[] {
  const productConstructs = new Set([
    "information", "remembered", "temporary", "status", "integration", "requires authority", "safe to retry",
    "load", "keep only newest", "keep each by", "while waiting", "stop after", "retry up to",
    "rules", "cannot", "after phase",
  ]);
  const shared = MYELIN_CONSTRUCTS.filter((construct) => {
    if (construct.label === "id") return languageVersion === "0.5";
    if (productConstructs.has(construct.label)) return languageVersion === "0.6";
    return true;
  }).map((construct) => ({
    label: construct.label,
    kind: construct.snippet ? CompletionItemKind.Snippet : CompletionItemKind.Keyword,
    detail: construct.detail,
    documentation: { kind: MarkupKind.Markdown, value: construct.documentation },
    insertText: languageVersion === "0.5" && (construct.label === "feel" || construct.label === "prefer")
      ? `${construct.snippet} id \${3:intent-name}` : construct.snippet ?? construct.label,
    insertTextFormat: construct.snippet ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
  }));
  if (!document || !position || (languageVersion !== "0.3" && languageVersion !== "0.4" && languageVersion !== "0.5" && languageVersion !== "0.6")) return shared;
  const parsed = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion);
  if (!parsed.document) return shared;
  const localComponents = parsed.document.components.map((component) => ({
    label: component.name,
    kind: CompletionItemKind.Class,
    detail: "Local Myelin component",
    documentation: {
      kind: MarkupKind.Markdown,
      value: componentContractMarkdown(component),
    },
    insertText: component.name,
    insertTextFormat: InsertTextFormat.PlainText,
  }));
  const localCapabilities = parsed.document.capabilities.map((capability) => ({
    label: capability.name,
    kind: CompletionItemKind.Interface,
    detail: `${capability.effectClass} capability contract`,
    documentation: {
      kind: MarkupKind.Markdown,
      value: capabilityContractMarkdown(capability),
    },
    insertText: capability.name,
    insertTextFormat: InsertTextFormat.PlainText,
  }));
  const localIntegrations = parsed.document.integrations.map((integration) => ({
    label: integration.name,
    kind: CompletionItemKind.Interface,
    detail: `${integration.effectClass} integration`,
    documentation: {
      kind: MarkupKind.Markdown,
      value: integrationContractMarkdown(integration),
    },
    insertText: integration.name,
    insertTextFormat: InsertTextFormat.PlainText,
  }));
  const use = findUseAt(parsed.document.structure, document.offsetAt(position));
  if (!use) return [...shared, ...localComponents, ...localCapabilities, ...localIntegrations];
  const component = parsed.document.components.find((candidate) => candidate.name === use.component);
  if (!component) return [...shared, ...localComponents, ...localCapabilities, ...localIntegrations];
  const supplied = new Set(use.inputs.map((input) => input.name));
  const handled = new Set(use.handlers.map((handler) => handler.event));
  const filled = new Set(use.slots.map((slot) => slot.name));
  return [
    ...shared,
    ...localComponents,
    ...localCapabilities,
    ...localIntegrations,
    ...component.inputs.filter((input) => !supplied.has(input.name)).map((input) => ({
      label: input.name,
      kind: CompletionItemKind.Property,
      detail: `${input.defaultValue ? "Optional" : "Required"} input: ${typeName(input.valueType)}`,
      insertText: `input ${input.name} = \${1:value}`,
      insertTextFormat: InsertTextFormat.Snippet,
    })),
    ...component.events.filter((event) => !handled.has(event.name)).map((event) => ({
      label: event.name,
      kind: CompletionItemKind.Event,
      detail: `Event${event.payloadType ? `: ${typeName(event.payloadType)}` : ""}`,
      insertText: `on ${event.name} action \${1:handler}`,
      insertTextFormat: InsertTextFormat.Snippet,
    })),
    ...component.slots.filter((slot) => !filled.has(slot.name)).map((slot) => ({
      label: slot.name,
      kind: CompletionItemKind.Field,
      detail: `Slot: structure ${slot.cardinality}`,
      insertText: `slot ${slot.name}\n  \${1:content}`,
      insertTextFormat: InsertTextFormat.Snippet,
    })),
  ];
}

export function getHover(document: TextDocument, position: Position, languageVersion: LanguageVersion = "0.4"): Hover | null {
  const range = tokenRangeAt(document, position);
  if (!range) return null;
  if (languageVersion === "0.5") {
    const parsed = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion);
    const intent = parsed.document?.softIntents.find((intent) => intent.authoredId === document.getText(range));
    if (intent) return {
      range,
      contents: { kind: MarkupKind.Markdown, value: `**Authored intent \`${intent.authoredId}\`**\n\nResolution artifact v2; entry-application scope. Identity survives formatting, ordering and entry moves. Slice 2 supports bounded proposal generation, direct/transitive context digests, dependency invalidation and selective decision retention. Retained never means approved; approval and build remain fail-closed. Unsaved buffers are candidates only.` },
    };
  }
  const construct = findMyelinConstruct(document.getText(range));
  const productConstructs = new Set([
    "information", "remembered", "temporary", "status", "integration", "requires authority", "safe to retry",
    "load", "keep", "while", "stop", "retry", "rules", "cannot", "after",
  ]);
  if (
    construct
    && productConstructs.has(construct.label)
    && languageVersion !== "0.6"
  ) return null;
  if (!construct) {
    const parsed = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion);
    const component = parsed.document?.components.find((candidate) => candidate.name === document.getText(range));
    const capability = parsed.document?.capabilities.find((candidate) => candidate.name === document.getText(range));
    const integration = parsed.document?.integrations.find((candidate) => candidate.name === document.getText(range));
    if (!component && !capability && !integration) return null;
    return {
      range,
      contents: {
        kind: MarkupKind.Markdown,
        value: component
          ? componentContractMarkdown(component)
          : capability
            ? capabilityContractMarkdown(capability)
            : integrationContractMarkdown(integration!),
      },
    };
  }

  return {
    range,
    contents: {
      kind: MarkupKind.Markdown,
      value: `**${construct.label}** — ${construct.detail}\n\n${construct.documentation}`,
    },
  };
}

function integrationContractMarkdown(integration: import("myelin").IntegrationDeclaration): string {
  const operations = integration.operations.map((operation) =>
    `- \`${operation.verb} ${operation.name}\`: accepts \`${typeName(operation.inputType)}\`, returns \`${typeName(operation.resultType)}\``
    + ` — failures: ${operation.failures.map((failure) => `\`${failure.name}${failure.retryable ? " retryable" : ""}\``).join(", ")}`
    + (operation.safeToRetry ? " — safe to retry" : ""));
  return [
    `**integration ${integration.name}**`,
    `\n**Effect class:** \`${integration.effectClass}\``,
    `\n**Authority profile:** \`${integration.authorityProfile}\``,
    operations.length ? `\n**Operations**\n${operations.join("\n")}` : "",
    "\nThe authority profile, adapter, implementation, credential source, and final grant come only from trusted project configuration. No provider, URL, permission, retry, timeout, failure, storage namespace, or implementation is inferred.",
  ].join("\n");
}

function capabilityContractMarkdown(capability: import("myelin").CapabilityDeclaration): string {
  const operations = capability.effects.map((effect) =>
    `- \`${effect.name}(input: ${typeName(effect.inputType)}): ${typeName(effect.successType)}\``
    + (effect.failures.length ? ` — failures: ${effect.failures.map((failure) => `\`${failure.name}\``).join(", ")}` : ""));
  return [
    `**capability ${capability.name}: ${capability.effectClass}**`,
    highRiskCapabilityNote(capability.effectClass),
    capability.permissions.length
      ? `\n**Requested authority**\n${capability.permissions.map((permission) =>
        `- \`${permission.name}${permission.value === undefined ? "" : ` ${JSON.stringify(permission.value)}`}\``).join("\n")}`
      : "",
    operations.length ? `\n**Operations**\n${operations.join("\n")}` : "",
    "\nImporting this contract does not grant or bind authority. Trusted project configuration must bind an exact contract digest and grant no broader authority.",
  ].join("\n");
}

function highRiskCapabilityNote(effectClass: import("myelin").EffectClass): string {
  switch (effectClass) {
    case "analytics":
      return "\nAnalytics requires enumerated events and properties plus explicit purpose and granted consent. Inputs, outcomes, and traces are redacted.";
    case "authentication":
      return "\nAuthentication requires a trusted provider identity/integrity, exact redirect origins, explicit scopes, safe public session shapes, and no token, cookie, claim, or provider-assertion fields.";
    case "payments":
      return "\nPayments require a trusted provider, exact amount/currency authority, an observable user-confirmation boundary, and no automatic retry of confirmation.";
    case "files":
      return "\nFiles are strictly user-mediated, bounded by accepted types/count/size, and return opaque handles rather than ambient paths.";
    case "custom":
      return "\nCustom authority is denied unless the class, operations, resources, redaction, target enforcement, and exact adapter identity are registered in trusted project policy.";
    default:
      return "";
  }
}

function componentContractMarkdown(component: import("myelin").ComponentDeclaration): string {
  const inputs = component.inputs.map((input) =>
    `- \`${input.name}: ${typeName(input.valueType)}\`${input.defaultValue ? " (optional)" : " (required)"}`);
  const slots = component.slots.map((slot) => `- \`${slot.name}: structure ${slot.cardinality}\``);
  const events = component.events.map((event) =>
    `- \`${event.name}${event.payloadType ? `: ${typeName(event.payloadType)}` : ""}\``);
  return [
    `**component ${component.name}**`,
    inputs.length ? `\n**Inputs**\n${inputs.join("\n")}` : "",
    slots.length ? `\n**Slots**\n${slots.join("\n")}` : "",
    events.length ? `\n**Events**\n${events.join("\n")}` : "",
  ].join("\n");
}

function findUseAt(
  nodes: import("myelin").StructuralNode[],
  offset: number,
): import("myelin").ComponentUse | undefined {
  for (const node of nodes) {
    if (node.nodeKind === "use" && node.span.start.offset <= offset && offset <= node.span.end.offset) return node;
    const nested = findUseAt(node.children, offset);
    if (nested) return nested;
  }
  return undefined;
}

export function getFormattingEdits(document: TextDocument, languageVersion: LanguageVersion = "0.5"): TextEdit[] {
  const result = formatMyelin(document.getText(), uriToFile(document.uri), languageVersion);
  if (!result.formatted || !result.changed) return [];
  return [{
    range: {
      start: { line: 0, character: 0 },
      end: document.positionAt(document.getText().length),
    },
    newText: result.formatted,
  }];
}

function toLspDiagnostic(diagnostic: MyelinDiagnostic): Diagnostic {
  return {
    severity: diagnostic.severity === "error" ? DiagnosticSeverity.Error : DiagnosticSeverity.Warning,
    code: diagnostic.code,
    source: "myelin",
    message: diagnostic.hint ? `${diagnostic.message}\n${diagnostic.hint}` : diagnostic.message,
    range: diagnostic.span ? spanToRange(diagnostic.span) : zeroRange(),
  };
}

function spanToRange(span: SourceSpan): Range {
  const start = {
    line: Math.max(0, span.start.line - 1),
    character: Math.max(0, span.start.column - 1),
  };
  const end = {
    line: Math.max(start.line, span.end.line - 1),
    character: span.end.line === span.start.line
      ? Math.max(start.character, span.end.column - 1)
      : Math.max(0, span.end.column - 1),
  };
  return { start, end };
}

function zeroRange(): Range {
  return {
    start: { line: 0, character: 0 },
    end: { line: 0, character: 0 },
  };
}

function tokenRangeAt(document: TextDocument, position: Position): Range | undefined {
  const text = document.getText();
  const offset = document.offsetAt(position);
  let start = offset;
  let end = offset;
  const isToken = (value: string): boolean => /[A-Za-z0-9_?!<>=+\-*]/u.test(value);
  while (start > 0 && isToken(text[start - 1]!)) start -= 1;
  while (end < text.length && isToken(text[end]!)) end += 1;
  if (start === end) return undefined;
  return { start: document.positionAt(start), end: document.positionAt(end) };
}

function tokenTextAt(document: TextDocument, position: Position): string | undefined {
  const range = tokenRangeAt(document, position);
  return range ? document.getText(range) : undefined;
}

function spanLocation(projectRoot: string, modulePath: string, span: SourceSpan): Location {
  return {
    uri: pathToFileURL(path.resolve(projectRoot, modulePath)).href,
    range: spanToRange(span),
  };
}

function dedupeCompletions(items: CompletionItem[]): CompletionItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.kind}:${item.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function dedupeLocations(locations: Location[]): Location[] {
  const seen = new Set<string>();
  return locations.filter((location) => {
    const key = `${location.uri}:${location.range.start.line}:${location.range.start.character}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function uriToFile(uri: string): string {
  try {
    const url = new URL(uri);
    return url.protocol === "file:" ? decodeURIComponent(url.pathname) : uri;
  } catch {
    return uri;
  }
}
