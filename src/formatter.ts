import { errorDiagnostic } from "./diagnostics.js";
import { parseMyelin } from "./parser.js";
import { UI_ELEMENT_KINDS } from "./language.js";
import type { Diagnostic, LanguageVersion } from "./types.js";

export interface FormatResult {
  formatted?: string;
  diagnostics: Diagnostic[];
  changed: boolean;
}

interface SourceLine {
  content: string;
  ending: string;
}

export function formatMyelin(source: string, file = "<memory>", languageVersion: LanguageVersion = "0.5"): FormatResult {
  const lines = splitLines(source);
  const indentation = [0];
  const output: string[] = [];
  const diagnostics: Diagnostic[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const { content } = lines[index]!;
    const match = /^([ \t]*)(.*)$/.exec(content)!;
    const prefix = match[1]!;
    const body = match[2]!;

    if (!body.trim()) {
      output.push("");
      continue;
    }

    const width = indentationWidth(prefix);
    const commentOnly = body.startsWith("#");
    const depth = commentOnly
      ? commentDepth(width, indentation)
      : updateIndentation(width, indentation, diagnostics, file, index + 1, prefix.length + 1);
    output.push(`${"  ".repeat(depth)}${commentOnly ? body.trimEnd() : formatCodeLine(body)}`);
  }

  if (diagnostics.length > 0) return { diagnostics, changed: false };

  const formatted = `${output.join("\n").replace(/\n+$/u, "")}\n`;
  const parsed = parseMyelin(formatted, file, languageVersion);
  if (!parsed.document) {
    return { diagnostics: parsed.diagnostics, changed: false };
  }
  return {
    formatted,
    diagnostics: parsed.diagnostics,
    changed: formatted !== source,
  };
}

function splitLines(source: string): SourceLine[] {
  if (!source) return [{ content: "", ending: "" }];
  const lines: SourceLine[] = [];
  for (const match of source.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/gu)) {
    if (!match[0]) continue;
    lines.push({ content: match[1]!, ending: match[2]! });
  }
  return lines;
}

function indentationWidth(prefix: string): number {
  let width = 0;
  for (const character of prefix) width += character === "\t" ? 2 : 1;
  return width;
}

function updateIndentation(
  width: number,
  levels: number[],
  diagnostics: Diagnostic[],
  file: string,
  line: number,
  column: number,
): number {
  const current = levels.at(-1)!;
  if (width > current) {
    levels.push(width);
    return levels.length - 1;
  }
  if (width === current) return levels.length - 1;

  while (levels.length > 1 && width < levels.at(-1)!) levels.pop();
  if (width !== levels.at(-1)) {
    diagnostics.push(errorDiagnostic(
      "MYL4001",
      `Cannot format inconsistent indentation at line ${line}; the dedent does not match an earlier level.`,
      {
        start: { file, line, column: 1, offset: 0 },
        end: { file, line, column, offset: 0 },
      },
    ));
  }
  return levels.length - 1;
}

function commentDepth(width: number, levels: number[]): number {
  const exact = levels.lastIndexOf(width);
  if (exact >= 0) return exact;
  if (width > levels.at(-1)!) return levels.length;
  for (let index = levels.length - 1; index >= 0; index -= 1) {
    if (width > levels[index]!) return index + 1;
  }
  return 0;
}

function formatCodeLine(body: string): string {
  const { code, comment } = splitComment(body.trimEnd());
  const tokens = tokenize(code);
  const spacedClosingBrace = tokens[0] === "import";
  let formatted = "";
  let typeAngleDepth = 0;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    const previous = tokens[index - 1];
    if (token === "." || token === "?.") {
      formatted = formatted.trimEnd() + token;
    } else if (token === "?") {
      formatted = formatted.trimEnd() + token;
    } else if (token === ":") {
      formatted = `${formatted.trimEnd()}: `;
    } else if (token === ",") {
      formatted = `${formatted.trimEnd()}, `;
    } else if (token === ")" || token === "]" || token === "}") {
      const current = formatted.trimEnd();
      formatted = token === "}" && spacedClosingBrace && !current.endsWith("{")
        ? `${current} }`
        : current + token;
    } else if (token === "(" || token === "[") {
      formatted = formatted.trimEnd() + token;
    } else if (token === "{") {
      if (formatted && !formatted.endsWith(" ") && !formatted.endsWith("=")) formatted += " ";
      formatted += "{ ";
    } else if (token === "<" && previous === "list") {
      formatted = formatted.trimEnd() + token;
      typeAngleDepth += 1;
    } else if (token === ">" && typeAngleDepth > 0) {
      formatted = formatted.trimEnd() + token;
      typeAngleDepth -= 1;
    } else if (token === "=" || /^(?:==|!=|[<>]=?|\?\?|\+|-|\*|\|)$/u.test(token)) {
      formatted = `${formatted.trimEnd()} ${token} `;
    } else {
      if (formatted && !formatted.endsWith(" ") && !formatted.endsWith(".") && !formatted.endsWith("?.") && !formatted.endsWith("(") && !formatted.endsWith("[")) formatted += " ";
      formatted += token;
    }
  }

  const result = formatted.trimEnd().replace(/\s+\}/gu, " }");
  return comment === undefined ? result : `${result}${result ? "  " : ""}#${comment}`;
}

function splitComment(line: string): { code: string; comment?: string } {
  let inString = false;
  let escaped = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString && character === "\\") {
      escaped = true;
      continue;
    }
    if (character === '"') {
      inString = !inString;
      continue;
    }
    if (!inString && character === "#") {
      return { code: line.slice(0, index), comment: line.slice(index + 1).trimEnd() };
    }
  }
  return { code: line };
}

function tokenize(code: string): string[] {
  const tokens: string[] = [];
  let index = 0;
  while (index < code.length) {
    if (/\s/u.test(code[index]!)) {
      index += 1;
      continue;
    }
    const start = index;
    const structuralName = /^[A-Za-z][A-Za-z0-9_-]*/u.exec(code.slice(index))?.[0];
    if (structuralName && ((tokens.length === 0 && UI_ELEMENT_KINDS.some((kind) => kind === structuralName))
      || (tokens.length === 1 && UI_ELEMENT_KINDS.some((kind) => kind === tokens[0])))) {
      tokens.push(structuralName);
      index += structuralName.length;
      continue;
    }
    if ((tokens[0] === "feel" || tokens[0] === "prefer") && tokens.at(-1) === "id") {
      const authoredId = /^[A-Za-z][A-Za-z0-9_-]*/u.exec(code.slice(index));
      if (authoredId) {
        tokens.push(authoredId[0]);
        index += authoredId[0].length;
        continue;
      }
    }
    if (code[index] === '"') {
      index += 1;
      let escaped = false;
      while (index < code.length) {
        const character = code[index++]!;
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') break;
      }
      tokens.push(code.slice(start, index));
      continue;
    }
    if (code.slice(index, index + 2) === "?.") {
      tokens.push("?.");
      index += 2;
      continue;
    }
    if (["==", "!=", "<=", ">=", "??"].includes(code.slice(index, index + 2))) {
      tokens.push(code.slice(index, index + 2));
      index += 2;
      continue;
    }
    if (".:=?,()[]{}+-*|".includes(code[index]!)) {
      tokens.push(code[index++]!);
      continue;
    }
    if ("!<>".includes(code[index]!)) {
      index += 1;
      if (code[index] === "=") index += 1;
      tokens.push(code.slice(start, index));
      continue;
    }
    while (index < code.length && !/\s|[.:=!<>?",()[\]{}+\-*|]/u.test(code[index]!)) index += 1;
    tokens.push(code.slice(start, index));
  }
  return tokens;
}
