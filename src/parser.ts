import { errorDiagnostic } from "./diagnostics.js";
import { hashSource } from "./hash.js";
import { UI_ELEMENT_KIND_SET } from "./language.js";
import { lex, type Token, type TokenKind } from "./lexer.js";
import type {
  AccessibilityDeclaration,
  ActionDeclaration,
  ActionOperation,
  ActionStep,
  AwaitOperation,
  CapabilityDeclaration,
  CapabilityRequirement,
  ComponentDeclaration,
  ComponentInputDeclaration,
  ComponentUse,
  ConditionDeclaration,
  DerivedDeclaration,
  DesignToken,
  Diagnostic,
  EventDeclaration,
  EffectClass,
  Expression,
  ImportDeclaration,
  InformationDeclaration,
  IntegrationDeclaration,
  IntegrationDomainVerb,
  InvariantDeclaration,
  KeyedListDeclaration,
  Literal,
  LanguageVersion,
  MyelinDocument,
  OutcomeActionBlock,
  ParseResult,
  PropertyDeclaration,
  PresentationAttachmentDeclaration,
  PresentationAttachmentFallback,
  PresentationAttachmentInput,
  PresentationAttachmentLifecycle,
  ProductRuleDeclaration,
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
  private productRuleCount = 0;
  private parsingProductRuleExpression = false;

  constructor(
    private readonly tokens: Token[],
    diagnostics: Diagnostic[],
    private readonly source: string,
    private readonly file: string,
    private readonly languageVersion: LanguageVersion,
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
    const capabilities: CapabilityDeclaration[] = [];
    const integrations: IntegrationDeclaration[] = [];
    const presentationAttachments: PresentationAttachmentDeclaration[] = [];
    const capabilityRequirements: CapabilityRequirement[] = [];
    const components: ComponentDeclaration[] = [];
    const softIntents: SoftIntent[] = [];
    const structure: StructuralNode[] = [];
    const information: InformationDeclaration[] = [];
    const state: StateDeclaration[] = [];
    const derived: DerivedDeclaration[] = [];
    const actions: ActionDeclaration[] = [];
    const invariants: InvariantDeclaration[] = [];
    const rules: ProductRuleDeclaration[] = [];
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
          && !["import", "component", "capability", "integration", "export"].includes(keyword.value)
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
          case "capability": capabilities.push(this.parseCapability(false)); break;
          case "export": {
            const exported = this.parseExportedDeclaration();
            if ("effectClass" in exported) capabilities.push(exported);
            else components.push(exported);
            break;
          }
          case "capabilities": capabilityRequirements.push(...this.parseCapabilities("use")); break;
          case "feel": softIntents.push(this.parseFeel()); break;
          case "prefer": softIntents.push(this.parsePrefer()); break;
          case "structure": structure.push(...this.parseStructure()); break;
          case "information":
            if (this.languageVersion === "0.6" || this.languageVersion === "0.7" || this.languageVersion === "0.8") information.push(...this.parseInformation());
            else {
              this.report("MYL1104", "Unknown top-level declaration `information`.", keyword.span);
              this.recoverLine();
            }
            break;
          case "integration":
            if (this.languageVersion === "0.6" || this.languageVersion === "0.7" || this.languageVersion === "0.8") integrations.push(this.parseIntegration());
            else {
              this.report("MYL1104", "Unknown top-level declaration `integration`.", keyword.span);
              this.recoverLine();
            }
            break;
          case "presentation":
            if (this.languageVersion === "0.7") presentationAttachments.push(...this.parsePresentation());
            else {
              this.report(this.languageVersion === "0.8" ? "MYL8004" : "MYL1104",
                this.languageVersion === "0.8"
                  ? "Decorative attachments await a typed placement/fallback contract; use the exact legacy 0.7 compiler for existing attachments."
                  : "Unknown top-level declaration `presentation`.", keyword.span);
              this.recoverLine();
            }
            break;
          case "rules":
            if (this.languageVersion === "0.6" || this.languageVersion === "0.7" || this.languageVersion === "0.8") {
              rules.push(...this.parseRules());
            } else {
              this.report("MYL1104", `Unknown top-level declaration \`${keyword.value}\`.`, keyword.span);
              this.recoverLine();
            }
            break;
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
        integrations,
        presentationAttachments,
        capabilities,
        capabilityRequirements,
        components,
        softIntents,
        structure,
        information,
        state,
        derived,
        actions,
        invariants,
        rules,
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

  private parseCapability(exported: boolean, exportStart?: Token): CapabilityDeclaration {
    const start = exportStart ?? this.consume();
    const name = this.expect("identifier", "MYL5001", "Expected a capability contract name.") ?? this.peek();
    this.expect("colon", "MYL5001", "Expected `:` after the capability contract name.");
    const effectClass = this.expect("identifier", "MYL5002", "Expected a capability effect class.") ?? name;
    if (!["network", "storage", "navigation", "form", "files", "analytics", "authentication", "payments", "custom"].includes(effectClass.value)) {
      this.report("MYL5002", `Unknown effect class \`${effectClass.value}\`.`, effectClass.span);
    }
    if (!this.expectBlockStart("MYL5001", "Expected an indented capability contract body.")) {
      return { name: name.value, exported, effectClass: effectClass.value as EffectClass, permissions: [], effects: [], span: this.spanFrom(start, effectClass) };
    }
    const permissions: CapabilityDeclaration["permissions"] = [];
    const effects: CapabilityDeclaration["effects"] = [];
    let seenPermissions = false;
    let seenEffect = false;
    while (!this.at("dedent") && !this.at("eof")) {
      this.skipNewlines();
      if (this.isIdentifier("permissions")) {
        const permissionStart = this.consume();
        if (seenPermissions || seenEffect) this.report("MYL5006", "The single permissions block must precede all effect declarations.", permissionStart.span);
        seenPermissions = true;
        if (!this.expectBlockStart("MYL5006", "Expected an indented permissions block.")) continue;
        while (!this.at("dedent") && !this.at("eof")) {
          const permissionName = this.expect("identifier", "MYL5006", "Expected a permission name.") ?? this.peek();
          let value: Literal | undefined;
          let end: Token = permissionName;
          if (this.at("string") || this.at("number") || this.at("boolean")) {
            const literal = this.parseLiteral("MYL5006", "Expected a literal permission value.");
            value = literal.value;
            end = literal.token;
          }
          permissions.push({ name: permissionName.value, value, span: this.spanFrom(permissionName, end) });
          this.finishLine();
        }
        this.expect("dedent", "MYL5006", "Expected the permissions block to dedent.");
        if (permissions.length === 0) this.report("MYL5006", "A permissions block must declare at least one permission.", permissionStart.span);
      } else if (this.isIdentifier("effect")) {
        seenEffect = true;
        effects.push(this.parseEffect());
      } else {
        this.report("MYL5001", "Expected `permissions` or `effect` in a capability contract.", this.peek().span);
        this.recoverLine();
      }
    }
    const end = effects.at(-1) ?? permissions.at(-1) ?? effectClass;
    this.expect("dedent", "MYL5001", "Expected the capability contract to dedent.");
    return { name: name.value, exported, effectClass: effectClass.value as EffectClass, permissions, effects, span: this.spanFrom(start, end) };
  }

  private parseEffect(): CapabilityDeclaration["effects"][number] {
    const start = this.consume();
    const name = this.expect("identifier", "MYL5002", "Expected an effect operation name.") ?? start;
    this.expect("left-paren", "MYL5002", "Expected `(` after the effect operation name.");
    const multilineInput = this.at("newline");
    if (multilineInput) {
      this.consume();
      this.expect("indent", "MYL5002", "Expected an indented effect input.");
    }
    this.expectIdentifier("input", "MYL5002", "Expected the explicit `input` parameter.");
    this.expect("colon", "MYL5002", "Expected `:` after `input`.");
    const inputType = this.parseType();
    if (multilineInput) {
      this.finishLine();
      this.expect("dedent", "MYL5002", "Expected the effect input to dedent.");
    }
    this.expect("right-paren", "MYL5002", "Expected `)` after the effect input type.");
    if (!this.expectBlockStart("MYL5002", "Expected an indented effect signature body.")) {
      return {
        name: name.value,
        inputType,
        successType: { kind: "record", fields: [], span: inputType.span },
        failures: [],
        idempotent: false,
        sensitive: [],
        span: this.spanFrom(start, inputType),
      };
    }
    let successType: TypeNode | undefined;
    const failures: CapabilityDeclaration["effects"][number]["failures"] = [];
    let idempotent = false;
    const sensitive: CapabilityDeclaration["effects"][number]["sensitive"] = [];
    let end: Token | TypeNode = inputType;
    while (!this.at("dedent") && !this.at("eof")) {
      if (this.isIdentifier("success")) {
        const success = this.consume();
        if (successType) this.report("MYL5002", "An effect must declare exactly one success type.", success.span);
        successType = this.parseType();
        end = successType;
        this.finishLine();
      } else if (this.isIdentifier("failure")) {
        const failureStart = this.consume();
        const failureName = this.expect("identifier", "MYL5002", "Expected a failure case name.") ?? failureStart;
        let payloadType: TypeNode | undefined;
        if (!this.at("newline") && !this.isIdentifier("retryable")) payloadType = this.parseType();
        const retryable = this.isIdentifier("retryable");
        end = retryable ? this.consume() : payloadType ?? failureName;
        failures.push({ name: failureName.value, payloadType, retryable, span: this.spanFrom(failureStart, end) });
        this.finishLine();
      } else if (this.isIdentifier("idempotent")) {
        end = this.consume();
        idempotent = true;
        this.finishLine();
      } else if (this.isIdentifier("sensitive")) {
        const sensitiveStart = this.consume();
        const target = this.expect("identifier", "MYL5002", "Expected `input`, `success`, or `failure` after `sensitive`.") ?? sensitiveStart;
        if (!["input", "success", "failure"].includes(target.value)) this.report("MYL5002", `Unknown sensitive target \`${target.value}\`.`, target.span);
        else sensitive.push(target.value as "input" | "success" | "failure");
        end = target;
        this.finishLine();
      } else {
        this.report("MYL5002", "Expected `success`, `failure`, `idempotent`, or `sensitive` in an effect.", this.peek().span);
        this.recoverLine();
      }
    }
    this.expect("dedent", "MYL5002", "Expected the effect signature to dedent.");
    if (!successType) this.report("MYL5002", `Effect \`${name.value}\` must declare exactly one success type.`, name.span);
    if (failures.length === 0) this.report("MYL5002", `Effect \`${name.value}\` must declare at least one failure case.`, name.span);
    return {
      name: name.value,
      inputType,
      successType: successType ?? { kind: "record", fields: [], span: name.span },
      failures,
      idempotent,
      sensitive,
      span: this.spanFrom(start, end),
    };
  }

  private parseCapabilities(mode: CapabilityRequirement["mode"]): CapabilityRequirement[] {
    const start = this.consume();
    if (!this.expectBlockStart("MYL5003", "Expected an indented capabilities block.")) return [];
    const requirements: CapabilityRequirement[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const declarationMode = this.expectIdentifier(mode, "MYL5003", `Expected \`${mode}\` in this capabilities block.`) ?? this.peek();
      const alias = this.expect("identifier", "MYL5003", "Expected a capability alias.") ?? declarationMode;
      this.expect("colon", "MYL5003", "Expected `:` after the capability alias.");
      const contract = this.expect("identifier", "MYL5003", "Expected a nominal capability contract name.") ?? alias;
      requirements.push({ mode, alias: alias.value, contract: contract.value, span: this.spanFrom(declarationMode, contract) });
      this.finishLine();
    }
    this.expect("dedent", "MYL5003", "Expected the capabilities block to dedent.");
    if (requirements.length === 0) this.report("MYL5003", "A capabilities block must declare at least one requirement.", start.span);
    return requirements;
  }

  private parseExportedDeclaration(): ComponentDeclaration | CapabilityDeclaration {
    const start = this.consume();
    if (this.isIdentifier("capability")) {
      this.consume();
      return this.parseCapability(true, start);
    }
    this.expectIdentifier("component", "MYL4001", "Only component and capability declarations may be exported.");
    return this.parseComponent(true, start);
  }

  private parseIntegration(): IntegrationDeclaration {
      const start = this.consume();
      const name = this.expect("identifier", "MYL6008", "Expected an integration name.") ?? start;
      if (!this.expectBlockStart("MYL6008", "Expected an indented integration body.")) {
        return {
          name: name.value,
          effectClass: "custom",
          authorityProfile: "",
          operations: [],
          nameSpan: name.span,
          classSpan: name.span,
          authoritySpan: name.span,
          span: this.spanFrom(start, name),
        };
      }

      const classKeyword = this.expectIdentifier("class", "MYL6008", "An integration must begin with `class <effect-class>`.");
      const effectClass = this.expect("identifier", "MYL6008", "Expected an explicit integration effect class.") ?? name;
      if (!["network", "storage", "navigation", "form", "files", "analytics", "authentication", "payments", "custom"].includes(effectClass.value)) {
        this.report("MYL6009", `Unknown integration effect class \`${effectClass.value}\`.`, effectClass.span);
      }
      this.finishLine();

      const requires = this.expectIdentifier("requires", "MYL6010", "Expected `requires authority <profile>` after the integration class.");
      this.expectIdentifier("authority", "MYL6010", "Expected `authority` after `requires`.");
      const authority = this.expect("identifier", "MYL6010", "Expected an authority-profile name.") ?? requires ?? name;
      this.finishLine();

      const operations: IntegrationDeclaration["operations"] = [];
      while (!this.at("dedent") && !this.at("eof")) {
        this.skipNewlines();
        if (this.at("dedent") || this.at("eof")) break;
        operations.push(this.parseIntegrationOperation());
      }
      const end = operations.at(-1) ?? authority;
      this.expect("dedent", "MYL6008", "Expected the integration declaration to dedent.");
      if (operations.length === 0) this.report("MYL6011", `Integration \`${name.value}\` must declare at least one operation.`, name.span);
      return {
        name: name.value,
        effectClass: effectClass.value as EffectClass,
        authorityProfile: authority.value,
        operations,
        nameSpan: name.span,
        classSpan: this.spanFrom(classKeyword ?? effectClass, effectClass),
        authoritySpan: this.spanFrom(requires ?? authority, authority),
        span: this.spanFrom(start, end),
      };
  }

  private parsePresentation(): PresentationAttachmentDeclaration[] {
    const start = this.consume();
    const attachments: PresentationAttachmentDeclaration[] = [];
    if (!this.expectBlockStart("MYL7001", "Expected an indented presentation block.")) return attachments;
    while (!this.at("dedent") && !this.at("eof")) {
      this.skipNewlines();
      if (this.at("dedent") || this.at("eof")) break;
      const attachment = this.expectIdentifier("attachment", "MYL7001", "Expected `attachment <name>`.");
      const name = this.expect("identifier", "MYL7001", "Expected a presentation attachment name.") ?? attachment ?? start;
      if (!this.expectBlockStart("MYL7001", "Expected an indented attachment contract.")) continue;
      const fields = new Map<string, Token[]>();
      while (!this.at("dedent") && !this.at("eof")) {
        const field = this.expect("identifier", "MYL7002", "Expected a closed attachment contract field.") ?? this.peek();
        const values: Token[] = [];
        while (!this.at("newline") && !this.at("dedent") && !this.at("eof")) values.push(this.consume());
        this.finishLine();
        if (fields.has(field.value)) this.report("MYL7002", `Attachment field \`${field.value}\` may appear only once.`, field.span);
        fields.set(field.value, values);
      }
      this.expect("dedent", "MYL7001", "Expected the attachment contract to dedent.");
      const one = (field: string): Token => {
        const values = fields.get(field) ?? [];
        if (values.length !== 1 || values[0]?.kind !== "identifier") {
          this.report("MYL7002", `Attachment field \`${field}\` requires exactly one nominal identifier.`, name.span);
        }
        return values[0] ?? name;
      };
      const list = (field: string): Token[] => {
        const values = fields.get(field) ?? [];
        const identifiers = values.filter((token) => token.kind === "identifier");
        if (identifiers.length === 0 || identifiers.length !== values.length) {
          this.report("MYL7002", `Attachment field \`${field}\` requires a non-empty space-separated closed list.`, name.span);
        }
        return identifiers;
      };
      const kind = one("kind");
      const region = one("region");
      const profile = one("profile");
      const inputTokens = list("inputs");
      const lifecycleTokens = list("lifecycle");
      const fallbackTokens = list("fallback");
      const limits = one("limits");
      const accessibility = one("accessibility");
      const resources = fields.get("requires") ?? [];
      if (resources[0]?.value !== "resources" || resources.length !== 2 || resources[1]?.kind !== "identifier") {
        this.report("MYL7002", "Attachment field `requires` must be `requires resources <profile>`.", name.span);
      }
      const status = fields.has("status") ? one("status") : undefined;
      const allowedFields = new Set(["kind", "region", "status", "profile", "inputs", "lifecycle", "fallback", "limits", "accessibility", "requires"]);
      for (const field of fields.keys()) if (!allowedFields.has(field)) {
        this.report("MYL7002", `Unknown attachment contract field \`${field}\`.`, name.span);
      }
      const inputs = inputTokens.map((token) => token.value as PresentationAttachmentInput);
      const lifecycle = lifecycleTokens.map((token) => token.value as PresentationAttachmentLifecycle);
      const fallback = fallbackTokens.map((token) => token.value as PresentationAttachmentFallback);
      const end = resources[1] ?? accessibility;
      attachments.push({
        name: name.value,
        kind: kind.value as "decorative-canvas",
        region: region.value,
        ...(status ? { status: status.value } : {}),
        profile: profile.value,
        inputs,
        lifecycle,
        fallback,
        limitsProfile: limits.value,
        accessibility: accessibility.value as "hidden",
        resourceProfile: resources[1]?.value ?? "",
        nameSpan: name.span,
        regionSpan: region.span,
        profileSpan: profile.span,
        limitsSpan: limits.span,
        resourcesSpan: resources[1]?.span ?? name.span,
        span: this.spanFrom(attachment ?? name, end),
      });
    }
    this.expect("dedent", "MYL7001", "Expected the presentation block to dedent.");
    if (attachments.length === 0) this.report("MYL7001", "A presentation block must declare at least one attachment.", start.span);
    return attachments;
  }

  private parseIntegrationOperation(): IntegrationDeclaration["operations"][number] {
      const start = this.peek();
      const verbTokens: Token[] = [];
      const consumeWord = (word: string): boolean => {
        if (!this.isIdentifier(word)) return false;
        verbTokens.push(this.consume());
        return true;
      };
      let verb: IntegrationDomainVerb | undefined;
      if (consumeWord("load")) verb = "load";
      else if (consumeWord("save")) verb = "save";
      else if (consumeWord("remember")) verb = "remember";
      else if (consumeWord("forget")) verb = "forget";
      else if (consumeWord("pay")) verb = "pay";
      else if (consumeWord("submit")) verb = "submit";
      else if (consumeWord("go") && consumeWord("to")) verb = "go to";
      else if (consumeWord("sign") && consumeWord("in")) verb = "sign in";
      else if (verbTokens.length === 1 && verbTokens[0]?.value === "sign" && consumeWord("out")) verb = "sign out";
      else if (consumeWord("choose") && consumeWord("a")) {
        if (consumeWord("file")) verb = "choose a file";
        else if (consumeWord("document")) verb = "choose a document";
      } else if (consumeWord("record") && consumeWord("analytics")) verb = "record analytics";
      if (!verb) {
        this.report("MYL6012", "Expected a closed RFC 0005 integration domain verb.", start.span);
        this.recoverLine();
        return {
          verb: "load",
          name: start.value,
          inputType: { kind: "record", fields: [], span: start.span },
          resultType: { kind: "record", fields: [], span: start.span },
          failures: [],
          safeToRetry: false,
          verbSpan: start.span,
          nameSpan: start.span,
          inputSpan: start.span,
          resultSpan: start.span,
          span: start.span,
        };
      }
      const name = this.expect("identifier", "MYL6012", "Expected a nominal integration operation name.") ?? start;
      if (!this.expectBlockStart("MYL6012", "Expected an indented integration operation body.")) {
        return {
          verb,
          name: name.value,
          inputType: { kind: "record", fields: [], span: name.span },
          resultType: { kind: "record", fields: [], span: name.span },
          failures: [],
          safeToRetry: false,
          verbSpan: this.spanFrom(verbTokens[0] ?? start, verbTokens.at(-1) ?? start),
          nameSpan: name.span,
          inputSpan: name.span,
          resultSpan: name.span,
          span: this.spanFrom(start, name),
        };
      }
      const accepts = this.expectIdentifier("accepts", "MYL6013", "An integration operation must begin with `accepts <type>`.");
      const inputType = this.parseType();
      this.finishLine();
      const returns = this.expectIdentifier("returns", "MYL6013", "Expected `returns <type>` after integration input.");
      const resultType = this.parseType();
      this.finishLine();
      const failures: IntegrationDeclaration["operations"][number]["failures"] = [];
      let safeToRetry = false;
      let end: Token | TypeNode = resultType;
      while (!this.at("dedent") && !this.at("eof")) {
        if (this.isIdentifier("may")) {
          const failureStart = this.consume();
          this.expectIdentifier("be", "MYL6014", "Expected `be` after `may`.");
          const failureName = this.expect("identifier", "MYL6014", "Expected a closed failure-case name.") ?? failureStart;
          let payloadType: TypeNode | undefined;
          if (!this.at("newline") && !this.isIdentifier("retryable")) payloadType = this.parseType();
          const retryable = this.isIdentifier("retryable");
          end = retryable ? this.consume() : payloadType ?? failureName;
          failures.push({ name: failureName.value, payloadType, retryable, span: this.spanFrom(failureStart, end) });
          this.finishLine();
        } else if (this.isIdentifier("safe")) {
          const safe = this.consume();
          this.expectIdentifier("to", "MYL6015", "Expected `to retry` after `safe`.");
          end = this.expectIdentifier("retry", "MYL6015", "Expected `retry` after `safe to`.") ?? safe;
          if (safeToRetry) this.report("MYL6015", "`safe to retry` may appear at most once.", safe.span);
          safeToRetry = true;
          this.finishLine();
        } else {
          this.report("MYL6014", "Expected `may be <failure>` or `safe to retry` in an integration operation.", this.peek().span);
          this.recoverLine();
        }
      }
      this.expect("dedent", "MYL6012", "Expected the integration operation to dedent.");
      if (failures.length === 0) this.report("MYL6014", `Integration operation \`${name.value}\` must declare at least one closed failure case.`, name.span);
      return {
        verb,
        name: name.value,
        inputType,
        resultType,
        failures,
        safeToRetry,
        verbSpan: this.spanFrom(verbTokens[0] ?? start, verbTokens.at(-1) ?? start),
        nameSpan: name.span,
        inputSpan: this.spanFrom(accepts ?? inputType, inputType),
        resultSpan: this.spanFrom(returns ?? resultType, resultType),
        span: this.spanFrom(start, end),
      };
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
        capabilityRequirements: [],
        information: [],
        state: [],
        derived: [],
        structure: [],
        actions: [],
        invariants: [],
        rules: [],
        accessibility: undefined,
        span: this.spanFrom(start, name),
      };
    }
    const inputs: ComponentInputDeclaration[] = [];
    const slots: SlotDeclaration[] = [];
    const events: EventDeclaration[] = [];
    const capabilityRequirements: CapabilityRequirement[] = [];
    const information: InformationDeclaration[] = [];
    const state: StateDeclaration[] = [];
    const derived: DerivedDeclaration[] = [];
    const structure: StructuralNode[] = [];
    const actions: ActionDeclaration[] = [];
    const invariants: InvariantDeclaration[] = [];
    const rules: ProductRuleDeclaration[] = [];
    let accessibility: AccessibilityDeclaration | undefined;
    const responsive: ResponsiveBreakpoint[] = [];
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
        case "capabilities": capabilityRequirements.push(...this.parseCapabilities("require")); break;
        case "information":
          if (this.languageVersion === "0.6" || this.languageVersion === "0.7" || this.languageVersion === "0.8") information.push(...this.parseInformation());
          else {
            this.report("MYL1104", "Unknown component declaration `information`.", keyword.span);
            this.recoverLine();
          }
          break;
        case "state": state.push(...this.parseState()); break;
        case "derived": derived.push(...this.parseDerived()); break;
        case "structure": structure.push(...this.parseStructure()); break;
        case "behavior": actions.push(...this.parseBehavior()); break;
        case "invariant": invariants.push(this.parseInvariant()); break;
        case "rules":
          if (this.languageVersion === "0.6" || this.languageVersion === "0.7" || this.languageVersion === "0.8") rules.push(...this.parseRules());
          else {
            this.report("MYL1104", "Unknown component declaration `rules`.", keyword.span);
            this.recoverLine();
          }
          break;
        case "accessibility": accessibility = this.parseAccessibility(); break;
        case "responsive":
          if (this.languageVersion !== "0.8") this.report("MYL3018", "Component responsive declarations require languageVersion 0.8.", keyword.span);
          responsive.push(...this.parseResponsive());
          break;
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
      capabilityRequirements,
      information,
      state,
      derived,
      structure,
      actions,
      invariants,
      rules,
      accessibility,
      ...(this.languageVersion === "0.8" ? { responsive } : {}),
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
    const identity = this.parseIntentId();
    this.finishLine();
    return { id: identity.authoredId ?? `soft-${++this.softIntentCount}`, ...identity, kind: "feel", prompt: prompt?.value ?? "", span: this.spanFrom(start, identity.idSpan ? { span: identity.idSpan } : prompt ?? start) };
  }

  private parsePrefer(): SoftIntent {
    const start = this.consume();
    const subject = this.expect("identifier", "MYL1111", "Expected a preference subject, such as `typography`.");
    const prompt = this.expect("string", "MYL1112", "Expected a quoted preference description.");
    const identity = this.parseIntentId();
    this.finishLine();
    return {
      id: identity.authoredId ?? `soft-${++this.softIntentCount}`,
      ...identity,
      kind: "prefer",
      subject: subject?.value,
      prompt: prompt?.value ?? "",
      span: this.spanFrom(start, identity.idSpan ? { span: identity.idSpan } : prompt ?? subject ?? start),
    };
  }

  private parseIntentId(): { authoredId?: string; idSpan?: SourceSpan } {
    if (!this.isIdentifier("id")) return {};
    this.consume();
    const id = this.at("boolean") ? this.consume()
      : this.expect("identifier", "MYL2201", "Expected an authored intent ID: ASCII letter followed by up to 63 letters, digits, underscores or hyphens.");
    if (!id) return {};
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(id.value)) {
      this.report("MYL2201", "Invalid authored intent ID; structural/path/ordinal inference is not supported.", id.span);
    }
    return { authoredId: id.value, idSpan: id.span };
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
      const capabilities: ComponentUse["capabilities"] = [];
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
          } else if (this.isIdentifier("capability")) {
            const capabilityStart = this.consume();
            const requirement = this.expect("identifier", "MYL5003", "Expected a component capability requirement name.") ?? capabilityStart;
            this.expect("equals", "MYL5003", "Expected `=` before the forwarded capability reference.");
            const capability = this.expect("identifier", "MYL5003", "Expected a caller capability reference.") ?? requirement;
            capabilities.push({
              requirement: requirement.value,
              capability: capability.value,
              span: this.spanFrom(capabilityStart, capability),
            });
            this.finishLine();
          } else {
            this.report("MYL4004", "Expected `input`, `on`, `slot`, or `capability` in a component use.", this.peek().span);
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
        capabilities,
        slots,
        children: slots.flatMap((slot) => slot.children),
        span: this.spanFrom(start, slots.at(-1) ?? capabilities.at(-1) ?? handlers.at(-1) ?? inputs.at(-1) ?? id),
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

  private parseInformation(): InformationDeclaration[] {
    this.consume();
    if (!this.expectBlockStart("MYL6001", "Expected an indented block after `information`.")) return [];
    const declarations: InformationDeclaration[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      const name = this.expect("identifier", "MYL6002", "Expected an information name.") ?? this.peek();
      this.expect("colon", "MYL6002", "Expected `:` after the information name.");
      const category = this.expect("identifier", "MYL6002", "Expected an information category.") ?? name;
      if (category.value === "status") {
        const statusType = this.expect("identifier", "MYL6003", "Expected a status type name.") ?? category;
        this.expect("equals", "MYL6003", "Expected `=` before the closed status cases.");
        const cases: Extract<InformationDeclaration, { kind: "status" }>["cases"] = [];
        const seen = new Set<string>();
        const appendCase = (): boolean => {
          const statusCase = this.expect("identifier", "MYL6003", "Expected a status case identifier.");
          if (!statusCase) return false;
          if (seen.has(statusCase.value)) {
            this.report("MYL6004", `Duplicate status case \`${statusCase.value}\`.`, statusCase.span);
          }
          seen.add(statusCase.value);
          cases.push({ name: statusCase.value, canonicalValue: statusCase.value, span: statusCase.span });
          return true;
        };
        appendCase();
        while (this.at("pipe")) {
          this.consume();
          if (!appendCase()) break;
        }
        if (cases.length < 2) {
          this.report("MYL6003", "A status declaration must contain at least two cases separated by `|`.", cases[0]?.span ?? statusType.span);
        }
        const end = cases.at(-1) ?? statusType;
        declarations.push({
          kind: "status",
          name: name.value,
          statusType: statusType.value,
          representation: "canonical-string",
          initialCase: cases[0]?.name ?? "",
          cases,
          categorySpan: category.span,
          statusTypeSpan: statusType.span,
          span: this.spanFrom(name, end),
        });
      } else {
        if (!["information", "remembered", "temporary", "derived"].includes(category.value)) {
          this.report("MYL6002", `Unknown information category \`${category.value}\`.`, category.span);
        }
        const valueType = this.parseType();
        this.expect("equals", "MYL6002", "Expected `=` before the information value.");
        const value = this.parseExpression();
        declarations.push({
          kind: "value",
          name: name.value,
          category: category.value as Extract<InformationDeclaration, { kind: "value" }>["category"],
          valueType,
          value,
          categorySpan: category.span,
          span: this.spanFrom(name, value),
        });
      }
      this.finishLine();
    }
    this.expect("dedent", "MYL6001", "Expected `information` to dedent.");
    if (declarations.length === 0) this.report("MYL6001", "An information block must declare at least one value.", this.previous()?.span ?? this.peek().span);
    return declarations;
  }

  private rejectDeferredProductBlock(keyword: Token): void {
    this.report(
      "MYL6007",
      `RFC 0005 \`${keyword.value}\` syntax is assigned to a later 0.6 implementation layer.`,
      keyword.span,
    );
    this.recoverLine();
    if (this.at("indent")) this.skipIndentedRegion();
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
      const multiline = this.at("newline");
      if (multiline) {
        this.consume();
        this.expect("indent", "MYL1133", "Expected indented record fields.");
      }
      while (!this.at("right-brace") && !this.at("newline") && !this.at("eof")) {
        const name = this.expect("identifier", "MYL1133", "Expected a record field name.") ?? this.peek();
        this.expect("colon", "MYL1133", "Expected `:` after the record field name.");
        const fieldType = this.parseType();
        fields.push({ name: name.value, type: fieldType, span: this.spanFrom(name, fieldType) });
        if (multiline) {
          if (this.at("comma")) this.consume();
          this.finishLine();
          if (this.at("dedent")) break;
        } else {
          if (!this.at("comma")) break;
          this.consume();
        }
      }
      if (multiline) this.expect("dedent", "MYL1133", "Expected record fields to dedent.");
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
      const steps = this.parseActionSteps();
      const operations = steps.filter((step): step is ActionOperation => step.kind === "set" || step.kind === "toggle");
      const emissions = steps
        .filter((step): step is Extract<ActionStep, { kind: "emit" }> => step.kind === "emit")
        .map(({ event, value, span }) => ({ event, value, span }));
      this.expect("dedent", "MYL1149", "Expected the action body to dedent.");
      actions.push({
        name: name?.value ?? "missing",
        parameter,
        guard,
        operations,
        emissions,
        steps,
        span: this.spanFrom(start, steps.at(-1) ?? guard ?? name ?? start),
      });
    }
    this.expect("dedent", "MYL1150", "Expected `behavior` to dedent.");
    return actions;
  }

  private parseActionSteps(): ActionStep[] {
    const steps: ActionStep[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      this.skipNewlines();
      if (this.at("dedent") || this.at("eof")) break;
      if (this.isIdentifier("await")) {
        steps.push(this.parseAwait());
        continue;
      }
      if (
        (this.languageVersion === "0.6" || this.languageVersion === "0.7" || this.languageVersion === "0.8")
        && ["load", "save", "remember", "forget", "go", "sign", "choose", "pay", "submit", "record"].includes(this.peek().value)
      ) {
        steps.push(this.parseProductOperation());
        continue;
      }
      const operation = this.expect("identifier", "MYL1144", "Expected an action step.") ?? this.peek();
      if (operation.value === "copy") {
        if (this.languageVersion !== "0.6" && this.languageVersion !== "0.7" && this.languageVersion !== "0.8") {
          this.report("MYL3018", "Clipboard actions require languageVersion 0.6.", operation.span);
        }
        const value = this.parseExpression();
        steps.push({ kind: "copy", value, span: this.spanFrom(operation, value) });
        this.finishLine();
        continue;
      }
      if (operation.value === "cancel") {
        const action = this.expect("identifier", "MYL5015", "Expected an action name after `cancel`.") ?? operation;
        this.expect("dot", "MYL5015", "Expected `.` between the action and await-site names.");
        const site = this.expect("identifier", "MYL5015", "Expected an await-site name.") ?? action;
        steps.push({ kind: "cancel", action: action.value, site: site.value, span: this.spanFrom(operation, site) });
        this.finishLine();
        continue;
      }
      const state = this.expect("identifier", "MYL1145", "Expected a state or event name.");
      if (operation.value === "emit") {
        let value: Expression | undefined;
        if (this.at("equals")) {
          this.consume();
          value = this.parseExpression();
        }
        steps.push({
          kind: "emit",
          event: state?.value ?? "missing",
          value,
          span: this.spanFrom(operation, value ?? state ?? operation),
        });
      } else if (operation.value === "set") {
        this.expect("equals", "MYL1146", "Expected `=` in a set operation.");
        const value = this.parseExpression();
        steps.push({ kind: "set", state: state?.value ?? "missing", value, span: this.spanFrom(operation, value) });
      } else {
        if (operation.value !== "toggle") this.report("MYL1148", `Unknown behavior operation \`${operation.value}\`.`, operation.span);
        steps.push({ kind: "toggle", state: state?.value ?? "missing", span: this.spanFrom(operation, state ?? operation) });
      }
      this.finishLine();
    }
    return steps;
  }

  private parseProductOperation(): AwaitOperation {
    const start = this.peek();
    const verbTokens: Token[] = [];
    const word = (value: string): Token => {
      const token = this.expectIdentifier(value, "MYL6021", `Expected \`${value}\` in the product operation.`) ?? this.peek();
      verbTokens.push(token);
      return token;
    };
    let verb: IntegrationDomainVerb;
    let operation: Token;
    let integration: Token;
    let input: Expression;

    if (this.isIdentifier("load")) {
      word("load");
      verb = "load";
      operation = this.expect("identifier", "MYL6021", "Expected the declared load operation name.") ?? start;
      this.expectIdentifier("from", "MYL6021", "Expected `from <integration>` after the load operation.");
      integration = this.expect("identifier", "MYL6021", "Expected a declared integration name.") ?? operation;
      this.expectIdentifier("using", "MYL6021", "Expected `using <input>` after the integration.");
      input = this.parseExpression();
    } else if (this.isIdentifier("save")) {
      word("save");
      verb = "save";
      operation = this.expect("identifier", "MYL6021", "Expected the declared save operation name.") ?? start;
      this.expectIdentifier("in", "MYL6021", "Expected `in <integration>` after the save operation.");
      integration = this.expect("identifier", "MYL6021", "Expected a declared integration name.") ?? operation;
      this.expectIdentifier("using", "MYL6021", "Expected `using <input>` after the integration.");
      input = this.parseExpression();
    } else if (this.isIdentifier("remember") || this.isIdentifier("forget")) {
      const verbToken = this.consume();
      verbTokens.push(verbToken);
      verb = verbToken.value as "remember" | "forget";
      input = this.parseExpression();
      this.expectIdentifier(verb === "remember" ? "in" : "from", "MYL6021", `Expected \`${verb === "remember" ? "in" : "from"} <integration>\`.`);
      integration = this.expect("identifier", "MYL6021", "Expected a declared integration name.") ?? verbToken;
      operation = integration;
    } else if (this.isIdentifier("go")) {
      word("go");
      word("to");
      verb = "go to";
      integration = this.expect("identifier", "MYL6021", "Expected a declared navigation integration name.") ?? start;
      operation = integration;
      this.expectIdentifier("using", "MYL6021", "Expected `using <input>` after the navigation integration.");
      input = this.parseExpression();
    } else if (this.isIdentifier("sign")) {
      word("sign");
      const direction = this.expect("identifier", "MYL6021", "Expected `in` or `out` after `sign`.") ?? start;
      verbTokens.push(direction);
      if (!["in", "out"].includes(direction.value)) this.report("MYL6021", "Expected `sign in` or `sign out`.", direction.span);
      verb = direction.value === "out" ? "sign out" : "sign in";
      this.expectIdentifier("with", "MYL6021", "Expected `with <integration>` after the sign operation.");
      integration = this.expect("identifier", "MYL6021", "Expected a declared authentication integration name.") ?? direction;
      operation = integration;
      input = { kind: "record", fields: [], span: integration.span };
    } else if (this.isIdentifier("choose")) {
      word("choose");
      word("a");
      const kind = this.expect("identifier", "MYL6021", "Expected `file` or `document`.") ?? start;
      verbTokens.push(kind);
      if (!["file", "document"].includes(kind.value)) this.report("MYL6021", "Expected `choose a file` or `choose a document`.", kind.span);
      verb = kind.value === "document" ? "choose a document" : "choose a file";
      this.expectIdentifier("from", "MYL6021", "Expected `from <integration>` after the choose operation.");
      integration = this.expect("identifier", "MYL6021", "Expected a declared files integration name.") ?? kind;
      operation = integration;
      input = { kind: "record", fields: [], span: integration.span };
    } else if (this.isIdentifier("pay")) {
      word("pay");
      verb = "pay";
      input = this.parseExpression();
      this.expectIdentifier("with", "MYL6021", "Expected `with <integration>` after the payment input.");
      integration = this.expect("identifier", "MYL6021", "Expected a declared payment integration name.") ?? start;
      operation = integration;
    } else if (this.isIdentifier("submit")) {
      word("submit");
      verb = "submit";
      input = this.parseExpression();
      this.expectIdentifier("through", "MYL6021", "Expected `through <integration>` after the submission input.");
      integration = this.expect("identifier", "MYL6021", "Expected a declared form integration name.") ?? start;
      operation = integration;
    } else {
      word("record");
      word("analytics");
      verb = "record analytics";
      operation = this.expect("identifier", "MYL6021", "Expected the declared analytics operation name.") ?? start;
      this.expectIdentifier("using", "MYL6021", "Expected `using <input>` after the analytics operation.");
      input = this.parseExpression();
      integration = operation;
    }

    const callEnd = input.span.end.offset > integration.span.end.offset ? input : integration;
    if (!this.expectBlockStart("MYL6022", "Expected an indented product operation policy and outcome block.")) {
      return {
        kind: "await",
        site: this.productSite(verb, operation.value, start),
        capability: integration.value,
        operation: operation.value,
        input,
        product: {
          verb,
          successWord: productSuccessWord(verb),
          integration: integration.value,
          operation: operation.value,
          callSpan: this.spanFrom(start, callEnd),
          verbSpan: this.spanFrom(verbTokens[0] ?? start, verbTokens.at(-1) ?? start),
          integrationSpan: integration.span,
          operationSpan: operation.span,
          inputSpan: input.span,
          policySpan: start.span,
          successSpan: start.span,
          successBindingSpan: undefined,
          failureSpans: [],
          cancelledSpan: start.span,
        },
        span: this.spanFrom(start, callEnd),
      };
    }

    let policy: AwaitOperation["policy"];
    let waiting: OutcomeActionBlock | undefined;
    let success: NonNullable<AwaitOperation["outcome"]>["success"] | undefined;
    const failures: NonNullable<AwaitOperation["outcome"]>["failure"]["cases"] = [];
    const failureRetries = new Map<string, {
      max: number;
      backoff: NonNullable<AwaitOperation["timeout"]>;
      span: SourceSpan;
    }>();
    let timeout: AwaitOperation["timeout"];
    let cancelled: NonNullable<AwaitOperation["outcome"]>["cancelled"] | undefined;
    const failureSpans: NonNullable<AwaitOperation["product"]>["failureSpans"] = [];
    let stage = 0;

    while (!this.at("dedent") && !this.at("eof")) {
      this.skipNewlines();
      if (this.at("dedent") || this.at("eof")) break;
      if (this.isIdentifier("keep")) {
        const policyStart = this.consume();
        if (policy || stage > 0) this.report("MYL6023", "The product concurrency policy must appear exactly once and first.", policyStart.span);
        stage = Math.max(stage, 1);
        if (this.isIdentifier("only")) {
          this.consume();
          const newest = this.expectIdentifier("newest", "MYL6023", "Expected `keep only newest`.") ?? policyStart;
          policy = { kind: "latest", span: this.spanFrom(policyStart, newest) };
        } else {
          this.expectIdentifier("each", "MYL6023", "Expected `keep only newest` or `keep each by <key>`.");
          this.expectIdentifier("by", "MYL6023", "Expected `by` before the keyed ownership expression.");
          const key = this.parseExpression();
          policy = { kind: "all", key, span: this.spanFrom(policyStart, key) };
        }
        this.finishLine();
      } else if (this.isIdentifier("while")) {
        const waitingStart = this.consume();
        this.expectIdentifier("waiting", "MYL6024", "Expected `while waiting`.");
        if (waiting || stage > 1) this.report("MYL6024", "`while waiting` may appear at most once before outcomes.", waitingStart.span);
        stage = Math.max(stage, 2);
        waiting = this.parseOutcomeActionBlock(waitingStart, "waiting");
      } else if (this.isIdentifier("when")) {
        const branch = this.consume();
        const outcome = this.expect("identifier", "MYL6025", "Expected a declared success, failure, or `cancelled` outcome.") ?? branch;
        if (outcome.value === "cancelled") {
          if (cancelled) this.report("MYL6025", "Duplicate cancellation branch.", branch.span);
          stage = 5;
          cancelled = this.parseOutcomeActionBlock(branch, "cancelled");
          continue;
        }
        if (stage >= 4) this.report("MYL6025", "Outcome branches must precede `stop after` and `when cancelled`.", branch.span);
        stage = Math.max(stage, 3);
        let bindingToken: Token | undefined;
        if (this.at("identifier")) bindingToken = this.consume();
        const block = this.parseProductOutcomeBlock(branch, outcome.value);
        if (outcome.value === productSuccessWord(verb)) {
          if (success) this.report("MYL6025", "Duplicate product success branch.", branch.span);
          success = { ...block, binding: bindingToken?.value ?? "" };
        } else {
          failures.push({ name: outcome.value, binding: bindingToken?.value, steps: block.steps, span: block.span });
          failureSpans.push({
            name: outcome.value,
            branchSpan: block.span,
            bindingSpan: bindingToken?.span,
            retrySpan: block.retry?.span,
            retryMax: block.retry?.max,
            retryBackoff: block.retry?.backoff,
          });
          if (block.retry) failureRetries.set(outcome.value, block.retry);
        }
      } else if (this.isIdentifier("stop")) {
        const timeoutStart = this.consume();
        this.expectIdentifier("after", "MYL6026", "Expected `stop after <duration>`.");
        if (timeout || stage > 3) this.report("MYL6026", "`stop after` may appear at most once after failure outcomes and before cancellation.", timeoutStart.span);
        stage = 4;
        timeout = this.parseDuration(timeoutStart);
        this.finishLine();
      } else {
        this.report("MYL6022", "Expected product concurrency, waiting, outcome, timeout, or cancellation syntax.", this.peek().span);
        this.recoverLine();
      }
    }
    this.expect("dedent", "MYL6022", "Expected the product operation to dedent.");
    if (!policy) this.report("MYL6023", "Product calls require exactly one concurrency policy.", start.span);
    if (!success) this.report("MYL6025", `Product call is missing its single \`when ${productSuccessWord(verb)}\` success branch.`, start.span);
    if (failures.length === 0) this.report("MYL6025", "Product call must handle every declared failure exactly once.", start.span);
    if (!cancelled) this.report("MYL6025", "Product call is missing its single `when cancelled` branch.", start.span);

    const retries = failureSpans.filter((branch) => branch.retrySpan);
    const retry = retries.length === 0 ? undefined : {
      kind: "bounded" as const,
      max: failureRetries.get(retries[0]!.name)!.max,
      backoff: failureRetries.get(retries[0]!.name)!.backoff,
      failures: retries.map((branch) => branch.name),
      span: retries.length === 1
        ? retries[0]!.retrySpan!
        : { start: retries[0]!.retrySpan!.start, end: retries.at(-1)!.retrySpan!.end },
    };
    const empty = { steps: [], span: start.span };
    const outcome = {
      success: success ?? { ...empty, binding: "" },
      failure: {
        cases: failures,
        span: failures.length
          ? { start: failures[0]!.span.start, end: failures.at(-1)!.span.end }
          : start.span,
      },
      cancelled: cancelled ?? empty,
      span: {
        start: (success?.span ?? failures[0]?.span ?? cancelled?.span ?? start.span).start,
        end: (cancelled?.span ?? failures.at(-1)?.span ?? success?.span ?? start.span).end,
      },
    };
    const product = {
      verb,
      successWord: productSuccessWord(verb),
      integration: integration.value,
      operation: operation.value,
      callSpan: this.spanFrom(start, callEnd),
      verbSpan: this.spanFrom(verbTokens[0] ?? start, verbTokens.at(-1) ?? start),
      integrationSpan: integration.span,
      operationSpan: operation.span,
      inputSpan: input.span,
      waiting,
      policySpan: policy?.span ?? start.span,
      timeoutSpan: timeout?.span,
      successSpan: success?.span ?? start.span,
      successBindingSpan: success && success.binding ? this.tokens.find((token) =>
        token.kind === "identifier"
        && token.value === success.binding
        && token.span.start.offset >= success.span.start.offset
        && token.span.end.offset <= success.span.end.offset)?.span : undefined,
      failureSpans,
      cancelledSpan: cancelled?.span ?? start.span,
    };
    return {
      kind: "await",
      site: this.productSite(verb, operation.value, start),
      capability: integration.value,
      operation: operation.value,
      input,
      policy,
      timeout,
      retry,
      outcome,
      product,
      span: { start: start.span.start, end: (cancelled ?? timeout ?? failures.at(-1) ?? success ?? policy ?? callEnd).span.end },
    };
  }

  private parseProductOutcomeBlock(start: Token, name: string): OutcomeActionBlock & {
    retry?: { max: number; backoff: NonNullable<AwaitOperation["timeout"]>; span: SourceSpan };
  } {
    if (!this.expectBlockStart("MYL6025", `Expected an indented \`${name}\` outcome branch.`)) {
      return { steps: [], span: start.span };
    }
    let retry: { max: number; backoff: NonNullable<AwaitOperation["timeout"]>; span: SourceSpan } | undefined;
    if (this.isIdentifier("retry")) {
      const retryStart = this.consume();
      this.expectIdentifier("up", "MYL6027", "Expected `retry up to <n> times waiting <duration>`.");
      this.expectIdentifier("to", "MYL6027", "Expected `retry up to <n> times waiting <duration>`.");
      const max = this.expect("number", "MYL6027", "Expected a positive integer retry bound.") ?? retryStart;
      this.expectIdentifier("times", "MYL6027", "Expected `times` after the retry bound.");
      this.expectIdentifier("waiting", "MYL6027", "Expected `waiting` before the deterministic backoff.");
      const backoff = this.parseDuration(this.peek());
      if (!/^[1-9][0-9]*$/u.test(max.value)) this.report("MYL6027", "Retry bounds must be positive integers.", max.span);
      retry = { max: Number(max.value), backoff, span: this.spanFrom(retryStart, backoff) };
      this.finishLine();
    }
    const steps = this.parseActionSteps();
    this.expect("dedent", "MYL6025", `Expected the \`${name}\` outcome branch to dedent.`);
    return { steps, retry, span: this.spanFrom(start, steps.at(-1) ?? retry ?? start) };
  }

  private productSite(verb: IntegrationDomainVerb, operation: string, start: Token): string {
    return `product_${verb.replaceAll(" ", "_")}_${operation}_${start.span.start.offset}`;
  }

  private parseAwait(): AwaitOperation {
    const start = this.consume();
    const site = this.expect("identifier", "MYL5008", "Expected a unique await-site name.") ?? start;
    this.expect("equals", "MYL5008", "Expected `=` after the await-site name.");
    const capability = this.expect("identifier", "MYL5004", "Expected a capability reference.") ?? site;
    this.expect("dot", "MYL5007", "Expected `.` before the effect operation name.");
    const operation = this.expect("identifier", "MYL5007", "Expected an effect operation name.") ?? capability;
    this.expect("left-paren", "MYL5008", "Expected `(` before the effect input.");
    const input = this.parseExpression();
    this.expect("right-paren", "MYL5008", "Expected `)` after the effect input.");
    if (!this.expectBlockStart("MYL5008", "Expected an indented await policy and outcome block.")) {
      return { kind: "await", site: site.value, capability: capability.value, operation: operation.value, input, span: this.spanFrom(start, input) };
    }
    let policy: AwaitOperation["policy"];
    let timeout: AwaitOperation["timeout"];
    let retry: AwaitOperation["retry"];
    let outcome: AwaitOperation["outcome"];
    let stage = 0;
    while (!this.at("dedent") && !this.at("eof")) {
      if (this.isIdentifier("policy")) {
        const policyStart = this.consume();
        if (policy || stage > 0) this.report("MYL5011", "The concurrency policy must appear exactly once and first in an await site.", policyStart.span);
        stage = Math.max(stage, 1);
        const kind = this.expect("identifier", "MYL5011", "Expected `latest` or `all`.") ?? policyStart;
        let key: Expression | undefined;
        if (kind.value === "all") {
          this.expectIdentifier("key", "MYL5011", "Expected `key` after `policy all`.");
          key = this.parseExpression();
        } else if (kind.value !== "latest") {
          this.report("MYL5011", `Unknown concurrency policy \`${kind.value}\`.`, kind.span);
        }
        policy = { kind: kind.value as "latest" | "all", key, span: this.spanFrom(policyStart, key ?? kind) };
        this.finishLine();
      } else if (this.isIdentifier("timeout")) {
        const timeoutStart = this.consume();
        if (timeout || stage > 1) this.report("MYL5012", "Timeout must appear at most once before retry and outcome.", timeoutStart.span);
        stage = Math.max(stage, 2);
        timeout = this.parseDuration(timeoutStart);
        this.finishLine();
      } else if (this.isIdentifier("retry")) {
        if (retry || stage > 2) this.report("MYL5012", "Retry must appear at most once before the outcome block.", this.peek().span);
        stage = Math.max(stage, 3);
        retry = this.parseRetry();
      } else if (this.isIdentifier("outcome")) {
        if (outcome) this.report("MYL5009", "An await site must contain exactly one outcome block.", this.peek().span);
        stage = 4;
        outcome = this.parseOutcome();
      } else {
        this.report("MYL5008", "Expected `policy`, `timeout`, `retry`, or `outcome` in an await site.", this.peek().span);
        this.recoverLine();
      }
    }
    this.expect("dedent", "MYL5008", "Expected the await site to dedent.");
    return {
      kind: "await",
      site: site.value,
      capability: capability.value,
      operation: operation.value,
      input,
      policy,
      timeout,
      retry,
      outcome,
      span: this.spanFrom(start, outcome ?? retry ?? timeout ?? policy ?? input),
    };
  }

  private parseDuration(start: Token): NonNullable<AwaitOperation["timeout"]> {
    const value = this.expect("number", "MYL5012", "Expected a positive integer duration.") ?? start;
    const unit = this.expect("identifier", "MYL5012", "Expected duration unit `ms` or `s`.") ?? value;
    if (!/^[1-9][0-9]*$/u.test(value.value) || !["ms", "s"].includes(unit.value)) {
      this.report("MYL5012", "Durations must be positive integer literals ending in `ms` or `s`.", this.spanFrom(value, unit));
    }
    return { value: Number(value.value), unit: unit.value as "ms" | "s", span: this.spanFrom(start, unit) };
  }

  private parseRetry(): NonNullable<AwaitOperation["retry"]> {
    const start = this.consume();
    if (this.isIdentifier("none")) {
      const end = this.consume();
      this.finishLine();
      return { kind: "none", failures: [], span: this.spanFrom(start, end) };
    }
    this.expectIdentifier("max", "MYL5012", "Expected `none` or `max` after `retry`.");
    const max = this.expect("number", "MYL5012", "Expected a positive integer retry bound.") ?? start;
    this.expectIdentifier("backoff", "MYL5012", "Expected `backoff` after the retry bound.");
    const backoffStart = this.peek();
    const backoff = this.parseDuration(backoffStart);
    this.expectIdentifier("on", "MYL5012", "Expected `on` before retryable failure names.");
    this.expect("left-bracket", "MYL5012", "Expected `[` before retryable failure names.");
    const failures: string[] = [];
    while (!this.at("right-bracket") && !this.at("newline") && !this.at("eof")) {
      failures.push((this.expect("identifier", "MYL5012", "Expected a retryable failure name.") ?? this.peek()).value);
      if (!this.at("comma")) break;
      this.consume();
    }
    const end = this.expect("right-bracket", "MYL5012", "Expected `]` after retryable failure names.") ?? backoff;
    if (!/^[1-9][0-9]*$/u.test(max.value) || failures.length === 0) {
      this.report("MYL5012", "Retry bounds must be positive integers and name at least one failure.", this.spanFrom(max, end));
    }
    this.finishLine();
    return { kind: "bounded", max: Number(max.value), backoff, failures, span: this.spanFrom(start, end) };
  }

  private parseOutcome(): NonNullable<AwaitOperation["outcome"]> {
    const start = this.consume();
    if (!this.expectBlockStart("MYL5009", "Expected an indented outcome block.")) {
      const empty = { steps: [], span: start.span };
      return {
        success: { ...empty, binding: "missing" },
        failure: { cases: [], span: start.span },
        cancelled: empty,
        span: start.span,
      };
    }
    let success: NonNullable<AwaitOperation["outcome"]>["success"] | undefined;
    let failure: NonNullable<AwaitOperation["outcome"]>["failure"] | undefined;
    let cancelled: NonNullable<AwaitOperation["outcome"]>["cancelled"] | undefined;
    while (!this.at("dedent") && !this.at("eof")) {
      if (this.isIdentifier("success")) {
        const branch = this.consume();
        if (success) this.report("MYL5009", "Duplicate success branch.", branch.span);
        const binding = this.expect("identifier", "MYL5009", "Expected a success binding.") ?? branch;
        const block = this.parseOutcomeActionBlock(branch, "success");
        success = { ...block, binding: binding.value };
      } else if (this.isIdentifier("failure")) {
        const branch = this.consume();
        if (failure) this.report("MYL5009", "Duplicate failure branch.", branch.span);
        failure = this.parseFailureBranch(branch);
      } else if (this.isIdentifier("cancelled")) {
        const branch = this.consume();
        if (cancelled) this.report("MYL5009", "Duplicate cancelled branch.", branch.span);
        cancelled = this.parseOutcomeActionBlock(branch, "cancelled");
      } else {
        this.report("MYL5009", "Expected `success`, `failure`, or `cancelled` in an outcome block.", this.peek().span);
        this.recoverLine();
      }
    }
    this.expect("dedent", "MYL5009", "Expected the outcome block to dedent.");
    if (!success) this.report("MYL5009", "Outcome block is missing its success branch.", start.span);
    if (!failure) this.report("MYL5009", "Outcome block is missing its failure branch.", start.span);
    if (!cancelled) this.report("MYL5009", "Outcome block is missing its cancelled branch.", start.span);
    const empty = { steps: [], span: start.span };
    return {
      success: success ?? { ...empty, binding: "missing" },
      failure: failure ?? { cases: [], span: start.span },
      cancelled: cancelled ?? empty,
      span: this.spanFrom(start, cancelled ?? failure ?? success ?? start),
    };
  }

  private parseOutcomeActionBlock(start: Token, name: string) {
    if (!this.expectBlockStart("MYL5009", `Expected an indented ${name} branch.`)) return { steps: [], span: start.span };
    const steps = this.parseActionSteps();
    this.expect("dedent", "MYL5009", `Expected the ${name} branch to dedent.`);
    return { steps, span: this.spanFrom(start, steps.at(-1) ?? start) };
  }

  private parseFailureBranch(start: Token): NonNullable<AwaitOperation["outcome"]>["failure"] {
    if (!this.expectBlockStart("MYL5009", "Expected an indented failure branch.")) return { cases: [], span: start.span };
    const cases: NonNullable<AwaitOperation["outcome"]>["failure"]["cases"] = [];
    let otherwise: NonNullable<AwaitOperation["outcome"]>["failure"]["otherwise"];
    let finallyBlock: NonNullable<AwaitOperation["outcome"]>["failure"]["finally"];
    while (!this.at("dedent") && !this.at("eof")) {
      if (this.isIdentifier("case")) {
        const caseStart = this.consume();
        if (otherwise || finallyBlock) this.report("MYL5010", "Failure cases must precede `otherwise` and `finally`.", caseStart.span);
        const name = this.expect("identifier", "MYL5010", "Expected a declared failure case name.") ?? caseStart;
        let binding: string | undefined;
        if (this.at("identifier")) binding = this.consume().value;
        const block = this.parseOutcomeActionBlock(caseStart, `failure case ${name.value}`);
        cases.push({ ...block, name: name.value, binding });
      } else if (this.isIdentifier("otherwise")) {
        const branch = this.consume();
        if (otherwise || finallyBlock) this.report("MYL5010", "Failure `otherwise` must appear at most once before `finally`.", branch.span);
        otherwise = this.parseOutcomeActionBlock(branch, "failure fallback");
      } else if (this.isIdentifier("finally")) {
        const branch = this.consume();
        if (finallyBlock) this.report("MYL5010", "Failure `finally` must appear at most once and last.", branch.span);
        finallyBlock = this.parseOutcomeActionBlock(branch, "failure finally");
      } else {
        this.report("MYL5010", "Expected `case`, `otherwise`, or `finally` in a failure branch.", this.peek().span);
        this.recoverLine();
      }
    }
    this.expect("dedent", "MYL5009", "Expected the failure branch to dedent.");
    if (cases.length === 0 && !otherwise) {
      this.report("MYL5010", "Failure handling requires declared cases or an explicit `otherwise` fallback.", start.span);
    }
    return {
      cases,
      otherwise,
      finally: finallyBlock,
      span: this.spanFrom(start, finallyBlock ?? otherwise ?? cases.at(-1) ?? start),
    };
  }

  private parseInvariant(): InvariantDeclaration {
    const start = this.consume();
    const description = this.expect("string", "MYL1151", "Expected an invariant description.");
    let invariantClass: InvariantDeclaration["class"];
    let action: string | undefined;
    let phase: string | undefined;
    if (this.isIdentifier("static") || this.isIdentifier("always")) invariantClass = this.consume().value as "static" | "always";
    else if (this.isIdentifier("after")) {
      invariantClass = "after";
      this.consume();
      action = this.expect("identifier", "MYL3015", "Expected an action name after `after`.")?.value;
      if (this.isIdentifier("phase")) {
        this.consume();
        const site = this.expect("identifier", "MYL5014", "Expected an await-site name after `phase`.") ?? this.peek();
        this.expect("dot", "MYL5014", "Expected `.` in a phase-qualified invariant.");
        const outcome = this.expect("identifier", "MYL5014", "Expected a phase name after the await site.") ?? site;
        phase = `${site.value}.${outcome.value}`;
      }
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
      phase,
      expression,
      legacyExpression,
      expressionSpan,
      span: this.spanFrom(start, expression ?? description ?? start),
    };
  }

  private parseRules(): ProductRuleDeclaration[] {
    const start = this.consume();
    if (!this.expectBlockStart("MYL6033", "Expected an indented product rules block.")) return [];
    const rules: ProductRuleDeclaration[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      this.skipNewlines();
      if (this.at("dedent") || this.at("eof")) break;
      const ruleStart = this.peek();
      if (this.isIdentifier("after")) {
        this.consume();
        const action = this.expect("identifier", "MYL6034", "Expected an action name after `after`.") ?? ruleStart;
        let phase: string | undefined;
        let targetEnd: Token = action;
        if (this.isIdentifier("phase")) {
          this.consume();
          const site = this.expect("identifier", "MYL6035", "Expected a named await site after `phase`.") ?? action;
          this.expect("dot", "MYL6035", "Expected `.` in a phase-qualified product rule.");
          const outcome = this.expect("identifier", "MYL6035", "Expected `start`, `success`, `failure`, `cancelled`, or `next`.") ?? site;
          if (!["start", "success", "failure", "cancelled", "next"].includes(outcome.value)) {
            this.report("MYL6035", `Unsupported async phase outcome \`${outcome.value}\`.`, outcome.span);
          }
          phase = `${site.value}.${outcome.value}`;
          targetEnd = outcome;
        }
        const assertions = this.parseProductAssertions("after");
        rules.push({
          id: `rule-${++this.productRuleCount}`,
          kind: "after",
          action: action.value,
          phase,
          assertions,
          span: this.spanFrom(ruleStart, assertions.at(-1) ?? targetEnd),
          targetSpan: this.spanFrom(action, targetEnd),
          assertionSpans: assertions.map((assertion) => assertion.span),
        });
        continue;
      }
      if (this.isIdentifier("while")) {
        this.consume();
        const condition = this.parseProductRuleExpression();
        const assertions = this.parseProductAssertions("while");
        rules.push({
          id: `rule-${++this.productRuleCount}`,
          kind: "while",
          condition,
          assertions,
          span: this.spanFrom(ruleStart, assertions.at(-1) ?? condition),
          conditionSpan: condition.span,
          assertionSpans: assertions.map((assertion) => assertion.span),
        });
        continue;
      }
      if (this.isIdentifier("cannot")) {
        this.consume();
        const action = this.expect("identifier", "MYL6034", "Expected an action name after `cannot`.") ?? ruleStart;
        this.expectIdentifier("unless", "MYL6036", "Expected `unless` in an action guard rule.");
        const condition = this.parseProductRuleExpression();
        this.finishLine();
        rules.push({
          id: `rule-${++this.productRuleCount}`,
          kind: "cannot",
          action: action.value,
          condition,
          assertions: [],
          span: this.spanFrom(ruleStart, condition),
          targetSpan: action.span,
          conditionSpan: condition.span,
          assertionSpans: [],
        });
        continue;
      }
      this.report(
        "MYL6033",
        "Expected bounded product rule `after`, `while`, or `cannot ... unless`; temporal and prose rules are unsupported.",
        ruleStart.span,
      );
      this.recoverLine();
      if (this.at("indent")) this.skipIndentedRegion();
    }
    this.expect("dedent", "MYL6033", "Expected the product rules block to dedent.");
    if (rules.length === 0) this.report("MYL6033", "A product rules block must contain at least one rule.", start.span);
    return rules;
  }

  private parseProductAssertions(kind: "after" | "while"): Expression[] {
    if (!this.expectBlockStart("MYL6037", `Expected indented assertions for the \`${kind}\` rule.`)) return [];
    const assertions: Expression[] = [];
    while (!this.at("dedent") && !this.at("eof")) {
      this.skipNewlines();
      if (this.at("dedent") || this.at("eof")) break;
      assertions.push(this.parseProductRuleExpression());
      this.finishLine();
      if (this.at("indent")) {
        this.report("MYL6037", "Product rule assertions are single pure expressions, not nested prose blocks.", this.peek().span);
        this.skipIndentedRegion();
      }
    }
    this.expect("dedent", "MYL6037", "Expected product rule assertions to dedent.");
    if (assertions.length === 0) this.report("MYL6037", "A product rule requires at least one executable assertion.", this.peek().span);
    return assertions;
  }

  private parseProductRuleExpression(): Expression {
    const previous = this.parsingProductRuleExpression;
    this.parsingProductRuleExpression = true;
    try {
      return this.parseExpression();
    } finally {
      this.parsingProductRuleExpression = previous;
    }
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
    if (this.isOperator("==") || this.isOperator("!=") || (this.parsingProductRuleExpression && this.at("equals"))) {
      const operator = this.consume();
      const right = this.parseComparison();
      expression = {
        kind: "binary",
        operator: operator.kind === "equals" ? "==" : operator.value as "==" | "!=",
        left: expression,
        right,
        operatorSpan: operator.span,
        span: this.spanFrom(expression, right),
      };
    } else if (this.isIdentifier("is")) {
      const operator = this.consume();
      if (this.parsingProductRuleExpression && this.isIdentifier("disabled")) {
        const alias = this.consume();
        if (expression.kind !== "name") {
          this.report("MYL6039", "`is disabled` requires one element name.", expression.span);
        }
        expression = {
          kind: "call",
          callee: "__product_disabled",
          args: [expression],
          calleeSpan: { start: operator.span.start, end: alias.span.end },
          span: this.spanFrom(expression, alias),
        };
        return expression;
      }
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
      const multiline = this.at("newline");
      if (multiline) {
        this.consume();
        this.expect("indent", "MYL1191", "Expected indented record fields.");
      }
      while (!this.at("right-brace") && !this.at("newline") && !this.at("eof")) {
        const name = this.expect("identifier", "MYL1191", "Expected a record field name.") ?? this.peek();
        this.expect("colon", "MYL1191", "Expected `:` after record field name.");
        const value = this.parseExpression();
        fields.push({ name: name.value, value, span: this.spanFrom(name, value) });
        if (multiline) {
          if (this.at("comma")) this.consume();
          this.finishLine();
          if (this.at("dedent")) break;
        } else {
          if (!this.at("comma")) break;
          this.consume();
        }
      }
      if (multiline) this.expect("dedent", "MYL1191", "Expected record fields to dedent.");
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
      const fragmentResult = lex(fragment, this.file, this.languageVersion);
      const parser = new Parser(fragmentResult.tokens, fragmentResult.diagnostics, fragment, this.file, this.languageVersion);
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

function productSuccessWord(verb: IntegrationDomainVerb): string {
  switch (verb) {
    case "load": return "loaded";
    case "save": return "saved";
    case "remember": return "remembered";
    case "forget": return "forgotten";
    case "go to": return "arrived";
    case "sign in": return "signed-in";
    case "sign out": return "signed-out";
    case "choose a file":
    case "choose a document": return "chosen";
    case "pay": return "paid";
    case "submit": return "submitted";
    case "record analytics": return "recorded";
  }
}

export function parseMyelin(source: string, file = "<memory>", languageVersion: LanguageVersion = "0.1"): ParseResult {
  const result = lex(source, file, languageVersion);
  const parsed = new Parser(result.tokens, result.diagnostics, source, file, languageVersion).parse();
  if (parsed.document) {
    parsed.document.languageVersion = languageVersion;
    parsed.document.version = languageVersion === "0.8" ? 8 : languageVersion === "0.7" ? 7 : languageVersion === "0.6" ? 6 : languageVersion === "0.5" ? 5 : languageVersion === "0.4" ? 4 : languageVersion === "0.3" ? 3 : 2;
    for (const intent of parsed.document.softIntents) {
      if (languageVersion === "0.5") {
        intent.id = intent.authoredId ?? "";
        intent.byteRange = {
          startOffset: Buffer.byteLength(source.slice(0, intent.span.start.offset)),
          endOffset: Buffer.byteLength(source.slice(0, intent.span.end.offset)),
        };
      }
    }
  }
  return parsed;
}
