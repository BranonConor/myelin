import type { Diagnostic, LanguageVersion, SourceLocation, SourceSpan } from "./types.js";
import { errorDiagnostic } from "./diagnostics.js";

export type TokenKind =
  | "identifier"
  | "string"
  | "number"
  | "boolean"
  | "colon"
  | "equals"
  | "operator"
  | "dot"
  | "safe-dot"
  | "question"
  | "comma"
  | "left-paren"
  | "right-paren"
  | "left-bracket"
  | "right-bracket"
  | "left-brace"
  | "right-brace"
  | "pipe"
  | "newline"
  | "indent"
  | "dedent"
  | "eof";

export interface Token {
  kind: TokenKind;
  value: string;
  raw?: string;
  span: SourceSpan;
}

export interface LexResult {
  tokens: Token[];
  diagnostics: Diagnostic[];
}

const INDENT_WIDTH = 2;

export function lex(source: string, file: string, languageVersion: LanguageVersion = "0.1"): LexResult {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  const indentation = [0];
  let offset = 0;
  let line = 1;
  let column = 1;
  let atLineStart = true;
  let lineHasCode = false;

  const location = (): SourceLocation => ({ file, line, column, offset });
  const advance = (): string => {
    const char = source[offset++] ?? "";
    if (char === "\n") {
      line += 1;
      column = 1;
      atLineStart = true;
      lineHasCode = false;
    } else {
      column += 1;
    }
    return char;
  };
  const emit = (kind: TokenKind, value: string, start: SourceLocation, end = location(), raw?: string): void => {
    tokens.push({ kind, value, raw, span: { start, end } });
  };
  const emitAt = (kind: TokenKind, value: string, point: SourceLocation): void => emit(kind, value, point, point);

  while (offset < source.length) {
    if (atLineStart) {
      const indentationStart = location();
      let width = 0;
      while (source[offset] === " " || source[offset] === "\t" || source[offset] === "\r") {
        const start = location();
        const char = advance();
        if (char === " ") width += 1;
        else if (char === "\t") {
          width += INDENT_WIDTH;
          diagnostics.push(errorDiagnostic("MYL1003", "Tabs are not allowed for indentation; use two spaces per level.", { start, end: location() }));
        }
      }
      if (source[offset] === "\n") {
        advance();
        continue;
      }
      if (source[offset] === "#") {
        while (offset < source.length && source[offset] !== "\n") advance();
        if (source[offset] === "\n") advance();
        continue;
      }
      if (offset >= source.length) break;
      const start = location();
      const current = indentation.at(-1)!;
      if (width % INDENT_WIDTH !== 0) {
        diagnostics.push(errorDiagnostic("MYL1004", `Indentation must use multiples of ${INDENT_WIDTH} spaces; found ${width}.`, { start: indentationStart, end: start }));
      }
      if (width > current) {
        if (width !== current + INDENT_WIDTH) {
          diagnostics.push(errorDiagnostic("MYL1005", `Unexpected indentation: nested blocks must increase by exactly ${INDENT_WIDTH} spaces.`, { start: indentationStart, end: start }));
        }
        indentation.push(width);
        emitAt("indent", "", start);
      } else if (width < current) {
        while (indentation.length > 1 && width < indentation.at(-1)!) {
          indentation.pop();
          emitAt("dedent", "", start);
        }
        if (width !== indentation.at(-1)) {
          diagnostics.push(errorDiagnostic("MYL1006", `Inconsistent dedent: ${width} spaces does not match an earlier indentation level.`, { start: indentationStart, end: start }));
        }
      }
      atLineStart = false;
    }

    const char = source[offset]!;
    if (char === " " || char === "\r") {
      advance();
      continue;
    }
    if (char === "\t") {
      const start = location();
      advance();
      diagnostics.push(errorDiagnostic("MYL1003", "Tabs are not allowed in Myelin source; use spaces.", { start, end: location() }));
      continue;
    }
    if (char === "\n") {
      const start = location();
      const hadCode = lineHasCode;
      advance();
      if (hadCode) emit("newline", "\n", start);
      continue;
    }
    if (char === "#") {
      while (offset < source.length && source[offset] !== "\n") advance();
      continue;
    }

    const start = location();
    const pair = source.slice(offset, offset + 2);
    if (["==", "!=", "<=", ">=", "??"].includes(pair)) {
      advance();
      advance();
      emit("operator", pair, start);
      lineHasCode = true;
      continue;
    }
    if (pair === "?.") {
      advance();
      advance();
      emit("safe-dot", pair, start);
      lineHasCode = true;
      continue;
    }
    const punctuation: Record<string, TokenKind> = {
      ":": "colon",
      "=": "equals",
      ".": "dot",
      "?": "question",
      ",": "comma",
      "(": "left-paren",
      ")": "right-paren",
      "[": "left-bracket",
      "]": "right-bracket",
      "{": "left-brace",
      "}": "right-brace",
    };
    if (punctuation[char]) {
      emit(punctuation[char]!, advance(), start);
      lineHasCode = true;
      continue;
    }
    if (char === "|" && (languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8")) {
      emit("pipe", advance(), start);
      lineHasCode = true;
      continue;
    }
    if ("<>+-*".includes(char)) {
      emit("operator", advance(), start);
      lineHasCode = true;
      continue;
    }

    if (char === '"') {
      const rawStart = offset;
      advance();
      let value = "";
      let closed = false;
      while (offset < source.length && source[offset] !== "\n") {
        const current = advance();
        if (current === '"') {
          closed = true;
          break;
        }
        if (current === "\\") {
          const escaped = advance();
          const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", '"': '"', "\\": "\\", "$": "$" };
          value += escapes[escaped] ?? escaped;
        } else {
          value += current;
        }
      }
      if (!closed) diagnostics.push(errorDiagnostic("MYL1001", "Unterminated string literal.", { start, end: location() }));
      emit("string", value, start, location(), source.slice(rawStart, offset));
      lineHasCode = true;
      continue;
    }

    if (/[0-9]/.test(char)) {
      let value = "";
      while (offset < source.length && /[0-9.]/.test(source[offset]!)) value += advance();
      emit("number", value, start);
      if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/u.test(value)) {
        diagnostics.push(errorDiagnostic("MYL1002", `Invalid number literal \`${value}\`.`, { start, end: location() }));
      } else if (!Number.isFinite(Number(value))) {
        diagnostics.push(errorDiagnostic("MYL3020", "Number literal is not a finite binary64 value.", { start, end: location() }));
      }
      lineHasCode = true;
      continue;
    }

    if (/[A-Za-z_]/.test(char)) {
      let value = "";
      while (offset < source.length && /[A-Za-z0-9_-]/.test(source[offset]!)) value += advance();
      emit(value === "true" || value === "false" ? "boolean" : "identifier", value, start);
      lineHasCode = true;
      continue;
    }

    advance();
    diagnostics.push(errorDiagnostic(
      "MYL1002",
      `Unexpected character ${JSON.stringify(char)}.`,
      { start, end: location() },
      undefined,
    ));
  }

  const end = location();
  if (lineHasCode) emitAt("newline", "\n", end);
  while (indentation.length > 1) {
    indentation.pop();
    emitAt("dedent", "", end);
  }
  emitAt("eof", "", end);
  return { tokens, diagnostics };
}
