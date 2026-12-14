import {
  findMyelinConstruct,
  formatMyelin,
  loadProject,
  MYELIN_CONSTRUCTS,
  parseMyelin,
  sortProjectDiagnostics,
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
): Promise<Map<string, Diagnostic[]>> {
  const project = await loadProject(entryFile, projectRoot, "0.3");
  const diagnostics = sortProjectDiagnostics([
    ...project.diagnostics,
    ...[...project.documents.values()].flatMap((document) =>
      validateDocument(document, { allowUnresolved: true, languageVersion: "0.3" }).diagnostics),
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

export function getCompletions(): CompletionItem[] {
  return MYELIN_CONSTRUCTS.map((construct) => ({
    label: construct.label,
    kind: construct.snippet ? CompletionItemKind.Snippet : CompletionItemKind.Keyword,
    detail: construct.detail,
    documentation: { kind: MarkupKind.Markdown, value: construct.documentation },
    insertText: construct.snippet ?? construct.label,
    insertTextFormat: construct.snippet ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
  }));
}

export function getHover(document: TextDocument, position: Position): Hover | null {
  const range = tokenRangeAt(document, position);
  if (!range) return null;
  const construct = findMyelinConstruct(document.getText(range));
  if (!construct) return null;
  return {
    range,
    contents: {
      kind: MarkupKind.Markdown,
      value: `**${construct.label}** — ${construct.detail}\n\n${construct.documentation}`,
    },
  };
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
