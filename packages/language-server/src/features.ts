import {
  validateProject,
  findMyelinConstruct,
  formatMyelin,
  loadProject,
  MYELIN_CONSTRUCTS,
  parseMyelin,
  sortProjectDiagnostics,
  typeName,
  validateDocument,
  type Diagnostic as MyelinDiagnostic,
  type LanguageVersion,
  type SourceSpan,
} from "myelin";
import {
  CompletionItemKind,
  DiagnosticSeverity,
  InsertTextFormat,
  MarkupKind,
  type CompletionItem,
  type Diagnostic,
  type Hover,
  type Position,
  type Range,
  type TextEdit,
} from "vscode-languageserver";
import type { TextDocument } from "vscode-languageserver-textdocument";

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
): Promise<Map<string, Diagnostic[]>> {
  const project = await loadProject(entryFile, projectRoot, languageVersion);
  const diagnostics = sortProjectDiagnostics([
    ...project.diagnostics,
    ...[...project.documents.values()].flatMap((document) =>
      validateDocument(document, { allowUnresolved: true, languageVersion }).diagnostics),
    ...validateProject(project).diagnostics,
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

export function getCompletions(
  document?: TextDocument,
  position?: Position,
  languageVersion: LanguageVersion = "0.1",
): CompletionItem[] {
  const shared = MYELIN_CONSTRUCTS.map((construct) => ({
    label: construct.label,
    kind: construct.snippet ? CompletionItemKind.Snippet : CompletionItemKind.Keyword,
    detail: construct.detail,
    documentation: { kind: MarkupKind.Markdown, value: construct.documentation },
    insertText: construct.snippet ?? construct.label,
    insertTextFormat: construct.snippet ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
  }));
  if (!document || !position || (languageVersion !== "0.3" && languageVersion !== "0.4")) return shared;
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
  const use = findUseAt(parsed.document.structure, document.offsetAt(position));
  if (!use) return [...shared, ...localComponents, ...localCapabilities];
  const component = parsed.document.components.find((candidate) => candidate.name === use.component);
  if (!component) return [...shared, ...localComponents, ...localCapabilities];
  const supplied = new Set(use.inputs.map((input) => input.name));
  const handled = new Set(use.handlers.map((handler) => handler.event));
  const filled = new Set(use.slots.map((slot) => slot.name));
  return [
    ...shared,
    ...localComponents,
    ...localCapabilities,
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

export function getHover(document: TextDocument, position: Position): Hover | null {
  const range = tokenRangeAt(document, position);
  if (!range) return null;
  const construct = findMyelinConstruct(document.getText(range));
  if (!construct) {
    const parsed = parseMyelin(document.getText(), uriToFile(document.uri), "0.4");
    const component = parsed.document?.components.find((candidate) => candidate.name === document.getText(range));
    const capability = parsed.document?.capabilities.find((candidate) => candidate.name === document.getText(range));
    if (!component && !capability) return null;
    return {
      range,
      contents: { kind: MarkupKind.Markdown, value: component ? componentContractMarkdown(component) : capabilityContractMarkdown(capability!) },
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

export function getFormattingEdits(document: TextDocument): TextEdit[] {
  const result = formatMyelin(document.getText(), uriToFile(document.uri));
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

function uriToFile(uri: string): string {
  try {
    const url = new URL(uri);
    return url.protocol === "file:" ? decodeURIComponent(url.pathname) : uri;
  } catch {
    return uri;
  }
}
