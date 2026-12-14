import { errorDiagnostic } from "./diagnostics.js";
import { hashSource } from "./hash.js";
import { lex, type Token, type TokenKind } from "./lexer.js";
import type {
  AccessibilityDeclaration,
  ActionDeclaration,
  ActionOperation,
  DesignToken,
  Diagnostic,
  InvariantDeclaration,
  Literal,
  ParseResult,
  MyelinDocument,
  PropertyDeclaration,
  ResponsiveBreakpoint,
  ResponsiveRule,
  SoftIntent,
  SourceSpan,
  StateDeclaration,
  UiElement,
  UiElementKind,
} from "./types.js";

const elementKinds = new Set<UiElementKind>([
  "screen",
  "section",
  "group",
  "heading",
  "text",
  "button",
  "input",
  "image",
  "list",
]);

class Parser {
  private index = 0;
  private readonly diagnostics: Diagnostic[];
  private softIntentCount = 0;

  constructor(
    private readonly tokens: Token[],
    diagnostics: Diagnostic[],
    private readonly source: string,
    private readonly file: string,
  ) {
    this.diagnostics = [...diagnostics];
  }

  parse(): ParseResult {
    this.skipNewlines();
    if (this.at("indent")) {
      this.report("MYL1107", "Unexpected indentation before the app declaration.", this.peek().span);
      this.skipIndentedRegion();
    }
    const app = this.expectIdentifier("app", "MYL1100", 'A Myelin file must begin with `app "Name"`.');
    const name = this.expect("string", "MYL1101", "Expected an app name string.");
    const hasBody = this.expectBlockStart("MYL1102", "Expected an indented app body after the app name.");

    const softIntents: SoftIntent[] = [];
    const structure: UiElement[] = [];
    const state: StateDeclaration[] = [];
    const actions: ActionDeclaration[] = [];
    const invariants: InvariantDeclaration[] = [];
    const responsive: ResponsiveBreakpoint[] = [];
    const designTokens: DesignToken[] = [];
    let accessibility: AccessibilityDeclaration | undefined;

    if (hasBody) {
      while (!this.at("dedent") && !this.at("eof")) {
        this.skipNewlines();
        if (this.at("dedent") || this.at("eof")) break;
        if (this.at("indent")) {
          this.report("MYL1108", "Unexpected indentation in the app body.", this.peek().span);
          this.skipIndentedRegion();
          continue;
        }
        const keyword = this.peek();
        if (keyword.kind !== "identifier") {
          this.report("MYL1103", `Expected a declaration, found ${keyword.kind}.`, keyword.span);
          this.recoverLine();
          continue;
        }

        switch (keyword.value) {
          case "feel":
            softIntents.push(this.parseFeel());
            break;
          case "prefer":
            softIntents.push(this.parsePrefer());
            break;
          case "structure":
            structure.push(...this.parseStructure());
            break;
          case "state":
            state.push(...this.parseState());
            break;
          case "behavior":
            actions.push(...this.parseBehavior());
            break;
          case "invariant":
            invariants.push(this.parseInvariant());
            break;
          case "accessibility":
            accessibility = this.parseAccessibility();
            break;
          case "responsive":
            responsive.push(...this.parseResponsive());
            break;
          case "design":
            designTokens.push(...this.parseDesign());
            break;
          default:
            this.report("MYL1104", `Unknown top-level declaration \`${keyword.value}\`.`, keyword.span);
            this.recoverLine();
        }
      }
      this.expect("dedent", "MYL1105", "Expected the app body to dedent.");
    }

    this.skipNewlines();
    if (!this.at("eof")) {
      this.report("MYL1106", "Unexpected content after the app declaration.", this.peek().span);
    }

    if (!app || !name || this.hasErrors()) return { diagnostics: this.diagnostics };
    const end = this.previous()?.span.end ?? name.span.end;
    const document: MyelinDocument = {
      kind: "MyelinDocument",
      version: 1,
      name: name.value,
      sourceFile: this.file,
      sourceHash: hashSource(this.source),
      softIntents,
      structure,
      state,
      actions,
      invariants,
      accessibility,
      responsive,
      designTokens,
      span: { start: app.span.start, end },
    };
    return { document, diagnostics: this.diagnostics };
  }

  private parseFeel(): SoftIntent {
    const start = this.consume();
    const prompt = this.expect("string", "MYL1110", "Expected a quoted description after `feel`.");
    this.finishLine();
    return {
      id: `soft-${++this.softIntentCount}`,
      kind: "feel",
      prompt: prompt?.value ?? "",
      span: this.spanFrom(start, prompt ?? start),
    };
  }

  private parsePrefer(): SoftIntent {
    const start = this.consume();
    const subject = this.expect("identifier", "MYL1111", "Expected a preference subject, such as `typography`.");
    const prompt = this.expect("string", "MYL1112", "Expected a quoted preference description.");
    this.finishLine();
    return {
      id: `soft-${++this.softIntentCount}`,
      kind: "prefer",
      subject: subject?.value,
      prompt: prompt?.value ?? "",
      span: this.spanFrom(start, prompt ?? subject ?? start),
    };
  }

  private parseStructure(): UiElement[] {
    this.consume();
    if (!this.expectBlockStart("MYL1120", "Expected an indented block after `structure`.")) return [];
    const elements: UiElement[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      if (this.at("indent")) {
        this.report("MYL1121", "Unexpected indentation in `structure`.", this.peek().span);
        this.skipIndentedRegion();
      } else {
        elements.push(this.parseElement());
      }
    }
    this.expect("dedent", "MYL1121", "Expected `structure` to dedent.");
    return elements;
  }

  private parseElement(): UiElement {
    const start = this.expect("identifier", "MYL1122", "Expected an element kind.") ?? this.peek();
    const kind = start.value as UiElementKind;
    if (!elementKinds.has(kind)) {
      this.report("MYL1123", `Unknown element kind \`${start.value}\`.`, start.span);
    }
    const id = this.expect("identifier", "MYL1124", "Expected an element identifier.");
    let content: string | undefined;
    if (this.at("string")) content = this.consume().value;

    const properties: PropertyDeclaration[] = [];
    while (this.at("identifier")) {
      const property = this.consume();
      const value = this.parseLiteral("MYL1125", `Expected a literal value for property \`${property.value}\`.`);
      properties.push({
        name: property.value,
        value: value.value,
        span: this.spanFrom(property, value.token),
      });
    }

    const headerEnd = properties.at(-1) ?? id ?? start;
    this.finishLine();
    const children: UiElement[] = [];
    if (this.at("indent")) {
      this.consume();
      while (!this.at("dedent") && !this.at("eof")) {
        if (this.at("indent")) {
          this.report("MYL1126", `Unexpected indentation inside element \`${id?.value ?? "unknown"}\`.`, this.peek().span);
          this.skipIndentedRegion();
        } else {
          children.push(this.parseElement());
        }
      }
      this.expect("dedent", "MYL1126", `Expected element \`${id?.value ?? "unknown"}\` to dedent.`);
    }
    return {
      kind,
      id: id?.value ?? "missing",
      content,
      properties,
      children,
      span: this.spanFrom(start, children.at(-1) ?? headerEnd),
    };
  }

  private parseState(): StateDeclaration[] {
    this.consume();
    if (!this.expectBlockStart("MYL1130", "Expected an indented block after `state`.")) return [];
    const declarations: StateDeclaration[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const name = this.expect("identifier", "MYL1131", "Expected a state variable name.") ?? this.peek();
      this.expect("colon", "MYL1132", "Expected `:` after the state variable name.");
      const valueType = this.expect("identifier", "MYL1133", "Expected a state type.");
      this.expect("equals", "MYL1134", "Expected `=` before the initial state value.");
      const initial = this.parseLiteral("MYL1135", "Expected an initial state value.");
      declarations.push({
        name: name.value,
        valueType: (valueType?.value ?? "string") as StateDeclaration["valueType"],
        initial: initial.value,
        span: this.spanFrom(name, initial.token),
      });
      this.finishLine();
    }
    this.expect("dedent", "MYL1136", "Expected `state` to dedent.");
    return declarations;
  }

  private parseBehavior(): ActionDeclaration[] {
    this.consume();
    if (!this.expectBlockStart("MYL1140", "Expected an indented block after `behavior`.")) return [];
    const actions: ActionDeclaration[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const start = this.expectIdentifier("action", "MYL1141", "Expected an `action` declaration.") ?? this.peek();
      const name = this.expect("identifier", "MYL1142", "Expected an action name.");
      if (!this.expectBlockStart("MYL1143", "Expected an indented action body after the action name.")) {
        continue;
      }
      const operations: ActionOperation[] = [];
      while (!this.at("dedent") && !this.at("eof")) {
        const operation = this.expect("identifier", "MYL1144", "Expected `set` or `toggle`.") ?? this.peek();
        const state = this.expect("identifier", "MYL1145", "Expected a state variable name.");
        if (operation.value === "set") {
          this.expect("equals", "MYL1146", "Expected `=` in a set operation.");
          const value = this.parseLiteral("MYL1147", "Expected a value in a set operation.");
          operations.push({
            kind: "set",
            state: state?.value ?? "missing",
            value: value.value,
            span: this.spanFrom(operation, value.token),
          });
        } else {
          if (operation.value !== "toggle") {
            this.report("MYL1148", `Unknown behavior operation \`${operation.value}\`.`, operation.span);
          }
          operations.push({
            kind: "toggle",
            state: state?.value ?? "missing",
            span: this.spanFrom(operation, state ?? operation),
          });
        }
        this.finishLine();
      }
      this.expect("dedent", "MYL1149", "Expected the action body to dedent.");
      actions.push({
        name: name?.value ?? "missing",
        operations,
        span: this.spanFrom(start, operations.at(-1) ?? name ?? start),
      });
    }
    this.expect("dedent", "MYL1150", "Expected `behavior` to dedent.");
    return actions;
  }

  private parseInvariant(): InvariantDeclaration {
    const start = this.consume();
    const description = this.expect("string", "MYL1151", "Expected an invariant description.");
    this.expectIdentifier("assert", "MYL1152", "Expected `assert` after the invariant description.");
    const expressionTokens: Token[] = [];
    while (!this.at("newline") && !this.at("eof")) expressionTokens.push(this.consume());
    const expression = expressionTokens.map((token) => token.value).join(" ");
    this.finishLine();
    return {
      description: description?.value ?? "",
      expression,
      span: this.spanFrom(start, expressionTokens.at(-1) ?? description ?? start),
    };
  }

  private parseAccessibility(): AccessibilityDeclaration {
    const start = this.consume();
    if (!this.expectBlockStart("MYL1160", "Expected an indented block after `accessibility`.")) {
      return { requirements: [], span: start.span };
    }
    let standard: string | undefined;
    const requirements: string[] = [];
    let end: Token = start;
    while (!this.at("dedent") && !this.at("eof")) {
      const keyword = this.expect("identifier", "MYL1161", "Expected `standard` or `require`.") ?? this.peek();
      const value = this.expect("string", "MYL1162", `Expected a quoted value after \`${keyword.value}\`.`);
      if (keyword.value === "standard") standard = value?.value;
      else if (keyword.value === "require") requirements.push(value?.value ?? "");
      else this.report("MYL1163", `Unknown accessibility declaration \`${keyword.value}\`.`, keyword.span);
      end = value ?? keyword;
      this.finishLine();
    }
    this.expect("dedent", "MYL1164", "Expected `accessibility` to dedent.");
    return { standard, requirements, span: this.spanFrom(start, end) };
  }

  private parseResponsive(): ResponsiveBreakpoint[] {
    this.consume();
    if (!this.expectBlockStart("MYL1170", "Expected an indented block after `responsive`.")) return [];
    const breakpoints: ResponsiveBreakpoint[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const start = this.expectIdentifier("breakpoint", "MYL1171", "Expected a `breakpoint` declaration.") ?? this.peek();
      const name = this.expect("identifier", "MYL1172", "Expected a breakpoint name.");
      this.expectIdentifier("max", "MYL1173", "Expected `max` before the breakpoint width.");
      const width = this.expect("number", "MYL1174", "Expected a numeric breakpoint width.");
      if (!this.expectBlockStart("MYL1175", "Expected an indented breakpoint body after the width.")) {
        continue;
      }
      const rules: ResponsiveRule[] = [];
      while (!this.at("dedent") && !this.at("eof")) {
        const operation = this.expect("identifier", "MYL1176", "Expected `stack`, `hide`, or `show`.") ?? this.peek();
        const element = this.expect("identifier", "MYL1177", "Expected an element identifier.");
        rules.push({
          operation: operation.value as ResponsiveRule["operation"],
          element: element?.value ?? "missing",
          span: this.spanFrom(operation, element ?? operation),
        });
        this.finishLine();
      }
      this.expect("dedent", "MYL1178", "Expected the breakpoint body to dedent.");
      breakpoints.push({
        name: name?.value ?? "missing",
        maxWidth: Number(width?.value ?? 0),
        rules,
        span: this.spanFrom(start, rules.at(-1) ?? width ?? start),
      });
    }
    this.expect("dedent", "MYL1179", "Expected `responsive` to dedent.");
    return breakpoints;
  }

  private parseDesign(): DesignToken[] {
    this.consume();
    if (!this.expectBlockStart("MYL1180", "Expected an indented block after `design`.")) return [];
    const tokens: DesignToken[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const start = this.expectIdentifier("token", "MYL1181", "Expected a `token` declaration.") ?? this.peek();
      const parts: string[] = [];
      const first = this.expect("identifier", "MYL1182", "Expected a token name.");
      if (first) parts.push(first.value);
      while (this.at("dot")) {
        this.consume();
        const part = this.expect("identifier", "MYL1183", "Expected a token name segment after `.`.");
        if (part) parts.push(part.value);
      }
      this.expect("equals", "MYL1184", "Expected `=` before the token value.");
      const value = this.parseLiteral("MYL1185", "Expected a token value.");
      tokens.push({ name: parts.join("."), value: value.value, span: this.spanFrom(start, value.token) });
      this.finishLine();
    }
    this.expect("dedent", "MYL1186", "Expected `design` to dedent.");
    return tokens;
  }

  private parseLiteral(code: string, message: string): { value: Literal; token: Token } {
    const token = this.peek();
    if (token.kind === "string") {
      this.consume();
      return { value: token.value, token };
    }
    if (token.kind === "number") {
      this.consume();
      return { value: Number(token.value), token };
    }
    if (token.kind === "boolean") {
      this.consume();
      return { value: token.value === "true", token };
    }
    if (token.kind === "identifier") {
      this.consume();
      return { value: token.value, token };
    }
    this.report(code, message, token.span);
    if (!this.at("newline") && !this.at("dedent") && !this.at("eof")) this.consume();
    return { value: "", token };
  }

  private expectBlockStart(code: string, message: string): boolean {
    if (!this.at("newline")) {
      this.report("MYL1190", "Expected the block header to end on this line.", this.peek().span);
      this.recoverLine();
    } else {
      this.consume();
    }
    if (this.at("indent")) {
      this.consume();
      return true;
    }
    this.report(code, message, this.peek().span);
    return false;
  }

  private finishLine(): void {
    if (this.at("newline")) this.consume();
    else {
      this.report("MYL1190", "Expected the declaration to end on this line.", this.peek().span);
      this.recoverLine();
    }
  }

  private recoverLine(): void {
    while (!this.at("newline") && !this.at("dedent") && !this.at("eof")) this.consume();
    if (this.at("newline")) this.consume();
  }

  private skipIndentedRegion(): void {
    if (!this.at("indent")) return;
    let depth = 0;
    do {
      const token = this.consume();
      if (token.kind === "indent") depth += 1;
      if (token.kind === "dedent") depth -= 1;
    } while (depth > 0 && !this.at("eof"));
  }

  private skipNewlines(): void {
    while (this.at("newline")) this.consume();
  }

  private expectIdentifier(value: string, code: string, message: string): Token | undefined {
    const token = this.peek();
    if (token.kind === "identifier" && token.value === value) return this.consume();
    this.report(code, message, token.span);
    return undefined;
  }

  private expect(kind: TokenKind, code: string, message: string): Token | undefined {
    const token = this.peek();
    if (token.kind === kind) return this.consume();
    this.report(code, message, token.span);
    return undefined;
  }

  private report(code: string, message: string, span: SourceSpan): void {
    this.diagnostics.push(errorDiagnostic(code, message, span));
  }

  private hasErrors(): boolean {
    return this.diagnostics.some((diagnostic) => diagnostic.severity === "error");
  }

  private spanFrom(start: Pick<Token, "span">, end: Pick<Token, "span">): SourceSpan {
    return { start: start.span.start, end: end.span.end };
  }

  private at(kind: TokenKind): boolean {
    return this.peek().kind === kind;
  }

  private peek(): Token {
    return this.tokens[this.index] ?? this.tokens.at(-1)!;
  }

  private previous(): Token | undefined {
    return this.tokens[this.index - 1];
  }

  private consume(): Token {
    return this.tokens[this.index++] ?? this.tokens.at(-1)!;
  }
}

export function parseMyelin(source: string, file = "<memory>"): ParseResult {
  const result = lex(source, file);
  return new Parser(result.tokens, result.diagnostics, source, file).parse();
}
