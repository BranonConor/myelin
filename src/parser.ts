import { errorDiagnostic } from "./diagnostics.js";
import { hashSource } from "./hash.js";
import { UI_ELEMENT_KIND_SET } from "./language.js";
import { lex, type Token, type TokenKind } from "./lexer.js";
import type {
  AccessibilityDeclaration,
  ActionDeclaration,
  ActionOperation,
  ComponentDeclaration,
  ComponentInputDeclaration,
  ComponentUse,
  ConditionDeclaration,
  DerivedDeclaration,
  DesignToken,
  Diagnostic,
  EventDeclaration,
  Expression,
  ImportDeclaration,
  InvariantDeclaration,
  KeyedListDeclaration,
  Literal,
  LanguageVersion,
  MyelinDocument,
  ParseResult,
  PropertyDeclaration,
  ResponsiveBreakpoint,
  ResponsiveRule,
  SlotDeclaration,
  SlotOutlet,
  SoftIntent,
  SourceSpan,
  StateDeclaration,
  StructuralNode,
  TypeNode,
  UiElement,
  UiElementKind,
} from "./types.js";

class Parser {
  private index = 0;
  private readonly diagnostics: Diagnostic[];
  private softIntentCount = 0;
  private invariantCount = 0;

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
    const root = this.peek();
    const moduleKind = this.isIdentifier("module") ? "module" : "app";
    let name: Token | undefined;
    if (moduleKind === "module") {
      this.consume();
    } else {
      this.expectIdentifier("app", "MYL1100", 'A Myelin file must begin with `app "Name"` or `module`.');
      name = this.expect("string", "MYL1101", "Expected an app name string.");
    }
    const hasBody = this.expectBlockStart(
      "MYL1102",
      moduleKind === "app"
        ? "Expected an indented app body after the app name."
        : "Expected an indented module body after `module`.",
    );

    const imports: ImportDeclaration[] = [];
    const components: ComponentDeclaration[] = [];
    const softIntents: SoftIntent[] = [];
    const structure: StructuralNode[] = [];
    const state: StateDeclaration[] = [];
    const derived: DerivedDeclaration[] = [];
    const actions: ActionDeclaration[] = [];
    const invariants: InvariantDeclaration[] = [];
    const responsive: ResponsiveBreakpoint[] = [];
    const designTokens: DesignToken[] = [];
    let accessibility: AccessibilityDeclaration | undefined;
    let seenNonImport = false;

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
        if (keyword.value === "import" && seenNonImport) {
          this.report("MYL4020", "Imports must precede all other declarations.", keyword.span);
        }
        if (keyword.value !== "import") seenNonImport = true;
        if (
          moduleKind === "module"
          && !["import", "component", "export"].includes(keyword.value)
        ) {
          this.report(
            "MYL4027",
            `Module roots may contain only imports and component declarations; found \`${keyword.value}\`.`,
            keyword.span,
          );
        }
        switch (keyword.value) {
          case "import": imports.push(this.parseImport()); break;
          case "component": components.push(this.parseComponent(false)); break;
          case "export": components.push(this.parseExportedComponent()); break;
          case "feel": softIntents.push(this.parseFeel()); break;
          case "prefer": softIntents.push(this.parsePrefer()); break;
          case "structure": structure.push(...this.parseStructure()); break;
          case "state": state.push(...this.parseState()); break;
          case "derived": derived.push(...this.parseDerived()); break;
          case "behavior": actions.push(...this.parseBehavior()); break;
          case "invariant": invariants.push(this.parseInvariant()); break;
          case "accessibility": accessibility = this.parseAccessibility(); break;
          case "responsive": responsive.push(...this.parseResponsive()); break;
          case "design": designTokens.push(...this.parseDesign()); break;
          default:
            this.report("MYL1104", `Unknown top-level declaration \`${keyword.value}\`.`, keyword.span);
            this.recoverLine();
        }
      }
      this.expect("dedent", "MYL1105", "Expected the app body to dedent.");
    }

    this.skipNewlines();
    if (!this.at("eof")) this.report("MYL1106", `Unexpected content after the ${moduleKind} declaration.`, this.peek().span);
    if ((moduleKind === "app" && !name) || this.hasErrors()) return { diagnostics: this.diagnostics };
    const end = this.previous()?.span.end ?? name?.span.end ?? root.span.end;
    return {
      document: {
        kind: "MyelinDocument",
        version: 2,
        languageVersion: "0.1",
        moduleKind,
        name: name?.value ?? this.file,
        sourceFile: this.file,
        sourceHash: hashSource(this.source),
        imports,
        components,
        softIntents,
        structure,
        state,
        derived,
        actions,
        invariants,
        accessibility,
        responsive,
        designTokens,
        span: { start: root.span.start, end },
      },
      diagnostics: this.diagnostics,
    };
  }

  private parseImport(): ImportDeclaration {
    const start = this.consume();
    this.expect("left-brace", "MYL4020", "Expected `{` after `import`.");
    const items: ImportDeclaration["items"] = [];
    while (!this.at("right-brace") && !this.at("newline") && !this.at("eof")) {
      const imported = this.expect("identifier", "MYL4020", "Expected an imported component name.") ?? this.peek();
      let local = imported;
      if (this.isIdentifier("as")) {
        this.consume();
        local = this.expect("identifier", "MYL4020", "Expected a local component name after `as`.") ?? imported;
      }
      items.push({ imported: imported.value, local: local.value, span: this.spanFrom(imported, local) });
      if (!this.at("comma")) break;
      this.consume();
      if (this.at("right-brace")) break;
    }
    this.expect("right-brace", "MYL4020", "Expected `}` after imported component names.");
    this.expectIdentifier("from", "MYL4020", "Expected `from` after the import list.");
    const specifier = this.expect("string", "MYL4020", "Expected a quoted relative `.myl` module path.") ?? this.peek();
    this.finishLine();
    return {
      specifier: specifier.value,
      items,
      specifierSpan: specifier.span,
      span: this.spanFrom(start, specifier),
    };
  }

  private parseExportedComponent(): ComponentDeclaration {
    const start = this.consume();
    this.expectIdentifier("component", "MYL4001", "Only component declarations may be exported.");
    return this.parseComponent(true, start);
  }

  private parseComponent(exported: boolean, exportStart?: Token): ComponentDeclaration {
    const start = exportStart ?? this.consume();
    const name = this.expect("identifier", "MYL4001", "Expected a component name.") ?? this.peek();
    if (!this.expectBlockStart("MYL4013", "Expected an indented component body.")) {
      return {
        name: name.value,
        exported,
        inputs: [],
        slots: [],
        events: [],
        state: [],
        derived: [],
        structure: [],
        actions: [],
        invariants: [],
        accessibility: undefined,
        span: this.spanFrom(start, name),
      };
    }
    const inputs: ComponentInputDeclaration[] = [];
    const slots: SlotDeclaration[] = [];
    const events: EventDeclaration[] = [];
    const state: StateDeclaration[] = [];
    const derived: DerivedDeclaration[] = [];
    const structure: StructuralNode[] = [];
    const actions: ActionDeclaration[] = [];
    const invariants: InvariantDeclaration[] = [];
    let accessibility: AccessibilityDeclaration | undefined;
    while (!this.at("dedent") && !this.at("eof")) {
      this.skipNewlines();
      if (this.at("dedent") || this.at("eof")) break;
      const keyword = this.peek();
      if (keyword.kind !== "identifier") {
        this.report("MYL1103", `Expected a component declaration, found ${keyword.kind}.`, keyword.span);
        this.recoverLine();
        continue;
      }
      switch (keyword.value) {
        case "inputs": inputs.push(...this.parseInputs()); break;
        case "slots": slots.push(...this.parseSlots()); break;
        case "events": events.push(...this.parseEvents()); break;
        case "state": state.push(...this.parseState()); break;
        case "derived": derived.push(...this.parseDerived()); break;
        case "structure": structure.push(...this.parseStructure()); break;
        case "behavior": actions.push(...this.parseBehavior()); break;
        case "invariant": invariants.push(this.parseInvariant()); break;
        case "accessibility": accessibility = this.parseAccessibility(); break;
        default:
          this.report("MYL1104", `Unknown component declaration \`${keyword.value}\`.`, keyword.span);
          this.recoverLine();
      }
    }
    const end = this.previous() ?? name;
    this.expect("dedent", "MYL4013", "Expected the component body to dedent.");
    return {
      name: name.value,
      exported,
      inputs,
      slots,
      events,
      state,
      derived,
      structure,
      actions,
      invariants,
      accessibility,
      span: this.spanFrom(start, end),
    };
  }

  private parseInputs(): ComponentInputDeclaration[] {
    this.consume();
    if (!this.expectBlockStart("MYL4003", "Expected an indented block after `inputs`.")) return [];
    const declarations: ComponentInputDeclaration[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const name = this.expect("identifier", "MYL4004", "Expected an input name.") ?? this.peek();
      this.expect("colon", "MYL4004", "Expected `:` after the input name.");
      const valueType = this.parseType();
      let defaultValue: Expression | undefined;
      if (this.at("equals")) {
        this.consume();
        defaultValue = this.parseExpression();
      }
      declarations.push({
        name: name.value,
        valueType,
        defaultValue,
        span: this.spanFrom(name, defaultValue ?? valueType),
      });
      this.finishLine();
    }
    this.expect("dedent", "MYL4004", "Expected `inputs` to dedent.");
    return declarations;
  }

  private parseSlots(): SlotDeclaration[] {
    this.consume();
    if (!this.expectBlockStart("MYL4007", "Expected an indented block after `slots`.")) return [];
    const declarations: SlotDeclaration[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const name = this.expect("identifier", "MYL4007", "Expected a slot name.") ?? this.peek();
      this.expect("colon", "MYL4007", "Expected `:` after the slot name.");
      this.expectIdentifier("structure", "MYL4008", "Only `structure` slots are supported.");
      const cardinality = this.expect("identifier", "MYL4007", "Expected slot cardinality `one`, `optional`, or `many`.") ?? this.peek();
      if (!["one", "optional", "many"].includes(cardinality.value)) {
        this.report("MYL4007", "Expected slot cardinality `one`, `optional`, or `many`.", cardinality.span);
      }
      declarations.push({
        name: name.value,
        cardinality: cardinality.value as SlotDeclaration["cardinality"],
        span: this.spanFrom(name, cardinality),
      });
      this.finishLine();
    }
    this.expect("dedent", "MYL4007", "Expected `slots` to dedent.");
    return declarations;
  }

  private parseEvents(): EventDeclaration[] {
    this.consume();
    if (!this.expectBlockStart("MYL4009", "Expected an indented block after `events`.")) return [];
    const declarations: EventDeclaration[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const name = this.expect("identifier", "MYL4009", "Expected an event name.") ?? this.peek();
      let payloadType: TypeNode | undefined;
      if (this.at("colon")) {
        this.consume();
        payloadType = this.parseType();
      }
      declarations.push({ name: name.value, payloadType, span: this.spanFrom(name, payloadType ?? name) });
      this.finishLine();
    }
    this.expect("dedent", "MYL4009", "Expected `events` to dedent.");
    return declarations;
  }

  private parseFeel(): SoftIntent {
    const start = this.consume();
    const prompt = this.expect("string", "MYL1110", "Expected a quoted description after `feel`.");
    this.finishLine();
    return { id: `soft-${++this.softIntentCount}`, kind: "feel", prompt: prompt?.value ?? "", span: this.spanFrom(start, prompt ?? start) };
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

  private parseStructure(): StructuralNode[] {
    this.consume();
    if (!this.expectBlockStart("MYL1120", "Expected an indented block after `structure`.")) return [];
    const nodes = this.parseStructuralBlock();
    this.expect("dedent", "MYL1121", "Expected `structure` to dedent.");
    return nodes;
  }

  private parseStructuralBlock(): StructuralNode[] {
    const nodes: StructuralNode[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      this.skipNewlines();
      if (this.at("dedent") || this.at("eof")) break;
      if (this.at("indent")) {
        this.report("MYL1121", "Unexpected indentation in structural content.", this.peek().span);
        this.skipIndentedRegion();
      } else if (this.isIdentifier("when") || this.isIdentifier("unless")) {
        nodes.push(this.parseCondition());
      } else if (this.isIdentifier("use")) {
        nodes.push(this.parseUse());
      } else if (this.isIdentifier("slot")) {
        nodes.push(this.parseSlotOutlet());
      } else if (this.isIdentifier("for")) {
        nodes.push(this.parseKeyedList());
      } else {
        nodes.push(this.parseElement());
      }
    }
    return nodes;
  }

  private parseUse(): ComponentUse {
      const start = this.consume();
      const component = this.expect("identifier", "MYL4002", "Expected a component name after `use`.") ?? this.peek();
      const id = this.expect("identifier", "MYL4019", "Expected a use-site identifier.") ?? component;
      this.finishLine();
      const inputs: ComponentUse["inputs"] = [];
      const handlers: ComponentUse["handlers"] = [];
      const slots: ComponentUse["slots"] = [];
      if (this.at("indent")) {
        this.consume();
        while (!this.at("dedent") && !this.at("eof")) {
          this.skipNewlines();
          if (this.at("dedent") || this.at("eof")) break;
          if (this.isIdentifier("input")) {
            const memberStart = this.consume();
            const name = this.expect("identifier", "MYL4004", "Expected an input name.") ?? memberStart;
            this.expect("equals", "MYL4004", "Expected `=` before the input expression.");
            const value = this.parseExpression();
            inputs.push({ name: name.value, value, span: this.spanFrom(memberStart, value) });
            this.finishLine();
          } else if (this.isIdentifier("on")) {
            const memberStart = this.consume();
            const event = this.expect("identifier", "MYL4009", "Expected an event name.") ?? memberStart;
            this.expectIdentifier("action", "MYL4009", "Expected `action` before the handler name.");
            const action = this.expect("identifier", "MYL4009", "Expected an action handler name.") ?? event;
            handlers.push({ event: event.value, action: action.value, span: this.spanFrom(memberStart, action) });
            this.finishLine();
          } else if (this.isIdentifier("slot")) {
            const slotStart = this.consume();
            const name = this.expect("identifier", "MYL4007", "Expected a slot name.") ?? slotStart;
            if (!this.expectBlockStart("MYL4007", "Expected projected slot content.")) continue;
            const children = this.parseStructuralBlock();
            const end = children.at(-1) ?? name;
            this.expect("dedent", "MYL4007", "Expected projected slot content to dedent.");
            slots.push({ name: name.value, children, span: this.spanFrom(slotStart, end) });
          } else {
            this.report("MYL4004", "Expected `input`, `on`, or `slot` in a component use.", this.peek().span);
            this.recoverLine();
          }
        }
        this.expect("dedent", "MYL4004", "Expected the component use to dedent.");
      }
      return {
        nodeKind: "use",
        component: component.value,
        id: id.value,
        inputs,
        handlers,
        slots,
        children: slots.flatMap((slot) => slot.children),
        span: this.spanFrom(start, slots.at(-1) ?? handlers.at(-1) ?? inputs.at(-1) ?? id),
      };
    }

  private parseSlotOutlet(): SlotOutlet {
      const start = this.consume();
      const name = this.expect("identifier", "MYL4008", "Expected a slot outlet name.") ?? start;
      this.finishLine();
      return {
        nodeKind: "slot",
        name: name.value,
        children: [],
        span: this.spanFrom(start, name),
      };
    }

  private parseKeyedList(): KeyedListDeclaration {
      const start = this.consume();
      const item = this.expect("identifier", "MYL4015", "Expected a loop item name.") ?? start;
      this.expectIdentifier("in", "MYL4015", "Expected `in` after the loop item.");
      const source = this.parseExpression();
      this.expectIdentifier("key", "MYL4016", "Expected `key` after the loop source.");
      const key = this.parseExpression();
      this.finishLine();
      let children: StructuralNode[] = [];
      if (this.at("indent")) {
        this.consume();
        children = this.parseStructuralBlock();
        this.expect("dedent", "MYL4017", "Expected the keyed-list body to dedent.");
      } else {
        this.report("MYL4017", "Expected one structural root in the keyed-list body.", this.peek().span);
      }
      return {
        nodeKind: "for",
        item: item.value,
        source,
        key,
        children,
        span: this.spanFrom(start, children.at(-1) ?? key),
      };
    }

  private parseCondition(): ConditionDeclaration {
    const start = this.consume();
    const expression = this.parseExpression();
    this.finishLine();
    const children: StructuralNode[] = [];
    if (this.at("indent")) {
      this.consume();
      children.push(...this.parseStructuralBlock());
      this.expect("dedent", "MYL1126", "Expected condition contents to dedent.");
    } else {
      this.report("MYL1120", "Expected an indented structural block after the condition.", this.peek().span);
    }
    return {
      nodeKind: "condition",
      kind: "condition",
      mode: start.value as "when" | "unless",
      expression,
      children,
      span: this.spanFrom(start, children.at(-1) ?? expression),
    };
  }

  private parseElement(): UiElement {
    const start = this.expect("identifier", "MYL1122", "Expected an element kind.") ?? this.peek();
    const kind = start.value as UiElementKind;
    if (!UI_ELEMENT_KIND_SET.has(kind)) this.report("MYL1123", `Unknown element kind \`${start.value}\`.`, start.span);
    const id = this.expect("identifier", "MYL1124", "Expected an element identifier.");
    let content: string | undefined;
    if (this.at("string")) content = this.consume().value;
    const properties: PropertyDeclaration[] = [];
    while (this.at("identifier")) {
      const property = this.consume();
      if (this.at("equals")) {
        this.consume();
        const expression = this.parseExpression();
        properties.push({ name: property.value, expression, span: this.spanFrom(property, expression) });
      } else {
        const literal = this.parseLiteral("MYL1125", `Expected a literal value for property \`${property.value}\`.`);
        properties.push({ name: property.value, value: literal.value, span: this.spanFrom(property, literal.token) });
      }
    }
    const headerEnd = properties.at(-1) ?? id ?? start;
    this.finishLine();
    const children: StructuralNode[] = [];
    if (this.at("indent")) {
      this.consume();
      children.push(...this.parseStructuralBlock());
      this.expect("dedent", "MYL1126", `Expected element \`${id?.value ?? "unknown"}\` to dedent.`);
    }
    return {
      nodeKind: "element",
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
      const valueType = this.parseType();
      this.expect("equals", "MYL1134", "Expected `=` before the initial state value.");
      const initial = this.parseExpression();
      declarations.push({ name: name.value, valueType, initial, span: this.spanFrom(name, initial) });
      this.finishLine();
    }
    this.expect("dedent", "MYL1136", "Expected `state` to dedent.");
    return declarations;
  }

  private parseDerived(): DerivedDeclaration[] {
    this.consume();
    if (!this.expectBlockStart("MYL1137", "Expected an indented block after `derived`.")) return [];
    const declarations: DerivedDeclaration[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const name = this.expect("identifier", "MYL1138", "Expected a derived value name.") ?? this.peek();
      this.expect("colon", "MYL1139", "Expected `:` after the derived value name.");
      const valueType = this.parseType();
      this.expect("equals", "MYL1134", "Expected `=` before the derived expression.");
      const expression = this.parseExpression();
      declarations.push({ name: name.value, valueType, expression, span: this.spanFrom(name, expression) });
      this.finishLine();
    }
    this.expect("dedent", "MYL1136", "Expected `derived` to dedent.");
    return declarations;
  }

  private parseType(): TypeNode {
    const start = this.expect("identifier", "MYL1133", "Expected a state type.") ?? this.peek();
    let type: TypeNode;
    if (start.value === "list") {
      this.expectOperator("<", "MYL1133", "Expected `<` after `list`.");
      const element = this.parseType();
      const end = this.expectOperator(">", "MYL1133", "Expected `>` after the list element type.") ?? element;
      type = { kind: "list", element, span: this.spanFrom(start, end) };
    } else if (start.value === "record") {
      this.expect("left-brace", "MYL1133", "Expected `{` after `record`.");
      const fields: Array<{ name: string; type: TypeNode; span: SourceSpan }> = [];
      while (!this.at("right-brace") && !this.at("newline") && !this.at("eof")) {
        const name = this.expect("identifier", "MYL1133", "Expected a record field name.") ?? this.peek();
        this.expect("colon", "MYL1133", "Expected `:` after the record field name.");
        const fieldType = this.parseType();
        fields.push({ name: name.value, type: fieldType, span: this.spanFrom(name, fieldType) });
        if (!this.at("comma")) break;
        this.consume();
      }
      const end = this.expect("right-brace", "MYL1133", "Expected `}` after record fields.") ?? fields.at(-1)?.type ?? start;
      type = { kind: "record", fields, span: this.spanFrom(start, end) };
    } else {
      type = { kind: "scalar", name: start.value as "string" | "number" | "boolean", span: start.span };
    }
    if (this.at("question")) {
      const question = this.consume();
      type = { kind: "optional", inner: type, span: this.spanFrom(start, question) };
      if (this.at("question")) {
        this.report("MYL3003", "Nested optional types are invalid; `T?` already includes `none`.", this.peek().span);
        this.consume();
      }
    }
    return type;
  }

  private parseBehavior(): ActionDeclaration[] {
    this.consume();
    if (!this.expectBlockStart("MYL1140", "Expected an indented block after `behavior`.")) return [];
    const actions: ActionDeclaration[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const start = this.expectIdentifier("action", "MYL1141", "Expected an `action` declaration.") ?? this.peek();
      const name = this.expect("identifier", "MYL1142", "Expected an action name.");
      let parameter: ActionDeclaration["parameter"];
      if (this.at("left-paren")) {
        const parameterStart = this.consume();
        const parameterName = this.expect("identifier", "MYL4012", "Expected an action parameter name.") ?? parameterStart;
        this.expect("colon", "MYL4012", "Expected `:` after the action parameter name.");
        const valueType = this.parseType();
        const parameterEnd = this.expect("right-paren", "MYL4012", "Expected `)` after the action parameter.") ?? valueType;
        parameter = {
          name: parameterName.value,
          valueType,
          span: this.spanFrom(parameterStart, parameterEnd),
        };
      }
      let guard: ActionDeclaration["guard"];
      if (this.isIdentifier("when") || this.isIdentifier("unless")) {
        const mode = this.consume();
        const expression = this.parseExpression();
        guard = { mode: mode.value as "when" | "unless", expression, span: this.spanFrom(mode, expression) };
      }
      if (!this.expectBlockStart("MYL1143", "Expected an indented action body after the action name.")) continue;
      const operations: ActionOperation[] = [];
      const emissions: ActionDeclaration["emissions"] = [];
      while (!this.at("dedent") && !this.at("eof")) {
        const operation = this.expect("identifier", "MYL1144", "Expected `set` or `toggle`.") ?? this.peek();
        const state = this.expect("identifier", "MYL1145", "Expected a state variable name.");
        if (operation.value === "emit") {
          let value: Expression | undefined;
          if (this.at("equals")) {
            this.consume();
            value = this.parseExpression();
          }
          emissions.push({
            event: state?.value ?? "missing",
            value,
            span: this.spanFrom(operation, value ?? state ?? operation),
          });
        } else if (operation.value === "set") {
          this.expect("equals", "MYL1146", "Expected `=` in a set operation.");
          const value = this.parseExpression();
          operations.push({ kind: "set", state: state?.value ?? "missing", value, span: this.spanFrom(operation, value) });
        } else {
          if (operation.value !== "toggle") this.report("MYL1148", `Unknown behavior operation \`${operation.value}\`.`, operation.span);
          operations.push({ kind: "toggle", state: state?.value ?? "missing", span: this.spanFrom(operation, state ?? operation) });
        }
        this.finishLine();
      }
      this.expect("dedent", "MYL1149", "Expected the action body to dedent.");
      actions.push({
        name: name?.value ?? "missing",
        parameter,
        guard,
        operations,
        emissions,
        span: this.spanFrom(start, emissions.at(-1) ?? operations.at(-1) ?? guard ?? name ?? start),
      });
    }
    this.expect("dedent", "MYL1150", "Expected `behavior` to dedent.");
    return actions;
  }

  private parseInvariant(): InvariantDeclaration {
    const start = this.consume();
    const description = this.expect("string", "MYL1151", "Expected an invariant description.");
    let invariantClass: InvariantDeclaration["class"];
    let action: string | undefined;
    if (this.isIdentifier("static") || this.isIdentifier("always")) invariantClass = this.consume().value as "static" | "always";
    else if (this.isIdentifier("after")) {
      invariantClass = "after";
      this.consume();
      action = this.expect("identifier", "MYL3015", "Expected an action name after `after`.")?.value;
    } else if (!this.isIdentifier("assert")) {
      this.report("MYL3011", `Unknown invariant class \`${this.peek().value}\`.`, this.peek().span);
      this.consume();
    }
    this.expectIdentifier("assert", "MYL1152", "Expected `assert` after the invariant class.");
    let expression: Expression | undefined;
    let legacyExpression: string | undefined;
    let expressionSpan = this.peek().span;
    if (invariantClass) {
      if (this.at("newline")) {
        this.consume();
        if (this.at("indent")) {
          this.consume();
          expression = this.parseExpression();
          expressionSpan = expression.span;
          this.finishLine();
          this.expect("dedent", "MYL1153", "Expected invariant expression to dedent.");
        } else {
          this.report("MYL1153", "Expected an invariant expression.", this.peek().span);
        }
      } else {
        expression = this.parseExpression();
        expressionSpan = expression.span;
        this.finishLine();
      }
    } else {
      const expressionTokens: Token[] = [];
      while (!this.at("newline") && !this.at("eof")) expressionTokens.push(this.consume());
      legacyExpression = expressionTokens.map((token) => token.raw ?? token.value).join(" ");
      expressionSpan = expressionTokens.length
        ? this.spanFrom(expressionTokens[0]!, expressionTokens.at(-1)!)
        : this.peek().span;
      this.finishLine();
    }
    return {
      id: `invariant-${++this.invariantCount}`,
      description: description?.value ?? "",
      class: invariantClass,
      action,
      expression,
      legacyExpression,
      expressionSpan,
      span: this.spanFrom(start, expression ?? description ?? start),
    };
  }

  private parseExpression(): Expression {
    return this.parseConditional();
  }

  private parseConditional(): Expression {
    if (this.isIdentifier("if")) {
      const start = this.consume();
      const condition = this.parseExpression();
      this.expectIdentifier("then", "MYL1191", "Expected `then` in conditional expression.");
      const then = this.parseExpression();
      this.expectIdentifier("else", "MYL1191", "Expected `else` in conditional expression.");
      const otherwise = this.parseExpression();
      return { kind: "conditional", condition, then, else: otherwise, span: this.spanFrom(start, otherwise) };
    }
    return this.parseImplication();
  }

  private parseImplication(): Expression {
    let expression = this.parseCoalesce();
    if (this.isIdentifier("implies")) {
      const operator = this.consume();
      const right = this.parseImplication();
      expression = { kind: "binary", operator: "implies", left: expression, right, operatorSpan: operator.span, span: this.spanFrom(expression, right) };
    }
    return expression;
  }

  private parseCoalesce(): Expression {
    let expression = this.parseOr();
    if (this.isOperator("??")) {
      const operator = this.consume();
      const right = this.parseCoalesce();
      expression = { kind: "binary", operator: "??", left: expression, right, operatorSpan: operator.span, span: this.spanFrom(expression, right) };
    }
    return expression;
  }

  private parseOr(): Expression {
    return this.parseLeftAssociative(() => this.parseAnd(), ["or"]);
  }

  private parseAnd(): Expression {
    return this.parseLeftAssociative(() => this.parseEquality(), ["and"]);
  }

  private parseEquality(): Expression {
    let expression = this.parseComparison();
    if (this.isOperator("==") || this.isOperator("!=")) {
      const operator = this.consume();
      const right = this.parseComparison();
      expression = {
        kind: "binary",
        operator: operator.value as "==" | "!=",
        left: expression,
        right,
        operatorSpan: operator.span,
        span: this.spanFrom(expression, right),
      };
    } else if (this.isIdentifier("is")) {
      const operator = this.consume();
      let negated = false;
      if (this.isIdentifier("not")) {
        negated = true;
        this.consume();
      }
      this.expectIdentifier("none", "MYL1191", "Expected `none` after `is`.");
      expression = { kind: "is-none", value: expression, negated, operatorSpan: operator.span, span: this.spanFrom(expression, this.previous()!) };
    }
    return expression;
  }

  private parseComparison(): Expression {
    let expression = this.parseAdditive();
    if (["<", "<=", ">", ">="].some((operator) => this.isOperator(operator))) {
      const operator = this.consume();
      const right = this.parseAdditive();
      expression = {
        kind: "binary",
        operator: operator.value as "<" | "<=" | ">" | ">=",
        left: expression,
        right,
        operatorSpan: operator.span,
        span: this.spanFrom(expression, right),
      };
    }
    return expression;
  }

  private parseAdditive(): Expression {
    return this.parseLeftAssociative(() => this.parseMultiplicative(), ["+", "-"]);
  }

  private parseMultiplicative(): Expression {
    return this.parseLeftAssociative(() => this.parseUnary(), ["*"]);
  }

  private parseLeftAssociative(next: () => Expression, operators: string[]): Expression {
    let expression = next();
    while (
      (this.peek().kind === "operator" && operators.includes(this.peek().value))
      || (this.peek().kind === "identifier" && operators.includes(this.peek().value))
    ) {
      const operator = this.consume();
      const right = next();
      expression = {
        kind: "binary",
        operator: operator.value as Extract<Expression, { kind: "binary" }>["operator"],
        left: expression,
        right,
        operatorSpan: operator.span,
        span: this.spanFrom(expression, right),
      };
    }
    return expression;
  }

  private parseUnary(): Expression {
    if (this.isIdentifier("not") || this.isOperator("-")) {
      const operator = this.consume();
      const operand = this.parseUnary();
      return {
        kind: "unary",
        operator: operator.value as "not" | "-",
        operand,
        operatorSpan: operator.span,
        span: this.spanFrom(operator, operand),
      };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expression {
    let expression = this.parsePrimary();
    while (true) {
      if (this.at("dot") || this.at("safe-dot")) {
        const operator = this.consume();
        const field = this.expect("identifier", "MYL1191", "Expected a field name after `.`.") ?? operator;
        expression = {
          kind: "member",
          object: expression,
          field: field.value,
          safe: operator.kind === "safe-dot",
          fieldSpan: field.span,
          span: this.spanFrom(expression, field),
        };
      } else if (this.at("left-bracket")) {
        this.consume();
        const index = this.parseExpression();
        const end = this.expect("right-bracket", "MYL1191", "Expected `]` after list index.") ?? index;
        expression = { kind: "index", object: expression, index, span: this.spanFrom(expression, end) };
      } else if (this.at("left-paren") && expression.kind === "name") {
        this.consume();
        const args: Expression[] = [];
        while (!this.at("right-paren") && !this.at("newline") && !this.at("eof")) {
          args.push(this.parseExpression());
          if (!this.at("comma")) break;
          this.consume();
        }
        const end = this.expect("right-paren", "MYL1191", "Expected `)` after function arguments.") ?? args.at(-1) ?? expression;
        expression = { kind: "call", callee: expression.name, args, calleeSpan: expression.span, span: this.spanFrom(expression, end) };
      } else {
        break;
      }
    }
    return expression;
  }

  private parsePrimary(): Expression {
    const token = this.peek();
    if (token.kind === "number") {
      this.consume();
      return { kind: "literal", value: Number(token.value), span: token.span };
    }
    if (token.kind === "boolean") {
      this.consume();
      return { kind: "literal", value: token.value === "true", span: token.span };
    }
    if (token.kind === "string") {
      this.consume();
      return this.parseStringExpression(token);
    }
    if (token.kind === "identifier") {
      this.consume();
      if (token.value === "none") return { kind: "none", span: token.span };
      return { kind: "name", name: token.value, span: token.span };
    }
    if (token.kind === "left-paren") {
      const start = this.consume();
      const expression = this.parseExpression();
      const end = this.expect("right-paren", "MYL1191", "Expected `)` after expression.") ?? expression;
      return { ...expression, span: this.spanFrom(start, end) };
    }
    if (token.kind === "left-bracket") {
      const start = this.consume();
      const items: Expression[] = [];
      while (!this.at("right-bracket") && !this.at("newline") && !this.at("eof")) {
        items.push(this.parseExpression());
        if (!this.at("comma")) break;
        this.consume();
      }
      const end = this.expect("right-bracket", "MYL1191", "Expected `]` after list literal.") ?? items.at(-1) ?? start;
      return { kind: "list", items, span: this.spanFrom(start, end) };
    }
    if (token.kind === "left-brace") {
      const start = this.consume();
      const fields: Array<{ name: string; value: Expression; span: SourceSpan }> = [];
      while (!this.at("right-brace") && !this.at("newline") && !this.at("eof")) {
        const name = this.expect("identifier", "MYL1191", "Expected a record field name.") ?? this.peek();
        this.expect("colon", "MYL1191", "Expected `:` after record field name.");
        const value = this.parseExpression();
        fields.push({ name: name.value, value, span: this.spanFrom(name, value) });
        if (!this.at("comma")) break;
        this.consume();
      }
      const end = this.expect("right-brace", "MYL1191", "Expected `}` after record literal.") ?? fields.at(-1)?.value ?? start;
      return { kind: "record", fields, span: this.spanFrom(start, end) };
    }
    this.report("MYL1191", "Expected an expression.", token.span);
    if (!this.at("newline") && !this.at("dedent") && !this.at("eof")) this.consume();
    return { kind: "literal", value: "", span: token.span };
  }

  private parseStringExpression(token: Token): Expression {
    const raw = token.raw?.slice(1, -1) ?? token.value;
    const parts: Array<string | Expression> = [];
    let text = "";
    for (let index = 0; index < raw.length; index += 1) {
      if (raw[index] === "\\" && raw.slice(index + 1, index + 3) === "${") {
        text += "${";
        index += 2;
        continue;
      }
      if (raw.slice(index, index + 2) !== "${") {
        text += raw[index]!;
        continue;
      }
      if (text) {
        parts.push(decodeStringFragment(text));
        text = "";
      }
      let depth = 1;
      let end = index + 2;
      while (end < raw.length && depth > 0) {
        if (raw[end] === "{") depth += 1;
        else if (raw[end] === "}") depth -= 1;
        end += 1;
      }
      if (depth !== 0) {
        this.report("MYL1001", "Unterminated interpolation expression.", token.span);
        break;
      }
      const fragment = raw.slice(index + 2, end - 1);
      const fragmentResult = lex(fragment, this.file);
      const parser = new Parser(fragmentResult.tokens, fragmentResult.diagnostics, fragment, this.file);
      const expression = parser.parseExpression();
      parser.skipNewlines();
      if (!parser.at("eof")) parser.report("MYL1190", "Unexpected content in interpolation expression.", parser.peek().span);
      this.diagnostics.push(...parser.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        span: diagnostic.span ? shiftSpan(diagnostic.span, token.span.start, index + 3) : undefined,
      })));
      parts.push(shiftExpression(expression, token.span.start, index + 3));
      index = end - 1;
    }
    if (text) parts.push(decodeStringFragment(text));
    if (parts.some((part) => typeof part !== "string")) return { kind: "interpolation", parts, span: token.span };
    return { kind: "literal", value: token.value, span: token.span };
  }

  private parseAccessibility(): AccessibilityDeclaration {
    const start = this.consume();
    if (!this.expectBlockStart("MYL1160", "Expected an indented block after `accessibility`.")) return { requirements: [], span: start.span };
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
      if (!this.expectBlockStart("MYL1175", "Expected an indented breakpoint body after the width.")) continue;
      const rules: ResponsiveRule[] = [];
      while (!this.at("dedent") && !this.at("eof")) {
        const operation = this.expect("identifier", "MYL1176", "Expected `stack`, `hide`, or `show`.") ?? this.peek();
        const element = this.expect("identifier", "MYL1177", "Expected an element identifier.");
        rules.push({ operation: operation.value as ResponsiveRule["operation"], element: element?.value ?? "missing", span: this.spanFrom(operation, element ?? operation) });
        this.finishLine();
      }
      this.expect("dedent", "MYL1178", "Expected the breakpoint body to dedent.");
      breakpoints.push({ name: name?.value ?? "missing", maxWidth: Number(width?.value ?? 0), rules, span: this.spanFrom(start, rules.at(-1) ?? width ?? start) });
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
    if (this.at("left-brace")) {
      this.report(
        "MYL1002",
        "Unexpected brace-delimited block.",
        this.peek().span,
      );
      this.diagnostics.at(-1)!.hint = "Myelin blocks use two-space indentation, not braces.";
    }
    if (!this.at("newline")) {
      this.report("MYL1190", "Expected the block header to end on this line.", this.peek().span);
      this.recoverLine();
    } else this.consume();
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

  private expectOperator(value: string, code: string, message: string): Token | undefined {
    const token = this.peek();
    if (token.kind === "operator" && token.value === value) return this.consume();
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

  private spanFrom(start: { span: SourceSpan }, end: { span: SourceSpan }): SourceSpan {
    return { start: start.span.start, end: end.span.end };
  }

  private at(kind: TokenKind): boolean {
    return this.peek().kind === kind;
  }

  private isIdentifier(value: string): boolean {
    return this.peek().kind === "identifier" && this.peek().value === value;
  }

  private isOperator(value: string): boolean {
    return this.peek().kind === "operator" && this.peek().value === value;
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

function decodeStringFragment(value: string): string {
  return value.replace(/\\([nrt"\\])/gu, (_, escape: string) => ({ n: "\n", r: "\r", t: "\t", '"': '"', "\\": "\\" })[escape] ?? escape);
}

function shiftExpression(expression: Expression, origin: SourceSpan["start"], columnOffset: number): Expression {
  const shift = (span: SourceSpan): SourceSpan => shiftSpan(span, origin, columnOffset);
  const shifted = structuredClone(expression);
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (record.span && typeof record.span === "object") record.span = shift(record.span as SourceSpan);
    if (record.operatorSpan && typeof record.operatorSpan === "object") record.operatorSpan = shift(record.operatorSpan as SourceSpan);
    if (record.fieldSpan && typeof record.fieldSpan === "object") record.fieldSpan = shift(record.fieldSpan as SourceSpan);
    if (record.calleeSpan && typeof record.calleeSpan === "object") record.calleeSpan = shift(record.calleeSpan as SourceSpan);
    for (const [key, child] of Object.entries(record)) {
      if (["span", "operatorSpan", "fieldSpan", "calleeSpan"].includes(key)) continue;
      if (Array.isArray(child)) child.forEach(visit);
      else visit(child);
    }
  };
  visit(shifted);
  return shifted;
}

function shiftSpan(span: SourceSpan, origin: SourceSpan["start"], columnOffset: number): SourceSpan {
  return {
    start: {
      file: origin.file,
      line: origin.line + span.start.line - 1,
      column: span.start.line === 1 ? origin.column + columnOffset + span.start.column - 1 : span.start.column,
      offset: origin.offset + columnOffset + span.start.offset,
    },
    end: {
      file: origin.file,
      line: origin.line + span.end.line - 1,
      column: span.end.line === 1 ? origin.column + columnOffset + span.end.column - 1 : span.end.column,
      offset: origin.offset + columnOffset + span.end.offset,
    },
  };
}

export function parseMyelin(source: string, file = "<memory>", languageVersion: LanguageVersion = "0.1"): ParseResult {
  const result = lex(source, file);
  const parsed = new Parser(result.tokens, result.diagnostics, source, file).parse();
  if (parsed.document) {
    parsed.document.languageVersion = languageVersion;
    parsed.document.version = languageVersion === "0.3" ? 3 : 2;
  }
  return parsed;
}
