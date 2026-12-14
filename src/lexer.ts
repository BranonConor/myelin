import type { Diagnostic, SourceLocation, SourceSpan } from "./types.js";
import { errorDiagnostic } from "./diagnostics.js";

export type TokenKind =
  | "identifier"
  | "string"
  | "number"
  | "boolean"
  | "lbrace"
  | "rbrace"
  | "colon"
  | "equals"
  | "operator"
  | "dot"
  | "newline"
  | "eof";

export interface Token {
  kind: TokenKind;
  value: string;
  span: SourceSpan;
}

export interface LexResult {
  tokens: Token[];
  diagnostics: Diagnostic[];
}

export function lex(source: string, file: string): LexResult {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  let offset = 0;
  let line = 1;
  let column = 1;

  const location = (): SourceLocation => ({ file, line, column, offset });
  const advance = (): string => {
    const char = source[offset++] ?? "";
    if (char === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    return char;
  };
  const emit = (kind: TokenKind, value: string, start: SourceLocation): void => {
    tokens.push({ kind, value, span: { start, end: location() } });
  };

  while (offset < source.length) {
    const char = source[offset]!;
    if (char === " " || char === "\t" || char === "\r") {
      advance();
      continue;
    }
    if (char === "\n") {
      const start = location();
      advance();
      emit("newline", "\n", start);
      continue;
    }
    if (char === "#") {
      while (offset < source.length && source[offset] !== "\n") advance();
      continue;
    }

    const punctuators: Record<string, TokenKind> = {
      "{": "lbrace",
      "}": "rbrace",
      ":": "colon",
      "=": "equals",
      ".": "dot",
    };
    const punctuator = punctuators[char];
    if (punctuator) {
      const start = location();
      emit(punctuator, advance(), start);
      continue;
    }

    if (char === "!" || char === ">" || char === "<") {
      const start = location();
      let value = advance();
      if (source[offset] === "=") value += advance();
      emit("operator", value, start);
      continue;
    }

    if (char === '"') {
      const start = location();
      advance();
      let value = "";
      let closed = false;
      while (offset < source.length) {
        const current = advance();
        if (current === '"') {
          closed = true;
          break;
        }
        if (current === "\\") {
          const escaped = advance();
          const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", '"': '"', "\\": "\\" };
          value += escapes[escaped] ?? escaped;
        } else {
          value += current;
        }
      }
      if (!closed) {
        diagnostics.push(errorDiagnostic("MYL1001", "Unterminated string literal.", { start, end: location() }));
      }
      emit("string", value, start);
      continue;
    }

    if (/[0-9]/.test(char)) {
      const start = location();
      let value = "";
      while (offset < source.length && /[0-9.]/.test(source[offset]!)) value += advance();
      emit("number", value, start);
      continue;
    }

    if (/[A-Za-z_-]/.test(char)) {
      const start = location();
      let value = "";
      while (offset < source.length && /[A-Za-z0-9_-]/.test(source[offset]!)) value += advance();
      emit(value === "true" || value === "false" ? "boolean" : "identifier", value, start);
      continue;
    }

    const start = location();
    diagnostics.push(errorDiagnostic("MYL1002", `Unexpected character ${JSON.stringify(char)}.`, { start, end: location() }));
    advance();
  }

  const end = location();
  tokens.push({ kind: "eof", value: "", span: { start: end, end } });
  return { tokens, diagnostics };
}
