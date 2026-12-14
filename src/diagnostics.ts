import type { Diagnostic, SourceSpan } from "./types.js";

export class PromptScriptError extends Error {
  constructor(
    message: string,
    readonly diagnostics: Diagnostic[],
  ) {
    super(message);
    this.name = "PromptScriptError";
  }
}

export function formatDiagnostic(diagnostic: Diagnostic): string {
  const prefix = diagnostic.span
    ? `${diagnostic.span.start.file}:${diagnostic.span.start.line}:${diagnostic.span.start.column}`
    : "promptscript";
  const hint = diagnostic.hint ? `\n  hint: ${diagnostic.hint}` : "";
  return `${prefix} ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}${hint}`;
}

export function errorDiagnostic(
  code: string,
  message: string,
  span?: SourceSpan,
  hint?: string,
): Diagnostic {
  return { severity: "error", code, message, span, hint };
}
